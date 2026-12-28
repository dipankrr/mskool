import {
  academicService,
  enrollmentService,
  feesBillingService,
  feesCollectionService,
  feesCorrectionService,
  feesIntegrityService,
  feesSecondLookService,
  feesService,
  feesSessionService,
  organizationService,
  studentService,
} from "@repo/services";
import { db } from "@repo/db";
import {
  academicYears,
  feeConcessions,
  feeHeads,
  feeInstallments,
  feePayments,
  openingBalances,
  sections,
  studentFeeAssignments,
  terms,
  user,
} from "@repo/db/schema";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * EVERY MOVING PART WITH EVERY OTHER.
 *
 * Each part of fees can be right alone and wrong together. The settings below
 * (calendar, how often, who pays, late fee...) and three events in a row are
 * mixed so that every value meets every other value at least once, and every
 * event is followed by every other event.
 *
 * Each mix is lived twice, by a school billing month by month and one that made
 * the whole session's dues on day one, and by a twin whose every step is
 * preceded by something done and undone. What is owed must be what this file
 * works out from the written rules (docs/design/fee-rules.md), for all of them.
 *
 * On its own it runs the mixes that once found a mistake. `COMBO_ALL=1` runs
 * every mix (about 25 minutes in 3 lanes), `COMBO_SHARD=0/3` a part,
 * `COMBO_COUNT=100` a spread, `COMBO_ONLY=17` one. `COMBO_ROUND=2` picks the
 * second round: something done early and undone late.
 */

// ---------------------------------------------------------------------------
// The moving parts
// ---------------------------------------------------------------------------

const EVENTS = [
  "none", "payAll", "payHalf", "payDiscount", "payAhead", "bounce", "refundAll", "refundPart", "leave", "leaveBack", "pause",
  "moveNext", "moveWhole", "waive", "cancelDue", "oneOff", "newFlip", "percentOff", "flatOff", "voidOff", "busOn", "busOff",
  "priceUp", "priceUpCorrect", "dueDay", "dropMonth", "addFee", "lateRule",
] as const;
type Event = (typeof EVENTS)[number] | "periodPrice" | "periodDue" | "payBack";

/**
 * The second round: something done early and undone only after three other
 * events. One child has it, its twin doesn't, and afterwards both must owe the
 * same.
 */
const EVENTS2 = [...EVENTS, "periodPrice", "periodDue", "payBack"] as const;
const LATE = [
  "payReverse", "chequeBounce", "chequeCancel", "aheadReverse", "aheadRefund", "aheadRefundHalf",
  "waive", "cancelDue", "percent", "flat", "newFlip", "move",
] as const;
type Late = (typeof LATE)[number];

const PARTS = {
  calendar: ["apr", "jan", "midmonth", "jun", "tenMonths"],
  dueDay: [1, 10, 31],
  months: ["all", "skipTwo"],
  arrive: ["start", "mid", "midDay18", "midFromStart"],
  taken: ["none", "tuition+admission"],
  fullMonth: [true, false],
  tuition: ["monthly", "quarterly", "half_yearly", "term_wise", "once"],
  lab: ["monthly", "quarterly", "half_yearly", "term_wise", "once"],
  labPays: ["everyone", "new_students"],
  late: ["none", "flatMonth", "perDayFee", "percentMonth", "plan1Only", "changes"],
  isNew: [true, false],
  joined: ["withSchool", "month3day15", "month3day1"],
  concession: ["none", "percentAll", "percentTuitionWindow", "flatTuition", "two"],
  bus: ["none", "start", "midMonth"],
  sections: [false, true],
  day: [1, 15, 28],
  e1: EVENTS,
  e2: EVENTS,
  e3: EVENTS,
} as const;
type Mix = Omit<{ [K in keyof typeof PARTS]: (typeof PARTS)[K][number] }, "e1" | "e2" | "e3"> & { e1: Event; e2: Event; e3: Event; undone?: Late };
const PARTS2 = { ...PARTS, e1: EVENTS2, e2: EVENTS2, e3: EVENTS2, undone: LATE } as const;

function dice(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mixes in which every pair of values of every two parts appears. */
function allPairs(seed: number, parts: Record<string, readonly unknown[]>): Mix[] {
  const names = Object.keys(parts);
  const rand = dice(seed);
  const id = (i: number, a: number, j: number, b: number) => (i < j ? `${i}.${a}|${j}.${b}` : `${j}.${b}|${i}.${a}`);
  const sizes = names.map((n) => parts[n]!.length);
  const left = new Set<string>();
  sizes.forEach((sa, i) => sizes.forEach((sb, j) => {
    if (i < j) for (let a = 0; a < sa; a++) for (let b = 0; b < sb; b++) left.add(id(i, a, j, b));
  }));
  const out: number[][] = [];
  while (left.size > 0) {
    let best: number[] = [];
    let most = -1;
    for (let attempt = 0; attempt < 12; attempt++) {
      const row: number[] = sizes.map(() => -1);
      // Start from a pair nobody has met yet.
      const seedPair = [...left][Math.floor(rand() * Math.min(left.size, 400))]!;
      for (const part of seedPair.split("|")) {
        const [i, v] = part.split(".").map(Number) as [number, number];
        row[i] = v;
      }
      const order = sizes.map((_, i) => i).filter((i) => row[i] === -1).sort(() => rand() - 0.5);
      for (const i of order) {
        let pick = 0;
        let gain = -1;
        const from = Math.floor(rand() * sizes[i]!);
        for (let k = 0; k < sizes[i]!; k++) {
          const v = (from + k) % sizes[i]!;
          const g = row.reduce((n, w, j) => n + (w >= 0 && j !== i && left.has(id(i, v, j, w)) ? 1 : 0), 0);
          if (g > gain) [pick, gain] = [v, g];
        }
        row[i] = pick;
      }
      let n = 0;
      row.forEach((a, i) => row.forEach((b, j) => { if (i < j && left.has(id(i, a, j, b))) n++; }));
      if (n > most) [best, most] = [row, n];
    }
    best.forEach((a, i) => best.forEach((b, j) => { if (i < j) left.delete(id(i, a, j, b)); }));
    out.push(best);
  }
  return out.map((row) => Object.fromEntries(names.map((n, i) => [n, parts[n]![row[i]!]])) as unknown as Mix);
}

// ---------------------------------------------------------------------------
// Dates and money, this file's own
// ---------------------------------------------------------------------------

const paise = (v: string | null | undefined) => Math.round(Number(v ?? 0) * 100);
const money = (p: number) => (p / 100).toFixed(2);
const plus = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);
const lastOf = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
const nextMonth = (ym: string, n = 1) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const max = (...xs: string[]) => xs.reduce((a, b) => (a > b ? a : b));
const min = (...xs: string[]) => xs.reduce((a, b) => (a < b ? a : b));

const CALENDARS = {
  apr: ["2026-04-01", "2027-03-31"],
  jan: ["2026-01-01", "2026-12-31"],
  midmonth: ["2026-04-06", "2027-03-25"],
  jun: ["2026-06-01", "2027-05-31"],
  tenMonths: ["2026-04-01", "2027-01-31"],
} as const;

interface Period { key: string; start: string; end: string; months: string[]; due: string }
interface Fee { head: string; how: string; amount: number; who: string; addedOn?: string }

/** The periods of a fee, from the calendar alone. */
function periodsOf(how: string, cal: Cal, dueDay: number, charged: string[]): Period[] {
  const { start, end, months } = cal;
  const dueIn = (ym: string) => max(min(`${ym}-${String(dueDay).padStart(2, "0")}`, lastOf(ym)), start);
  const block = (size: number, prefix: string) => {
    const out: Period[] = [];
    for (let i = 0; i < months.length; i += size) {
      const mine = months.slice(i, i + size);
      out.push({ key: prefix + mine[0], start: max(`${mine[0]}-01`, start), end: min(lastOf(mine.at(-1)!), end), months: mine, due: dueIn(mine[0]!) });
    }
    return out;
  };
  if (how === "monthly") return block(1, "").filter((p) => charged.includes(p.key));
  if (how === "quarterly") return block(3, "q:");
  if (how === "half_yearly") return block(6, "h:");
  if (how === "term_wise") return cal.terms.map((t) => ({ key: `term:${t.id}`, start: t.start, end: t.end, months: [], due: t.start }));
  return [{ key: "once", start, end, months, due: start }];
}
interface Cal { start: string; end: string; months: string[]; terms: { id: string; start: string; end: string }[] }

