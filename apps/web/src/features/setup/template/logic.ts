import {
  BAND_NAMES,
  CLASS_LADDER,
  DEFAULT_WEEK,
  PLAIN_PASS_RULE,
  bandOf,
  classKey,
  classRank,
  coversDay,
  gradingPreset,
  gradingProblem,
  mainSubjectType,
  placeClasses,
  sectionNames,
  type ApplyTemplateOutput,
  type Band,
  type DraftSubjectType,
  type FinalBy,
  type TemplateAnswers,
  type TemplateDraft,
} from "@repo/contracts/setup-template";

import { templateCopy as t } from "./copy";

/**
 * The template steps' rules, kept apart from the drawing: counts, the third
 * language column, and every edit to the draft. Edits return a new draft, or
 * an error to show.
 */

export const MIN_SECTIONS = 1;
export const MAX_SECTIONS = 8;
const MAX_SUBJECTS = 60;
const MAX_CLASSES = 25;
const MAX_TERMS = 6;
const MAX_GRADES = 20;
const MAX_TYPES = 12;

type Class = TemplateDraft["classes"][number];
type Term = TemplateDraft["terms"][number];
export type Edit = { draft: TemplateDraft } | { error: string };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function counts(draft: TemplateDraft) {
  return {
    classes: draft.classes.length,
    sections: draft.classes.reduce((n, c) => n + c.sections.length, 0),
    subjects: draft.subjects.length,
    classSubjects: draft.classes.reduce((n, c) => n + c.subjects.length, 0),
    terms: draft.terms.length,
  };
}

/** `Class 10` → `10` as the last class, as the mockup's "Nursery to 10". */
export function rangeEnds(draft: TemplateDraft): { from: string; to: string } {
  const first = draft.classes[0]?.name ?? "";
  const last = draft.classes[draft.classes.length - 1]?.name ?? "";
  return { from: first, to: last !== first && last.startsWith("Class ") ? last.slice(6) : last };
}

/** The subject the third-language answer added (shown as "3rd lang."), if any. */
export function thirdLanguageSubject(a: TemplateAnswers, draft: TemplateDraft): string | null {
  const name = a.thirdLanguage?.name.trim();
  if (!name || same(name, a.secondLanguage)) return null;
  return draft.subjects.find((s) => same(s, name)) ?? null;
}

/** The stage its name says, else the one its position falls in: a school may number Class 1 as 4. */
const stageOf = (c: Pick<Class, "name" | "order">): Band => bandOf(classRank(c.name) ?? c.order);

/** Classes in order, cut into bands (Pre-primary, Primary…) for the grid's header rows. */
export function bands(draft: TemplateDraft): { band: Band; name: string; classes: Class[] }[] {
  const out: { band: Band; name: string; classes: Class[] }[] = [];
  for (const c of [...draft.classes].sort((x, y) => x.order - y.order)) {
    const band = stageOf(c);
    const last = out[out.length - 1];
    if (last && last.band === band) last.classes.push(c);
    else out.push({ band, name: BAND_NAMES[band], classes: [c] });
  }
  return out;
}

const mapClass = (draft: TemplateDraft, name: string, fn: (c: Class) => Class): TemplateDraft => ({
  ...draft,
  classes: draft.classes.map((c) => (c.name === name ? fn(c) : c)),
});

/** One box, round and round: not taught, core (everyone takes it), elective (some do). */
export function toggleSubject(draft: TemplateDraft, className: string, subject: string): TemplateDraft {
  return mapClass(draft, className, (c) => {
    const others = (c.electives ?? []).filter((s) => s !== subject);
    if (!c.subjects.includes(subject)) return { ...c, subjects: draft.subjects.filter((s) => s === subject || c.subjects.includes(s)), electives: others };
    if (!c.electives?.includes(subject)) return { ...c, electives: [...others, subject] };
    return { ...c, subjects: c.subjects.filter((s) => s !== subject), electives: others };
  });
}

