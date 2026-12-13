import { z } from "zod";

/**
 * SCHOOL TEMPLATES (ADR-087). A template is a recipe: a few answers become an
 * editable draft of classes, sections, subjects, subject types, terms, the
 * calendar, grading and fees. The school
 * changes the draft, then creates it in one go. Creating merges into what
 * exists (nothing is overwritten) and the school is not linked to the
 * template afterwards. A template never guesses a fee amount: the school types
 * them in the draft, or they come across from another branch.
 *
 * Shared by the web (to draw the draft) and the server (to check and create it).
 */

export const BOARDS = ["cbse", "icse", "state_wb", "other"] as const;
export type Board = (typeof BOARDS)[number];

/** The recipe for a school's own board: its record says "state", "ib" or "unaffiliated", which aren't recipes. */
export const boardOfSchool = (board: string | null | undefined): Board =>
  board === "state" ? "state_wb" : (BOARDS as readonly string[]).includes(board ?? "") ? (board as Board) : board ? "other" : "cbse";
/** What picking a recipe says about the school's record. "Other" could be any board, so it says nothing. */
export const schoolBoardOf = (board: Board): "cbse" | "icse" | "state" | null => (board === "state_wb" ? "state" : board === "other" ? null : board);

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

export const STREAMS = ["science", "commerce", "arts"] as const;
export type Stream = (typeof STREAMS)[number];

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
  /** What Classes 11 and 12 offer. Asked only when the school runs them. */
  streams: Stream[];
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
  streams: [...STREAMS],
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
    senior: ["English"],
  },
  icse: {
    pre: ["English", SECOND, "Mathematics", "EVS", "Art"],
    primary: ["English", SECOND, "Mathematics", "EVS", "Computer", "General Knowledge", "Art", "Physical Education"],
    middle: ["English", SECOND, "Mathematics", "Physics", "Chemistry", "Biology", "History & Civics", "Geography", "Computer", "Art"],
    secondary: ["English", SECOND, "Mathematics", "Physics", "Chemistry", "Biology", "History & Civics", "Geography", "Computer Applications", "Physical Education"],
    senior: ["English"],
  },
  state_wb: {
    pre: [SECOND, "English", "Mathematics", "EVS", "Art"],
    primary: [SECOND, "English", "Mathematics", "EVS", "Art", "Physical Education"],
    middle: [SECOND, "English", "Mathematics", "Science", "History", "Geography", "Art", "Physical Education"],
    secondary: [SECOND, "English", "Mathematics", "Physical Science", "Life Science", "History", "Geography", "Physical Education"],
    senior: [SECOND, "English"],
  },
  other: {
    pre: ["English", SECOND, "Mathematics", "EVS", "Art"],
    primary: ["English", SECOND, "Mathematics", "EVS", "Computer", "Art", "Physical Education"],
    middle: ["English", SECOND, "Mathematics", "Science", "Social Science", "Computer", "Art", "Physical Education"],
    secondary: ["English", SECOND, "Mathematics", "Science", "Social Science", "Computer", "Physical Education"],
    senior: ["English"],
  },
};

/**
 * Classes 11 and 12 on top of what everyone there takes. A student picks from
 * these, so every one is an elective: the school ticks who takes what later.
 */
const STREAM_SUBJECTS: Record<Stream, string[]> = {
  science: ["Physics", "Chemistry", "Mathematics", "Biology", "Computer Science"],
  commerce: ["Accountancy", "Business Studies", "Economics", "Mathematics"],
  arts: ["History", "Political Science", "Geography", "Economics"],
};

// ------------------------------------------------------------- subject types

/** The same three answers Exam setup asks for (ADR-055). A grade never counts: letters can't be added up. */
export type DraftSubjectType = { name: string; entered: "exam" | "term_grade"; marks: "number" | "grade"; counts: boolean };

export const STARTER_SUBJECT_TYPES: DraftSubjectType[] = [
  { name: "Main Subjects", entered: "exam", marks: "number", counts: true },
  { name: "Co-curricular", entered: "exam", marks: "grade", counts: false },
  { name: "Personality", entered: "term_grade", marks: "grade", counts: false },
];

/** The type a subject has when none is picked: the first one with exam marks that count. */
export const mainSubjectType = (types: readonly DraftSubjectType[]): DraftSubjectType =>
  types.find((t) => t.counts && t.entered === "exam") ?? types.find((t) => t.counts) ?? types[0]!;

// ------------------------------------------------------------------ calendar