// ---------------------------------------------------------------------------
// A school
// ---------------------------------------------------------------------------

const PLAN1 = { tuition: 100_000, lab: 33_335, admission: 250_000 };
const PLAN2 = { tuition: 123_456, lab: 20_001, admission: 300_000, sports: 60_000 };

let clock = "2026-04-01";
const at = (date: string) => {
  clock = date;
  vi.setSystemTime(new Date(`${date}T05:00:00.000Z`));
};
const refused = (e: unknown) =>
  e instanceof Error && !e.message.includes("would not add up") &&
  (e.name === "ServiceRefusal" || /^(This student is already with|A leaving date|An enrollment cannot|This enrollment changed state|A student who)/.test(e.message));

async function makeSchool(mix: Mix, upfront: boolean, admin: string) {
  const tag = `fx-${randomUUID().slice(0, 10)}`;
  const [start, end] = CALENDARS[mix.calendar];
  const months: string[] = [];
  for (let m: string = start.slice(0, 7); m <= end.slice(0, 7); m = nextMonth(m)) months.push(m);
  at(start);
  const org = await organizationService.createOrganization({ name: tag, legalName: tag, slug: tag });
  const school = await organizationService.createSchool(org.id, { name: tag, legalName: tag, code: "FXC", board: "cbse" });
  const scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Parameters<typeof feesBillingService.generateThrough>[0];
  const base = { organizationId: org.id, schoolId: school.id };
  const first = mix.arrive === "start" ? null : mix.arrive === "midDay18" ? `${months[2]}-18` : `${months[2]}-01`;
  const [year] = await db.insert(academicYears).values({
    ...base, name: "This", startDate: start, endDate: end, originalEndDate: end, isCurrent: true, status: "active", onMskoolFrom: first,
  }).returning();
  const yearId = year!.id;
  const middle = `${months[Math.floor(months.length / 2)]}-15`;
  const cal: Cal = { start, end, months, terms: [] };
  for (const [i, [a, b]] of ([[start, middle], [plus(middle, 1), end]] as const).entries()) {
    const [t] = await db.insert(terms).values({ ...base, academicYearId: yearId, name: `T${i + 1}`, sequenceNumber: i + 1, startDate: a, endDate: b, weightage: "50.00" }).returning();
    cal.terms.push({ id: t!.id, start: a, end: b });
  }
  const klass = await academicService.createClass(scope, { name: "Six", numericOrder: 6 });
  const section = async (name: string) =>
    (await db.insert(sections).values({ ...base, academicYearId: yearId, classId: klass.id, name } as typeof sections.$inferInsert).returning())[0]!.id;
  const secs = mix.sections ? [await section("A"), await section("B")] : [];
  const heads: Record<string, string> = {};
  for (const name of ["tuition", "lab", "admission", "sports", "extra", "bus"]) {
    heads[name] = (await db.insert(feeHeads).values({ ...base, name, category: name === "bus" ? "optional" : "regular" }).returning())[0]!.id;
  }
  if (first) at(first);
  const charged = mix.months === "all" ? months : months.filter((_, i) => i !== 1 && i !== 8);
  await feesBillingService.setSessionSettings(scope, yearId, {
    dueDay: mix.dueDay,
    ...(mix.months === "all" ? {} : { chargedMonths: charged }),
    ...(first && mix.arrive !== "midFromStart" && mix.taken !== "none" ? { takenBeforeMskool: [heads.tuition!, heads.admission!] } : {}),
  });
  if (mix.arrive === "midFromStart") {
    const { feesOldService } = await import("@repo/services");
    await feesOldService.setFrom(scope, { academicYearId: yearId, billFromStart: true }, admin);
  }
  const plan = async (name: string, fees: Fee[]) => {
    const row = await feesService.createFeeStructure(scope, { academicYearId: yearId, classId: klass.id, name }, admin);
    const lines: Record<string, string> = {};
    for (const f of fees) {
      const line = await feesService.createFeeStructureLine(scope, row.id, { feeHeadId: heads[f.head]!, frequency: f.how, amount: money(f.amount), whoPays: f.who } as Parameters<typeof feesService.createFeeStructureLine>[2]);
      lines[f.head] = line.id;
    }
    return { id: row.id, fees, lines };
  };
  const plans = [
    await plan("One", [
      { head: "tuition", how: mix.tuition, amount: PLAN1.tuition, who: "everyone" },
      { head: "lab", how: mix.lab, amount: PLAN1.lab, who: mix.labPays },
      { head: "admission", how: "once", amount: PLAN1.admission, who: "new_students" },
    ]),
    await plan("Two", [
      { head: "tuition", how: "monthly", amount: PLAN2.tuition, who: "everyone" },
      { head: "lab", how: mix.lab, amount: PLAN2.lab, who: "everyone" },
      { head: "admission", how: "once", amount: PLAN2.admission, who: "new_students" },
      { head: "sports", how: "once", amount: PLAN2.sports, who: "everyone" },
    ]),
  ];
  if (secs.length) for (const [i, p] of plans.entries()) await feesService.setStructureSections(scope, p.id, [secs[i]!]);
  const rules: Rule[] = [];
  const rule = async (r: Omit<Rule, "id" | "on">) => {
    const row = await feesService.createLateFeeRule(scope, {
      gracePeriodDays: r.grace, calculationType: r.kind, value: money(r.value), maxLateFee: r.cap === null ? null : money(r.cap),
      applyPer: r.per, effectiveFrom: r.from, effectiveTo: r.to, feeStructureId: r.plan,
    } as Parameters<typeof feesService.createLateFeeRule>[1], admin);
    rules.push({ ...r, id: row.id, on: true });
  };
  const flat = { grace: 5, kind: "flat", value: 5_000, cap: null, per: "month", from: start, to: null, plan: null } as const;
  if (mix.late === "flatMonth") await rule(flat);
  if (mix.late === "perDayFee") await rule({ ...flat, grace: 0, kind: "per_day", value: 300, cap: 12_000, per: "fee" });
  if (mix.late === "percentMonth") await rule({ ...flat, grace: 10, kind: "percentage", value: 250 });
  if (mix.late === "plan1Only") {
    await rule(flat);
    await rule({ ...flat, grace: 0, value: 9_900, plan: plans[0]!.id });
  }
  if (mix.late === "changes") {
    await rule({ ...flat, to: lastOf(months[4]!) });
    await rule({ ...flat, grace: 0, value: 7_700, per: "fee", from: `${months[5]}-01` });
  }
  for (const p of plans) await feesBillingService.startBilling(scope, p.id, admin);
  return { ...base, scope, yearId, cal, heads, plans, rules, rule, secs, classId: klass.id, first, admin, upfront, charged: [...charged], mix, tag, kids: [] as Kid[], dropped: undefined as string | undefined, edits: new Map<string, { amount?: number; due?: string }>() };
}
interface Rule { id: string; grace: number; kind: "flat" | "per_day" | "percentage"; value: number; cap: number | null; per: "fee" | "month"; from: string; to: string | null; plan: string | null; on: boolean }
type School = Awaited<ReturnType<typeof makeSchool>>;

/** What happened to a child, as somebody watching would write it down. */
interface Kid {
  name: string; id: string; enrollmentId: string; recordId: string; wobbly: boolean;
  from: string; isNew: boolean; hereBefore: boolean;
  away: { from: string; to: string | null; why: "left" | "paused" }[]; leftNow: boolean; pausedNow: boolean;
  /** Which plan prices a period, by its first day. */
  spans: { plan: number; from: string | null }[];
  /** Ever changed plan: what was paid then keeps that plan's price. */
  moved: boolean;
  offs: { id: string; from: string; to: string | null; pct: number | null; flat: number; head: string | null; keys: string[]; known: Set<string>; edge: Set<string>; live: boolean }[];
  bus: { id: string; from: string; live: boolean } | null; busKeys: string[];
  waived: string[]; cancelled: string[]; oneOffs: number;
  /** What each due was first made at, by "head|period". */
  madeAt: Map<string, number>;
  /** Periods whose amount can't be told by the rules alone. */
  unsure: Set<string>;
  /** Marked new after leaving: nothing new is billed to someone gone. */
  flippedAway: boolean;
  refusals: string[]; paidIn: number; paidBack: number;
}

