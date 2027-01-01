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

// ------------------------------------------------------------ naming classes

const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
const plainName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * One key for the ways a class is written: "Class 1", "Grade I", "1st" and "1"
 * are one class; "Class 2" never is LKG, whatever number each sits at.
 */
export function classKey(name: string): string {
  const bare = plainName(name).replace(/^(class|grade|std\.?|standard)\s*/, "").replace(/^(\d+)(st|nd|rd|th)\b/, "$1");
  const [first = "", ...rest] = bare.split(" ");
  const roman = ROMAN.indexOf(first);
  return [roman >= 0 ? String(roman + 1) : first, ...rest].join(" ") || plainName(name);
}

/** Where a class stands on the way up the school, when its name says so: before Nursery is below -3. */
export function classRank(name: string): number | null {
  const key = classKey(name);
  if (/^(play ?(group|school|way)|toddlers?|day ?care)\b/.test(key)) return -5;
  if (/^pre[- ]?(nursery|kg|lkg)\b/.test(key)) return -4;
  if (/^(nursery|nur)\b/.test(key)) return -3;
  if (/^(lkg|l\.k\.g|kg ?1|lower kg)\b/.test(key)) return -2;
  if (/^(ukg|u\.k\.g|kg ?2|upper kg)\b/.test(key)) return -1;
  const n = /^(\d{1,2})\b/.exec(key);
  return n && Number(n[1]) >= 1 && Number(n[1]) <= 12 ? Number(n[1]) : null;
}

type ClassRow = { id: string; name: string; order: number };
type ClassWanted = { name: string; order: number };

/** Draft class name → the class the school already has for it. Each is taken once. */
export function matchClasses(existing: readonly ClassRow[], wanted: readonly ClassWanted[]): Map<string, string> {
  const free = new Set(existing.map((e) => e.id));
  const out = new Map<string, string>();
  for (const by of [plainName, classKey]) {
    for (const w of wanted) {
      if (out.has(w.name)) continue;
      const have = existing.find((e) => free.has(e.id) && by(e.name) === by(w.name));
      if (!have) continue;
      out.set(w.name, have.id);
      free.delete(have.id);
    }
  }
  return out;
}

/**
 * Which classes to make and at what position. New ones keep the draft's
 * position where it falls right; a school that numbered its own (Nursery 1,
 * LKG 2, UKG 3, Class 1 4) gets Class 2 at 5. `moves` are the school's own
 * classes pushed up to make room, always upwards.
 */
export function placeClasses(existing: readonly ClassRow[], wanted: readonly ClassWanted[]) {
  const match = matchClasses(existing, wanted);
  type Item = { id: string | null; name: string; order: number; rank: number | null };
  const items: Item[] = [...existing].sort((a, b) => a.order - b.order).map((e) => ({ ...e, rank: classRank(e.name) }));
  let before: Item | null = null;
  for (const w of [...wanted].sort((a, b) => a.order - b.order)) {
    const id = match.get(w.name);
    if (id) {
      before = items.find((x) => x.id === id)!;
      continue;
    }
    const item: Item = { id: null, name: w.name, order: w.order, rank: classRank(w.name) };
    const { rank } = item;
    let at = -1;
    if (rank !== null && items.some((x) => x.rank !== null)) {
      const below = items.reduce((last, x, i) => (x.rank !== null && x.rank < rank ? i : last), -1);
      at = below >= 0 ? below + 1 : items.findIndex((x) => x.rank !== null && x.rank > rank);
    } else if (before) at = items.indexOf(before) + 1;
    else at = items.findIndex((x) => x.order > w.order);
    items.splice(at < 0 ? items.length : at, 0, item);
    before = item;
  }
  const fresh: ClassWanted[] = [];
  const moves: { id: string; order: number }[] = [];
  let last: number | null = null;
  items.forEach((x, i) => {
    let order = x.order;
    if (x.id === null) {
      const next = items.slice(i + 1).find((y) => y.id !== null)?.order;
      const fits = (last === null || order > last) && (next === undefined || order < next);
      if (!fits) order = last !== null ? last + 1 : next! - 1;
      fresh.push({ name: x.name, order });
    } else if (last !== null && order <= last) {
      order = last + 1;
      moves.push({ id: x.id, order });
    }
    last = order;
  });
  return { match, fresh, moves };
}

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
    { name: "Admission Fee", category: "one_time", frequency: "once", whoPays: "new_students", partOfAdmission: true },
  ],
  plans: [],
});

