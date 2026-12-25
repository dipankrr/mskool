/**
 * The Overview's figures, worked out from what the page already loaded. Pure,
 * so it is tested without a page. No words here: reasons are keys.
 */
import type { DraftPerson, PayPerson, PayrollHome, PaySlip, SlipLike } from "./data";
import { monthsOfYear, shiftMonth, signed, slipFigure, sum } from "./logic";

type Draft = NonNullable<PayrollHome["draft"]>;

/** On hold in full payroll is never in a total (D11). */
export const inTotal = (s: Pick<SlipLike, "held" | "detail">) => !(s.held && s.detail);

/** In the draft's own total: worked out, the deductions fit, and not on hold. */
export const countsInDraft = (p: DraftPerson): p is DraftPerson & { slip: SlipLike } => p.slip !== null && p.problem === null && p.heldReason === null;

// ── The months ─────────────────────────────────────────────────────────────

export type MonthBar = {
  month: string;
  kind: "final" | "draft" | "soon";
  /** Null while a coming month is still loading. */
  net: bigint | null;
  paid: bigint;
  people: number;
  paidPeople: number;
  held: number;
  /** Null when this month's slips aren't loaded. */
  earned: bigint | null;
  cuts: bigint | null;
  /** Finalised by full payroll, not added by itself. */
  full: boolean;
};
/** The month to come, for a school with no open draft. */
export type Soon = { month: string; dueOn: string; net: bigint | null; ready: number; rest: number };

const add = (slips: readonly SlipLike[], view: "net" | "earned" | "cuts") => slips.reduce((n, s) => n + slipFigure(s, view), 0n);

function finalBar(month: string, all: readonly PaySlip[], latest: PayrollHome["latest"]): MonthBar {
  const slips = all.filter((s) => s.month === month);
  const counted = slips.filter(inTotal);
  const figures = slips.length ? { earned: add(counted, "earned"), cuts: add(counted, "cuts") } : { earned: null, cuts: null };
  if (latest?.month === month) {
    return { month, kind: "final", net: signed(latest.net), paid: signed(latest.paid), people: latest.people, paidPeople: latest.paidPeople, held: latest.held, full: latest.way === "full", ...figures };
  }
  return {
    month,
    kind: "final",
    net: add(counted, "net"),
    paid: sum(counted.map((s) => s.paid)),
    people: counted.length,
    paidPeople: counted.filter((s) => signed(s.left) <= 0n).length,
    held: slips.length - counted.length,
    full: slips.some((s) => s.detail),
    ...figures,
  };
}

function draftBar(draft: Draft): MonthBar {
  const slips = draft.people.filter(countsInDraft).map((p) => p.slip);
  return {
    month: draft.month,
    kind: "draft",
    net: signed(draft.net),
    paid: 0n,
    people: draft.ready,
    paidPeople: 0,
    held: draft.people.filter((p) => p.heldReason !== null).length,
    earned: add(slips, "earned"),
    cuts: add(slips, "cuts"),
    full: true,
  };
}

const soonBar = (s: Soon): MonthBar => ({ month: s.month, kind: "soon", net: s.net, paid: 0n, people: s.ready, paidPeople: 0, held: 0, earned: null, cuts: null, full: false });

type HomeMonths = Pick<PayrollHome, "year" | "years" | "slips" | "latest" | "draft">;

/**
 * `bars`: the months of the shown year. This year also carries the newest and
 * the coming month when they fall just outside it, so April still shows March.
 * `now`: the newest month and the one after it, whichever year is on screen.
 */
export function homeMonths(data: HomeMonths, soon: Soon | null): { bars: MonthBar[]; now: MonthBar[] } {
  const now = [data.latest ? finalBar(data.latest.month, data.slips, data.latest) : null, data.draft ? draftBar(data.draft) : soon ? soonBar(soon) : null].filter((b) => b !== null);
  const year = new Set(monthsOfYear(data.year));
  const current = data.year === data.years.at(-1);
  const bars = new Map(now.filter((b) => current || year.has(b.month)).map((b) => [b.month, b]));
  for (const month of new Set(data.slips.map((s) => s.month))) if (!bars.has(month)) bars.set(month, finalBar(month, data.slips, data.latest));
  return { bars: [...bars.values()].sort((a, b) => a.month.localeCompare(b.month)), now };
}

