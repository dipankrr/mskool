import { z } from "zod";

/**
 * SCHOOL TEMPLATES (ADR-087). A template is a recipe: a few answers become an
 * editable draft of classes, sections, subjects, terms and grading. The school
 * changes the draft, then creates it in one go. Creating merges into what
 * exists (nothing is overwritten) and the school is not linked to the
 * template afterwards. Fee amounts are never part of a template.
 *
 * Shared by the web (to draw the draft) and the server (to check and create it).
 */

export const BOARDS = ["cbse", "icse", "state_wb", "other"] as const;
export type Board = (typeof BOARDS)[number];

export const EXAM_PATTERNS = ["two_terms", "three_terms", "half_annual"] as const;
export type ExamPattern = (typeof EXAM_PATTERNS)[number];

/** Offered as suggestions; a school can type any other language. */
export const LANGUAGES = ["Hindi", "Bengali", "Sanskrit", "Urdu", "Nepali", "Odia", "Assamese", "Tamil", "Telugu", "Marathi", "Punjabi", "French"] as const;

/** A language only some classes study, by class `order`. */
export type ThirdLanguage = { name: string; from: number; to: number };

/** Every class a school can run, lowest first, with its sort key (Nursery −3 … Class 12). */
export const CLASS_LADDER: readonly { name: string; order: number; band: Band }[] = [
  { name: "Nursery", order: -3, band: "pre" },
  { name: "LKG", order: -2, band: "pre" },
  { name: "UKG", order: -1, band: "pre" },
  ...Array.from({ length: 12 }, (_, i) => ({
    name: `Class ${i + 1}`,
    order: i + 1,
    band: (i < 5 ? "primary" : i < 8 ? "middle" : i < 10 ? "secondary" : "senior") as Band,
  })),
];
export type Band = "pre" | "primary" | "middle" | "secondary" | "senior";
export const BAND_NAMES: Record<Band, string> = {
  pre: "Pre-primary",
  primary: "Primary",
  middle: "Middle",
  secondary: "Secondary",
  senior: "Senior secondary",
};

export type TemplateAnswers = {
  board: Board;
  /** Lowest and highest class, by `order`. */
  from: number;
  to: number;
  sectionsPerClass: number;
  /** The language studied besides English in every class. "" = none. */
  secondLanguage: string;
  /** null = the school doesn't teach one. Never assumed. */
  thirdLanguage: ThirdLanguage | null;
  exams: ExamPattern;
  classTeachers: boolean;
};

export const DEFAULT_TEMPLATE_ANSWERS: TemplateAnswers = {
  board: "cbse",
  from: -3,
  to: 10,
  sectionsPerClass: 2,
  secondLanguage: "Hindi",
  thirdLanguage: null,
  exams: "two_terms",
  classTeachers: true,
};

/** Subjects graded only (art, games) rather than counted in results. */
export const GRADED_ONLY_SUBJECTS = new Set(["Art", "Physical Education", "General Knowledge", "Music", "Work Education"]);

/** The second language a board's schools usually teach, until the school says otherwise. */
export const SECOND_LANGUAGE: Record<Board, string> = { cbse: "Hindi", icse: "Hindi", state_wb: "Bengali", other: "" };

