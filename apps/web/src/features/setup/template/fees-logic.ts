import type { FeeFrequency, TemplateDraft } from "@repo/contracts/setup-template";

import { templateCopy as t } from "./copy";
import type { Edit } from "./logic";

/** Rules of the draft's Fees tab: one row per class (or plan), one column per fee type. */

export type Fees = TemplateDraft["fees"];
export type FeeType = Fees["types"][number];
export type FeePlan = Fees["plans"][number];
export type FeeLine = FeePlan["lines"][number];
type Session = { startDate: string; endDate: string };

const MAX_FEE_TYPES = 15;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const withFees = (draft: TemplateDraft, patch: Partial<Fees>): TemplateDraft => ({ ...draft, fees: { ...draft.fees, ...patch } });

/** The session's months, first to last: "Apr", "May"… */
export function sessionMonths(session: Session): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  const end = session.endDate.slice(0, 7);
  for (let d = new Date(`${session.startDate.slice(0, 7)}-01T00:00:00Z`); d.toISOString().slice(0, 7) <= end && out.length < 36; d.setUTCMonth(d.getUTCMonth() + 1)) {
    out.push({ key: d.toISOString().slice(0, 7), label: d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }) });
  }
  return out;
}

/** Every plan, with a blank row for a class that has none yet. `plan` is its place in `fees.plans`, or null. */
export type FeeRow = { key: string; className: string; sections: string[]; plan: number | null };
export function feeRows(draft: TemplateDraft): FeeRow[] {
  return [...draft.classes]
    .sort((a, b) => a.order - b.order)
    .flatMap((c): FeeRow[] => {
      const own = draft.fees.plans.flatMap((p, i) => (same(p.className, c.name) ? [{ sections: p.sections, plan: i }] : []));
      // The first row keeps one key whether or not it has a plan, so typing its first amount never loses the cursor.
      return own.length
        ? own.map((p, n) => ({ ...p, key: n ? `${c.name}|${p.plan}` : c.name, className: c.name }))
        : [{ key: c.name, className: c.name, sections: [], plan: null }];
    });
}

/** Paid only by the students who use it, like the bus: priced per student later, never on a class's plan. */
export const isOptional = (type: FeeType): boolean => type.category === "optional";

export type WhoPays = FeeType["whoPays"] | "some";
export const whoPaysOf = (type: FeeType): WhoPays => (isOptional(type) ? "some" : type.whoPays);

/** The lines a plan will be created with. Amounts typed before a fee became optional are kept, but not used. */
const planned = (plan: FeePlan | undefined, fees: Fees): FeeLine[] =>
  (plan?.lines ?? []).filter((l) => !fees.types.some((x) => isOptional(x) && same(x.name, l.type)));

export const lineOf = (plan: FeePlan | undefined, type: string): FeeLine | undefined => plan?.lines.find((l) => same(l.type, type));

/**
 * Sets one amount; null clears it. `base` is the line as it was when typing
 * began: months set by hand are told apart by its amount, and not by one
 * half typed. A plan left with no amounts stays, and isn't created.
 */
export function setAmount(draft: TemplateDraft, row: Pick<FeeRow, "className" | "plan">, type: FeeType, amount: number | null, base?: FeeLine): TemplateDraft {
  const plans = [...draft.fees.plans];
  const at = row.plan ?? plans.length;
  const plan: FeePlan = plans[at] ?? { className: row.className, name: t.draft.fees.planName(row.className), sections: [], lines: [] };
  const now = lineOf(plan, type.name);
  if (amount === null && !now) return draft;
  const from = base ?? now;
  const line: FeeLine | null =
    amount === null
      ? null
      : from
        ? { ...from, type: type.name, amount, periods: from.periods?.map((p) => (p === from.amount ? amount : p)) ?? null }
        : { type: type.name, frequency: type.frequency, whoPays: type.whoPays, amount, periods: null };
  const rest = plan.lines.filter((l) => l !== now);
  plans[at] = { ...plan, lines: line ? [...rest, line] : rest };
  return withFees(draft, { plans });
}

/** The first amount typed in a column goes to every class still blank in it. */
export function fillColumn(draft: TemplateDraft, type: FeeType): TemplateDraft {
  const amount = feeRows(draft).map((r) => (r.plan === null ? undefined : lineOf(draft.fees.plans[r.plan], type.name)?.amount)).find((a) => a !== undefined);
  if (amount === undefined) return draft;
  let next = draft;
  // Filling a blank row adds a plan, which moves nothing already there.
  for (const r of feeRows(draft)) {
    if (r.plan === null || !lineOf(draft.fees.plans[r.plan], type.name)) next = setAmount(next, r, type, amount);
  }
  return next;
}

export function canFill(draft: TemplateDraft, type: FeeType): boolean {
  const has = feeRows(draft).map((r) => r.plan !== null && Boolean(lineOf(draft.fees.plans[r.plan], type.name)));
  return has.some(Boolean) && !has.every(Boolean);
}

const mapLines = (draft: TemplateDraft, type: string, fn: (l: FeeLine) => FeeLine) =>
  draft.fees.plans.map((p) => ({ ...p, lines: p.lines.map((l) => (same(l.type, type) ? fn(l) : l)) }));

/** How often, or who pays: for the whole column. */
export function updateFeeType(draft: TemplateDraft, name: string, patch: Partial<Pick<FeeType, "frequency" | "whoPays">>): TemplateDraft {
  return withFees(draft, {
    types: draft.fees.types.map((x) => (x.name === name ? { ...x, ...patch } : x)),
    plans: mapLines(draft, name, (l) => ({ ...l, ...patch, periods: patch.frequency && patch.frequency !== l.frequency ? null : l.periods })),
  });
}

