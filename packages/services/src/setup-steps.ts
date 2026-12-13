import type { SetupAnswersInput, SetupModuleKey, SetupStep, SetupStepState } from "@repo/contracts";

/**
 * THE SETUP STEPS (ADR-087), as pure rules over facts read from the school's
 * records. Kept apart from the queries so the rules can be unit-tested.
 *
 * A step is "done" only when the records say so. "def" means a sensible
 * default already covers it: shown, never counted. A step whose `needs`
 * aren't settled waits; the first step to do in the whole list is "next".
 */

export type SetupFacts = {
  session: { id: string; name: string; startDate: string; endDate: string; onMskoolFrom: string | null } | null;
  answered: boolean;
  /** Already marking attendance or billing in this session. */
  live: boolean;
  answers: SetupAnswersInput;
  school: { phone: boolean; address: boolean; admissionFormatSet: boolean; classTeachersEnabled: boolean };
  termCount: number;
  classCount: number;
  classesNoSection: number;
  subjectCount: number;
  classesNoSubjects: number;
  hasCalendar: boolean;
  /** People besides the admins and the principal who run the school. */
  staffCount: number;
  staffWithLogin: number;
  studentCount: number;
  sectionCount: number;
  teachingPairs: number;
  teachingPairsNoTeacher: number;
  sectionsNoClassTeacher: number;
  feeHeadCount: number;
  classesNoFeePlan: number;
  feePlans: number;
  feePlansBilling: number;
  feeSettingsSaved: boolean;
  takenBeforeCount: number;
  receiptNumberSet: boolean;
  oldDuesStudents: number;
  subjectTypeCount: number;
  gradingScaleCount: number;
  passRuleCount: number;
  reportCardDesigns: number;
};

type Base = { state: "done" | "todo" | "def"; fact: string; warn?: boolean };

type StepDef = {
  key: string;
  module: SetupModuleKey;
  title: string;
  needs?: string[];
  midYear?: boolean;
  optional?: boolean;
  later?: boolean;
  /** Offered as next ahead of earlier steps while it is to do. */
  first?: boolean;
  show?: (f: SetupFacts) => boolean;
  base: (f: SetupFacts) => Base;
};

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** The school joined after the session started. */
export function isMidYear(f: Pick<SetupFacts, "session">): boolean {
  const s = f.session;
  return Boolean(s?.onMskoolFrom && s.onMskoolFrom > s.startDate);
}