/**
 * The month to open on. The one being paid leads until it is all paid; then,
 * or once the open month can be finalised, the draft does.
 */
export function leadMonth(data: Pick<PayrollHome, "latest" | "draft">, soon: Soon | null): string | null {
  const { latest, draft } = data;
  if (!latest) return draft?.month ?? soon?.month ?? null;
  const busy = signed(latest.paid) < signed(latest.net) || latest.waiting.length > 0 || latest.leftOut > 0;
  return draft && (draft.open || !busy) ? draft.month : latest.month;
}

/** The chart's places: every month there is, and enough of the year around them that one or two bars don't stand alone. */
export function chartMonths(have: readonly string[], year: number, least = 6): string[] {
  const all = monthsOfYear(year);
  const out: string[] = [];
  const last = have.at(-1);
  for (let m = have[0]; m && last && m <= last; m = shiftMonth(m, 1)) out.push(m);
  if (!out.length) return all.slice(0, least);
  for (const m of all) if (out.length < least && m > out.at(-1)!) out.push(m);
  for (const m of [...all].reverse()) if (out.length < least && m < out[0]!) out.unshift(m);
  return out;
}

/** 34350000n paise → 3.44 lakh. Below one lakh the whole figure fits, so it isn't shortened. */
export function shortAmount(amount: bigint): { value: string; unit: "lakh" | "crore" } | null {
  const rupees = amount / 100n;
  const [unit, size] = rupees >= 10_000_000n ? (["crore", 10_000_000n] as const) : (["lakh", 100_000n] as const);
  if (rupees < size) return null;
  const hundredths = (rupees * 100n + size / 2n) / size;
  return { value: `${hundredths / 100n}.${String(hundredths % 100n).padStart(2, "0")}`, unit };
}

// ── The draft against the month before ─────────────────────────────────────

export type Reason =
  | { key: "held" | "wasHeld" | "noSalary" | "needsDays" | "suspended" | "short" | "mismatch" | "left" | "gone" | "joined" | "notBefore" }
  | { key: "salary" | "rate" | "daysWorked" | "payKind" | "partMonth" | "fullMonth" | "unpaidMore" | "unpaidLess" | "advanceMore" | "advanceLess" | "statutory" | "extras" }
  | { key: "extraNow" | "extraBefore"; text: string };
/** `person` is null for someone this page has no name for, like a person who moved branch. */
export type DiffRow = { staffId: string; person: PayPerson | null; delta: bigint; reasons: Reason[] };
export type DraftDiff = { month: string; previous: string; total: bigint; rows: DiffRow[]; undecided: number };

const PROBLEM = { no_salary: "noSalary", needs_days: "needsDays", suspended: "suspended", short: "short", mismatch: "mismatch" } as const;
const size = (n: bigint) => (n < 0n ? -n : n);

/** What moved between two slips, biggest first. Empty when the lines on record don't explain all of it. */
function movedReasons(before: SlipLike, now: SlipLike, person: PayPerson | undefined): Reason[] {
  if (!before.detail || !now.detail) return [];
  if (before.payKind !== now.payKind) return [{ key: "payKind" }];
  const parts = (s: SlipLike, d: NonNullable<SlipLike["detail"]>) => ({
    salary: signed(d.full),
    employed: signed(d.employed) - signed(d.full),
    days: signed(s.earned) - signed(d.employed),
    extras: signed(s.change),
    advance: -signed(s.advance),
    statutory: -sum([s.pf, s.esi, s.professionalTax, s.tds]),
  });
  const [a, b] = [parts(before, before.detail), parts(now, now.detail)];
  const unpaid = now.detail.unpaid - before.detail.unpaid;
  const moved = (Object.keys(a) as (keyof typeof a)[]).map((part) => ({ part, by: b[part] - a[part] })).filter((x) => x.by !== 0n);
  if (moved.reduce((n, x) => n + x.by, 0n) !== signed(now.net) - signed(before.net)) return [];

  const says = (part: keyof typeof a, by: bigint): Reason | null => {
    switch (part) {
      case "salary":
        return now.payKind !== "daily" ? { key: "salary" } : now.salary === before.salary ? { key: "daysWorked" } : { key: "rate" };
      case "employed":
        if (by > 0n) return b.employed === 0n ? { key: "fullMonth" } : { key: "partMonth" };
        return person?.leftOn?.startsWith(now.month) ? { key: "left" } : { key: "partMonth" };
      case "days":
        // Extra days and leave paid out are in this part too, so only say what the unpaid days themselves did.
        return by < 0n && unpaid > 0 ? { key: "unpaidMore" } : by > 0n && unpaid < 0 ? { key: "unpaidLess" } : null;
      case "extras":
        if (a.extras === 0n && !before.changeReason && now.changeReason) return { key: "extraNow", text: now.changeReason };
        if (b.extras === 0n && !now.changeReason && before.changeReason) return { key: "extraBefore", text: before.changeReason };
        return { key: "extras" };
      case "advance":
        return { key: by < 0n ? "advanceMore" : "advanceLess" };
      case "statutory":
        return { key: "statutory" };
    }
  };
  return moved.sort((x, y) => (size(y.by) > size(x.by) ? 1 : -1)).flatMap(({ part, by }) => says(part, by) ?? []);
}