export function setWhoPays(draft: TemplateDraft, name: string, who: WhoPays): TemplateDraft {
  const type = draft.fees.types.find((x) => x.name === name);
  if (!type) return draft;
  const category = who === "some" ? "optional" : isOptional(type) ? (type.frequency === "once" ? "one_time" : "regular") : type.category;
  const next = withFees(draft, { types: draft.fees.types.map((x) => (x.name === name ? { ...x, category } : x)) });
  return who === "some" ? next : updateFeeType(next, name, { whoPays: who });
}

export function addFeeType(draft: TemplateDraft, raw: string, frequency: FeeFrequency = "monthly", some = false): Edit {
  const name = raw.trim();
  if (!name) return { draft };
  const dup = draft.fees.types.find((x) => same(x.name, name));
  if (dup) return { error: t.draft.fees.duplicate(dup.name) };
  if (draft.fees.types.length >= MAX_FEE_TYPES) return { error: t.draft.fees.tooMany(MAX_FEE_TYPES) };
  return {
    draft: withFees(draft, {
      types: [...draft.fees.types, { name, category: some ? "optional" : frequency === "once" ? "one_time" : "regular", frequency, whoPays: "everyone" }],
    }),
  };
}

export function renameFeeType(draft: TemplateDraft, from: string, raw: string): Edit {
  const name = raw.trim();
  if (!name || name === from) return { draft };
  const dup = draft.fees.types.find((x) => x.name !== from && same(x.name, name));
  if (dup) return { error: t.draft.fees.duplicate(dup.name) };
  return {
    draft: withFees(draft, {
      types: draft.fees.types.map((x) => (x.name === from ? { ...x, name } : x)),
      plans: mapLines(draft, from, (l) => ({ ...l, type: name })),
    }),
  };
}

export function removeFeeType(draft: TemplateDraft, name: string): TemplateDraft {
  return withFees(draft, {
    types: draft.fees.types.filter((x) => x.name !== name),
    plans: draft.fees.plans.map((p) => ({ ...p, lines: p.lines.filter((l) => !same(l.type, name)) })),
  });
}

/** Turns a month on or off. Empty means every month, so the first one off fills the list in. */
export function toggleMonth(draft: TemplateDraft, index: number, total: number): TemplateDraft {
  const all = Array.from({ length: total }, (_, i) => i);
  const now = draft.fees.months.length ? draft.fees.months : all;
  const on = now.includes(index);
  const next = on ? now.filter((i) => i !== index) : [...now, index].sort((a, b) => a - b);
  if (next.length === 0) return draft;
  return withFees(draft, {
    months: next.length === total ? [] : next,
    // A line priced month by month follows too.
    plans: draft.fees.plans.map((p) => ({
      ...p,
      lines: p.lines.map((l) =>
        l.frequency === "monthly" && l.periods?.length === total ? { ...l, periods: l.periods.map((a, i) => (i === index ? (on ? null : l.amount) : a)) } : l,
      ),
    })),
  });
}

/** Which periods a line charges when none were picked by hand: those holding a month the school charges. */
function usual(frequency: FeeFrequency, draft: TemplateDraft, session: Session): boolean[] {
  const months = sessionMonths(session).map((m) => m.key);
  const on = (i: number) => draft.fees.months.length === 0 || draft.fees.months.includes(i);
  if (frequency === "once") return [true];
  const spans =
    frequency === "term_wise"
      ? draft.terms.map((term) => months.flatMap((m, i) => (m >= term.startDate.slice(0, 7) && m <= term.endDate.slice(0, 7) ? [i] : [])))
      : Array.from({ length: Math.ceil(months.length / SIZE[frequency]) }, (_, n) => months.flatMap((_m, i) => (Math.floor(i / SIZE[frequency]) === n ? [i] : [])));
  const flags = spans.map((span) => span.some(on));
  return flags.some(Boolean) ? flags : flags.map(() => true);
}
const SIZE = { monthly: 1, quarterly: 3, half_yearly: 6 } as const;

/** What a line adds up to over the year. */
export function yearOf(line: FeeLine, draft: TemplateDraft, session: Session): number {
  const flags = usual(line.frequency, draft, session);
  if (line.periods?.length === flags.length) return line.periods.reduce<number>((n, p) => n + (p ?? 0), 0);
  return flags.filter(Boolean).length * line.amount;
}

/** A class's year: what everyone pays, and what a new student pays on top. */
export function yearTotals(plan: FeePlan | undefined, draft: TemplateDraft, session: Session): { everyone: number; fresh: number } {
  const sum = (who: FeeLine["whoPays"]) => planned(plan, draft.fees).filter((l) => l.whoPays === who).reduce((n, l) => n + yearOf(l, draft, session), 0);
  return { everyone: sum("everyone"), fresh: sum("new_students") };
}

/** How one cell differs from its column: "Quarterly", "New students", "2 months differ". */
export function cellNote(line: FeeLine | undefined, type: FeeType): string | null {
  if (!line) return null;
  const F = t.draft.fees;
  const changed = line.periods?.filter((p) => p !== null && p !== line.amount).length ?? 0;
  const parts = [
    line.frequency !== type.frequency ? F.freq[line.frequency] : null,
    line.whoPays !== type.whoPays ? F.who[line.whoPays] : null,
    changed ? F.changed(changed) : null,
  ].filter((x): x is string => Boolean(x));
  return parts.length ? parts.join(" · ") : null;
}

export const plansMade = (draft: TemplateDraft): number => (draft.fees.on ? draft.fees.plans.filter((p) => planned(p, draft.fees).length > 0).length : 0);
export const classesWithoutFees = (draft: TemplateDraft): number => 
  draft.classes.filter((c) => !draft.fees.plans.some((p) => same(p.className, c.name) && planned(p, draft.fees).length > 0)).length;