export type DraftWeekDay = "working" | "half_day" | "weekend";
/** Index = weekday, 0 = Sunday, as the calendar stores it. */
export const DEFAULT_WEEK: readonly DraftWeekDay[] = ["weekend", "working", "working", "working", "working", "working", "half_day"];

/** The three days every school in India is closed, on the same date each year. */
const NATIONAL_DAYS = [
  ["01-26", "Republic Day"],
  ["08-15", "Independence Day"],
  ["10-02", "Gandhi Jayanti"],
] as const;

export function nationalHolidays(session: { startDate: string; endDate: string }): TemplateDraft["calendar"]["days"] {
  const out: TemplateDraft["calendar"]["days"] = [];
  for (let y = Number(session.startDate.slice(0, 4)); y <= Number(session.endDate.slice(0, 4)); y++) {
    for (const [day, name] of NATIONAL_DAYS) {
      const date = `${y}-${day}`;
      if (date >= session.startDate && date <= session.endDate) out.push({ from: date, to: date, dayType: "holiday", name });
    }
  }
  return out;
}

// ---------------------------------------------------------------------- fees

export const FEE_FREQUENCIES = ["monthly", "quarterly", "half_yearly", "term_wise", "once"] as const;
export type FeeFrequency = (typeof FEE_FREQUENCIES)[number];

/** Every school has these two; the rest are offered as suggestions. */
export const starterFees = (): TemplateDraft["fees"] => ({
  on: true,
  dueDay: 1,
  months: [],
  lateFee: null,
  types: [
    { name: "Tuition Fee", category: "regular", frequency: "monthly", whoPays: "everyone" },
    { name: "Admission Fee", category: "one_time", frequency: "once", whoPays: "new_students" },
  ],
  plans: [],
});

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

// ------------------------------------------------------------------ passing

/** 33% in every subject that counts, nothing more. */
export const PLAIN_PASS_RULE: TemplateDraft["passRule"] = {
  name: "",
  percent: 33,
  minSubjects: null,
  overallPercent: null,
  mustPass: [],
  failingGrades: [],
  grace: null,
  absentFailsPaper: true,
  exemptLeavesFullMarks: true,
};

/** What a rule is called when the school didn't name it. */
export const passRuleName = (p: Pick<TemplateDraft["passRule"], "name" | "percent">): string =>
  p.name.trim() || (p.percent === null ? "Pass each paper" : `Pass at ${p.percent}%`);

// ---------------------------------------------------------------- the draft

const isoDate = z.iso.date();
const weekSchema = z
  .array(z.enum(["working", "half_day", "weekend"]))
  .length(7)
  .refine((w) => w.some((d) => d !== "weekend"), "Pick at least one day the school is open.");