const rowsOf = (kid: Kid) => db.select().from(feeInstallments).where(eq(feeInstallments.studentId, kid.id)).orderBy(feeInstallments.dueDate, feeInstallments.feeHeadId, feeInstallments.periodKey);
type Row = Awaited<ReturnType<typeof rowsOf>>[number];
const open = (d: Row) => d.paymentStatus === "unpaid" || d.paymentStatus === "partial";
const leftOn = (d: Row) => paise(d.netAmount) - paise(d.paidAmount);

/** What the rules say this child should be charged for, period by period. */
function byHand(s: School, kid: Kid, ignoreAway = false): Map<string, { full: number; asked: number; due: string; head: string; start: string; end: string }> {
  const out = new Map<string, { full: number; asked: number; due: string; head: string; start: string; end: string }>();
  const isAway = (p: { start: string; end: string }) => {
    // Touching absences are one.
    const joined: { from: string; to: string | null }[] = [];
    for (const r of [...kid.away].sort((a, b) => a.from.localeCompare(b.from))) {
      const last = joined.at(-1);
      if (last && (last.to === null || r.from <= last.to)) last.to = last.to === null || r.to === null ? null : max(last.to, r.to);
      else joined.push({ ...r });
    }
    return !ignoreAway && joined.some((r) => r.from < p.start && (r.to === null || p.end < r.to));
  };
  const takenHeads = s.first && s.mix.arrive !== "midFromStart" && s.mix.taken !== "none" && kid.hereBefore ? ["tuition", "admission"] : [];
  const floor = max(kid.from, s.first ?? s.cal.start);
  const onceSeen = new Set<string>();
  for (const [i, span] of kid.spans.entries()) {
    const until = kid.spans[i + 1]?.from ?? null;
    for (const fee of s.plans[span.plan]!.fees) {
      if (fee.who === "new_students" && !kid.isNew) continue;
      for (const p of periodsOf(fee.how, s.cal, s.mix.dueDay, s.charged)) {
        if (takenHeads.includes(fee.head) && p.start < s.first!) continue;
        if (fee.how === "once") {
          if (onceSeen.has(fee.head)) continue;
          onceSeen.add(fee.head);
        } else {
          if ((span.from && p.start < span.from) || (until && p.start >= until)) continue;
          if (p.end < kid.from || isAway(p)) continue;
        }
        const edit = s.edits.get(`${span.plan}|${fee.head}|${p.key}`);
        const full = edit?.amount ?? fee.amount;
        let asked = full;
        if (kid.from > p.start) {
          if (fee.how === "monthly" && !s.mix.fullMonth) asked = Math.floor((asked * (days(kid.from, p.end) + 1)) / (days(p.start, p.end) + 1));
          if (fee.how === "quarterly" || fee.how === "half_yearly") asked = Math.floor((asked * p.months.filter((m) => m >= kid.from.slice(0, 7)).length) / p.months.length);
        }
        out.set(`${fee.head}|${p.key}`, { full, asked, due: max(edit?.due ?? p.due, floor), head: fee.head, start: p.start, end: p.end });
      }
    }
  }
  if (kid.bus) {
    for (const m of s.charged) {
      const p = { start: max(`${m}-01`, s.cal.start), end: min(lastOf(m), s.cal.end) };
      if (isAway(p) || !(kid.busKeys.includes(m) || (kid.bus.live && m >= max(kid.bus.from, kid.from).slice(0, 7)))) continue;
      out.set(`bus|${m}`, { full: 40_000, asked: 40_000, due: p.start, head: "bus", ...p });
    }
  }
  return out;
}

const nameOf = (s: School, d: Row) => `${Object.entries(s.heads).find(([, id]) => id === d.feeHeadId)?.[0] ?? "?"}|${d.periodKey}`;

/** The rows against the hand calculation. `whole`: the session is over, so nothing may be missing. */
async function compare(s: School, kid: Kid, whole: boolean): Promise<string[]> {
  const out: string[] = [];
  const want = byHand(s, kid);
  const rows = await rowsOf(kid);
  const seen = new Set<string>();
  const moved = kid.moved;
  for (const d of rows) {
    if (d.periodKey.startsWith("one:")) continue;
    const key = nameOf(s, d);
    seen.add(key);
    const w = want.get(key);
    const paid = paise(d.paidAmount);
    const say = (m: string) => out.push(`${kid.name} ${key} (${d.paymentStatus}): ${m}`);
    if (d.paymentStatus === "cancelled") {
      if (w && !kid.cancelled.includes(key)) say(`cancelled as ${d.cancelReason}, but it is owed`);
      continue;
    }
    if (d.paymentStatus === "waived") {
      if (!kid.waived.includes(key)) say("waived by nobody");
      continue;
    }
    if (kid.cancelled.includes(key)) { say("was cancelled by staff"); continue; }
    if (!w) {
      // Money already on it stays; the rest of it isn't asked for (a move leaves that to staff).
      if (paid === 0) say(`₹${d.netAmount} asked for, and nothing says so`);
      else if (leftOn(d) > 0 && !moved && !kid.unsure.has(key)) say(`₹${money(leftOn(d))} more asked for a period they don't owe`);
      continue;
    }
    if (kid.unsure.has(key) || (paid > 0 && moved)) continue;
    const gross = kid.madeAt.get(key) ?? w.asked;
    if (paise(d.amount) !== gross) say(`is ₹${d.amount}, should be ₹${money(gross)}`);
    if (paid > 0 || paise(d.discountAmount) > 0) continue;
    // Percentages exactly; flat ones by their total, below.
    if (!kid.offs.some((o) => o.pct === null)) {
      let off = 0;
      const [head] = key.split("|");
      const reaches = (o: (typeof kid.offs)[number]) => head !== "bus" && (!o.head || head === o.head) && w.due >= o.from && (!o.to || w.due <= o.to);
      // Its date moved into the window since: whether it was made by then isn't told by the rules.
      if (kid.offs.some((o) => o.live && o.edge.has(key) && reaches(o))) continue;
      // What was added after a percentage was given is covered too.
      for (const o of kid.offs) if (o.live && (o.keys.includes(key) || (!o.known.has(key) && reaches(o)))) off += Math.floor((gross * o.pct!) / 100);
      off = Math.min(off, gross);
      if (paise(d.concessionAmount) !== off) say(`has ₹${d.concessionAmount} off, should have ₹${money(off)}`);
    }
  }
  for (const [key, w] of want) {
    if (seen.has(key) || kid.unsure.has(key)) continue;
    if (whole ? !(kid.leftNow || kid.pausedNow) || (s.upfront && w.head !== "extra" && !kid.flippedAway) : w.due < clock && !(kid.leftNow || kid.pausedNow)) out.push(`${kid.name} ${key}: never asked for (₹${money(w.asked)}, due ${w.due})`);
  }
  // A flat concession gives what was granted, never more, spread as granted.
  for (const o of kid.offs.filter((x) => x.pct === null && x.live)) {
    const [row] = await db.select().from(feeConcessions).where(eq(feeConcessions.id, o.id));
    const shares = Object.values(row?.coveredShares ?? {}).reduce((a, x) => a + Number(x), 0);
    if (shares > o.flat) out.push(`${kid.name}: a flat ₹${money(o.flat)} was split into ₹${money(shares)}`);
  }
  const plusOnes = rows.filter((d) => d.periodKey.startsWith("one:")).length;
  if (plusOnes !== kid.oneOffs) out.push(`${kid.name} has ${plusOnes} one-off charges, was given ${kid.oneOffs}`);
  // Money: receipts and refunds are what was handed over.
  const receipts = (await db.select().from(feePayments).where(eq(feePayments.studentId, kid.id))).filter((p) => ["cleared", "pending"].includes(p.paymentStatus));
  const took = receipts.reduce((a, p) => a + paise(p.amount) + paise(p.lateFeeAmount), 0);
  if (took !== kid.paidIn) out.push(`${kid.name} handed over ₹${money(kid.paidIn)}, receipts say ₹${money(took)}`);
  return out;
}