export const SETUP_STEPS: StepDef[] = [
  // School details
  {
    key: "school.details",
    module: "school",
    title: "School details",
    base: (f) =>
      f.school.phone && f.school.address
        ? { state: "done", fact: "Phone and address are set" }
        : { state: "todo", fact: !f.school.phone && !f.school.address ? "No phone or address yet" : !f.school.phone ? "No phone number yet" : "No address yet" },
  },
  {
    key: "school.admissionNumbers",
    module: "school",
    title: "Admission numbers",
    base: (f) =>
      f.school.admissionFormatSet
        ? { state: "done", fact: "Your own format is set" }
        : { state: "def", fact: "Numbered 1, 2, 3… for new admissions" },
  },

  // Session and classes
  {
    key: "session.create",
    module: "session",
    title: "Session",
    first: true,
    base: (f) =>
      f.session
        ? { state: "done", fact: `${f.session.name} · ${day(f.session.startDate)} to ${day(f.session.endDate)}` }
        : { state: "todo", fact: "No session yet" },
  },
  {
    key: "session.firstDay",
    module: "session",
    title: "Where your school is now",
    needs: ["session.create"],
    first: true,
    base: (f) =>
      f.answered
        ? {
            state: "done",
            fact: isMidYear(f) ? `First day on mskool: ${day(f.session!.onMskoolFrom!)}` : "Starting with the session",
          }
        : { state: "todo", fact: "A few questions decide which steps you'll see" },
  },
  {
    key: "session.classes",
    module: "session",
    title: "Classes",
    base: (f) =>
      f.classCount > 0 ? { state: "done", fact: n(f.classCount, "class", "classes") } : { state: "todo", fact: "No classes yet" },
  },
  {
    key: "session.sections",
    module: "session",
    title: "Sections",
    needs: ["session.create", "session.classes"],
    base: (f) =>
      f.classCount > 0 && f.classesNoSection === 0
        ? { state: "done", fact: n(f.sectionCount, "section") }
        : { state: "todo", fact: f.classCount === 0 ? "Add classes first" : `${n(f.classesNoSection, "class", "classes")} without a section`, warn: f.sectionCount > 0 },
  },
  {
    key: "session.terms",
    module: "session",
    title: "Terms",
    needs: ["session.create"],
    base: (f) => (f.termCount > 0 ? { state: "done", fact: n(f.termCount, "term") } : { state: "todo", fact: "No terms yet" }),
  },
  {
    key: "session.subjects",
    module: "session",
    title: "Subjects",
    base: (f) =>
      f.subjectCount > 0 ? { state: "done", fact: n(f.subjectCount, "subject") } : { state: "todo", fact: "No subjects yet" },
  },
  {
    key: "session.classSubjects",
    module: "session",
    title: "Subjects for each class",
    needs: ["session.sections", "session.subjects"],
    base: (f) =>
      f.classCount > 0 && f.classesNoSubjects === 0
        ? { state: "done", fact: "Every class has its subjects" }
        : { state: "todo", fact: f.classCount === 0 ? "Add classes first" : `${n(f.classesNoSubjects, "class", "classes")} without subjects`, warn: f.classesNoSubjects < f.classCount },
  },
  {
    key: "session.calendar",
    module: "session",
    title: "Holidays and working days",
    needs: ["session.create"],
    base: (f) =>
      f.hasCalendar
        ? { state: "done", fact: "Calendar is set" }
        : { state: "todo", fact: "Working days and holidays not set yet" },
  },

  // People
  {
    key: "people.teachers",
    module: "people",
    title: "Teachers",
    base: (f) =>
      f.staffCount > 0
        ? { state: "done", fact: n(f.staffCount, "staff member") }
        : { state: "todo", fact: "No one added yet" },
  },
  {
    key: "people.students",
    module: "people",
    title: "Bring in your students",
    needs: ["session.sections"],
    base: (f) =>
      f.studentCount > 0
        ? { state: "done", fact: n(f.studentCount, "student") }
        : { state: "todo", fact: "One Excel file or type them in: students, guardians, sections" },
  },
  {
    key: "people.subjectTeachers",
    module: "people",
    title: "Subject teachers",
    needs: ["people.teachers", "session.classSubjects"],
    base: (f) =>
      f.teachingPairs > 0 && f.teachingPairsNoTeacher === 0
        ? { state: "done", fact: "Every subject in every section has a teacher" }
        : { state: "todo", fact: `${f.teachingPairsNoTeacher} of ${f.teachingPairs} section subjects without a teacher`, warn: f.teachingPairsNoTeacher < f.teachingPairs },
  },
  {
    key: "people.classTeachers",
    module: "people",
    title: "Class teachers",
    needs: ["people.teachers", "session.sections"],
    show: (f) => f.school.classTeachersEnabled,
    base: (f) =>
      f.sectionCount > 0 && f.sectionsNoClassTeacher === 0
        ? { state: "done", fact: "Every section has a class teacher" }
        : { state: "todo", fact: `${n(f.sectionsNoClassTeacher, "section")} without a class teacher` },
  },

  // Before mskool: what came before the first day. Money steps also show for a
  // school that started with the session but answered yes (fees taken in March).
  {
    key: "before.oldDues",
    module: "before",
    title: "Old dues",
    midYear: true,
    needs: ["people.students"],
    show: (f) => (isMidYear(f) ? f.answers.oldDues !== "no" : f.answers.oldDues === "yes" || f.answers.oldDues === "unsure"),
    base: (f) =>
      f.oldDuesStudents > 0
        ? { state: "done", fact: `${n(f.oldDuesStudents, "student")} owe money from before mskool` }
        : { state: "todo", fact: "What families owed before mskool, so it's collected with the rest" },
  },
  {
    key: "before.feesTaken",
    module: "before",
    title: "Fees taken before mskool",
    midYear: true,
    needs: ["fees.heads"],
    show: (f) => f.answers.feesCollected === "yes",
    base: (f) =>
      f.takenBeforeCount > 0
        ? { state: "done", fact: `${n(f.takenBeforeCount, "fee type")} won't be billed again` }
        : { state: "todo", fact: "Pick the fees you already collected, so they aren't billed again", warn: true },
  },
  {
    key: "before.attendance",
    module: "before",
    title: "Attendance before your first day",
    midYear: true,
    show: (f) => isMidYear(f),
    later: true,
    base: (f) =>
      f.answers.attendanceBefore === "totals"
        ? { state: "todo", fact: "Bringing in totals per term comes in the next release" }
        : f.answers.attendanceBefore === "mark"
          ? { state: "def", fact: "You mark those days yourself, from the attendance register" }
        : { state: "def", fact: "Left out: report cards show “—” for those days" },
  },
  {
    key: "before.termOneMarks",
    module: "before",
    title: "Term 1 marks",
    midYear: true,
    later: true,
    show: (f) => isMidYear(f) && f.answers.examHeld === "yes",
    base: (f) =>
      f.answers.termOneMarks === "never"
        ? { state: "def", fact: "Final results use Term 2 alone" }
        : { state: "todo", fact: "Paste a class at a time comes in the next release; enter per paper meanwhile" },
  },

  // Fees
  {
    key: "fees.settings",
    module: "fees",
    title: "Months and due day",
    needs: ["session.create"],
    base: (f) =>
      f.feeSettingsSaved
        ? { state: "done", fact: "Months and due day are set" }
        : { state: "def", fact: "Every month, due on the 1st" },
  },
  {
    key: "fees.heads",
    module: "fees",
    title: "Fee types",
    needs: ["session.create"],
    base: (f) =>
      f.feeHeadCount > 0 ? { state: "done", fact: n(f.feeHeadCount, "fee type") } : { state: "todo", fact: "Tuition, admission, exam fee…" },
  },
  {
    key: "fees.plans",
    module: "fees",
    title: "Fee plans",
    needs: ["fees.heads", "session.sections"],
    base: (f) =>
      f.classesNoFeePlan === 0 && f.classCount > 0 && f.feePlans > 0
        ? { state: "done", fact: `Every class has a plan · ${n(f.feePlans, "plan")}` }
        : { state: "todo", fact: f.classCount === 0 ? "Add classes first" : `${n(f.classesNoFeePlan, "class", "classes")} without a plan`, warn: f.feePlans > 0 },
  },
  {
    key: "fees.receipt",
    module: "fees",
    title: "Next receipt number",
    needs: ["session.create"],
    base: (f) =>
      f.receiptNumberSet ? { state: "done", fact: "Carries on from your receipt book" } : { state: "def", fact: "Starts at 1" },
  },
  {
    key: "fees.billing",
    module: "fees",
    title: "Start billing",
    needs: ["fees.plans", "people.students"],
    base: (f) =>
      f.feePlans > 0 && f.feePlansBilling === f.feePlans
        ? { state: "done", fact: "Every plan is billing" }
        : { state: "todo", fact: `${f.feePlans - f.feePlansBilling} of ${n(f.feePlans, "plan")} not billing yet` },
  },

  // Exams and report cards
  {
    key: "exams.subjectTypes",
    module: "exams",
    title: "Subject types",
    base: (f) =>
      f.subjectTypeCount > 0 ? { state: "done", fact: n(f.subjectTypeCount, "type") } : { state: "todo", fact: "Main, optional, co-scholastic…" },
  },
  {
    key: "exams.grading",
    module: "exams",
    title: "Grading scale",
    base: (f) =>
      f.gradingScaleCount > 0 ? { state: "done", fact: n(f.gradingScaleCount, "scale") } : { state: "todo", fact: "No grading scale yet" },
  },
  {
    key: "exams.passRules",
    module: "exams",
    title: "Pass rules",
    base: (f) =>
      f.passRuleCount > 0 ? { state: "done", fact: n(f.passRuleCount, "rule") } : { state: "todo", fact: "No pass rule yet" },
  },
  {
    key: "exams.reportCard",
    module: "exams",
    title: "Report card design",
    needs: ["session.classSubjects"],
    base: (f) =>
      f.reportCardDesigns > 0 ? { state: "done", fact: n(f.reportCardDesigns, "design") } : { state: "todo", fact: "No report card design yet" },
  },

  // Go live
  {
    key: "golive.staffLogins",
    module: "golive",
    title: "Staff can sign in",
    needs: ["people.teachers"],
    base: (f) =>
      f.staffWithLogin > 0
        ? { state: "done", fact: `${n(f.staffWithLogin, "staff member")} signed in` }
        : { state: "todo", fact: "Teachers join with a code from the Staff page" },
  },
  {
    key: "golive.families",
    module: "golive",
    title: "Families can sign in",
    needs: ["people.students"],
    later: true,
    base: () => ({ state: "todo", fact: "Families sign in with the guardian's phone · printed letters come next" }),
  },
];

