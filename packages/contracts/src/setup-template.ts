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

export const THIRD_LANGUAGES = ["sanskrit", "bengali", "none"] as const;
export type ThirdLanguage = (typeof THIRD_LANGUAGES)[number];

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
  thirdLanguage: ThirdLanguage;
  exams: ExamPattern;
  classTeachers: boolean;
};

export const DEFAULT_TEMPLATE_ANSWERS: TemplateAnswers = {
  board: "cbse",
  from: -3,
  to: 10,
  sectionsPerClass: 2,
  thirdLanguage: "sanskrit",
  exams: "two_terms",
  classTeachers: true,
};

/** Subjects graded only (art, games) rather than counted in results. */
export const GRADED_ONLY_SUBJECTS = new Set(["Art", "Physical Education", "General Knowledge", "Music", "Work Education"]);

type Plan = Record<Band, string[]>;
const PLANS: Record<Board, Plan> = {
  cbse: {
    pre: ["English", "Hindi", "Mathematics", "EVS", "Art"],
    primary: ["English", "Hindi", "Mathematics", "EVS", "Computer", "General Knowledge", "Art", "Physical Education"],
    middle: ["English", "Hindi", "Mathematics", "Science", "Social Science", "Computer", "Art", "Physical Education"],
    secondary: ["English", "Hindi", "Mathematics", "Science", "Social Science", "Computer", "Physical Education"],
    senior: ["English", "Physics", "Chemistry", "Mathematics", "Biology", "Computer Science", "Physical Education"],
  },
  icse: {
    pre: ["English", "Hindi", "Mathematics", "EVS", "Art"],
    primary: ["English", "Hindi", "Mathematics", "EVS", "Computer", "General Knowledge", "Art", "Physical Education"],
    middle: ["English", "Hindi", "Mathematics", "Physics", "Chemistry", "Biology", "History & Civics", "Geography", "Computer", "Art"],
    secondary: ["English", "Hindi", "Mathematics", "Physics", "Chemistry", "Biology", "History & Civics", "Geography", "Computer Applications", "Physical Education"],
    senior: ["English", "Physics", "Chemistry", "Mathematics", "Biology", "Computer Science", "Physical Education"],
  },
  state_wb: {
    pre: ["Bengali", "English", "Mathematics", "EVS", "Art"],
    primary: ["Bengali", "English", "Mathematics", "EVS", "Art", "Physical Education"],
    middle: ["Bengali", "English", "Mathematics", "Science", "History", "Geography", "Art", "Physical Education"],
    secondary: ["Bengali", "English", "Mathematics", "Physical Science", "Life Science", "History", "Geography", "Physical Education"],
    senior: ["Bengali", "English", "Physics", "Chemistry", "Mathematics", "Biology"],
  },
  other: {
    pre: ["English", "Mathematics", "EVS", "Art"],
    primary: ["English", "Mathematics", "EVS", "Computer", "Art", "Physical Education"],
    middle: ["English", "Mathematics", "Science", "Social Science", "Computer", "Art", "Physical Education"],
    secondary: ["English", "Mathematics", "Science", "Social Science", "Computer", "Physical Education"],
    senior: ["English", "Physics", "Chemistry", "Mathematics", "Biology", "Computer Science"],
  },
};
const THIRD: Record<ThirdLanguage, string | null> = { sanskrit: "Sanskrit", bengali: "Bengali", none: null };

// ---------------------------------------------------------------- the draft

const isoDate = z.iso.date();
export const templateDraftSchema = z.object({
  board: z.enum(BOARDS),
  classTeachers: z.boolean(),
  subjects: z.array(z.string().trim().min(1).max(150)).max(60),
  classes: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        order: z.number().int().min(-10).max(20),
        sections: z.array(z.string().trim().min(1).max(50)).min(1).max(12),
        subjects: z.array(z.string().trim().min(1).max(150)).max(60),
      }),
    )
    .max(25),
  terms: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        startDate: isoDate,
        endDate: isoDate,
        weightage: z.number().int().min(0).max(100),
      }),
    )
    .max(4),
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
  const third = THIRD[a.thirdLanguage];
  const classes = CLASS_LADDER.filter((c) => c.order >= lo && c.order <= hi).map((c) => {
    const subjects = [...plan[c.band]];
    if (c.band === "middle" && third && !subjects.includes(third)) subjects.splice(2, 0, third);
    return { name: c.name, order: c.order, sections: sectionNames(a.sectionsPerClass), subjects };
  });
  const subjects: string[] = [];
  for (const c of classes) for (const s of c.subjects) if (!subjects.includes(s)) subjects.push(s);
  return { board: a.board, classTeachers: a.classTeachers, subjects, classes, terms: termsFor(a.exams, session) };
}

export function bandOf(order: number): Band {
  return CLASS_LADDER.find((c) => c.order === order)?.band ?? (order <= 0 ? "pre" : order > 10 ? "senior" : "primary");
}

/** The default grading scale (CBSE 9-point). A band runs from its min up to the next band's min, as the exams desk stores them. */
export const STARTER_GRADING = [
  { gradeLabel: "A1", minMarks: "91", maxMarks: "100", gradePoint: "10", descriptor: "Outstanding" },
  { gradeLabel: "A2", minMarks: "81", maxMarks: "91", gradePoint: "9", descriptor: "Excellent" },
  { gradeLabel: "B1", minMarks: "71", maxMarks: "81", gradePoint: "8", descriptor: "Very good" },
  { gradeLabel: "B2", minMarks: "61", maxMarks: "71", gradePoint: "7", descriptor: "Good" },
  { gradeLabel: "C1", minMarks: "51", maxMarks: "61", gradePoint: "6", descriptor: "Above average" },
  { gradeLabel: "C2", minMarks: "41", maxMarks: "51", gradePoint: "5", descriptor: "Average" },
  { gradeLabel: "D", minMarks: "33", maxMarks: "41", gradePoint: "4", descriptor: "Pass" },
  { gradeLabel: "E", minMarks: "0", maxMarks: "33", gradePoint: "0", descriptor: "Needs improvement" },
] as const;