/** The late fee by the rules, on dues about to be paid whole or in part. */
function lateByHand(s: School, kid: Kid, rows: Row[], paying: Set<string>, on: string): number {
  const planId = s.plans[kid.spans.at(-1)!.plan]!.id;
  const ruleFor = (due: string) =>
    s.rules.filter((r) => r.on && (r.plan === null || r.plan === planId) && r.from <= due && (r.to === null || due <= r.to))
      .sort((a, b) => b.from.localeCompare(a.from) || (b.plan ? 1 : 0) - (a.plan ? 1 : 0))[0];
  const ask = (r: Rule, due: string, left: number) => {
    const late = days(due, on) - r.grace;
    if (late <= 0 || left <= 0) return 0;
    const fee = r.kind === "flat" ? r.value : r.kind === "per_day" ? r.value * late : Math.floor((left * r.value) / 10_000);
    return r.cap === null ? fee : Math.min(fee, r.cap);
  };
  let total = 0;
  const live = rows.filter((d) => d.paymentStatus !== "waived" && d.paymentStatus !== "cancelled" && !d.lateFeeExempt);
  const months = new Map<string, Row[]>();
  for (const d of live) {
    const r = ruleFor(d.dueDate);
    if (!r) continue;
    if (r.per === "fee") {
      if (paying.has(d.id)) total += Math.max(0, ask(r, d.dueDate, leftOn(d)) - paise(d.lateFeeCharged) - paise(d.lateFeeWaived));
    } else months.set(d.dueDate.slice(0, 7), [...(months.get(d.dueDate.slice(0, 7)) ?? []), d]);
  }
  for (const group of months.values()) {
    const late = group.filter((d) => leftOn(d) > 0 && days(d.dueDate, on) > ruleFor(d.dueDate)!.grace);
    if (!late.some((d) => paying.has(d.id))) continue;
    const oldest = late.map((d) => d.dueDate).sort()[0]!;
    const owed = ask(ruleFor(oldest)!, oldest, late.reduce((a, d) => a + leftOn(d), 0));
    total += Math.max(0, owed - group.reduce((a, d) => a + paise(d.lateFeeCharged) + paise(d.lateFeeWaived), 0));
  }
  return total;
}

// ---------------------------------------------------------------------------
// The events
// ---------------------------------------------------------------------------

async function pay(s: School, kid: Kid, choose: (d: Row) => number, extra: Record<string, unknown> = {}) {
  const rows = await rowsOf(kid);
  const chosen = rows.filter(open).map((d) => ({ installmentId: d.id, amount: choose(d) })).filter((a) => a.amount > 0);
  if (chosen.length === 0) return null;
  const by = lateByHand(s, kid, rows, new Set(chosen.map((a) => a.installmentId)), String(extra.paymentDate ?? clock));
  const p = await feesCollectionService.recordPayment(s.scope, {
    studentId: kid.id, academicYearId: s.yearId, paymentDate: min(clock, s.cal.end), paymentMode: "cash",
    allocations: chosen.map((a) => ({ ...a, amount: money(a.amount) })), ...extra,
  } as Parameters<typeof feesCollectionService.recordPayment>[1], s.admin);
  if (paise(p.lateFeeAmount) !== by) throw new Error(`WRONG late fee ₹${p.lateFeeAmount} on ${String(extra.paymentDate ?? clock)}, by hand ₹${money(by)}`);
  kid.paidIn += paise(p.amount) + paise(p.lateFeeAmount);
  return p;
}
const dueNow = (d: Row) => (d.dueDate <= clock ? leftOn(d) : 0);

async function giveOff(s: School, kid: Kid, pct: number | null, flat: number, head: string | null, from: string, to: string | null) {
  const rows = await rowsOf(kid);
  const settled = new Set(rows.filter((d) => ["paid", "waived"].includes(d.paymentStatus) || paise(d.paidAmount) > 0).map((d) => nameOf(s, d)));
  const plan = byHand(s, kid, pct !== null);
  const stored = new Map(rows.map((d) => [nameOf(s, d), d.dueDate]));
  const keys = [...plan].filter(([k, p]) => p.head !== "bus" && (!head || p.head === head) && !settled.has(k) && p.due >= from && (!to || p.due <= to)).map(([k]) => k);
  // A date moved by coming back, right at the window's edge: not told by the rules.
  for (const [k, p] of plan) if (stored.has(k) && stored.get(k) !== p.due) kid.unsure.add(k);
  const c = await feesService.createConcession(s.scope, kid.recordId, {
    concessionType: "other", calculationType: pct === null ? "flat" : "percentage", value: pct === null ? money(flat) : pct.toFixed(2),
    validFrom: from, validTo: to, ...(head ? { feeHeadId: s.heads[head] } : {}),
  } as Parameters<typeof feesService.createConcession>[2], s.admin);
  // Months away when a flat one was given are left out: only what may come back is unsure.
  if (pct === null && (kid.leftNow || kid.pausedNow)) for (const a of ["tuition", "lab", "admission", "sports", "extra"]) for (const h of ["monthly", "quarterly", "half_yearly", "term_wise"]) for (const p of periodsOf(h, s.cal, s.mix.dueDay, s.cal.months)) if (!plan.has(`${a}|${p.key}`)) kid.unsure.add(`${a}|${p.key}`);
  const known = new Set([...plan.keys(), ...rows.map((d) => nameOf(s, d))]);
  const edge = new Set([...known].filter((k) => !keys.includes(k) && !settled.has(k)));
  kid.offs.push({ id: c.id, from, to, pct, flat, head, keys, known, edge, live: true });
}

async function bus(s: School, kid: Kid, from: string) {
  if (kid.bus?.live) return;
  const row = await feesService.createSubscription(s.scope, {
    studentId: kid.id, academicYearId: s.yearId, feeHeadId: s.heads.bus, monthlyAmount: "400.00", annualAmount: "4800.00", subscribedFrom: from,
  } as Parameters<typeof feesService.createSubscription>[1], s.admin);
  kid.bus = { id: row.id, from, live: true };
}

/** Something done and undone at once: it must leave no trace. */
async function wobble(s: School, kid: Kid, n: number) {
  const why = { reason: "undo" };
  const rows = await rowsOf(kid);
  const target = rows.find((d) => d.paymentStatus === "unpaid" && !d.periodKey.startsWith("one:"));
  switch (n % 7) {
    case 0: {
      const p = await pay(s, kid, dueNow, { paymentMode: "cheque", transactionReference: "9", bankName: "SBI", chequeDate: clock });
      if (p) { await feesCollectionService.bouncePayment(s.scope, { paymentId: p.id, ...why }, s.admin); kid.paidIn -= paise(p.amount) + paise(p.lateFeeAmount); }
      return;
    }
    case 1:
      if (kid.leftNow || kid.pausedNow) return;
      await feesBillingService.setAssignmentStatus(s.scope, kid.recordId, "suspended");
      await feesBillingService.setAssignmentStatus(s.scope, kid.recordId, "active");
      kid.away.push({ from: clock, to: clock, why: "paused" });
      return;
    case 2: {
      const c = await feesService.createConcession(s.scope, kid.recordId, { concessionType: "other", calculationType: "percentage", value: "50.00", validFrom: s.cal.start } as Parameters<typeof feesService.createConcession>[2], s.admin);
      await feesService.voidConcession(s.scope, c.id, "undo", s.admin);
      return;
    }
    case 3:
      if (!target) return;
      await feesCollectionService.waiveInstallment(s.scope, target.id, s.admin);
      await feesCollectionService.undoWaiver(s.scope, target.id, "undo", s.admin);
      return;
    case 4:
      if (!target) return;
      await feesBillingService.cancelDue(s.scope, target.id);
      await feesBillingService.restoreDue(s.scope, target.id, "undo", s.admin);
      return;
    case 5: {
      const b = await feesBillingService.createOpeningBalance(s.scope, { studentId: kid.id, academicYearId: s.yearId, amount: "10.00" }, s.admin);
      await feesBillingService.cancelOpeningBalance(s.scope, { id: b.id, reason: "undo" }, s.admin);
      return;
    }
    default:
      await feesBillingService.setNewStudent(s.scope, kid.recordId, !kid.isNew);
      await feesBillingService.setNewStudent(s.scope, kid.recordId, kid.isNew);
  }
}

