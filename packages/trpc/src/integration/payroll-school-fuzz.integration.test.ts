import { randomUUID } from "node:crypto";

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  payrollLedgerEntries,
  payrollLines,
  payrollMonths,
  salaryOpeningDues,
  salaryPayments,
  salarySlips,
  staff,
  staffAdvanceReturns,
  staffAdvances,
} from "@repo/db/schema";
import {
  payrollBooksService,
  payrollMoneyService,
  payrollRunService,
  payrollService,
  staffAttendanceService,
  staffCalendarService,
  staffLeaveService,
  staffService,
  type PayActor,
} from "@repo/services";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, it, vi } from "vitest";

import { findOrCreateOrganization, findOrCreateSchool, findOrCreateUser } from "./world";

/**
 * A WHOLE SMALL SCHOOL'S PAYROLL, AT RANDOM (`docs/design/staff-pay-rules.md`).
 *
 * One new school per seed, run for months by an office that raises salaries
 * late, holds people, marks absences, gives and takes back advances, pays in
 * parts, cancels, reopens and loses people half way. After every step the
 * stored rows are checked by sums made here, never with the services' helpers:
 *
 * - each slip adds up, and every advance, payment and ledger line agrees;
 * - each month's pay is what counting it day by day gives;
 * - over all the months, somebody whose salary was changed late has been paid
 *   exactly what the salary says (rule S3);
 * - nobody who worked is missing from a month without the screen saying so;
 * - every screen shows the same money as the rows.
 *
 * `PAY_SCHOOL_RUNS`, `PAY_SCHOOL_STEPS` and `PAY_SCHOOL_SEED` widen or replay.
 */
const RUNS = Number(process.env.PAY_SCHOOL_RUNS ?? 6);
const STEPS = Number(process.env.PAY_SCHOOL_STEPS ?? 60);
const BASE_SEED = Number(process.env.PAY_SCHOOL_SEED ?? Date.now() % 1_000_000);
const STAMP = Date.now();