/** Where the school's second language goes in a plan. */
const SECOND = "\u0000second";
type Plan = Record<Band, string[]>;
const PLANS: Record<Board, Plan> = {
  cbse: {
    pre: ["English", SECOND, "Mathematics", "EVS", "Art"],
    primary: ["English", SECOND, "Mathematics", "EVS", "Computer", "General Knowledge", "Art", "Physical Education"],
    middle: ["English", SECOND, "Mathematics", "Science", "Social Science", "Computer", "Art", "Physical Education"],
    secondary: ["English", SECOND, "Mathematics", "Science", "Social Science", "Computer", "Physical Education"],
    senior: ["English", "Physics", "Chemistry", "Mathematics", "Biology", "Computer Science", "Physical Education"],
  },
  icse: {
    pre: ["English", SECOND, "Mathematics", "EVS", "Art"],
    primary: ["English", SECOND, "Mathematics", "EVS", "Computer", "General Knowledge", "Art", "Physical Education"],
    middle: ["English", SECOND, "Mathematics", "Physics", "Chemistry", "Biology", "History & Civics", "Geography", "Computer", "Art"],
    secondary: ["English", SECOND, "Mathematics", "Physics", "Chemistry", "Biology", "History & Civics", "Geography", "Computer Applications", "Physical Education"],
    senior: ["English", "Physics", "Chemistry", "Mathematics", "Biology", "Computer Science", "Physical Education"],
  },
  state_wb: {
    pre: [SECOND, "English", "Mathematics", "EVS", "Art"],
    primary: [SECOND, "English", "Mathematics", "EVS", "Art", "Physical Education"],
    middle: [SECOND, "English", "Mathematics", "Science", "History", "Geography", "Art", "Physical Education"],
    secondary: [SECOND, "English", "Mathematics", "Physical Science", "Life Science", "History", "Geography", "Physical Education"],
    senior: [SECOND, "English", "Physics", "Chemistry", "Mathematics", "Biology"],
  },
  other: {
    pre: ["English", SECOND, "Mathematics", "EVS", "Art"],
    primary: ["English", SECOND, "Mathematics", "EVS", "Computer", "Art", "Physical Education"],
    middle: ["English", SECOND, "Mathematics", "Science", "Social Science", "Computer", "Art", "Physical Education"],
    secondary: ["English", SECOND, "Mathematics", "Science", "Social Science", "Computer", "Physical Education"],
    senior: ["English", "Physics", "Chemistry", "Mathematics", "Biology", "Computer Science"],
  },
};

// ------------------------------------------------------------- subject types

/** How a kind of subject is assessed, in the words a school uses. */
export const SUBJECT_KINDS = ["marks", "extra", "graded", "term_grade"] as const;
export type SubjectKind = (typeof SUBJECT_KINDS)[number];

export const STARTER_SUBJECT_TYPES: { name: string; kind: SubjectKind }[] = [
  { name: "Main Subjects", kind: "marks" },
  { name: "Co-curricular", kind: "graded" },
  { name: "Personality", kind: "term_grade" },
];

// ------------------------------------------------------------------- grading

export type DraftBand = { gradeLabel: string; minMarks: number; gradePoint: number | null; descriptor: string };

/** Why a scale can't be saved, or null. Bands run highest first; each starts at its `minMarks`. */
export function gradingProblem(bands: readonly DraftBand[]): "empty" | "label" | "duplicate" | "order" | "zero" | null {
  if (bands.length === 0) return "empty";
  if (bands.some((b) => !b.gradeLabel.trim())) return "label";
  if (new Set(bands.map((b) => b.gradeLabel.trim().toLowerCase())).size !== bands.length) return "duplicate";
  if (bands.some((b, i) => b.minMarks >= (i === 0 ? 100 : bands[i - 1]!.minMarks))) return "order";
  return bands[bands.length - 1]!.minMarks === 0 ? null : "zero";
}

// ---------------------------------------------------------------- the draft

const isoDate = z.iso.date();
export const templateDraftSchema = z.object({
  board: z.enum(BOARDS),
  classTeachers: z.boolean(),
  // Generous limits: a copied branch may be larger or numbered more oddly than any template.
  subjects: z.array(z.string().trim().min(1).max(150)).max(300),
  classes: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        order: z.number().int().min(-32768).max(32767),
        sections: z.array(z.string().trim().min(1).max(50)).min(1).max(60),
        subjects: z.array(z.string().trim().min(1).max(150)).max(300),
        /** Those of `subjects` a student picks rather than everyone taking. */
        electives: z.array(z.string().trim().min(1).max(150)).max(300).optional(),
      }),
    )
    .max(100),
  terms: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        startDate: isoDate,
        endDate: isoDate,
        weightage: z.number().int().min(0).max(100),
      }),
    )
    .max(20),
  subjectTypes: z
    .array(z.object({ name: z.string().trim().min(1).max(100), kind: z.enum(SUBJECT_KINDS) }))
    .min(1)
    .max(60)
    .refine((t) => new Set(t.map((x) => x.name.toLowerCase())).size === t.length, "Two subject types have the same name."),
  /** Subject name → subject type name. One not listed takes the first type. */
  typeOf: z.record(z.string(), z.string()),
  grading: z.object({
    name: z.string().trim().min(1).max(100),
    bands: z
      .array(
        z.object({
          gradeLabel: z.string().trim().min(1).max(10),
          minMarks: z.number().min(0).max(99.99),
          gradePoint: z.number().min(0).max(100).nullable(),
          descriptor: z.string().trim().max(100),
        }),
      )
      .max(40)
      .refine((b) => gradingProblem(b) === null, "The grades must run from 0 to 100 with no gaps."),
  }),
  passRule: z.object({
    /** null = each paper's own pass mark. */
    percent: z.number().min(0).max(100).nullable(),
    minSubjects: z.number().int().min(1).max(30).nullable(),
    overallPercent: z.number().min(0).max(100).nullable(),
    grace: z.object({ perSubject: z.number().positive(), total: z.number().positive() }).nullable(),
  }),
});
export type TemplateDraft = z.infer<typeof templateDraftSchema>;