// ------------------------------------------------------------------- grading

export type DraftBand = { gradeLabel: string; minMarks: number; gradePoint: number | null; descriptor: string };

const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

/** Why a scale can't be saved, or null. Bands run highest first; each starts at its `minMarks`. */
export function gradingProblem(bands: readonly DraftBand[]): "empty" | "label" | "duplicate" | "order" | "zero" | "decimals" | "point" | null {
  if (bands.length === 0) return "empty";
  if (bands.some((b) => !b.gradeLabel.trim())) return "label";
  if (new Set(bands.map((b) => b.gradeLabel.trim())).size !== bands.length) return "duplicate";
  if (bands.some((b) => !twoDecimals(b.minMarks))) return "decimals";
  if (bands.some((b) => b.gradePoint !== null && (b.gradePoint > 99.99 || !twoDecimals(b.gradePoint)))) return "point";
  // The top grade may be for full marks alone.
  if (bands.some((b, i) => (i === 0 ? b.minMarks > 100 : b.minMarks >= bands[i - 1]!.minMarks))) return "order";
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

/**
 * Ways to make the year's result: by the terms' weights, each counted term the
 * same, the last term alone, or not chosen yet (the first publish asks then).
 */
export const FINAL_BY = ["weighted", "average", "last", "later"] as const;
export type FinalBy = (typeof FINAL_BY)[number];

const isoDate = z.iso.date();
const weekSchema = z
  .array(z.enum(["working", "half_day", "weekend"]))
  .length(7)
  .refine((w) => w.some((d) => d !== "weekend"), "Pick at least one day the school is open.");
/** What a fee costs in each period, when it isn't the same all year. */
type Periods = (number | null)[];

/** Charged in most of the year, so a period nobody priced is charged too. */
export const mostlyCharged = (periods: Periods): boolean => periods.filter((p) => p !== null).length * 2 > periods.length;

/**
 * Period prices for a year cut into `n` periods. Ones that no longer exist go;
 * new ones are charged only if the fee is charged most of the year, so an exam
 * fee taken twice never turns into one taken every month.
 */
export function fitPeriods(periods: Periods, n: number, amount: number): Periods {
  if (periods.length === n) return periods;
  const rest = mostlyCharged(periods) ? amount : null;
  return Array.from({ length: n }, (_, i) => (i < periods.length ? periods[i]! : rest));
}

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
        /** Nobody in it passes or fails: marks and grades only. */
        noPassFail: z.boolean().optional(),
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
  /** How the year's result is made. Left out = by the terms' weights, as drafts saved before the question are. */
  finalBy: z.enum(FINAL_BY).optional(),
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
          minMarks: z.number().min(0).max(100),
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
          /** Prints with the admission fees on the admission slip (ADR-133). */
          partOfAdmission: z.boolean().optional(),
          /** What a new amount of this type gets; a class's own line can differ. */
          frequency: z.enum(FEE_FREQUENCIES),
          whoPays: z.enum(["everyone", "new_students"]),
          /** What it was before "only some students", so switching back restores it. */
          was: z.enum(["regular", "one_time", "optional", "fine", "refundable"]).optional(),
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
                /** Due dates somebody set by hand, period by period; null where the usual one holds. */
                dueDates: z.array(isoDate.nullable()).max(36).nullish(),
                /** A once-only fee's printed parts. Only kept while they add up to `amount`. */
                breakup: z.array(z.object({ name: z.string().trim().min(1).max(60), amount: money })).max(30).optional(),
                /** Prices of months switched off in the draft, by place, so switching one back on restores it. */
                off: z.record(z.string(), money.nullable()).optional(),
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

export const copyDraftOutputSchema = z.object({
  draft: templateDraftSchema,
  /** What this branch has that a copy can't bring, in plain words. */
  left: z.array(z.string()),
});

/** What creating the draft's fees made. */
export const applyFeesOutputSchema = z.object({
  feeTypes: z.number().int(),
  plans: z.number().int(),
  /** Classes whose plan was left out, and why. */
  skipped: z.array(z.object({ name: z.string(), why: z.enum(["no_class", "has_plan", "sections", "optional"]) })),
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

/** Terms for an exam pattern, sharing out the session's own months: 12 makes 6 and 6, or 4, 4 and 4. */
export function termsFor(exams: ExamPattern, session: { startDate: string; endDate: string }): TemplateDraft["terms"] {
  const pattern: { name: string; weightage: number }[] =
    exams === "three_terms"
      ? [
          { name: "Term 1", weightage: 30 },
          { name: "Term 2", weightage: 30 },
          { name: "Term 3", weightage: 40 },
        ]
      : exams === "half_annual"
        ? [
            { name: "Half-yearly", weightage: 40 },
            { name: "Annual", weightage: 60 },
          ]
        : [
            { name: "Term 1", weightage: 40 },
            { name: "Term 2", weightage: 60 },
          ];
  const at = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));
  const months = at(session.endDate) - at(session.startDate) + 1;
  // A session of a month or two can't hold them all.
  const cuts = months >= pattern.length ? pattern : [{ name: "Term 1", weightage: 100 }];
  const starts = cuts.map((_, i) => (i === 0 ? session.startDate : addMonths(session.startDate, Math.round((i * months) / cuts.length))));
  return cuts.map((c, i) => ({
    name: c.name,
    startDate: starts[i]!,
    endDate: i === cuts.length - 1 ? session.endDate : dayBefore(starts[i + 1]!),
    weightage: c.weightage,
  }));
}

/** The recipe: answers → an editable draft. */
export function buildTemplateDraft(a: TemplateAnswers, session: { startDate: string; endDate: string }): TemplateDraft {
  const lo = Math.min(a.from, a.to);
  const hi = Math.max(a.from, a.to);
  const plan = PLANS[a.board];
  const second = a.secondLanguage.trim();
  const third = a.thirdLanguage?.name.trim() ? a.thirdLanguage : null;
  const same = (x: string, y: string) => x.toLowerCase() === y.toLowerCase();
  // "english" typed as the second language is the English already there.
  const known = [...new Set(CLASS_LADDER.flatMap((c) => plan[c.band]))].filter((s) => s !== SECOND);
  const named = (x: string) => known.find((s) => same(s, x)) ?? x;
  const classes = CLASS_LADDER.filter((c) => c.order >= lo && c.order <= hi).map((c) => {
    const subjects = [...new Set(plan[c.band].flatMap((s) => (s !== SECOND ? [s] : second ? [named(second)] : [])))];
    const inThird = third && c.order >= Math.min(third.from, third.to) && c.order <= Math.max(third.from, third.to);
    if (inThird && !subjects.some((s) => same(s, third.name.trim()))) subjects.splice(2, 0, same(third.name.trim(), second) ? named(second) : named(third.name.trim()));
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
 * The same date of the year in another session: Christmas is 25 December
 * whenever the session starts. One the session doesn't reach falls outside it.
 */
export function sameDayIn(date: string, to: Dates): string {
  const first = Number(to.startDate.slice(0, 4));
  for (let year = first; year <= Number(to.endDate.slice(0, 4)); year++) {
    const leap = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1;
    const out = `${year}${date.slice(5) === "02-29" && !leap ? "-02-28" : date.slice(4)}`;
    if (out >= to.startDate) return out;
  }
  return `${first}${date.slice(4)}`;
}

/** Is a named day of the calendar in force on this date? An exam or half day covers only the days the school is open. */
export function coversDay(day: { from: string; to: string; dayType: string }, iso: string, open: boolean): boolean {
  if (iso < day.from || iso > day.to) return false;
  return open || day.dayType === "holiday" || day.from === day.to;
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