/**
 * + and − add or drop the LAST section, keeping the names the school typed. A
 * new section takes the first letter not used yet (A, B, C…).
 */
export function setSections(draft: TemplateDraft, className: string, n: number): TemplateDraft {
  const now = draft.classes.find((c) => c.name === className)?.sections.length ?? 0;
  // A copied class may hold more than + allows; − still takes one at a time.
  const count = Math.max(MIN_SECTIONS, n > now ? Math.min(Math.max(MAX_SECTIONS, now), n) : n);
  const next = mapClass(draft, className, (c) => {
    const sections = c.sections.slice(0, count);
    for (const letter of sectionNames(12)) {
      if (sections.length >= count) break;
      if (!sections.some((x) => same(x, letter))) sections.push(letter);
    }
    for (let i = sections.length + 1; sections.length < count; i++) sections.push(String(i));
    return { ...c, sections };
  });
  const left = next.classes.find((c) => c.name === className)?.sections ?? [];
  // A plan for some sections lets go of one that's gone. With none left it goes
  // too: an empty list would make it everyone's.
  const plans = draft.fees.plans.flatMap((p) => {
    if (!same(p.className, className) || p.sections.length === 0) return [p];
    const sections = p.sections.filter((x) => left.some((y) => same(x, y)));
    return sections.length ? [{ ...p, sections }] : [];
  });
  return { ...next, fees: { ...draft.fees, plans } };
}

export function renameClass(draft: TemplateDraft, from: string, raw: string): Edit {
  const name = raw.trim();
  if (name === from) return { draft };
  if (name.length > 100) return { error: t.draft.tooLong };
  const dup = draft.classes.find((c) => c.name !== from && same(c.name, name));
  if (dup) return { error: t.draft.duplicateClass(dup.name) };
  // Its fee plans follow.
  const plans = draft.fees.plans.map((p) => (same(p.className, from) ? { ...p, className: name } : p));
  return { draft: mapClass({ ...draft, fees: { ...draft.fees, plans } }, from, (c) => ({ ...c, name })) };
}

export function renameSection(draft: TemplateDraft, className: string, from: string, raw: string): Edit {
  const name = raw.trim();
  if (name === from) return { draft };
  if (name.length > 50) return { error: t.draft.tooLong };
  const cls = draft.classes.find((c) => c.name === className);
  const dup = cls?.sections.find((x) => x !== from && same(x, name));
  if (dup) return { error: t.draft.duplicateSection(dup, className) };
  const swap = (x: string) => (same(x, from) ? name : x);
  const plans = draft.fees.plans.map((p) => (same(p.className, className) ? { ...p, sections: p.sections.map(swap) } : p));
  return { draft: mapClass({ ...draft, fees: { ...draft.fees, plans } }, className, (c) => ({ ...c, sections: c.sections.map(swap) })) };
}

export function addSubject(draft: TemplateDraft, raw: string): Edit {
  const name = raw.trim();
  const dup = draft.subjects.find((s) => same(s, name));
  if (dup) return { error: t.draft.duplicateSubject(dup) };
  if (draft.subjects.length >= MAX_SUBJECTS) return { error: t.draft.tooManySubjects };
  return { draft: { ...draft, subjects: [...draft.subjects, name] } };
}

export function renameSubject(draft: TemplateDraft, from: string, raw: string): Edit {
  const name = raw.trim();
  if (name === from) return { draft };
  const dup = draft.subjects.find((s) => s !== from && same(s, name));
  if (dup) return { error: t.draft.duplicateSubject(dup) };
  const swap = (s: string) => (s === from ? name : s);
  return {
    draft: {
      ...draft,
      subjects: draft.subjects.map(swap),
      classes: draft.classes.map((c) => ({ ...c, subjects: c.subjects.map(swap), electives: c.electives?.map(swap) })),
      typeOf: Object.fromEntries(Object.entries(draft.typeOf).map(([s, type]) => [swap(s), type])),
      passRule: { ...draft.passRule, mustPass: draft.passRule.mustPass.map(swap) },
    },
  };
}