async function move(s: School, kid: Kid, whole: boolean) {
  const now = kid.spans.at(-1)!.plan;
  const to = 1 - now;
  const input = { studentId: kid.id, academicYearId: s.yearId, feeStructureId: s.plans[to]!.id };
  const look = await feesCorrectionService.previewMove(s.scope, { ...input, startsOn: null, skipHeads: [], later: true } as Parameters<typeof feesCorrectionService.previewMove>[1]);
  const start = whole ? look.starts.find((x) => x.startsOn === null) : look.starts.find((x) => x.startsOn !== null && x.startsOn >= clock);
  if (!start) { kid.refusals.push("no start"); return; }
  const shown = await feesCorrectionService.previewMove(s.scope, { ...input, startsOn: start.startsOn, skipHeads: [] } as Parameters<typeof feesCorrectionService.previewMove>[1]);
  const placed = s.secs.length > 0 && !kid.leftNow;
  if (placed) {
    await enrollmentService.moveEnrollment(s.scope, kid.enrollmentId, {
      classId: s.classId, sectionId: s.secs[to]!, feePlan: { feeStructureId: s.plans[to]!.id, startsOn: start.startsOn, skipHeads: [], expected: shown.dueAfter },
    }, s.admin);
  } else {
    await feesCorrectionService.movePlan(s.scope, { ...input, startsOn: start.startsOn, skipHeads: [], expected: shown.dueAfter } as Parameters<typeof feesCorrectionService.movePlan>[1], s.admin);
  }
  const before = new Set(byHand(s, kid).keys());
  kid.moved = true;
  const kept = start.startsOn === null ? [] : kid.spans.filter((x) => x.from === null || x.from < start.startsOn!);
  kid.spans = [...kept, { plan: to, from: start.startsOn }];
  if (kept.at(-1)?.plan === to) kid.spans = kept;
  // A percentage follows them to the new plan's periods in its dates; dues already made are repriced.
  const after = byHand(s, kid);
  for (const o of kid.offs) if (o.live && o.pct !== null) o.keys.push(...[...after].filter(([k, p]) => !before.has(k) && (!o.head || p.head === o.head) && p.due >= o.from && (!o.to || p.due <= o.to) && !o.keys.includes(k)).map(([k]) => k));
  for (const k of [...kid.madeAt.keys()]) if (start.startsOn === null || ((after.get(k)?.start ?? "") >= start.startsOn && !k.endsWith("|once"))) kid.madeAt.delete(k);
}

async function event(s: School, kid: Kid, e: Event) {
  const rows = await rowsOf(kid);
  const oldest = rows.find((d) => d.paymentStatus === "unpaid" && d.dueDate <= clock && !d.periodKey.startsWith("one:"));
  switch (e) {
    case "payAll": await pay(s, kid, dueNow); return;
    case "payHalf": await pay(s, kid, (d) => Math.floor(dueNow(d) / 2)); return;
    case "payBack": await pay(s, kid, dueNow, { paymentDate: max(plus(clock, -12), kid.from, s.first ?? s.cal.start) }); return;
    case "payDiscount": {
      const d = rows.find((x) => open(x) && x.dueDate <= clock && leftOn(x) > 1_000);
      if (d) await pay(s, kid, (x) => dueNow(x) - (x.id === d.id ? 1_000 : 0), { discounts: [{ installmentId: d.id, amount: "10.00" }], discountReason: "round" });
      return;
    }
    case "payAhead":
      await feesBillingService.generateInstallments(s.scope, kid.recordId, db, { through: "all" });
      await noteMade(s, kid);
      await pay(s, kid, leftOn);
      return;
    case "bounce": {
      const p = await pay(s, kid, dueNow, { paymentMode: "cheque", transactionReference: "1", bankName: "SBI", chequeDate: clock });
      if (!p) return;
      await feesCollectionService.clearPayment(s.scope, { paymentId: p.id, reason: "ok" }, s.admin);
      await feesCollectionService.bouncePayment(s.scope, { paymentId: p.id, reason: "no" }, s.admin);
      kid.paidIn -= paise(p.amount) + paise(p.lateFeeAmount);
      return;
    }
    case "refundAll":
    case "refundPart": {
      const p = await pay(s, kid, dueNow);
      if (!p) return;
      const whole = paise(p.amount) + paise(p.lateFeeAmount);
      await feesCollectionService.recordRefund(s.scope, { originalPaymentId: p.id, refundAmount: money(e === "refundAll" ? whole : Math.floor(whole / 3)), refundDate: clock, refundMode: "cash", reason: "back" }, s.admin);
      return;
    }
    case "leave":
    case "leaveBack":
      await enrollmentService.leaveEnrollment(s.scope, s.admin, kid.enrollmentId, { to: "withdrawn", leftOn: clock });
      kid.leftNow = true;
      kid.away.push({ from: clock, to: null, why: "left" });
      return;
    case "pause":
      await feesBillingService.setAssignmentStatus(s.scope, kid.recordId, "suspended");
      kid.pausedNow = true;
      kid.away.push({ from: clock, to: null, why: "paused" });
      return;
    case "moveNext": await move(s, kid, false); return;
    case "moveWhole": await move(s, kid, true); return;
    case "waive":
      if (!oldest) return;
      await feesCollectionService.waiveInstallment(s.scope, oldest.id, s.admin);
      kid.waived.push(nameOf(s, oldest));
      return;
    case "cancelDue":
      if (!oldest) return;
      await feesBillingService.cancelDue(s.scope, oldest.id);
      kid.cancelled.push(nameOf(s, oldest));
      return;
    case "oneOff":
      await feesCollectionService.addOneOffCharge(s.scope, { studentId: kid.id, academicYearId: s.yearId, description: "Dress", amount: "75.50" } as Parameters<typeof feesCollectionService.addOneOffCharge>[1], s.admin);
      kid.oneOffs += 1;
      return;
    case "newFlip":
      await feesBillingService.setNewStudent(s.scope, kid.recordId, !kid.isNew);
      kid.isNew = !kid.isNew;
      if (kid.leftNow || kid.pausedNow) kid.flippedAway = true;
      return;
    case "percentOff": await giveOff(s, kid, 25, 0, null, s.cal.start, null); return;
    case "flatOff": await giveOff(s, kid, null, 77_777, null, s.cal.start, null); return;
    case "voidOff": {
      const o = kid.offs.find((x) => x.live);
      if (!o) return;
      await feesService.voidConcession(s.scope, o.id, "stop", s.admin);
      o.live = false;
      return;
    }
    case "busOn": await bus(s, kid, clock); return;
    case "busOff":
      if (!kid.bus?.live) return;
      await feesService.cancelSubscription(s.scope, kid.bus.id);
      kid.busKeys = s.charged.filter((m) => byHand(s, kid).has(`bus|${m}`) && (rows.find((d) => nameOf(s, d) === `bus|${m}`)?.dueDate ?? periodsOf("monthly", s.cal, s.mix.dueDay, [m])[0]!.due) <= clock);
      kid.bus.live = false;
      return;
    default: return;
  }
}