/** Rupees, to the paisa. */
const money = z.number().min(0).max(9_999_999).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Amounts go down to the paisa.");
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
        /** How much the term counts in the year's final result. Nothing to do with the term itself. */
        weightage: z.number().int().min(0).max(100),
      }),
    )
    .max(20),
  calendar: z.object({
    week: weekSchema,
    /** Parts of the year with a different week: "half-day Tuesdays from November". */
    weekChanges: z.array(z.object({ from: isoDate, to: isoDate, week: weekSchema }).refine((r) => r.from <= r.to, "A week change ends before it starts.")).max(20),
    days: z
      .array(
        z
          .object({
            from: isoDate,
            to: isoDate,
            dayType: z.enum(["holiday", "half_day", "exam_day"]),
            name: z.string().trim().min(1).max(255),
            /** A festival moved from another year: its date needs a look. */
            check: z.boolean().optional(),
          })
          .refine((d) => d.from <= d.to, "A holiday ends before it starts."),
      )
      .max(200),
  }),
  subjectTypes: z
    .array(
      z
        .object({
          name: z.string().trim().min(1).max(100),
          entered: z.enum(["exam", "term_grade"]),
          marks: z.enum(["number", "grade"]),
          counts: z.boolean(),
        })
        .refine((t) => t.marks === "number" || !t.counts, "A grade can't count toward the result."),
    )
    .min(1)
    .max(60)
    .refine((t) => new Set(t.map((x) => x.name.toLowerCase())).size === t.length, "Two subject types have the same name."),
  /** Subject name → subject type name. One not listed takes the main type. */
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
  /** Every field of a pass rule as Exam setup has it; subjects by name. */
  passRule: z.object({
    /** "" = named after its pass mark. */
    name: z.string().trim().max(100),
    /** null = each paper's own pass mark. */
    percent: z.number().min(0).max(100).nullable(),
    minSubjects: z.number().int().min(1).max(30).nullable(),
    overallPercent: z.number().min(0).max(100).nullable(),
    mustPass: z.array(z.string().trim().min(1).max(150)).max(30),
    failingGrades: z.array(z.string().trim().min(1).max(10)).max(20),
    grace: z
      .object({ perSubject: z.number().positive().max(999), total: z.number().positive().max(999) })
      .refine((g) => g.total >= g.perSubject, "Grace marks in all can't be less than for one subject.")
      .nullable(),
    absentFailsPaper: z.boolean(),
    exemptLeavesFullMarks: z.boolean(),
  }),
  fees: z.object({
    /** false = "set fees up later": nothing about fees is created. */
    on: z.boolean(),
    dueDay: z.number().int().min(1).max(31),
    /** Months charged, by place in the session (0 = its first month). Empty = every month. */
    months: z.array(z.number().int().min(0).max(35)).max(36),
    lateFee: z
      .object({
        gracePeriodDays: z.number().int().min(0).max(365),
        calculationType: z.enum(["flat", "per_day", "percentage"]),
        value: money,
        maxLateFee: money.nullable(),
        applyPer: z.enum(["month", "fee"]),
      })
      .nullable(),
    types: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(150),
          category: z.enum(["regular", "one_time", "optional", "fine", "refundable"]),
          shortCode: z.string().max(20).nullish(),
          description: z.string().max(255).nullish(),
          taxPercentage: z.number().min(0).max(100).nullish(),
          /** What a new amount of this type gets; a class's own line can differ. */
          frequency: z.enum(FEE_FREQUENCIES),
          whoPays: z.enum(["everyone", "new_students"]),
        }),
      )
      .max(60)
      .refine((t) => new Set(t.map((x) => x.name.toLowerCase())).size === t.length, "Two fee types have the same name."),
    plans: z
      .array(
        z.object({
          /** The draft class it belongs to, by name. */
          className: z.string().trim().min(1).max(100),
          name: z.string().trim().min(1).max(150),
          /** Sections it is for; empty = the whole class. */
          sections: z.array(z.string().trim().min(1).max(50)).max(60),
          lines: z
            .array(
              z.object({
                type: z.string().trim().min(1).max(150),
                frequency: z.enum(FEE_FREQUENCIES),
                whoPays: z.enum(["everyone", "new_students"]),
                amount: money,
                /** Amount of each period in order, null where it isn't charged. Left null when every charged period costs `amount`. */
                periods: z.array(money.nullable()).max(36).nullable(),
              }),
            )
            .max(60),
        }),
      )
      .max(300),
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
  calendar: z.boolean(),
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

/** What creating the draft's fees made. */
export const applyFeesOutputSchema = z.object({
  feeTypes: z.number().int(),
  plans: z.number().int(),
  /** Classes whose plan was left out, and why. */
  skipped: z.array(z.object({ name: z.string(), why: z.enum(["no_class", "has_plan", "sections"]) })),
});
export type ApplyFeesOutput = z.infer<typeof applyFeesOutputSchema>;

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
    const picks = c.band === "senior" ? [...new Set(a.streams.flatMap((s) => STREAM_SUBJECTS[s]))].filter((s) => !subjects.some((x) => same(x, s))) : [];
    return { name: c.name, order: c.order, sections: sectionNames(a.sectionsPerClass), subjects: [...subjects, ...picks], ...(picks.length ? { electives: picks } : {}) };
  });
  const subjects: string[] = [];
  for (const c of classes) for (const s of c.subjects) if (!subjects.includes(s)) subjects.push(s);
  return {
    board: a.board,
    classTeachers: a.classTeachers,
    subjects,
    classes,
    terms: termsFor(a.exams, session),
    calendar: { week: [...DEFAULT_WEEK], weekChanges: [], days: nationalHolidays(session) },
    subjectTypes: STARTER_SUBJECT_TYPES.map((t) => ({ ...t })),
    typeOf: Object.fromEntries(subjects.filter((s) => GRADED_ONLY_SUBJECTS.has(s)).map((s) => [s, "Co-curricular"])),
    grading: gradingPreset(a.board === "state_wb" ? "wb_7" : "cbse_9"),
    passRule: { ...PLAIN_PASS_RULE, percent: a.board === "state_wb" ? 25 : 33 },
    fees: starterFees(),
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