export function removeSubject(draft: TemplateDraft, subject: string): TemplateDraft {
  return {
    ...draft,
    subjects: draft.subjects.filter((s) => s !== subject),
    classes: draft.classes.map((c) => ({
      ...c,
      subjects: c.subjects.filter((s) => s !== subject),
      electives: c.electives?.filter((s) => s !== subject),
    })),
    typeOf: Object.fromEntries(Object.entries(draft.typeOf).filter(([s]) => s !== subject)),
    passRule: { ...draft.passRule, mustPass: draft.passRule.mustPass.filter((s) => s !== subject) },
  };
}

/**
 * A new class goes where its name says ("Class 11", "Play Group"), with the
 * classes above it moved up if they're in the way; else after the highest one.
 */
export function addClass(draft: TemplateDraft, raw: string, sections: number): Edit {
  const name = raw.trim();
  const dup = draft.classes.find((c) => same(c.name, name));
  if (dup) return { error: t.draft.duplicateClass(dup.name) };
  if (draft.classes.length >= MAX_CLASSES) return { error: t.draft.tooManyClasses };
  // The same class written another way ("Class 1" beside "Grade 1") is already there.
  const twin = draft.classes.find((c) => classKey(c.name) === classKey(name));
  if (twin) return { error: t.draft.duplicateClass(twin.name) };
  const ladder = CLASS_LADDER.find((c) => same(c.name, name));
  const highest = draft.classes.reduce((m, c) => Math.max(m, c.order), 0);
  const placed = placeClasses(
    draft.classes.map((c) => ({ id: c.name, name: c.name, order: c.order })),
    [...draft.classes.map(({ name, order }) => ({ name, order })), { name, order: classRank(name) ?? highest + 1 }],
  );
  const order = placed.fresh[0]!.order;
  const moved = new Map(placed.moves.map((m) => [m.id, m.order]));
  // It starts with the subjects of the nearest class at the same stage (Class 12 takes Class 11's), else none.
  const band = stageOf({ name, order });
  const near = [...draft.classes]
    .filter((c) => stageOf(c) === band)
    .sort((x, y) => Math.abs(x.order - order) - Math.abs(y.order - order))[0];
  const added: Class = { name: ladder?.name ?? name, order, sections: sectionNames(sections), subjects: near ? [...near.subjects] : [], electives: near?.electives ? [...near.electives] : [] };
  const others = draft.classes.map((c) => ({ ...c, order: moved.get(c.name) ?? c.order }));
  return { draft: { ...draft, classes: [...others, added].sort((x, y) => x.order - y.order) } };
}

/** Swaps a class with the one above (-1) or below (1) it. */
export function moveClass(draft: TemplateDraft, className: string, by: -1 | 1): TemplateDraft {
  const classes = [...draft.classes].sort((x, y) => x.order - y.order);
  const i = classes.findIndex((c) => c.name === className);
  const a = classes[i];
  const b = classes[i + by];
  if (!a || !b) return draft;
  classes[i] = { ...b, order: a.order };
  classes[i + by] = { ...a, order: b.order };
  return { ...draft, classes };
}

export function removeClass(draft: TemplateDraft, className: string): TemplateDraft {
  const plans = draft.fees.plans.filter((p) => !same(p.className, className));
  return { ...draft, classes: draft.classes.filter((c) => c.name !== className), fees: { ...draft.fees, plans } };
}

export function updateTerm(draft: TemplateDraft, index: number, patch: Partial<Term>): TemplateDraft {
  return { ...draft, terms: draft.terms.map((term, i) => (i === index ? { ...term, ...patch } : term)) };
}