/** Does something now and gives back how to undo it later. */
async function early(s: School, kid: Kid, what: Late): Promise<(() => Promise<void>) | null> {
  const rows = await rowsOf(kid);
  const oldest = rows.find((d) => d.paymentStatus === "unpaid" && d.dueDate <= clock && !d.periodKey.startsWith("one:"));
  const cheque = { paymentMode: "cheque", transactionReference: "7", bankName: "SBI", chequeDate: clock };
  const gone = (p: { amount: string; lateFeeAmount: string }) => { kid.paidIn -= paise(p.amount) + paise(p.lateFeeAmount); };
  switch (what) {
    case "payReverse": {
      const p = await pay(s, kid, dueNow);
      return p && (async () => { await feesCollectionService.reversePayment(s.scope, { paymentId: p.id, reason: "undo" }, s.admin); gone(p); });
    }
    case "chequeBounce": {
      const p = await pay(s, kid, dueNow, cheque);
      return p && (async () => { await feesCollectionService.bouncePayment(s.scope, { paymentId: p.id, reason: "undo" }, s.admin); gone(p); });
    }
    case "chequeCancel": {
      const p = await pay(s, kid, (d) => Math.ceil(dueNow(d) / 2), cheque);
      return p && (async () => { await feesCollectionService.cancelPayment(s.scope, { paymentId: p.id, reason: "undo" }, s.admin); gone(p); });
    }
    case "aheadReverse":
    case "aheadRefund":
    case "aheadRefundHalf": {
      await feesBillingService.generateInstallments(s.scope, kid.recordId, db, { through: "all" });
      await noteMade(s, kid);
      const p = await pay(s, kid, leftOn);
      if (!p) return null;
      const whole = paise(p.amount) + paise(p.lateFeeAmount);
      return async () => {
        if (what === "aheadReverse") {
          await feesCollectionService.reversePayment(s.scope, { paymentId: p.id, reason: "undo" }, s.admin);
          gone(p);
        } else await feesCollectionService.recordRefund(s.scope, { originalPaymentId: p.id, refundAmount: money(what === "aheadRefund" ? whole : Math.floor(whole / 2)), refundDate: clock, refundMode: "cash", reason: "undo" }, s.admin);
      };
    }
    case "waive": {
      if (!oldest) return null;
      await event(s, kid, "waive");
      const key = nameOf(s, oldest);
      return async () => { await feesCollectionService.undoWaiver(s.scope, oldest.id, "undo", s.admin); kid.waived.splice(kid.waived.indexOf(key), 1); };
    }
    case "cancelDue": {
      if (!oldest) return null;
      await event(s, kid, "cancelDue");
      const key = nameOf(s, oldest);
      return async () => { await feesBillingService.restoreDue(s.scope, oldest.id, "undo", s.admin); kid.cancelled.splice(kid.cancelled.indexOf(key), 1); };
    }
    case "percent":
    case "flat": {
      await (what === "percent" ? giveOff(s, kid, 40, 0, null, s.cal.start, null) : giveOff(s, kid, null, 55_555, null, s.cal.start, null));
      const o = kid.offs.at(-1)!;
      return async () => { if (o.live) { await feesService.voidConcession(s.scope, o.id, "undo", s.admin); o.live = false; } };
    }
    case "newFlip":
      await event(s, kid, "newFlip");
      return () => event(s, kid, "newFlip");
    case "move":
      await move(s, kid, true);
      return () => move(s, kid, true);
  }
}
/** What an event after it makes different for good, by the rules: the twins can't be compared. */
function comparable(undone: Late, events: Event[]): boolean {
  const any = (...xs: Event[]) => events.some((e) => xs.includes(e));
  if (undone === "percent") return !any("flatOff", "voidOff", "waive", "cancelDue");
  if (undone === "flat") return !any("flatOff", "voidOff", "dropMonth", "moveNext", "moveWhole", "waive", "cancelDue");
  if (undone === "newFlip") return !any("flatOff", "percentOff", "voidOff", "priceUp", "priceUpCorrect", "newFlip", "waive", "cancelDue", "leave");
  if (undone === "move") return !any("moveNext", "moveWhole", "flatOff", "percentOff", "voidOff", "priceUp", "priceUpCorrect", "periodPrice", "waive", "cancelDue", "payHalf", "payAll", "payDiscount", "payAhead", "payBack", "refundPart", "bounce", "refundAll");
  if (any("percentOff", "flatOff", "voidOff", "moveNext", "moveWhole", "priceUpCorrect", "waive", "cancelDue", "payDiscount", "newFlip")) return false;
  return !undone.startsWith("ahead") || !any("priceUp", "dueDay", "dropMonth", "periodPrice", "periodDue");
}

/** What the office changes for everyone. */
async function schoolEvent(s: School, e: Event) {
  const line = s.plans[0]!.lines.tuition!;
  const fee = s.plans[0]!.fees[0]!;
  if (e === "priceUp" || e === "priceUpCorrect") {
    await feesService.updateFeeStructureLine(s.scope, line, { amount: money(fee.amount + 11_111) });
    fee.amount += 11_111;
  }
  if (e === "priceUpCorrect") {
    const old = await feesCorrectionService.oldPrices(s.scope, s.plans[0]!.id);
    const all = old.fees.flatMap((f) => f.periods.map((p) => ({ ...p, feeHeadId: f.feeHeadId })));
    if (all.length) {
      await feesCorrectionService.correctPrices(s.scope, s.plans[0]!.id, {
        periods: all.map((p) => ({ feeHeadId: p.feeHeadId, periodKey: p.periodKey })),
        expected: { dues: all.reduce((a, p) => a + p.dues, 0), after: money(all.reduce((a, p) => a + paise(p.after), 0)) },
      }, s.admin);
    }
    for (const kid of s.kids) {
      const rows = await rowsOf(kid);
      for (const d of rows) {
        const key = nameOf(s, d);
        if (d.paymentStatus === "unpaid") kid.madeAt.delete(key);
        else kid.unsure.add(key);
      }
    }
  }
  if (e === "periodPrice" || e === "periodDue") {
    const lines = await feesService.listFeeStructureLines(s.scope, s.plans[0]!.id);
    const row = lines.find((l) => l.id === line)?.periods.find((p) => p.startDate > clock);
    if (!row) return;
    const change = e === "periodPrice" ? { amount: 77_700 } : { due: plus(row.dueDate, 9) };
    await feesService.updateLinePeriod(s.scope, row.id, e === "periodPrice" ? { amount: "777.00" } : { dueDate: change.due });
    const key = `0|tuition|${row.periodKey}`;
    s.edits.set(key, { ...s.edits.get(key), ...change });
  }
  if (e === "dueDay") await feesService.saveSettingsOntoLines(s.scope, s.yearId, { dueDay: s.mix.dueDay === 10 ? 20 : 10 });
  if (e === "dropMonth") {
    const month = s.cal.months.at(-2)!;
    if (!s.charged.includes(month)) return;
    const made = (await db.select().from(feeInstallments).where(and(eq(feeInstallments.schoolId, s.schoolId), eq(feeInstallments.periodKey, month)))).length > 0;
    await feesService.saveSettingsOntoLines(s.scope, s.yearId, { chargedMonths: s.charged.filter((m) => m !== month) });
    // Dues already made stay, line by line.
    if (made) for (const kid of s.kids) for (const h of ["tuition", "lab", "bus", "extra"]) kid.unsure.add(`${h}|${month}`);
    if (!made) s.charged.splice(s.charged.indexOf(month), 1);
    s.dropped = made ? month : undefined;
  }
  if (e === "addFee" && !s.plans[0]!.lines.extra) {
    const row = await feesService.createFeeStructureLine(s.scope, s.plans[0]!.id, { feeHeadId: s.heads.extra!, frequency: "monthly", amount: "55.55", whoPays: "everyone" } as Parameters<typeof feesService.createFeeStructureLine>[2]);
    s.plans[0]!.lines.extra = row.id;
    s.plans[0]!.fees.push({ head: "extra", how: "monthly", amount: 5_555, who: "everyone" });
  }
  if (e === "lateRule") {
    for (const r of s.rules) if (r.on) { await feesService.deactivateLateFeeRule(s.scope, r.id); r.on = false; }
    await s.rule({ grace: 3, kind: "flat", value: 4_400, cap: null, per: "month", from: `${clock.slice(0, 7)}-01`, to: null, plan: null });
  }
}

/** Remember what a due was made at: a later price change doesn't touch it (R5). */
async function noteMade(s: School, kid: Kid) {
  for (const d of await rowsOf(kid)) {
    const key = nameOf(s, d);
    if (d.periodKey.startsWith("one:") || kid.madeAt.has(key)) continue;
    const w = byHand(s, kid).get(key);
    if (w) kid.madeAt.set(key, w.asked);
  }
}

async function back(s: School, kid: Kid) {
  if (kid.leftNow) {
    await studentService.rejoinStudent(s.scope, kid.id);
    kid.leftNow = false;
    const span = [...kid.away].reverse().find((a) => a.to === null && a.why === "left")!;
    span.to = clock;
  }
}

// ---------------------------------------------------------------------------
// One mix, lived
// ---------------------------------------------------------------------------