export const applyTemplateOutputSchema = z.object({
  classes: z.number().int(),
  sections: z.number().int(),
  subjects: z.number().int(),
  classSubjects: z.number().int(),
  terms: z.number().int(),
  gradingScale: z.boolean(),
  passRule: z.boolean(),
});
export type ApplyTemplateOutput = z.infer<typeof applyTemplateOutputSchema>;

// ------------------------------------------------- copying another branch

/** A branch of the same trust whose setup can be copied. */
export const copySourceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  classes: z.number().int(),
  subjects: z.number().int(),
  feePlans: z.number().int(),
});
export type CopySource = z.infer<typeof copySourceSchema>;

export const copyDraftOutputSchema = z.object({ draft: templateDraftSchema });

export const copyFeesOutputSchema = z.object({
  feeTypes: z.number().int(),
  plans: z.number().int(),
  /** Classes of the other branch whose plan was left out, and why. */
  skipped: z.array(z.object({ name: z.string(), why: z.enum(["no_class", "has_plan", "sections"]) })),
});
export type CopyFeesOutput = z.infer<typeof copyFeesOutputSchema>;

export const sectionNames = (n: number) => "ABCDEFGHIJKL".slice(0, Math.max(1, Math.min(12, n))).split("");

/** Adds whole months to an ISO date, keeping the day where it can. */
function addMonths(iso: string, months: number): string {
  const [y, m] = iso.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + months, 1));
  return d.toISOString().slice(0, 10);
}
function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Terms for an exam pattern, cut from the session's own dates (months from its start). */
export function termsFor(exams: ExamPattern, session: { startDate: string; endDate: string }): TemplateDraft["terms"] {
  const cuts: { name: string; months: number; weightage: number }[] =
    exams === "three_terms"
      ? [
          { name: "Term 1", months: 4, weightage: 30 },
          { name: "Term 2", months: 4, weightage: 30 },
          { name: "Term 3", months: 4, weightage: 40 },
        ]
      : exams === "half_annual"
        ? [
            { name: "Half-yearly", months: 6, weightage: 40 },
            { name: "Annual", months: 6, weightage: 60 },
          ]
        : [
            { name: "Term 1", months: 6, weightage: 40 },
            { name: "Term 2", months: 6, weightage: 60 },
          ];
  let start = session.startDate;
  return cuts.map((c, i) => {
    const last = i === cuts.length - 1;
    const end = last ? session.endDate : dayBefore(addMonths(start, c.months));
    const term = { name: c.name, startDate: start, endDate: end, weightage: c.weightage };
    start = addMonths(start, c.months);
    return term;
  });
}

/** The recipe: answers → an editable draft. */
export function buildTemplateDraft(a: TemplateAnswers, session: { startDate: string; endDate: string }): TemplateDraft {
  const lo = Math.min(a.from, a.to);
  const hi = Math.max(a.from, a.to);
  const plan = PLANS[a.board];
  const second = a.secondLanguage.trim();
  const third = a.thirdLanguage?.name.trim() ? a.thirdLanguage : null;
  const same = (x: string, y: string) => x.toLowerCase() === y.toLowerCase();
  const classes = CLASS_LADDER.filter((c) => c.order >= lo && c.order <= hi).map((c) => {
    const subjects = plan[c.band].flatMap((s) => (s !== SECOND ? [s] : second ? [second] : []));
    const inThird = third && c.order >= Math.min(third.from, third.to) && c.order <= Math.max(third.from, third.to);
    if (inThird && !subjects.some((s) => same(s, third.name.trim()))) subjects.splice(2, 0, third.name.trim());
    return { name: c.name, order: c.order, sections: sectionNames(a.sectionsPerClass), subjects };
  });
  const subjects: string[] = [];
  for (const c of classes) for (const s of c.subjects) if (!subjects.includes(s)) subjects.push(s);
  return {
    board: a.board,
    classTeachers: a.classTeachers,
    subjects,
    classes,
    terms: termsFor(a.exams, session),
    subjectTypes: STARTER_SUBJECT_TYPES.map((t) => ({ ...t })),
    typeOf: Object.fromEntries(subjects.filter((s) => GRADED_ONLY_SUBJECTS.has(s)).map((s) => [s, "Co-curricular"])),
    grading: gradingPreset(a.board === "state_wb" ? "wb_7" : "cbse_9"),
    passRule: { percent: a.board === "state_wb" ? 25 : 33, minSubjects: null, overallPercent: null, grace: null },
  };
}