/** A term more takes the second half of the last one, and the weights are shared out again. */
export function addTerm(draft: TemplateDraft): TemplateDraft {
  const last = draft.terms[draft.terms.length - 1];
  if (!last || draft.terms.length >= MAX_TERMS) return draft;
  const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  const start = day(last.startDate);
  const end = day(last.endDate);
  if (!(end > start)) return draft;
  const DAY = 86_400_000;
  const mid = start + Math.floor((end - start) / DAY / 2) * DAY;
  const names = new Set(draft.terms.map((term) => term.name.trim().toLowerCase()));
  let n = draft.terms.length + 1;
  while (names.has(`term ${n}`)) n++;
  return evenWeights({
    ...draft,
    terms: [
      ...draft.terms.slice(0, -1),
      { ...last, endDate: iso(mid) },
      { name: `Term ${n}`, startDate: iso(mid + DAY), endDate: last.endDate, weightage: 1 },
    ],
  });
}

/** The term next to it grows over the gap, when the two touch. Overlapping ones keep their dates. */
export function removeTerm(draft: TemplateDraft, index: number): TemplateDraft {
  if (draft.terms.length <= 1) return draft;
  const gone = draft.terms[index]!;
  const terms = draft.terms.filter((_, i) => i !== index);
  const heir = index > 0 ? index - 1 : 0;
  const next = terms[heir]!;
  const follows = (a: string, b: string) => Date.parse(b) - Date.parse(a) === 86_400_000;
  if (index > 0 && follows(next.endDate, gone.startDate)) terms[heir] = { ...next, endDate: gone.endDate };
  if (index === 0 && follows(gone.endDate, next.startDate)) terms[heir] = { ...next, startDate: gone.startDate };
  return evenWeights({ ...draft, terms });
}

/** Shared out evenly among the terms that count: one left out stays out. */
function evenWeights(draft: TemplateDraft): TemplateDraft {
  const counts = draft.terms.some((term) => term.weightage > 0) ? (term: Term) => term.weightage > 0 : () => true;
  return { ...draft, terms: shareOut(draft.terms.map((term) => ({ ...term, weightage: counts(term) ? 1 : 0 })), 100) };
}

/** The weights scaled to add up to `total`, in whole numbers; a 0 stays 0 and the last counted term takes the rounding. */
function shareOut(terms: Term[], total: number): Term[] {
  const sum = terms.reduce((n, term) => n + term.weightage, 0);
  const last = terms.map((term) => term.weightage > 0).lastIndexOf(true);
  let left = total;
  return terms.map((term, i) => {
    if (term.weightage === 0) return term;
    const weightage = i === last ? left : Math.floor((term.weightage * total) / sum);
    left -= weightage;
    return { ...term, weightage };
  });
}

export const finalBy = (draft: TemplateDraft): FinalBy => draft.finalBy ?? "weighted";

/** Weights that don't make 100 are shared out again when they start to matter. */
export function setFinalBy(draft: TemplateDraft, by: FinalBy): TemplateDraft {
  const next = { ...draft, finalBy: by };
  return by === "weighted" && termProblems(next).weightOff ? evenWeights(next) : next;
}

/** The term that is the result when only the last one counts. */
export const lastTerm = (draft: TemplateDraft): Term | undefined => [...draft.terms].sort((a, b) => a.startDate.localeCompare(b.startDate)).at(-1);

/** Terms over before the school's first day: their marks are on paper, so they may be left out of the final result. */
export const finishedTerms = (draft: TemplateDraft, firstDay: string | null): boolean[] => draft.terms.map((term) => firstDay !== null && term.endDate !== "" && term.endDate < firstDay);

/** Out of the final result: 0%, and the other terms share its part as they stood. Never the only one that counts. */
export function leaveOutTerm(draft: TemplateDraft, index: number): TemplateDraft {
  const terms = draft.terms.map((term, i) => (i === index ? { ...term, weightage: 0 } : term));
  return terms.some((term) => term.weightage > 0) ? { ...draft, terms: shareOut(terms, 100) } : draft;
}