async function live(mix: Mix, n: number, admin: string, upfront: boolean): Promise<{ s: School; story: string[]; wrong: string[] }> {
  const story: string[] = [];
  const wrong: string[] = [];
  const s = await makeSchool(mix, upfront, admin);
  const note = (what: string, xs: string[]) => { for (const x of xs) wrong.push(`${what}: ${x}`); };
  const check = async (what: string, whole = false) => {
    note(what, (await feesIntegrityService.check({ schoolId: s.schoolId })).map((b) => `${b.rule} ${b.message}`));
    note(what, (await feesSecondLookService.check(s.schoolId, { settleMs: 0 })).filter((b) => b.rule !== "R4" || whole).map((b) => `second look ${b.rule} ${b.message}`));
    for (const kid of s.kids) note(what, await compare(s, kid, whole));
  };
  const sweep = async () => {
    const out = await feesBillingService.generateThrough(s.scope, { academicYearId: s.yearId });
    if (out.failed.length) note("monthly run", out.failed.map((f) => f.reason));
    if (upfront) for (const kid of s.kids) await feesBillingService.generateInstallments(s.scope, kid.recordId, db, { through: "all" });
    for (const kid of s.kids) await noteMade(s, kid);
  };
  const m = s.cal.months;
  const joinDay = mix.joined === "withSchool" ? null : mix.joined === "month3day15" ? `${m[3]}-15` : `${m[3]}-01`;
  const admit = async (name: string, wobbly: boolean) => {
    const came = joinDay ?? s.cal.start;
    const st = await studentService.createStudent(s.scope, { admissionNumber: `${s.tag}-${name}`, firstName: name, lastName: "X", dateOfBirth: "2014-01-01", gender: "other" } as Parameters<typeof studentService.createStudent>[1]);
    const e = await enrollmentService.createEnrollment(s.scope, {
      studentId: st.id, academicYearId: s.yearId, classId: s.classId, enrollmentDate: came, isNewAdmission: mix.isNew, ...(s.secs[0] ? { sectionId: s.secs[0] } : {}),
    } as Parameters<typeof enrollmentService.createEnrollment>[1]);
    const from = max(came, s.first && mix.arrive !== "midFromStart" ? s.first : s.cal.start);
    await feesBillingService.billEnrollment(s.scope, {
      enrollmentId: e.id, feeStructureId: s.plans[0]!.id, joiningMonthFullCharge: mix.fullMonth, ...(s.first ? {} : { feeEffectiveFrom: from }),
    } as Parameters<typeof feesBillingService.billEnrollment>[1], admin);
    const [rec] = await db.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.studentId, st.id));
    if (!rec) throw new Error("no record");
    if (rec.feeEffectiveFrom !== from) wrong.push(`${name}: fees start ${rec.feeEffectiveFrom}, should start ${from}`);
    const kid: Kid = {
      name, id: st.id, enrollmentId: e.id, recordId: rec.id, wobbly, from: rec.feeEffectiveFrom, isNew: mix.isNew, hereBefore: Boolean(s.first && came < s.first),
      away: [], leftNow: false, pausedNow: false, spans: [{ plan: 0, from: null }], moved: false, offs: [], bus: null, busKeys: [], waived: [], cancelled: [], oneOffs: 0,
      madeAt: new Map(), unsure: new Set(), flippedAway: false, refusals: [], paidIn: 0, paidBack: 0,
    };
    s.kids.push(kid);
    const start = kid.from;
    const tryOff = (give: () => Promise<void>) => give().catch((x: unknown) => { if (!refused(x)) throw x; story.push(`${name} concession refused: ${(x as Error).message}`); });
    if (mix.concession === "percentAll" || mix.concession === "two") await tryOff(() => giveOff(s, kid, 10, 0, null, s.cal.start, null));
    if (mix.concession === "percentTuitionWindow") await tryOff(() => giveOff(s, kid, 33, 0, "tuition", s.cal.start, lastOf(m[5]!)));
    if (mix.concession === "flatTuition") await tryOff(() => giveOff(s, kid, null, 100_001, "tuition", s.cal.start, null));
    if (mix.concession === "two") await tryOff(() => giveOff(s, kid, 95, 0, "lab", s.cal.start, null));
    if (mix.bus !== "none") await bus(s, kid, mix.bus === "start" ? s.cal.start : max(start, `${m[3]}-20`));
  };
  let undo: (() => Promise<void>) | null = null;
  let undid = false;
  const plan: Record<number, Event> = { 4: mix.e1, 5: mix.e2, 7: mix.e3 };
  const until: Record<number, Event[]> = {};
  try {
    for (const [i, month] of m.entries()) {
      const firstDay = max(`${month}-01`, s.cal.start);
      if (lastOf(month) < (s.first ?? s.cal.start)) continue;
      at(max(firstDay, s.first ?? s.cal.start));
      if (!s.kids.length && !joinDay) { await admit("Ann", false); await admit("Wob", true); }
      await sweep();
      if (joinDay && i === 3) {
        at(joinDay);
        await admit("Ann", false);
        await admit("Wob", true);
        await sweep();
      }
      const wob = s.kids[1];
      if (mix.undone && i === 3 && wob) {
        at(`${month}-28`);
        await sweep();
        story.push(`${clock} Wob: ${mix.undone}`);
        undo = await early(s, wob, mix.undone).catch((x: unknown) => { if (!refused(x)) throw x; story.push(`  refused: ${(x as Error).message}`); return null; });
        await noteMade(s, wob);
        await check(`Wob ${mix.undone} ${clock}`);
      }
      if (mix.undone && i === 8) {
        at(`${month}-${String(mix.day).padStart(2, "0")}`);
        if (undo && wob) {
          story.push(`${clock} Wob: ${mix.undone} undone`);
          undid = await undo().then(() => true, (x: unknown) => { if (!refused(x)) throw x; story.push(`  refused: ${(x as Error).message}`); return false; });
          await noteMade(s, wob);
          await check(`Wob undid ${mix.undone} ${clock}`);
          if (undid && comparable(mix.undone, [mix.e1, mix.e2, mix.e3])) note(`Wob undid ${mix.undone}`, await owedAlike(s));
        }
        for (const kid of s.kids) await pay(s, kid, (d) => Math.ceil(dueNow(d) / 2)).catch((x: unknown) => { if (!refused(x)) throw x; });
        await check(`half paid ${clock}`);
      }
      const e = plan[i];
      if (e || until[i]) at(`${month}-${String(mix.day).padStart(2, "0")}`);
      for (const b of until[i] ?? []) {
        story.push(`${clock} ${b} ends`);
        for (const kid of s.kids) {
          if (b === "leaveBack" && !kid.refusals.includes(`${b}@${i - 2}`)) await back(s, kid);
          if (b === "pause" && kid.pausedNow && !kid.refusals.includes(`${b}@${i - 2}`)) {
            await feesBillingService.setAssignmentStatus(s.scope, kid.recordId, "active");
            kid.pausedNow = false;
            for (const a of kid.away) if (a.to === null && a.why === "paused") a.to = clock;
          }
        }
        for (const kid of s.kids) await noteMade(s, kid);
        await check(`${b} ended ${clock}`);
      }
      if (e) {
        for (const kid of s.kids.filter((k) => k.wobbly && !mix.undone)) {
          await wobble(s, kid, n + i).catch((x: unknown) => { if (!refused(x)) throw x; });
          await noteMade(s, kid);
        }
        story.push(`${clock} ${e}`);
        await schoolEvent(s, e).catch((x: unknown) => { if (!refused(x)) throw x; story.push(`  refused: ${(x as Error).message}`); });
        if (["addFee", "dropMonth"].includes(e)) await sweep();
        for (const kid of s.kids) {
          try {
            await event(s, kid, e);
          } catch (x) {
            if (!refused(x)) throw x;
            kid.refusals.push(`${e}@${i}`);
            story.push(`  ${kid.name} refused: ${(x as Error).message}`);
          }
          await noteMade(s, kid);
        }
        if (e === "leaveBack" || e === "pause") until[i + 2] = [...(until[i + 2] ?? []), e];
        await check(`${e} ${clock}`);
      }
      at(min(lastOf(month), s.cal.end));
      await sweep();
      if (i % 4 === 3) await check(`end of ${month}`);
    }
    await check("session over", true);
    if (process.env.COMBO_SHOW) for (const kid of s.kids) console.log(story.join("\n"), kid.name, JSON.stringify(kid.spans), (await rowsOf(kid)).map((d) => `${nameOf(s, d)} ${d.netAmount} ${d.paymentStatus} ${d.cancelReason ?? ""} ${d.dueDate}`).join("\n"));
    // Every rupee still owed moves on, once.
    at(plus(s.cal.end, 3));
    const [next] = await db.insert(academicYears).values({ organizationId: s.organizationId, schoolId: s.schoolId, name: "Next", startDate: plus(s.cal.end, 1), endDate: plus(s.cal.end, 365), originalEndDate: plus(s.cal.end, 365), isCurrent: false, status: "upcoming" }).returning();
    await academicService.setCurrentAcademicYear(s.scope, next!.id);
    const owed = await Promise.all(s.kids.map(async (k) => (await rowsOf(k)).filter(open).reduce((a, d) => a + leftOn(d), 0)));
    const carried = async () => Promise.all(s.kids.map(async (k) => (await db.select().from(openingBalances).where(and(eq(openingBalances.studentId, k.id), eq(openingBalances.academicYearId, next!.id)))).filter((b) => b.status !== "cancelled").reduce((a, b) => a + paise(b.amount) - paise(b.paidAmount), 0)));
    const same = (what: string, got: number[]) => { if (JSON.stringify(got) !== JSON.stringify(owed)) wrong.push(`${what}: next session owes ${got.map(money).join(", ")}, should owe ${owed.map(money).join(", ")}`); };
    await feesSessionService.closeSession(s.scope, s.yearId, admin);
    same("closed", await carried());
    await feesSessionService.reopenSession(s.scope, s.yearId, "again", admin);
    same("reopened", (await carried()).map((x, i) => (x === 0 ? owed[i]! : -1)));
    await feesSessionService.closeSession(s.scope, s.yearId, admin);
    same("closed again", await carried());
    note("after closing", (await feesIntegrityService.check({ schoolId: s.schoolId })).map((b) => `${b.rule} ${b.message}`));
  } catch (x) {
    const cause = (x as { cause?: Error }).cause?.message;
    wrong.push(`STOPPED at ${clock}: ${(x as Error).message.slice(0, 300)}${cause ? ` / ${cause}` : ""}${(x as Error).message.startsWith("WRONG") ? "" : ` ${(x as Error).stack?.split("\n").slice(1, 4).join(" ").slice(0, 400)}`}`);
  }
  return { s, story, wrong };
}

