import {
  BAND_NAMES,
  CLASS_LADDER,
  bandOf,
  buildTemplateDraft,
  sectionNames,
  type ApplyTemplateOutput,
  type Band,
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
const MAX_ORDER = 20;

type Session = { startDate: string; endDate: string };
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
export function thirdLanguageSubject(a: TemplateAnswers, session: Session): string | null {
  if (a.thirdLanguage === "none") return null;
  const without = buildTemplateDraft({ ...a, thirdLanguage: "none" }, session).subjects;
  return buildTemplateDraft(a, session).subjects.find((s) => !without.includes(s)) ?? null;
}

/** Classes in order, cut into bands (Pre-primary, Primary…) for the grid's header rows. */
export function bands(draft: TemplateDraft): { band: Band; name: string; classes: Class[] }[] {
  const out: { band: Band; name: string; classes: Class[] }[] = [];
  for (const c of [...draft.classes].sort((x, y) => x.order - y.order)) {
    const band = bandOf(c.order);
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

export function toggleSubject(draft: TemplateDraft, className: string, subject: string): TemplateDraft {
  return mapClass(draft, className, (c) => ({
    ...c,
    subjects: c.subjects.includes(subject)
      ? c.subjects.filter((s) => s !== subject)
      : draft.subjects.filter((s) => s === subject || c.subjects.includes(s)),
  }));
}

/**
 * + and − add or drop the LAST section, keeping the names the school typed. A
 * new section takes the first letter not used yet (A, B, C…).
 */
export function setSections(draft: TemplateDraft, className: string, n: number): TemplateDraft {
  const count = Math.max(MIN_SECTIONS, Math.min(MAX_SECTIONS, n));
  return mapClass(draft, className, (c) => {
    const sections = c.sections.slice(0, count);
    for (const letter of sectionNames(12)) {
      if (sections.length >= count) break;
      if (!sections.some((x) => same(x, letter))) sections.push(letter);
    }
    for (let i = sections.length + 1; sections.length < count; i++) sections.push(String(i));
    return { ...c, sections };
  });
}

export function renameClass(draft: TemplateDraft, from: string, raw: string): Edit {
  const name = raw.trim();
  if (name === from) return { draft };
  if (name.length > 100) return { error: t.draft.tooLong };
  const dup = draft.classes.find((c) => c.name !== from && same(c.name, name));
  if (dup) return { error: t.draft.duplicateClass(dup.name) };
  return { draft: mapClass(draft, from, (c) => ({ ...c, name })) };
}

export function renameSection(draft: TemplateDraft, className: string, from: string, raw: string): Edit {
  const name = raw.trim();
  if (name === from) return { draft };
  if (name.length > 50) return { error: t.draft.tooLong };
  const cls = draft.classes.find((c) => c.name === className);
  const dup = cls?.sections.find((x) => x !== from && same(x, name));
  if (dup) return { error: t.draft.duplicateSection(dup, className) };
  return { draft: mapClass(draft, className, (c) => ({ ...c, sections: c.sections.map((x) => (x === from ? name : x)) })) };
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
      classes: draft.classes.map((c) => ({ ...c, subjects: c.subjects.map(swap) })),
    },
  };
}

export function removeSubject(draft: TemplateDraft, subject: string): TemplateDraft {
  return {
    ...draft,
    subjects: draft.subjects.filter((s) => s !== subject),
    classes: draft.classes.map((c) => ({ ...c, subjects: c.subjects.filter((s) => s !== subject) })),
  };
}

/**
 * A new class goes after the highest one, unless its name is on the ladder
 * ("Class 11") and that place is free.
 */
export function addClass(draft: TemplateDraft, raw: string, sections: number): Edit {
  const name = raw.trim();
  const dup = draft.classes.find((c) => same(c.name, name));
  if (dup) return { error: t.draft.duplicateClass(dup.name) };
  if (draft.classes.length >= MAX_CLASSES) return { error: t.draft.tooManyClasses };
  const taken = new Set(draft.classes.map((c) => c.order));
  const ladder = CLASS_LADDER.find((c) => same(c.name, name));
  const highest = draft.classes.reduce((m, c) => Math.max(m, c.order), 0);
  const order = ladder && !taken.has(ladder.order) ? ladder.order : Math.min(MAX_ORDER, highest + 1);
  // It starts with the subjects of the nearest class at the same stage (Class 12 takes Class 11's), else none.
  const band = bandOf(order);
  const near = [...draft.classes]
    .filter((c) => bandOf(c.order) === band)
    .sort((x, y) => Math.abs(x.order - order) - Math.abs(y.order - order))[0];
  const added: Class = { name: ladder?.name ?? name, order, sections: sectionNames(sections), subjects: near ? [...near.subjects] : [] };
  return { draft: { ...draft, classes: [...draft.classes, added].sort((x, y) => x.order - y.order) } };
}

export function removeClass(draft: TemplateDraft, className: string): TemplateDraft {
  return { ...draft, classes: draft.classes.filter((c) => c.name !== className) };
}

export function updateTerm(draft: TemplateDraft, index: number, patch: Partial<Term>): TemplateDraft {
  return { ...draft, terms: draft.terms.map((term, i) => (i === index ? { ...term, ...patch } : term)) };
}

/** Soft and hard problems with the terms. Hard ones stop Create. */
export function termProblems(draft: TemplateDraft) {
  const sum = draft.terms.reduce((n, term) => n + term.weightage, 0);
  return {
    sum,
    weightOff: draft.terms.length > 0 && sum !== 100,
    badDates: draft.terms.some((term) => !term.startDate || !term.endDate || term.endDate < term.startDate),
    emptyName: draft.terms.some((term) => !term.name.trim()),
  };
}

/** "Created 13 classes, 26 sections, … and a grading scale." */
export function createdMessage(out: ApplyTemplateOutput): string {
  const p = t.plural;
  const parts = [
    out.classes ? p(out.classes, "class", "classes") : null,
    out.sections ? p(out.sections, "section") : null,
    out.subjects ? p(out.subjects, "subject") : null,
    out.classSubjects ? p(out.classSubjects, "class subject") : null,
    out.terms ? p(out.terms, "term") : null,
    out.gradingScale ? t.created.gradingScale : null,
    out.passRule ? t.created.passRule : null,
  ].filter((x): x is string => Boolean(x));
  if (parts.length === 0) return t.created.nothing;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `${t.created.lead} ${list}.`;
}

/** "Creates N classes, …" for the apply bar. */
export function summaryParts(draft: TemplateDraft): string[] {
  const n = counts(draft);
  const p = t.plural;
  return [
    p(n.classes, "class", "classes"),
    p(n.sections, "section"),
    p(n.subjects, "subject"),
    p(n.classSubjects, "class subject"),
    p(n.terms, "term"),
  ];
}