/** Back in with an even share; the others keep their proportions. */
export function countTerm(draft: TemplateDraft, index: number): TemplateDraft {
  const others = draft.terms.filter((term, i) => i !== index && term.weightage > 0).length;
  const share = Math.floor(100 / (others + 1));
  const rest = shareOut(draft.terms.map((term, i) => (i === index ? { ...term, weightage: 0 } : term)), 100 - share);
  return { ...draft, terms: rest.map((term, i) => (i === index ? { ...term, weightage: share } : term)) };
}

// ------------------------------------------------------------------- grading

type Bands = TemplateDraft["grading"]["bands"];
const withBands = (draft: TemplateDraft, bands: Bands): TemplateDraft => ({ ...draft, grading: { ...draft.grading, bands } });

export function updateGrade(draft: TemplateDraft, index: number, patch: Partial<Bands[number]>): TemplateDraft {
  return withBands(draft, draft.grading.bands.map((b, i) => (i === index ? { ...b, ...patch } : b)));
}

/** A new grade goes just above the lowest one, halfway to the one above it. */
export function addGrade(draft: TemplateDraft): TemplateDraft {
  const bands = draft.grading.bands;
  if (bands.length >= MAX_GRADES) return draft;
  const above = bands.length > 1 ? bands[bands.length - 2]!.minMarks : 100;
  const below = bands[bands.length - 1]?.minMarks ?? 0;
  const fresh = { gradeLabel: "", minMarks: Math.round((above + below) / 2), gradePoint: null, descriptor: "" };
  return withBands(draft, [...bands.slice(0, -1), fresh, ...bands.slice(-1)]);
}

/** The lowest grade always reaches 0, so dropping it stretches the next one down. */
export function removeGrade(draft: TemplateDraft, index: number): TemplateDraft {
  const bands = draft.grading.bands.filter((_, i) => i !== index);
  if (bands.length === 0) return draft;
  bands[bands.length - 1] = { ...bands[bands.length - 1]!, minMarks: 0 };
  return withBands(draft, bands);
}

/** "91–100", or "0–32" for the lowest. */
export function gradeRange(draft: TemplateDraft, index: number): string {
  const bands = draft.grading.bands;
  const from = bands[index]!.minMarks;
  if (index === 0) return `${from}–100`;
  const next = bands[index - 1]!.minMarks;
  return Number.isInteger(next) && Number.isInteger(from) ? `${from}–${next - 1}` : `${from} to below ${next}`;
}

// ------------------------------------------------------------------ passing

type PassRule = TemplateDraft["passRule"];

export const updatePassRule = (draft: TemplateDraft, patch: Partial<PassRule>): TemplateDraft => ({ ...draft, passRule: { ...draft.passRule, ...patch } });

export function toggleMustPass(draft: TemplateDraft, subject: string): TemplateDraft {
  const { mustPass } = draft.passRule;
  return updatePassRule(draft, { mustPass: mustPass.includes(subject) ? mustPass.filter((s) => s !== subject) : [...mustPass, subject] });
}

/**
 * The must-pass subjects that change anything. With "every subject" the ones that
 * count are must-pass already; a grade-only one (SUPW) isn't among them, so it stays.
 */
export function mustPassInUse(draft: TemplateDraft): string[] {
  const { mustPass, minSubjects } = draft.passRule;
  if (minSubjects !== null) return mustPass;
  const counts = new Set(draft.subjectTypes.filter((x) => x.counts).map((x) => x.name));
  return mustPass.filter((s) => !counts.has(typeOfSubject(draft, s)));
}

/** null = every subject. Going back to that drops the ticks it makes pointless. */
export function setMinSubjects(draft: TemplateDraft, minSubjects: number | null): TemplateDraft {
  const next = updatePassRule(draft, { minSubjects });
  return updatePassRule(next, { mustPass: mustPassInUse(next) });
}

/** A class where nobody passes or fails. */
export const toggleNoPassFail = (draft: TemplateDraft, className: string): TemplateDraft => mapClass(draft, className, (c) => ({ ...c, noPassFail: !c.noPassFail }));