/** What each of the two is asked for, due by due, whatever has been paid. */
async function owedAlike(s: School): Promise<string[]> {
  const [a, b] = s.kids as [Kid, Kid];
  if (JSON.stringify(a.refusals) !== JSON.stringify(b.refusals)) return [];
  const read = async (kid: Kid) => new Map((await rowsOf(kid)).filter((d) => d.paymentStatus !== "cancelled" && !d.periodKey.startsWith("one:") && (d.dueDate <= clock || paise(d.paidAmount) > 0)).map((d) => [nameOf(s, d), d]));
  const [x, y] = [await read(a), await read(b)];
  return [...new Set([...x.keys(), ...y.keys()])].flatMap((k) => {
    const [p, q] = [x.get(k), y.get(k)];
    // Months ahead still paid for, or not made yet for one of them.
    // Withdrawing a concession leaves what was paid with it alone.
    if (s.mix.undone && ["percent", "flat"].includes(s.mix.undone) && [p, q].some((d) => d && (paise(d.paidAmount) > 0 || d.paymentStatus === "waived"))) return [];
    if ((!p && q && paise(q.paidAmount) > 0) || (!q && p && paise(p.paidAmount) > 0)) return [];
    const [n, m] = [p, q].map((d) => (d ? money(paise(d.netAmount) + paise(d.discountAmount)) : "nothing"));
    return n === m ? [] : [`${k}: without it ${n}, after undoing it ${m} (${q?.paymentStatus ?? "none"})`];
  });
}

/** The same child in different schools or with a wobble: the same dues. */
async function twins(a: { s: School; kid: Kid }, b: { s: School; kid: Kid }): Promise<string[]> {
  if (JSON.stringify(a.kid.refusals) !== JSON.stringify(b.kid.refusals)) return [];
  const read = async (x: { s: School; kid: Kid }) =>
    new Map((await rowsOf(x.kid)).filter((d) => d.paymentStatus !== "cancelled" && !d.periodKey.startsWith("one:")).map((d) => {
      const key = nameOf(x.s, d).replace(/term:(.*)/, (_, id) => `term${x.s.cal.terms.findIndex((t) => t.id === id)}`);
      return [key, `net ${d.netAmount} paid ${d.paidAmount} due ${d.dueDate} ${d.paymentStatus}`];
    }));
  const [x, y] = [await read(a), await read(b)];
  // Two fees due the same day: which of them a refund comes off first is a toss-up.
  if (a.kid.paidIn > 0 && [a.s.mix.e1, a.s.mix.e2, a.s.mix.e3].includes("refundPart")) {
    const paidOn = async (k: Kid) => {
      const out: Record<string, number> = {};
      for (const d of await rowsOf(k)) if (paise(d.paidAmount) > 0) out[d.dueDate] = (out[d.dueDate] ?? 0) + paise(d.paidAmount);
      return JSON.stringify(out);
    };
    const [p, q] = [await paidOn(a.kid), await paidOn(b.kid)];
    return p === q || a.s.mix.undone ? [] : [`paid by date: ${p} / ${q}`];
  }
  return [...new Set([...x.keys(), ...y.keys()])].filter((k) => x.get(k) !== y.get(k)).map((k) => `${k}: ${x.get(k) ?? "nothing"} / ${y.get(k) ?? "nothing"}`);
}

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

describe("every moving part with every other", () => {
  it("owes what the rules say, billed monthly or upfront, with or without detours", async () => {
    const rounds = [allPairs(7, PARTS), allPairs(11, PARTS2)] as const;
    const second = process.env.COMBO_ROUND === "2";
    const mixes = rounds[second ? 1 : 0];
    // Left alone: the mixes that found a mistake, so none comes back.
    const alone = !process.env.COMBO_ONLY && !process.env.COMBO_COUNT && !process.env.COMBO_ALL;
    const foundThen = [80, 100, 121, 125, 326, 400, 424, 452, 720, 730, 773].map((n) => ({ mix: rounds[0][n]!, n }));
    const foundLate = [40, 504, 661, 738].map((n) => ({ mix: rounds[1][n]!, n }));
    const only = process.env.COMBO_ONLY?.split(",").map(Number);
    const [shard, of] = (process.env.COMBO_SHARD ?? "0/1").split("/").map(Number) as [number, number];
    const step = process.env.COMBO_ALL ? 1 : Math.ceil(mixes.length / Number(process.env.COMBO_COUNT ?? 12));
    const chosen = alone ? [...foundThen, ...foundLate] : mixes.map((mix, n) => ({ mix, n })).filter(({ n }) => (only && !process.env.COMBO_ALL ? only.includes(n) && only.indexOf(n) % of === shard : n % step === 0 && Math.floor(n / step) % of === shard));
    const adminId = `u-fx-${randomUUID().slice(0, 8)}`;
    await db.insert(user).values({ id: adminId, name: "Admin", email: `${adminId}@combos.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    const failures: string[] = [];
    // Events the app turned down: a mix whose events never happened proves nothing.
    const turnedDown = new Map<string, number>();
    for (const { mix, n } of chosen) {
      const a = await live(mix, n, adminId, false);
      const b = await live(mix, n, adminId, true);
      for (const r of a.s.kids.flatMap((k) => k.refusals)) turnedDown.set(r.split("@")[0]!, (turnedDown.get(r.split("@")[0]!) ?? 0) + 1);
      const wrong = [...a.wrong.map((x) => `monthly: ${x}`), ...b.wrong.map((x) => `upfront: ${x}`)];
      const [ann, wob] = a.s.kids;
      const twinA = b.s.kids[0];
      if (ann && wob && !mix.undone) wrong.push(...(await twins({ s: a.s, kid: ann }, { s: a.s, kid: wob })).map((x) => `with a detour ${n % 7}: ${x}`));
      // A price, date or month changed for dues not made yet reaches them only where they weren't.
      const timed = [mix.e1, mix.e2, mix.e3].some((e) => ["priceUp", "dueDay", "dropMonth", "periodPrice", "periodDue"].includes(e))
        // Dues made before they left keep their price until corrected; they show in the list to correct.
        || (a.s.kids.some((k) => k.away.some((x) => x.from !== x.to)) && [mix.e1, mix.e2, mix.e3].includes("priceUpCorrect"));
      if (ann && twinA && !timed) wrong.push(...(await twins({ s: a.s, kid: ann }, { s: b.s, kid: twinA })).map((x) => `monthly / upfront: ${x}`));
      if (wrong.length) {
        const text = `#${n} ${JSON.stringify(mix)}\n  ${a.story.join("\n  ")}\n${[...new Set(wrong)].slice(0, 14).map((x) => `  !! ${x}`).join("\n")}`;
        failures.push(text);
        if (process.env.COMBO_LOG) appendFileSync(process.env.COMBO_LOG, `${text}\n\n`);
      }
    }
    console.log(`${mixes.length} mixes in all, ${chosen.length} lived, ${failures.length} wrong; turned down: ${JSON.stringify(Object.fromEntries(turnedDown))}`);
    expect(failures.slice(0, 5).join("\n\n")).toBe("");
  }, 3_600_000);
});