export function bandOf(order: number): Band {
  return CLASS_LADDER.find((c) => c.order === order)?.band ?? (order <= 0 ? "pre" : order > 10 ? "senior" : "primary");
}

const band = (gradeLabel: string, minMarks: number, gradePoint: number | null, descriptor: string): DraftBand => ({ gradeLabel, minMarks, gradePoint, descriptor });

/** Scales to start from. Every one can be changed in the draft. */
export const GRADING_PRESETS = {
  cbse_9: {
    name: "8-grade (A1 to E)",
    bands: [
      band("A1", 91, 10, "Outstanding"),
      band("A2", 81, 9, "Excellent"),
      band("B1", 71, 8, "Very good"),
      band("B2", 61, 7, "Good"),
      band("C1", 51, 6, "Above average"),
      band("C2", 41, 5, "Average"),
      band("D", 33, 4, "Pass"),
      band("E", 0, 0, "Needs improvement"),
    ],
  },
  wb_7: {
    name: "7-grade (AA to D)",
    bands: [
      band("AA", 90, null, "Outstanding"),
      band("A+", 80, null, "Excellent"),
      band("A", 60, null, "Very good"),
      band("B+", 45, null, "Good"),
      band("B", 35, null, "Satisfactory"),
      band("C", 25, null, "Marginal"),
      band("D", 0, null, "Disqualified"),
    ],
  },
  five: {
    name: "5-grade (A to E)",
    bands: [
      band("A", 80, null, "Excellent"),
      band("B", 60, null, "Good"),
      band("C", 45, null, "Average"),
      band("D", 33, null, "Pass"),
      band("E", 0, null, "Needs improvement"),
    ],
  },
} satisfies Record<string, { name: string; bands: DraftBand[] }>;
export type GradingPreset = keyof typeof GRADING_PRESETS;

/** A fresh copy of a preset, safe to edit. */
export const gradingPreset = (key: GradingPreset): TemplateDraft["grading"] => ({
  name: GRADING_PRESETS[key].name,
  bands: GRADING_PRESETS[key].bands.map((b) => ({ ...b })),
});

// ------------------------------------------- moving terms into another session

type Dates = { startDate: string; endDate: string };
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** The same day of the session in another session: 1 Oct stays 1 Oct when both start on 1 Apr. */
export function shiftDate(date: string, from: Pick<Dates, "startDate">, to: Pick<Dates, "startDate">): string {
  if (from.startDate.slice(5) !== to.startDate.slice(5)) {
    return new Date(ms(date) + ms(to.startDate) - ms(from.startDate)).toISOString().slice(0, 10);
  }
  const year = Number(date.slice(0, 4)) + Number(to.startDate.slice(0, 4)) - Number(from.startDate.slice(0, 4));
  // 29 Feb in a year without one.
  if (date.slice(5) === "02-29" && new Date(Date.UTC(year, 1, 29)).getUTCMonth() !== 1) return `${year}-02-28`;
  return `${year}${date.slice(4)}`;
}

/**
 * Terms moved into the new session; the last one ends with it. Ones that fall
 * outside it (a shorter session) give way to two even terms. Overlaps come
 * across as they are: the draft points them out for the school to settle.
 */
export function moveTerms(list: TemplateDraft["terms"], from: Dates, to: Dates): TemplateDraft["terms"] {
  const moved = list.map((t, i) => ({
    ...t,
    startDate: i === 0 && t.startDate === from.startDate ? to.startDate : shiftDate(t.startDate, from, to),
    endDate: i === list.length - 1 && t.endDate === from.endDate ? to.endDate : shiftDate(t.endDate, from, to),
  }));
  const fits = moved.every((t) => t.startDate >= to.startDate && t.endDate <= to.endDate && t.endDate >= t.startDate);
  return fits && moved.length > 0 ? moved : termsFor("two_terms", to);
}