type Kind = "monthly" | "daily" | "none";
type Raise = { from: string; kind: Kind; amount: number };
type Man = {
  id: string;
  name: string;
  joined: string | null;
  left: string | null;
  suspended: boolean;
  /** Left and came back: the days between. */
  away: { from: string; to: string }[];
  /** Suspended stretches, and what the office said they pay, by month. */
  stops: { from: string; to: string | null }[];
  stopPay: Map<string, number>;
  /** The day they moved to a branch without payroll. */
  moved: string | null;
  raises: Raise[];
  /** Days cut from pay, and extra days paid, by date. */
  unpaid: Map<string, number>;
  extra: Set<string>;
  offWorked: Set<string>;
  typed: Map<string, number>;
  /** Their pay stopped following the simple sum (suspended, a setting moved), so only the books are checked. */
  odd: boolean;
};
const SIX = [false, true, true, true, true, true, true];
const NO_CUTS = { pf: "0", esi: "0", professionalTax: "0", tds: "0" };
const cents = (s: string | number) => Math.round(Number(s) * 100);
const lengthOf = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
const dayOf = (m: string, d: number) => `${m}-${String(d).padStart(2, "0")}`;
const next = (m: string, by = 1) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + by, 1)).toISOString().slice(0, 7);
const addDays = (d: string, by: number) => new Date(Date.parse(`${d}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
const sunday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0;

function dice(seed: number) {
  let a = seed >>> 0;
  const roll = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(roll() * (hi - lo + 1));
  return { roll, int, chance: (p: number) => roll() < p, pick: <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)]! };
}

/** How often each offer was taken up, so a run that never reached them shows. */
const taken: Record<string, number> = {};

class School {
  readonly r;
  readonly log: string[] = [];
  scope!: DataScope;
  readonly admin: PayActor;
  men: Man[] = [];
  today = "2026-11-24";
  way: "full" | "track" = "full";
  basis: "month" | "fixed_30" | "fixed_26" = "month";
  attendance = false;
  /** The way changed on the way: a raise typed while only tracking is not carried back (S3). */
  mixed = false;
  other!: string;
  startsOn = "2026-11-01";
  unpaidType = "";

  constructor(
    readonly seed: number,
    readonly orgId: string,
    userId: string,
  ) {
    this.r = dice(seed);
    this.admin = { userId, isOrgAdmin: true };
  }

  clock(d: string) {
    this.today = d;
    vi.setSystemTime(new Date(`${d}T06:00:00+05:30`));
  }

  bug(what: string): never {
    throw new Error(`BUG seed ${this.seed}: ${what}\n  ${this.log.slice(-14).join("\n  ")}`);
  }

  /** A sentence for the office is an answer; anything else is a crash. */
  async act(what: string, work: () => Promise<unknown>): Promise<boolean> {
    try {
      await work();
      this.log.push(`${this.today} ${what}`);
      return true;
    } catch (e) {
      const err = e as Error & { code?: string };
      if (!["CONFLICT", "BAD_REQUEST", "NOT_FOUND"].includes(err.code ?? "")) {
        this.log.push(`${this.today} ${what}`);
        this.bug(`crashed: ${err.name} ${err.message}\n${err.stack?.split("\n").slice(1, 6).join("\n")}`);
      }
      this.log.push(`${this.today} ${what} -> refused: ${err.message}`);
      return false;
    }
  }

  async open() {
    const { r } = this;
    const school = await findOrCreateSchool(this.orgId, `Z${STAMP}-${this.seed}`.slice(-20), `Random pay ${STAMP} ${this.seed}`);
    this.scope = { organizationId: this.orgId, schoolId: school.id, classId: null, sectionId: null };
    this.other = (await findOrCreateSchool(this.orgId, `Y${STAMP}-${this.seed}`.slice(-20), `No pay here ${STAMP} ${this.seed}`)).id;
    this.way = r.chance(0.8) ? "full" : "track";
    this.basis = r.pick(["month", "fixed_30", "fixed_26"] as const);
    this.attendance = r.chance(0.6);
    this.startsOn = r.chance(0.7) ? "2026-11-01" : "2026-11-10";
    const n = r.int(3, 6);
    const joined = () => r.pick([null, "2022-04-01", "2022-04-01", "2026-11-09", "2026-11-16", "2026-12-07", "2027-01-15"]);
    const rows = await db
      .insert(staff)
      .values(
        Array.from({ length: n }, (_, i) => ({
          organizationId: this.orgId,
          schoolId: school.id,
          employeeCode: `Z${STAMP}-${this.seed}-${i}`,
          firstName: `P${i}`,
          lastName: "Random",
          phone: String(6_000_000_000 + ((STAMP + this.seed * 10 + i) % 3_999_999_999)),
          dateOfJoining: joined(),
          teachesClasses: i % 2 === 0,
        })),
      )
      .returning();
    this.men = rows.map((x) => ({ id: x.id, name: x.firstName, joined: x.dateOfJoining, left: null, suspended: false, away: [], stops: [], stopPay: new Map(), moved: null, raises: [], unpaid: new Map(), extra: new Set(), offWorked: new Set(), typed: new Map(), odd: false }));
    this.clock("2026-11-24");
    if (this.attendance) {
      await staffCalendarService.start(this.scope, this.admin.userId, { startsOn: this.startsOn, weeks: { teaching: SIX, office: SIX } });
      this.unpaidType = (await staffLeaveService.page(this.scope, this.admin.userId, {})).types.find((t) => t.kind === "unpaid")?.id ?? "";
    }
    const people = this.men
      .filter(() => r.chance(0.9))
      .map((m) => {
        const kind: Kind = r.chance(0.75) ? "monthly" : r.chance(0.8) ? "daily" : "none";
        const amount = kind === "monthly" ? r.int(60, 600) * 100 + (r.chance(0.3) ? r.int(1, 99) : 0) : kind === "daily" ? r.int(30, 90) * 10 : 0;
        m.raises.push({ from: "2026-11-01", kind, amount });
        const cuts = kind === "monthly" && r.chance(0.5) ? { ...NO_CUTS, pf: String(r.int(1, 18) * 100), professionalTax: r.pick(["0", "110", "150"]) } : NO_CUTS;
        return {
          staffId: m.id,
          payKind: kind,
          amount: String(amount),
          ...cuts,
          advanceOwed: r.chance(0.3) ? String(r.int(1, 90) * 100) : "0",
          advanceMonthly: r.chance(0.5) ? String(r.int(1, 20) * 100) : undefined,
          salaryOwed: r.chance(0.3) ? String(r.int(1, 90) * 100) : "0",
        };
      });
    const started = await this.act(`start ${this.way} basis=${this.basis} attendance=${this.attendance ? this.startsOn : "off"} ${this.men.map((m) => `${m.name}:${m.raises[0] ? `${m.raises[0].kind}${m.raises[0].amount}` : "?"} joined ${m.joined}`).join(", ")}`, () =>
      payrollService.start(this.scope, this.admin, { firstMonth: "2026-11", dueDay: r.pick([1, 5]), way: this.way, people }),
    );
    if (!started) this.bug("payroll could not start");
    await payrollService.updateSettings(this.scope, this.admin, { dayBasis: this.basis, ...(this.attendance ? { unpaidFrom: "attendance" as const } : {}) });
  }

  // -- The separate sum ------------------------------------------------------

  /** After the month they moved in, their old branch owes no salary, only what was already waiting. */
  private here = (m: Man, d: string) => !(m.moved && m.moved <= dayOf(d.slice(0, 7), 1)) && (!m.joined || d >= m.joined) && (!m.left || d <= m.left) && !m.away.some((a) => d >= a.from && d <= a.to);
  /** Months that only tracked payments: the whole salary for the days here, nothing cut. */
  private tracks = new Set<string>();
  private stopped = (m: Man, d: string) => m.stops.some((s) => d >= s.from && (!s.to || d <= s.to));

  /** Whole rupees x 100, unrounded, counted one day at a time. Null: nothing to say. */
  expected(m: Man, month: string): number | null {
    const total = lengthOf(month);
    const days = Array.from({ length: total }, (_, i) => dayOf(month, i + 1));
    const here = days.filter((d) => this.here(m, d));
    const tracks = this.tracks.has(month);
    const stopped = tracks ? [] : here.filter((d) => this.stopped(m, d));
    const share = stopped.length ? m.stopPay.get(month) : 1;
    if (share === undefined) return null;
    const lost = 1 - share;
    const upTo = m.raises.filter((x) => x.from <= dayOf(month, total)).sort((a, b) => (a.from < b.from ? -1 : 1));
    if (!here.length || !upTo.length) return null;
    const on = (d: string) => upTo.filter((x) => x.from <= d).at(-1) ?? upTo[0]!;
    const last = upTo.at(-1)!;
    if (last.kind === "none") return null;
    const typed = m.typed.get(month);
    const counts = !tracks && this.attendance && this.startsOn <= dayOf(month, total);
    if (last.kind === "daily") {
      const covered = counts && here[0]! >= this.startsOn;
      if (!covered) return typed === undefined ? null : typed * last.amount * 100 * (stopped.length === here.length ? share : 1);
      const worked = here.reduce((n, d) => n + (sunday(d) ? (m.offWorked.has(d) ? 1 : 0) : 1 - (m.unpaid.get(d) ?? 0)) * (stopped.includes(d) ? share : 1), 0);
      return worked * last.amount * 100;
    }
    const pay = (d: string) => (on(d).kind === "monthly" ? on(d).amount * 100 : 0);
    const per = this.basis === "month" ? total : this.basis === "fixed_30" ? 30 : 26;
    const base = here.reduce((n, d) => n + pay(d) / total, 0);
    let cut = 0;
    let more = 0;
    if (counts) {
      for (const d of here) if (d >= this.startsOn && !sunday(d) && !stopped.includes(d)) cut += ((m.unpaid.get(d) ?? 0) * pay(d)) / per;
      for (const d of here) if (d >= this.startsOn && m.extra.has(d) && !stopped.includes(d)) more += pay(d) / per;
    } else if (!tracks) cut = ((typed ?? 0) * pay(here.at(-1)!)) / per;
    const room = base - Math.min(cut, base);
    const ofStopped = stopped.length === here.length ? room : Math.min(room, stopped.reduce((n, d) => n + pay(d) / total, 0));
    return room - ofStopped * lost + more;
  }

  // -- What the office does --------------------------------------------------

  private month = (month?: string) => payrollBooksService.month(this.scope, this.admin.userId, { month });

  async finalise() {
    const info = await payrollBooksService.info(this.scope);
    const month = info.nextMonth!.month;
    if (info.settings!.way !== "full") {
      await this.act("add due months", () => payrollService.addDueMonths(this.scope));
      if (this.r.chance(0.3)) await this.act(`add ${month} now`, () => payrollService.addMonthNow(this.scope, this.admin, month));
      return;
    }
    let draft = (await this.month(month)).draft!;
    if (!draft.open) return;
    if (draft.unmarked.length && !draft.countUnmarked) await this.act(`count unmarked ${month}`, () => payrollRunService.countUnmarked(this.scope, { month, on: true }));
    for (const p of draft.people) {
      const m = this.men.find((x) => x.id === p.staffId)!;
      if (!p.problem || p.heldReason) continue;
      if (p.problem === "needs_days" && this.r.chance(0.8)) await this.typeDays(m, month, this.r.int(0, p.maxDays! * 2) / 2);
      else if (p.problem === "suspended" && this.r.chance(0.8)) {
        const pay = this.r.pick(["full", "half", "none"] as const);
        if (await this.act(`${m.name} suspended pay ${pay}`, () => payrollRunService.answer(this.scope, this.admin, { staffId: m.id, month, suspendedPay: pay }))) m.stopPay.set(month, { full: 1, half: 0.5, none: 0 }[pay]);
      } else await this.act(`hold ${m.name} ${month} (${p.problem})`, () => payrollRunService.answer(this.scope, this.admin, { staffId: m.id, month, heldReason: "Sort it out" }));
    }
    draft = (await this.month(month)).draft!;
    const shown = draft;
    if (await this.act(`FINALISE ${month} people=${draft.ready} net=${draft.net}`, () => payrollRunService.finalise(this.scope, this.admin, { month, people: shown.ready, net: shown.net }))) {
      const { slips } = await this.month(month);
      const net = slips.filter((s) => !s.held).reduce((n, s) => n + cents(s.net), 0);
      if (net !== cents(shown.net)) this.bug(`finalised ${net / 100}, the draft said ${shown.net}`);
    }
  }

  async typeDays(m: Man, month: string, days: number) {
    if (await this.act(`${m.name} typed ${days} days in ${month}`, () => payrollRunService.answer(this.scope, this.admin, { staffId: m.id, month, typedDays: days }))) m.typed.set(month, days);
  }

  async step() {
    const { r, scope, admin } = this;
    const m = r.pick(this.men);
    const info = await payrollBooksService.info(scope);
    const open = info.nextMonth!.month;
    const full = info.settings!.way === "full";
    const latest = info.latestMonth;
    const what = r.int(0, 28);
    if (what === 27) return this.people(m, latest);
    if (what === 28) {
      if (!r.chance(0.25)) return;
      const way = info.settings!.nextWay?.way === "track" || (!info.settings!.nextWay && !full) ? "full" : "track";
      if (await this.act(`GOES OVER TO ${way} from ${info.settings!.wayChangesFrom}`, () => payrollService.updateSettings(scope, admin, { way }))) this.mixed = true;
      return;
    }
    if (what >= 22) return this.putRight(m, open);
    if (what <= 2) {
      // Time moves, never past a month waiting to be closed by more than a little.
      const to = addDays(this.today, r.int(1, 16));
      if (to.slice(0, 7) <= next(open)) this.clock(to);
      this.log.push(`${this.today} -- the day`);
      return;
    }
    if (what <= 5) return this.finalise();
    if (what <= 7) {
      const month = r.pick([next(open, -2), next(open, -1), next(open, -1), open, open, next(open)]);
      const was = m.raises.at(-1);
      const kind: Kind = r.chance(0.88) ? (was?.kind === "daily" ? "daily" : "monthly") : r.pick(["monthly", "daily", "none"] as const);
      const from = kind !== "monthly" || r.chance(0.4) ? `${month}-01` : dayOf(month, r.int(1, lengthOf(month)));
      const amount = kind === "monthly" ? r.int(60, 700) * 100 : kind === "daily" ? r.int(30, 95) * 10 : 0;
      const input = { staffId: m.id, payKind: kind, amount: String(amount), ...NO_CUTS, effectiveFrom: from };
      const preview = await payrollService.previewSalary(scope, admin, input).catch(() => null);
      if (await this.act(`${m.name} salary ${kind} ${amount} from ${from}`, () => payrollService.setSalary(scope, admin, input))) {
        const kindIn = (raises: Raise[], mo: string) => raises.filter((x) => x.from <= dayOf(mo, 28)).sort((a, b) => (a.from < b.from ? -1 : 1)).at(-1)?.kind;
        const before = [...m.raises];
        m.raises = [...m.raises.filter((x) => x.from !== from), { from, kind, amount }].sort((a, b) => (a.from < b.from ? -1 : 1));
        for (const mo of [...m.typed.keys()]) if (mo >= from.slice(0, 7) && kindIn(before, mo) !== kindIn(m.raises, mo)) m.typed.delete(mo);
        const after = preview?.draft?.after;
        if (after != null) {
          const now = (await this.month(open)).draft?.people.find((p) => p.staffId === m.id)?.slip;
          // The preview leaves out what an extra line lets an advance take, so only a plain draft must match exactly.
          if (now && cents(now.advance) === 0 && cents(now.net) !== cents(after)) this.bug(`${m.name}: the raise promised ${after}, the draft says ${now.net}`);
        }
      }
      return;
    }
    if (what === 8 && this.attendance) return this.markDay(m);
    if (what === 9 && this.attendance) return this.markDay(m);
    if (what === 10) {
      const amount = r.int(1, 120) * 100;
      const monthly = r.chance(0.5) ? amount : Math.max(100, Math.floor(amount / 100 / r.int(2, 6)) * 100);
      await this.act(`${m.name} advance ${amount} at ${monthly} from ${open}`, () =>
        payrollMoneyService.giveAdvance(scope, admin, { staffId: m.id, amount: String(amount), givenOn: this.today, monthly: String(monthly), takeBackFrom: r.pick([open, open, next(open)]) }),
      );
      return;
    }
    if (what === 11 || what === 12) {
      const all = (await payrollBooksService.advances(scope, admin.userId)).advances.filter((a) => cents(a.owed) > 0);
      if (!all.length) return;
      const a = r.pick(all);
      const some = String(Math.max(1, Math.floor((Number(a.owed) * r.int(1, 10)) / 10)));
      if (r.chance(0.5)) await this.act(`advance back ${some}`, () => payrollMoneyService.returnAdvance(scope, admin, { advanceId: a.id, amount: some, returnedOn: this.today }));
      else if (r.chance(0.7)) await this.act(`advance now ${some} a month`, () => payrollMoneyService.updateAdvance(scope, admin, { advanceId: a.id, monthly: some, takeBackFrom: r.pick([open, next(open)]) }));
      else await this.act("advance closed", () => payrollMoneyService.closeAdvance(scope, admin, a.id, "Let it go"));
      return;
    }
    if (what === 13 && full) {
      const month = r.chance(0.85) ? open : (latest ?? open);
      const cut = r.chance(0.35);
      const amount = r.int(1, cut ? 15 : 60) * 100;
      const forMonth = latest && r.chance(0.4) ? latest : undefined;
      await this.act(`${m.name} line ${cut ? "-" : "+"}${amount} in ${month}${forMonth ? ` for ${forMonth}` : ""}`, () =>
        payrollRunService.addLine(scope, admin, { staffId: m.id, month, label: forMonth ? "Put right" : "Bonus", direction: cut ? "cut" : "add", amount: String(amount), forMonth }),
      );
      return;
    }
    if (what === 14 && full) {
      const p = (await this.month(open)).draft?.people.find((x) => x.staffId === m.id);
      if (!p) return;
      const pick = r.int(0, 4);
      if (pick === 0) await this.act(`hold ${m.name} ${open}`, () => payrollRunService.answer(scope, admin, { staffId: m.id, month: open, heldReason: "Bank account" }));
      else if (pick === 1) await this.act(`let ${m.name} go ${open}`, () => payrollRunService.answer(scope, admin, { staffId: m.id, month: open, heldReason: null }));
      else if (pick === 2) await this.act(`${m.name} take back this month`, () => payrollRunService.answer(scope, admin, { staffId: m.id, month: open, advance: r.pick([null, "0", String(r.int(1, 50) * 100)]) }));
      else await this.typeDays(m, open, r.int(0, 12) / 2);
      return;
    }
    if (what === 15 && latest) {
      const s = (await this.month(latest)).slips;
      const held = s.find((x) => x.held);
      const left = (await this.month(latest)).draft?.people[0];
      const id = held?.staffId ?? left?.staffId;
      const who = this.men.find((x) => x.id === id);
      if (who && s[0]?.detail !== null) await this.act(`finalise ${who.name} in ${latest}`, () => payrollRunService.finalisePerson(scope, admin, { staffId: who.id, month: latest }));
      return;
    }
    if (what === 16 && latest && full) {
      await this.act(`REOPEN ${latest}`, () => payrollRunService.reopen(scope, admin, { month: latest, reason: "Found a mistake" }));
      return;
    }
    if (what === 17 || what === 18) return this.pay(latest);
    if (what === 19) {
      const paid = (await payrollBooksService.person(scope, admin.userId, m.id)).payments.filter((p) => !p.cancelled);
      if (paid.length) await this.act(`${m.name} cancel ${paid[0]!.amount}`, () => payrollMoneyService.cancel(scope, admin, paid[0]!.id, "Typed twice"));
      return;
    }
    if (what === 20) return this.people(m, latest);
    return this.tracked(m, latest);
  }

  private async markDay(m: Man) {
    const { r, scope, admin } = this;
    const date = addDays(this.today, -r.int(0, 25));
    if (date < this.startsOn) return;
    const seen = (await staffAttendanceService.day(scope, admin.userId, date)).people.find((p) => p.staffId === m.id);
    if (!seen) return;
    const off = sunday(date);
    const mark = off
      ? r.pick([{ kind: "worked_off" as const, choice: "pay" as const }, { kind: "worked_off" as const, choice: "note" as const }, { kind: "clear" as const }])
      : r.pick([{ kind: "absent" as const }, { kind: "absent" as const }, { kind: "present" as const }, { kind: "clear" as const }, { kind: "leave" as const, typeId: this.unpaidType }, { kind: "half" as const, typeId: this.unpaidType, half: "first" as const }]);
    if (!(await this.act(`${m.name} ${date} ${mark.kind}${"choice" in mark ? ` ${mark.choice}` : ""}`, () => staffAttendanceService.saveDay(scope, admin.userId, { date, replace: true, people: [{ staffId: m.id, seen: seen.seen, mark }] })))) return;
    m.unpaid.delete(date);
    m.extra.delete(date);
    m.offWorked.delete(date);
    if (mark.kind === "absent" || mark.kind === "leave") m.unpaid.set(date, 1);
    if (mark.kind === "half") m.unpaid.set(date, 0.5);
    if (mark.kind === "worked_off") {
      m.offWorked.add(date);
      if (mark.choice === "pay") m.extra.add(date);
    }
  }

  private async pay(latest: string | null) {
    const { r, scope, admin } = this;
    const dues = (await payrollBooksService.dues(scope, admin.userId)).dues.filter((d) => !d.held).map((d) => ({ kind: d.kind, id: d.id, left: d.left }));
    const now = latest ? (await this.month(latest)).slips.filter((s) => !s.held && cents(s.left) > 0).map((s) => ({ kind: "month" as const, id: s.id, left: s.left })) : [];
    const all = [...dues, ...now.filter((s) => !dues.some((d) => d.id === s.id))];
    const some = all.filter(() => r.chance(0.6));
    if (!some.length) return;
    const input = {
      batchId: randomUUID(),
      paidOn: this.today,
      mode: "cash" as const,
      targets: some.map((s) => ({ kind: s.kind, id: s.id, amount: r.chance(0.7) ? s.left : String(Math.max(1, Math.floor(Number(s.left) / r.int(2, 5)))) })),
    };
    if (!(await this.act(`pay ${some.length} rows`, () => payrollMoneyService.record(scope, admin, input)))) return;
    // The same press again, as after a lost reply: nothing more is paid.
    await payrollMoneyService.record(scope, admin, input);
  }

  private async people(m: Man, latest: string | null) {
    const { r, scope, admin } = this;
    if (m.moved) return;
    if (m.left) {
      const mistake = r.chance(0.2);
      const first = addDays(m.left, 1);
      if (first > this.today && !mistake) return;
      const span = Math.round((Date.parse(this.today) - Date.parse(first)) / 86_400_000);
      const backOn = r.chance(0.5) ? this.today : addDays(first, r.int(0, Math.max(0, span)));
      if (await this.act(`${m.name} BACK ${mistake ? "never left" : backOn}`, () => staffService.reactivateStaff(scope, m.id, admin.userId, mistake ? { mistake } : { backOn }))) {
        if (!mistake && first < backOn) m.away.push({ from: first, to: addDays(backOn, -1) });
        if (latest && (mistake ? first : backOn).slice(0, 7) <= latest) m.odd = true;
        m.left = null;
      }
      return;
    }
    if (r.chance(0.15)) {
      if (this.men.filter((x) => !x.left && !x.moved).length <= 2) return;
      if (await this.act(`${m.name} MOVED`, () => staffService.moveStaff(this.orgId, m.id, this.other, admin.userId))) m.moved = this.today;
      return;
    }
    if (r.chance(0.5)) {
      if (this.men.filter((x) => !x.left).length <= 2) return;
      // Half the time it is typed days after they stopped coming.
      const lastDay = r.chance(0.5) ? this.today : addDays(this.today, -r.int(1, 40));
      if (await this.act(`${m.name} LEFT on ${lastDay}`, () => staffService.deactivateStaff(scope, m.id, { status: "resigned", lastDay }, admin.userId))) {
        m.left = lastDay;
        m.suspended = false;
        for (const s of m.stops) s.to ??= lastDay;
        // A day already gone in a final month is put right by hand, so only the offer is checked (putRight).
        if (latest && lastDay.slice(0, 7) <= latest) m.odd = true;
      }
    } else if (m.suspended) {
      if (await this.act(`${m.name} back from suspension`, () => staffService.reactivateStaff(scope, m.id, admin.userId))) {
        m.suspended = false;
        // Lifted the day it began, it has no days.
        for (const s of m.stops) s.to ??= addDays(this.today, -1);
      }
    } else {
      const from = r.chance(0.6) ? this.today : addDays(this.today, -r.int(1, 20));
      if (await this.act(`${m.name} SUSPENDED from ${from}`, () => staffService.deactivateStaff(scope, m.id, { status: "suspended", from }, admin.userId))) {
        m.suspended = true;
        m.stops.push({ from, to: null });
        // A final month keeps its slip; nobody was asked about it.
        if (latest && from.slice(0, 7) <= latest) m.odd = true;
      }
    }
  }

  /**
   * The office takes up what the page offers after a last day or a joining date
   * was typed late. The offer must match the separate sum, and go once taken.
   */
  private async putRight(m: Man, open: string) {
    const { r, scope, admin } = this;
    if (r.chance(0.35) && !m.left && m.joined) {
      const joined = addDays(m.joined, r.int(-12, 12));
      if (joined > this.today) return;
      await db.update(staff).set({ dateOfJoining: joined }).where(eq(staff.id, m.id));
      this.log.push(`${this.today} ${m.name} joined ${joined}, not ${m.joined}`);
      const { latestMonth } = await payrollBooksService.info(scope);
      if (latestMonth && [joined, m.joined].some((d) => d.slice(0, 7) <= latestMonth)) m.odd = true;
      m.joined = joined;
      return;
    }
    const info = await payrollBooksService.info(scope);
    const full = info.settings!.way === "full";
    const at = full ? open : info.latestMonth;
    if (!at) return;
    const view = await this.month(at);
    const missedIn = new Map<string, string>();
    for (const x of view.changed) if (x.fix === "missed") missedIn.set(x.month, (await this.month(x.month)).way);
    for (const x of view.changed) {
      const who = this.men.find((p) => p.id === x.staffId)!;
      const want = this.expected(who, x.month);
      if (x.fix !== "missed" && (want === null ? cents(x.now) !== 0 && !this.noDays(who, x.month) : Math.abs(cents(x.now) - want) > 200)) this.bug(`${who.name} ${x.month}: the page says it comes to ${x.now}, the separate sum says ${(want ?? 0) / 100}`);
      if (x.fix === "settle") continue;
      const amount = cents(x.amount) / 100;
      const label = `${who.name} put right ${x.month} by ${x.fix} ${x.amount}`;
      const done =
        x.fix === "line"
          ? await this.act(label, () => payrollRunService.addLine(scope, admin, { staffId: who.id, month: open, label: "Days corrected", direction: amount < 0 ? "cut" : "add", amount: String(Math.abs(amount)), forMonth: x.month, days: true }))
          : x.fix === "missed"
            ? await this.act(label, () =>
                missedIn.get(x.month) === "full"
                  ? payrollRunService.finalisePerson(scope, admin, { staffId: who.id, month: x.month })
                  : payrollService.addToMonth(scope, admin, { staffId: who.id, month: x.month }),
              )
          : x.fix === "again"
            ? await this.act(label, () => payrollRunService.finalisePerson(scope, admin, { staffId: who.id, month: x.month, again: true }))
            : await this.act(label, () => payrollService.changeSlip(scope, admin, { slipId: x.slipId!, amount: String(cents(view.slips.find((s) => s.id === x.slipId)!.net) / 100 + amount), reason: "Days corrected" }));
      taken[x.fix] = (taken[x.fix] ?? 0) + 1;
      if (!done) this.bug(`${label}: offered, then refused`);
      if ((await this.month(at)).changed.some((y) => y.staffId === x.staffId && y.month === x.month)) this.bug(`${label}: still offered after it was done`);
    }
  }

  /** The sum has nothing to say where days were never typed. */
  private noDays = (m: Man, month: string) => m.raises.filter((x) => x.from <= dayOf(month, 28)).at(-1)?.kind === "daily";

  /** What only a school that tracks does, and old amounts, which both have. */
  private async tracked(m: Man, latest: string | null) {
    const { r, scope, admin } = this;
    const pick = r.int(0, 4);
    if (pick === 0) {
      await this.act(`${m.name} old amount`, () => payrollMoneyService.addOpeningDue(scope, admin, { staffId: m.id, amount: String(r.int(1, 90) * 100) }));
      return;
    }
    if (pick === 1) {
      const old = (await payrollBooksService.dues(scope, admin.userId)).dues.filter((d) => d.kind === "opening");
      if (!old.length) return;
      const o = r.pick(old);
      if (r.chance(0.5)) await this.act("old amount changed", () => payrollMoneyService.changeOpeningDue(scope, admin, { openingDueId: o.id, amount: String(r.int(1, 90) * 100) }));
      else await this.act("old amount closed", () => payrollMoneyService.closeOpeningDue(scope, admin, o.id, "Settled before"));
      return;
    }
    if (!latest) return;
    const view = await this.month(latest);
    if (view.way !== "track") return;
    const waiting = view.waiting.find((w) => w.staffId === m.id);
    if (waiting) {
      const days = waiting.reason === "needs_days" ? r.int(0, waiting.maxDays! * 2) / 2 : undefined;
      if (await this.act(`add ${m.name} to ${latest} days=${days}`, () => payrollService.addToMonth(scope, admin, { staffId: m.id, month: latest, days }))) if (days !== undefined) m.typed.set(latest, days);
      return;
    }
    const slip = view.slips.find((s) => s.staffId === m.id);
    if (!slip) return;
    if (pick === 2) await this.act(`${m.name} ${slip.held ? "let go" : "held"}`, () => payrollService.holdSlip(scope, admin, slip.id, slip.held ? null : "Bank account"));
    else if (pick === 3) await this.act(`${m.name} advance on slip`, () => payrollService.changeSlip(scope, admin, { slipId: slip.id, advance: String(r.int(0, 40) * 100), reason: "This month" }));
    else await this.act(`${m.name} gets a different amount`, () => payrollService.changeSlip(scope, admin, { slipId: slip.id, amount: String(r.int(10, 400) * 100), reason: "Agreed" }));
  }

  // -- The checks ------------------------------------------------------------

  async check(screens: boolean) {
    const ids = this.men.map((m) => m.id);
    const school = this.scope.schoolId!;
    const [slips, payments, dues, advances, returns, ledger, months, lines] = await Promise.all([
      db.select().from(salarySlips).where(inArray(salarySlips.staffId, ids)),
      db.select().from(salaryPayments).where(inArray(salaryPayments.staffId, ids)),
      db.select().from(salaryOpeningDues).where(inArray(salaryOpeningDues.staffId, ids)),
      db.select().from(staffAdvances).where(inArray(staffAdvances.staffId, ids)),
      db.select().from(staffAdvanceReturns).where(eq(staffAdvanceReturns.schoolId, school)),
      db.select().from(payrollLedgerEntries).where(inArray(payrollLedgerEntries.staffId, ids)),
      db.select().from(payrollMonths).where(eq(payrollMonths.schoolId, school)),
      db.select().from(payrollLines).where(inArray(payrollLines.staffId, ids)),
    ]);
    const sum = <T>(rows: readonly T[], of: (x: T) => string) => rows.reduce((n, x) => n + cents(of(x)), 0);
    const live = slips.filter((s) => !s.voidedAt);
    const liveMonths = months.filter((x) => !x.reopenedAt);
    this.tracks = new Set(liveMonths.filter((x) => x.way === "track").map((x) => x.month));
    const latest = liveMonths.map((x) => x.month).sort().at(-1);
    const nameOf = (id: string) => this.men.find((m) => m.id === id)!.name;

    for (const s of slips) {
      const who = `${nameOf(s.staffId)} ${s.month}`;
      const net = cents(s.earned) + cents(s.change) - cents(s.pf) - cents(s.esi) - cents(s.professionalTax) - cents(s.tds) - cents(s.advance);
      if (net !== cents(s.net)) this.bug(`${who}: the figures give ${net / 100}, the slip says ${s.net}`);
      if (s.detail && sum(s.detail.earnings, (l) => l.amount) - sum(s.detail.deductions, (l) => l.amount) !== cents(s.net)) this.bug(`${who}: the printed lines don't add up to ${s.net}`);
      if (cents(s.net) < 0 || cents(s.net) % 100) this.bug(`${who}: net ${s.net}`);
      const paid = sum(payments.filter((p) => p.slipId === s.id && !p.cancelledAt), (p) => p.amount);
      if (paid !== cents(s.paid)) this.bug(`${who}: payments ${paid / 100}, the slip says ${s.paid}`);
      if (sum(returns.filter((x) => x.slipId === s.id), (x) => x.amount) !== (s.voidedAt ? 0 : cents(s.advance))) this.bug(`${who}: advance taken back doesn't match`);
      if (!s.voidedAt && !liveMonths.some((x) => x.month === s.month)) this.bug(`${who}: a slip in a month that isn't there`);
      if (!s.voidedAt && live.filter((x) => x.staffId === s.staffId && x.month === s.month).length > 1) this.bug(`${who}: two slips`);
    }
    for (const a of advances) if (sum(returns.filter((x) => x.advanceId === a.id), (x) => x.amount) > cents(a.amount)) this.bug(`${nameOf(a.staffId)}: more came back than the advance`);

    for (const m of this.men) {
      const mine = live.filter((s) => s.staffId === m.id);
      const due = sum(mine, (s) => s.net) - sum(mine, (s) => s.paid) + sum(dues.filter((d) => d.staffId === m.id && !d.closedAt), (d) => d.amount) - sum(dues.filter((d) => d.staffId === m.id && !d.closedAt), (d) => d.paid);
      const book = ledger.filter((l) => l.staffId === m.id);
      if (sum(book, (l) => l.dueChange) !== due) this.bug(`${m.name}: ledger says ${sum(book, (l) => l.dueChange) / 100} is due, the rows say ${due / 100}`);
      const out = advances.filter((a) => a.staffId === m.id && !a.closedAt).reduce((n, a) => n + cents(a.amount) - sum(returns.filter((x) => x.advanceId === a.id), (x) => x.amount), 0);
      if (sum(book, (l) => l.advanceChange) !== out) this.bug(`${m.name}: ledger says ${sum(book, (l) => l.advanceChange) / 100} advance, the rows say ${out / 100}`);

      for (const s of mine) {
        const typed = lines.filter((l) => l.staffId === m.id && l.month === s.month && !l.removedAt);
        if (s.detail && sum(typed, (l) => l.amount) !== cents(s.change)) this.bug(`${m.name} ${s.month}: amounts typed ${sum(typed, (l) => l.amount) / 100}, on the slip ${s.change}`);
      }
      // Rule S3 over their whole time: what they were paid is what their salary says, however late it was typed.
      if (!m.odd && !this.mixed && mine.length && this.way === "full" && !mine.some((s) => s.heldAt && s.month === latest)) {
        const want = mine.reduce((n, s) => n + (this.expected(m, s.month) ?? 0), 0);
        const got = sum(mine, (s) => s.earned) + sum(lines.filter((l) => l.staffId === m.id && l.kind === "arrears" && !l.removedAt), (l) => l.amount);
        const slack = 100 * (4 * mine.length + 2 * lines.filter((l) => l.staffId === m.id && l.kind === "arrears").length);
        if (Math.abs(want - got) > slack) this.bug(`${m.name}: over ${mine.map((s) => s.month).join(", ")} earned ${got / 100}, day by day it is ${(want / 100).toFixed(2)}`);
      }
    }

    // Nobody who worked goes missing without the screen saying so.
    const open = latest ? next(latest) : "2026-11";
    const { way } = (await payrollBooksService.info(this.scope)).settings!;
    for (const month of [...liveMonths.map((x) => x.month), ...(way === "full" ? [open] : [])]) {
      const view = await this.month(month);
      const seen = new Set([...view.slips.map((s) => s.staffId), ...view.waiting.map((w) => w.staffId), ...(view.draft?.people.map((p) => p.staffId) ?? [])]);
      for (const m of this.men) {
        const worked = Array.from({ length: lengthOf(month) }, (_, i) => dayOf(month, i + 1)).some((d) => this.here(m, d)) && (!m.moved || m.moved > dayOf(month, 1));
        const kind = m.raises.filter((x) => x.from <= dayOf(month, lengthOf(month))).at(-1)?.kind;
        const owedLine = lines.some((l) => l.staffId === m.id && l.month === month && !l.removedAt);
        if (((worked && kind !== "none") || owedLine) && !seen.has(m.id)) this.bug(`${m.name} is missing from ${month}`);
      }
      for (const w of view.waiting) if (w.reason === "mismatch") this.bug(`${nameOf(w.staffId)} ${month}: the app's own second sum disagrees`);
      for (const p of view.draft?.people ?? []) {
        if (p.problem === "mismatch") this.bug(`${nameOf(p.staffId)} ${month}: the app's own second sum says ${p.second}, not ${p.slip?.net}`);
        const m = this.men.find((x) => x.id === p.staffId)!;
        // Paid by the day, the days still to come aren't worked yet.
        if (!p.slip || (p.slip.payKind === "daily" && !view.draft!.open)) continue;
        const want = this.expected(m, month) ?? 0;
        if (Math.abs(want - cents(p.slip.earned)) > 500) this.bug(`${m.name} draft ${month}: earned ${p.slip.earned}, day by day it is ${(want / 100).toFixed(2)}`);
      }
      if (screens && month === latest && view.slips.length) {
        const home = await payrollBooksService.home(this.scope, this.admin.userId, {});
        const counted = view.slips.filter((s) => !(s.held && s.detail));
        if (cents(home.latest!.net) !== sum(counted, (s) => s.net) || cents(home.latest!.paid) !== sum(counted, (s) => s.paid)) this.bug("the overview's month isn't the month's slips");
      }
    }
    if (screens) await this.screens();
  }

  private async screens() {
    const { scope, admin } = this;
    const [people, book] = await Promise.all([payrollBooksService.ledgerPeople(scope, admin.userId, {}), payrollBooksService.ledgerLines(scope, admin.userId, { show: "all", page: 1, pageSize: 500 })]);
    const start = cents(people.totals.start) + cents(people.totals.added) - cents(people.totals.paid);
    if (start !== cents(people.totals.due) || people.totals.due !== book.totals.due || people.totals.advance !== book.totals.advance) this.bug("the ledger's totals disagree");
    for (const m of this.men) {
      const page = await payrollBooksService.person(scope, admin.userId, m.id);
      const row = people.rows.find((x) => x.staffId === m.id);
      const owed = page.dues.reduce((n, d) => n + cents(d.left), 0);
      if (owed !== cents(row?.due ?? 0)) this.bug(`${m.name}: their page says ${owed / 100} is owed, the ledger ${row?.due}`);
      const lent = page.advances.reduce((n, a) => n + cents(a.owed), 0);
      if (lent !== cents(row?.advance ?? 0)) this.bug(`${m.name}: their page says ${lent / 100} advance, the ledger ${row?.advance}`);
      if (!m.left) continue;
      const s = await payrollBooksService.settlement(scope, admin.userId, m.id);
      const pending = s.finalised || !s.slip ? 0 : cents(s.slip.net) + cents(s.slip.advance);
      const later = s.waiting.reduce((n, l) => n + cents(l.amount), 0);
      if (cents(s.total) !== owed + pending + later - lent) this.bug(`${m.name}: settlement ${s.total}, by the rows ${(owed + pending - lent) / 100}`);
      // What the open month says is out for them, their settlement says too.
      const now = await payrollBooksService.month(scope, admin.userId, {});
      const named = now.changed.filter((x) => x.staffId === m.id && x.fix !== "missed").map((x) => `${x.month} ${x.amount}`);
      const said = s.changed.map((x) => `${x.month} ${x.amount}`);
      if (now.way === "full" && named.some((x) => !said.includes(x))) this.bug(`${m.name}: the settlement says ${said.join(", ") || "nothing"} changed, the month ${named.join(", ")}`);
    }
  }
}

let orgId: string;
let userId: string;
beforeAll(async () => {
  orgId = (await findOrCreateOrganization("payroll-fuzz-itg", "Random payroll ITG")).id;
  userId = (await findOrCreateUser("payroll-fuzz-admin")).id;
  vi.useFakeTimers({ toFake: ["Date"] });
}, 120_000);
afterAll(() => {
  console.log(`put right: ${JSON.stringify(taken)}`);
  vi.useRealTimers();
});

describe("random schools", () => {
  it.each(Array.from({ length: RUNS }, (_, i) => BASE_SEED + i))(
    "seed %i",
    async (seed) => {
      const school = new School(seed, orgId, userId);
      await school.open();
      await school.check(true);
      for (let i = 0; i < STEPS; i++) {
        await school.step();
        await school.check(i % 6 === 5 || i === STEPS - 1);
      }
    },
    600_000,
  );
});