/** Grace marks that can't be saved: none, or less in all than for one subject. */
export const badGrace = ({ grace }: PassRule): boolean => grace !== null && !(grace.perSubject > 0 && grace.total >= grace.perSubject);

/** Subjects that can decide a pass: the ones whose type counts toward the result. */
export function countingSubjects(draft: TemplateDraft): string[] {
  const counts = new Set(draft.subjectTypes.filter((x) => x.counts).map((x) => x.name));
  return draft.subjects.filter((s) => counts.has(typeOfSubject(draft, s)) || draft.passRule.mustPass.includes(s));
}

// ------------------------------------------------------------- subject types

export const typeOfSubject = (draft: TemplateDraft, subject: string): string =>
  draft.typeOf[subject] ?? mainSubjectType(draft.subjectTypes).name;

export function setSubjectType(draft: TemplateDraft, subject: string, type: string): TemplateDraft {
  return { ...draft, typeOf: { ...draft.typeOf, [subject]: type } };
}

/** "New type", then "New type 2"… to be typed over. */
export function freshTypeName(draft: TemplateDraft): string {
  const base = t.draft.types.fresh;
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base} ${n}`;
    if (!draft.subjectTypes.some((x) => same(x.name, name))) return name;
  }
}

export function addType(draft: TemplateDraft, raw: string): Edit {
  const name = raw.trim();
  if (draft.subjectTypes.some((x) => same(x.name, name))) return { error: t.draft.types.duplicate(name) };
  if (draft.subjectTypes.length >= MAX_TYPES) return { error: t.draft.types.tooMany };
  return { draft: { ...draft, subjectTypes: [...draft.subjectTypes, { name, entered: "exam", marks: "number", counts: true }] } };
}

export function renameType(draft: TemplateDraft, from: string, raw: string): Edit {
  const name = raw.trim();
  if (!name || name === from) return { draft };
  if (draft.subjectTypes.some((x) => x.name !== from && same(x.name, name))) return { error: t.draft.types.duplicate(name) };
  return {
    draft: {
      ...draft,
      subjectTypes: draft.subjectTypes.map((x) => (x.name === from ? { ...x, name } : x)),
      typeOf: Object.fromEntries(Object.entries(draft.typeOf).map(([s, type]) => [s, type === from ? name : type])),
    },
  };
}

export function updateType(draft: TemplateDraft, name: string, patch: Partial<Omit<DraftSubjectType, "name">>): TemplateDraft {
  // A subject with no type of its own follows the first one that counts. Pin them, so changing an answer never moves subjects.
  const pinned = Object.fromEntries(draft.subjects.map((s) => [s, typeOfSubject(draft, s)]));
  return { ...draft, typeOf: pinned, subjectTypes: draft.subjectTypes.map((x) => (x.name === name ? settle({ ...x, ...patch }) : x)) };
}

/** Letters can't be added up, so a grade never counts. */
const settle = (x: DraftSubjectType): DraftSubjectType => (x.marks === "grade" ? { ...x, counts: false } : x);

/** Its subjects go to the main type. */
export function removeType(draft: TemplateDraft, name: string): TemplateDraft {
  if (draft.subjectTypes.length <= 1) return draft;
  return {
    ...draft,
    subjectTypes: draft.subjectTypes.filter((x) => x.name !== name),
    typeOf: Object.fromEntries(Object.entries(draft.typeOf).filter(([, type]) => type !== name)),
  };
}

// ----------------------------------------------------------------- calendar

type WeekChange = TemplateDraft["calendar"]["weekChanges"][number];

/** A change starts as the normal week, from `today` (or the session start) to the session's end. */
export function addWeekChange(draft: TemplateDraft, session: SessionDates, today: string): TemplateDraft {
  const from = today > session.startDate && today < session.endDate ? today : session.startDate;
  const change = { from, to: session.endDate, week: [...draft.calendar.week] };
  return { ...draft, calendar: { ...draft.calendar, weekChanges: [...draft.calendar.weekChanges, change] } };
}

export const updateWeekChange = (draft: TemplateDraft, index: number, patch: Partial<WeekChange>): TemplateDraft => ({
  ...draft,
  calendar: { ...draft.calendar, weekChanges: draft.calendar.weekChanges.map((c, i) => (i === index ? { ...c, ...patch } : c)) },
});

type Day = TemplateDraft["calendar"]["days"][number];
export type SessionDates = { startDate: string; endDate: string };
const withDays = (draft: TemplateDraft, days: Day[]): TemplateDraft => ({ ...draft, calendar: { ...draft.calendar, days } });

/** A blank holiday, after the ones already there. */
export function addDay(draft: TemplateDraft, session: SessionDates): TemplateDraft {
  const date = draft.calendar.days.at(-1)?.to || session.startDate;
  return withDays(draft, [...draft.calendar.days, { from: date, to: date, dayType: "holiday", name: "" }]);
}

export function updateDay(draft: TemplateDraft, index: number, patch: Partial<Day>): TemplateDraft {
  return withDays(
    draft,
    draft.calendar.days.map((d, i) => {
      if (i !== index) return d;
      const next = { ...d, ...patch };
      // A new start pulls the end along, so a one-day holiday needs one date.
      if (patch.from && (d.from === d.to || next.to < patch.from)) next.to = patch.from;
      if (patch.from || patch.to) delete next.check;
      return next;
    }),
  );
}

export const removeDay = (draft: TemplateDraft, index: number): TemplateDraft => withDays(draft, draft.calendar.days.filter((_, i) => i !== index));

/** Days the school is open in the session: the week, less the holidays. */
export function schoolDays(draft: TemplateDraft, session: SessionDates): number {
  const { week, weekChanges, days } = draft.calendar;
  const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
  let n = 0;
  for (let ms = at(session.startDate); ms <= at(session.endDate); ms += 86_400_000) {
    const iso = new Date(ms).toISOString().slice(0, 10);
    // The last entry over a day wins, as it does when the calendar is made.
    const now = weekChanges.filter((c) => c.from <= iso && iso <= c.to).at(-1)?.week ?? week;
    const open = now[new Date(ms).getUTCDay()] !== "weekend";
    const named = days.filter((d) => coversDay(d, iso, open)).at(-1);
    if (named ? named.dayType !== "holiday" : open) n++;
  }
  return n;
}

// ------------------------------------------------------------ what's in the way

export type DraftTab = "grid" | "types" | "terms" | "calendar" | "grading" | "fees";

/** The first thing that stops Create, and the tab to fix it on. */
export function draftProblem(
  draft: TemplateDraft,
  skip: { terms: boolean; grading: boolean; calendar: boolean; rule?: boolean },
  session: SessionDates,
): { tab: DraftTab; text: string } | null {
  const D = t.draft;
  if (draft.classes.length === 0) return { tab: "grid", text: D.noClasses };
  if (!skip.terms) {
    const p = termProblems(draft);
    if (p.emptyName) return { tab: "terms", text: D.emptyTermName };
    if (p.badDates) return { tab: "terms", text: D.badDates };
    if (p.overlap) return { tab: "terms", text: D.overlap };
    if (draft.terms.some((x) => x.startDate < session.startDate || x.endDate > session.endDate)) return { tab: "terms", text: D.termOutside };
  }
  if (!skip.calendar) {
    const { week, weekChanges, days } = draft.calendar;
    if ([week, ...weekChanges.map((c) => c.week)].some((w) => w.every((d) => d === "weekend"))) return { tab: "calendar", text: D.calendar.noDays };
    if (weekChanges.some((c) => !c.from || !c.to || c.to < c.from || c.from < session.startDate || c.to > session.endDate)) return { tab: "calendar", text: D.calendar.badChange };
    if (days.some((d) => !d.name.trim())) return { tab: "calendar", text: D.calendar.needName };
    if (days.some((d) => !d.from || !d.to || d.to < d.from)) return { tab: "calendar", text: D.calendar.badDates };
    const out = days.find((d) => d.from < session.startDate || d.to > session.endDate);
    if (out) return { tab: "calendar", text: D.calendar.outside(out.name) };
  }
  if (!skip.terms) {
    const p = termProblems(draft);
    if (p.weightOff) return { tab: "grading", text: D.weightSum(p.sum) };
  }
  if (!skip.grading) {
    const g = gradingProblem(draft.grading.bands);
    if (g) return { tab: "grading", text: D.gradingIssue[g] };
    if (!draft.grading.name.trim()) return { tab: "grading", text: D.gradingIssue.name };
  }
  if (!skip.rule && badGrace(draft.passRule)) return { tab: "grading", text: D.badGrace };
  const late = draft.fees.lateFee;
  if (draft.fees.on && late && !(late.value > 0)) return { tab: "fees", text: D.fees.badLate };
  return null;
}

/**
 * The draft to send. Creating leaves alone what the school already has, and
 * the tabs for it are hidden, so a half-finished edit left there must not stop
 * everything else.
 */
export function forCreate(draft: TemplateDraft, have: { terms: boolean; calendar: boolean; scale: boolean; rule: boolean }, session: SessionDates): TemplateDraft {
  const none = { terms: true, grading: true, calendar: true, rule: true };
  const fees = { ...draft.fees, on: false };
  const bad = (check: Partial<typeof none>) => draftProblem({ ...draft, fees }, { ...none, ...check }, session) !== null;
  return {
    ...draft,
    terms: have.terms && bad({ terms: false }) ? [] : draft.terms,
    calendar: have.calendar && bad({ calendar: false }) ? { week: [...DEFAULT_WEEK], weekChanges: [], days: [] } : draft.calendar,
    grading: have.scale && bad({ grading: false }) ? gradingPreset("five") : draft.grading,
    passRule: have.rule && bad({ rule: false }) ? { ...PLAIN_PASS_RULE } : { ...draft.passRule, mustPass: mustPassInUse(draft) },
  };
}

/** Soft and hard problems with the terms. Hard ones stop Create. */
export function termProblems(draft: TemplateDraft) {
  const sum = draft.terms.reduce((n, term) => n + term.weightage, 0);
  const byStart = [...draft.terms].sort((a, b) => a.startDate.localeCompare(b.startDate));
  return {
    sum,
    weightOff: finalBy(draft) === "weighted" && draft.terms.length > 0 && sum !== 100,
    badDates: draft.terms.some((term) => !term.startDate || !term.endDate || term.endDate < term.startDate),
    overlap: byStart.some((term, i) => i > 0 && term.startDate <= byStart[i - 1]!.endDate),
    emptyName: draft.terms.some((term) => !term.name.trim()),
  };
}

/** "Created 13 classes, 26 sections, … and a grading scale." */
export function createdMessage(out: ApplyTemplateOutput): string {
  const p = t.count;
  const parts = [
    out.classes ? p.classes(out.classes) : null,
    out.sections ? p.sections(out.sections) : null,
    out.subjects ? p.subjects(out.subjects) : null,
    out.classSubjects ? p.classSubjects(out.classSubjects) : null,
    out.terms ? p.terms(out.terms) : null,
    out.calendar ? t.created.calendar : null,
    out.gradingScale ? t.created.gradingScale : null,
    out.passRule ? t.created.passRule : null,
  ].filter((x): x is string => Boolean(x));
  if (parts.length === 0) return t.created.nothing;
  return t.created.made(t.list(parts));
}

/** "Creates N classes, …" for the apply bar. */
export function summaryParts(draft: TemplateDraft): string[] {
  const n = counts(draft);
  const p = t.count;
  return [
    p.classes(n.classes),
    p.sections(n.sections),
    p.subjects(n.subjects),
    p.classSubjects(n.classSubjects),
    p.terms(n.terms),
  ];
}