/**
 * Who makes this draft come to more or less than the month before. Null when
 * the month before isn't loaded, or the parts wouldn't add up to the total.
 */
export function draftDiff(data: Pick<PayrollHome, "slips" | "draft" | "people">): DraftDiff | null {
  const { draft } = data;
  if (!draft) return null;
  const previous = shiftMonth(draft.month, -1);
  const before = new Map(data.slips.filter((s) => s.month === previous).map((s) => [s.staffId, s]));
  if (!before.size) return null;
  const now = new Map(draft.people.map((p) => [p.staffId, p]));
  const people = new Map(data.people.map((p) => [p.staffId, p]));

  const rows = [...new Set([...before.keys(), ...now.keys()])].flatMap((staffId): DiffRow[] => {
    const [was, is, person] = [before.get(staffId), now.get(staffId), people.get(staffId)];
    const old = was && inTotal(was) ? was : null;
    const next = is && countsInDraft(is) ? is.slip : null;
    const delta = (next ? signed(next.net) : 0n) - (old ? signed(old.net) : 0n);
    if (delta === 0n) return [];
    const reasons = (): Reason[] => {
      // Gone before this month began: what is left is a last amount, not a new salary.
      if (old && person?.leftOn && person.leftOn < `${draft.month}-01`) return [{ key: "left" }];
      if (old && next) return movedReasons(old, next, person);
      if (next) return [{ key: was ? "wasHeld" : person?.joinedOn?.startsWith(draft.month) ? "joined" : "notBefore" }];
      if (is && is.heldReason !== null) return [{ key: "held" }];
      if (is?.problem) return [{ key: PROBLEM[is.problem] }];
      return [{ key: person?.leftOn && person.leftOn < `${draft.month}-32` ? "left" : "gone" }];
    };
    return [{ staffId, person: person ?? null, delta, reasons: reasons() }];
  });
  const total = signed(draft.net) - sum([...before.values()].filter(inTotal).map((s) => s.net));
  if (rows.reduce((n, r) => n + r.delta, 0n) !== total) return null;
  // Biggest first. Rows with no name go last, where they are only ever part of the rest.
  rows.sort((a, b) => Number(!a.person) - Number(!b.person) || (size(a.delta) === size(b.delta) ? a.staffId.localeCompare(b.staffId) : size(b.delta) > size(a.delta) ? 1 : -1));
  return { month: draft.month, previous, total, rows, undecided: draft.people.filter((p) => p.problem && p.heldReason === null).length };
}

/** The biggest few, and the others as one figure. What is shown plus the rest is always the whole. */
export function topRows(rows: readonly DiffRow[], show = 6): { shown: DiffRow[]; more: number; rest: bigint } {
  const named = rows.filter((r) => r.person).length;
  // "and 1 more" takes the same line as the person would.
  const at = Math.min(named, rows.length <= show + 1 ? rows.length : show);
  return { shown: rows.slice(0, at), more: rows.length - at, rest: rows.slice(at).reduce((n, r) => n + r.delta, 0n) };
}