/**
 * Skipped for good, not just for the session it was skipped in: these belong
 * to the school, so a new session doesn't ask for them again.
 */
export const SCHOOL_STEPS = new Set(["school.details", "fees.heads", "exams.subjectTypes", "exams.grading", "exams.passRules", "exams.reportCard", "golive.staffLogins"]);

const SETTLED: SetupStepState[] = ["done", "def", "skip"];

export function buildSetupSteps(facts: SetupFacts, skipped: ReadonlySet<string>): SetupStep[] {
  const shown = SETUP_STEPS.filter((d) => !d.show || d.show(facts));
  const titles = new Map(SETUP_STEPS.map((d) => [d.key, d.title]));
  const state = new Map<string, SetupStepState>();
  const out: SetupStep[] = [];
  // `needs` always point to earlier steps or to other modules; resolve in two passes.
  const bases = new Map(shown.map((d) => [d.key, d.base(facts)]));
  for (const d of shown) {
    const b = bases.get(d.key)!;
    state.set(d.key, b.state === "todo" && skipped.has(d.key) ? "skip" : b.state);
  }
  // A "first" step that is ready to do takes "next" ahead of the list order.
  const firstReady = shown.find(
    (d) => d.first && state.get(d.key) === "todo" && (d.needs ?? []).every((k) => !state.has(k) || SETTLED.includes(state.get(k)!)),
  );
  let nextGiven = false;
  for (const d of shown) {
    const b = bases.get(d.key)!;
    let s = state.get(d.key)!;
    let waitsOn: string | null = null;
    if (s === "todo") {
      const unmet = (d.needs ?? []).find((k) => state.has(k) && !SETTLED.includes(state.get(k)!));
      if (unmet) {
        s = "wait";
        waitsOn = titles.get(unmet) ?? null;
      } else if (!nextGiven && !d.later && (!firstReady || firstReady === d)) {
        s = "next";
        nextGiven = true;
      }
    }
    out.push({
      key: d.key,
      module: d.module,
      state: s,
      fact: b.fact,
      warn: Boolean(b.warn) && (s === "todo" || s === "next"),
      waitsOn,
      midYear: Boolean(d.midYear) && isMidYear(facts),
      optional: Boolean(d.optional),
      // A "next release" step the school settled with a default isn't waiting on anything.
      later: Boolean(d.later) && b.state !== "def",
      counted: !d.later && b.state !== "def",
    });
  }
  return out;
}

/** Steps a school may skip on purpose. Required ones (session, classes…) can't be. */
export const SKIPPABLE = new Set([
  "school.details",
  "session.terms",
  "session.calendar",
  "people.classTeachers",
  "people.subjectTeachers",
  "before.oldDues",
  "before.feesTaken",
  "fees.heads",
  "fees.plans",
  "fees.billing",
  "exams.subjectTypes",
  "exams.grading",
  "exams.passRules",
  "exams.reportCard",
  "golive.staffLogins",
]);
