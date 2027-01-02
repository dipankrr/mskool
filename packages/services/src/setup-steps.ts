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
  school: { phone: boolean; address: boolean; logo: boolean; admissionFormatSet: boolean; classTeachersEnabled: boolean };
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
  /** Plans of classes with students, and how many of those bill: an empty class has nobody to bill. */
  feePlansInUse: number;
  feePlansInUseBilling: number;
  feeSettingsSaved: boolean;
  takenBeforeCount: number;
  /** Fees are billed from the session's first day, though the school joined later (ADR-113). */
  billFromStart: boolean;
  /** Classes with students and a fee plan, and those billing with nothing left to add from before. */
  classesPlanned: number;
  classesPaidIn: number;
  receiptNumberSet: boolean;
  /** Fee types only some students pay, like the bus, and the students on one. */
  someFeeTypes: number;
  serviceStudents: number;
  oldDuesStudents: number;
  /** Students whose family has signed in to the app. */
  familiesJoined: number;
  /** Exams held before the first day on mskool, and those with marks in every paper. */
  oldExams: number;
  oldExamsMarked: number;
  /** Every term that ended before the first day, when the school left all of them out of its final result. Else empty. */
  pastTermsLeftOut: string[];
  subjectTypeCount: number;
  gradingScaleCount: number;
  passRuleCount: number;
  reportCardDesigns: number;
  /** Sections with attendance before the first day on mskool. */
  sectionsBefore: number;
  /** Sections with students: an empty one has no attendance to bring in. */
  sectionsInUse: number;
  whoMarks: "section_teachers" | "timetable" | "any_teacher" | "chosen";
  /** Attendance is taken every period, not once a day. */
  everyPeriod: boolean;
  timetable: "none" | "draft" | "published";
  /** Null until the office starts it. */
  staffAttendance: { startsOn: string; leaveTakenPeople: number; calendarChanges: number; leaveTypes: number; checkIn: boolean; teachingStartsAt: string; officeStartsAt: string; teachersFromTimetable: boolean } | null;
  payroll: { firstMonth: string; full: boolean; noSalary: number; dayBasis: "month" | "fixed_26" | "fixed_30"; dueDay: number } | null;
};

type Base = { state: "done" | "todo" | "def"; fact: string; warn?: boolean };

type StepDef = {
  key: string;
  module: SetupModuleKey;
  title: string;
  needs?: string[];
  /** Can be started though what it needs isn't settled for the whole school. */
  open?: (f: SetupFacts) => boolean;
  midYear?: boolean;
  optional?: boolean;
  /** A school can run without it for now: listed, never counted or next. */
  later?: (f: SetupFacts) => boolean;
  /** A default the school should look at: saying it's right settles the step, and this line then replaces the fact. */
  confirmed?: (f: SetupFacts) => string;
  /** Offered as next ahead of earlier steps while it is to do. */
  first?: boolean;
  show?: (f: SetupFacts) => boolean;
  base: (f: SetupFacts) => Base;
};

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** "09:00:00" as "9:00 am". */
const clock = (time: string) => {
  const [h = 0, m = 0] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

/** Staff check in on their phones, and the timetable would say when teachers are due (ADR-137). */
const setsTeachersTimes = (f: SetupFacts) => Boolean(f.staffAttendance?.checkIn && f.staffAttendance.teachersFromTimetable);
/** Attendance goes by the timetable, so the school can't leave it for later. */
const needsTimetable = (f: SetupFacts) => f.everyPeriod || f.whoMarks === "timetable";

const WHO_MARKS: Record<SetupFacts["whoMarks"], string> = {
  section_teachers: "Each section's own teachers",
  timetable: "Whoever the timetable says",
  any_teacher: "Any teacher, any section",
  chosen: "The teachers you picked for each section",
};

const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
/** Started more than a week into a leave year (April to March), so some leave was used before. */
const startedMidLeaveYear = (f: SetupFacts) => Boolean(f.staffAttendance && f.staffAttendance.leaveTypes > 0 && !/-04-0[1-7]$/.test(f.staffAttendance.startsOn));

/** The school joined after the session started. */
export function isMidYear(f: Pick<SetupFacts, "session">): boolean {
  const s = f.session;
  return Boolean(s?.onMskoolFrom && s.onMskoolFrom > s.startDate);
}

/** The class sheet of fees already paid is this school's way in: it bills and records old payments together. */
const usesOldPayments = (f: SetupFacts) => isMidYear(f) || f.answers.feesCollected === "yes";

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
    key: "school.logo",
    module: "school",
    title: "School logo",
    base: (f) => (f.school.logo ? { state: "done", fact: "Logo added" } : { state: "todo", fact: "No logo yet" }),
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
        : { state: "todo", fact: "From Excel, a paper register, or typed in, a class at a time" },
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

  {
    key: "people.timetable",
    module: "people",
    title: "Timetable",
    needs: ["people.teachers", "session.classSubjects"],
    later: (f) => !needsTimetable(f),
    base: (f) =>
      f.timetable === "published"
        ? { state: "done", fact: "Published" }
        : f.timetable === "draft"
          ? { state: "todo", fact: "Started, not published yet" }
          : { state: "todo", fact: needsTimetable(f) ? "Not made yet, and your attendance goes by it" : setsTeachersTimes(f) ? "Not made yet. It also sets when teachers are due" : "Not made yet. Your school can run without it" },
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
  // Before the sheets of fees already paid: a bus fee nobody is on isn't on them.
  {
    key: "fees.services",
    module: "fees",
    title: "Bus and other services",
    needs: ["people.students"],
    show: (f) => f.someFeeTypes > 0,
    base: (f) =>
      f.serviceStudents > 0 ? { state: "done", fact: `${n(f.serviceStudents, "student")} on it` } : { state: "todo", fact: "No students added to it yet" },
  },
  // Money from before the first day (keys keep "before." since skips are stored by key).
  // It sits here because it needs the fee plans above and comes before billing. Also shows
  // for a school that started with the session but answered yes (fees taken in March).
  {
    key: "before.oldDues",
    module: "fees",
    title: "Old dues",
    midYear: true,
    needs: ["people.students"],
    show: (f) => (isMidYear(f) ? f.answers.oldDues !== "no" : f.answers.oldDues === "yes" || f.answers.oldDues === "unsure"),
    base: (f) =>
      f.oldDuesStudents > 0
        ? { state: "done", fact: `${n(f.oldDuesStudents, "student")} owe money from before mskool` }
        : usesOldPayments(f)
          ? // The sheet has a box for it, so it isn't a second job to do.
            { state: "def", fact: "Typed in the same sheet as fees already paid" }
          : { state: "todo", fact: "What families owed before mskool, so it's collected with the rest" },
  },
  {
    key: "before.feesTaken",
    module: "fees",
    title: "Fees taken before mskool",
    midYear: true,
    needs: ["fees.heads"],
    // The class sheet covers it (ADR-113), and two ways to say "already paid" would
    // clash. Listed only for a school that had picked its fees here before.
    show: (f) => f.takenBeforeCount > 0 && !f.billFromStart,
    base: (f) => ({ state: "done", fact: `${n(f.takenBeforeCount, "fee type")} won't be billed again` }),
  },
  {
    key: "before.oldPayments",
    module: "fees",
    title: "Fees already paid",
    midYear: true,
    needs: ["people.students", "fees.plans"],
    // Done class by class, so one class with a plan is enough to begin.
    open: (f) => f.classesPlanned > 0 && f.studentCount > 0,
    show: usesOldPayments,
    base: (f) =>
      f.classesPlanned > 0 && f.classesPaidIn === f.classesPlanned
        ? { state: "done", fact: "Every class is done" }
        : {
            state: "todo",
            fact:
              f.classesPaidIn > 0
                ? `${f.classesPaidIn} of ${n(f.classesPlanned, "class", "classes")} done`
                : "Enter what families have paid, then start billing",
          },
  },
  {
    key: "fees.billing",
    module: "fees",
    title: "Start billing",
    // The sheet of fees already paid starts billing itself, a class at a time.
    needs: ["fees.plans", "people.students", "before.oldPayments"],
    base: (f) =>
      f.feePlansInUse > 0 && f.feePlansInUseBilling === f.feePlansInUse
        ? { state: "done", fact: f.feePlansBilling === f.feePlans ? "Every plan is billing" : "Every class with students is billing" }
        : { state: "todo", fact: f.feePlansInUse === 0 ? "No class with students has a plan yet" : `${f.feePlansInUse - f.feePlansInUseBilling} of ${n(f.feePlansInUse, "plan")} not billing yet` },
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
    key: "golive.whoMarks",
    module: "golive",
    title: "Who marks attendance",
    needs: ["people.teachers"],
    base: (f) => ({ state: f.whoMarks === "section_teachers" ? "todo" : "done", fact: WHO_MARKS[f.whoMarks] }),
    confirmed: (f) => WHO_MARKS[f.whoMarks],
  },
  {
    key: "golive.defaults",
    module: "golive",
    title: "Check how things work",
    needs: ["session.create"],
    base: () => ({ state: "todo", fact: "Late marks, what parents see, late fee, notices: as mskool set them" }),
    confirmed: () => "You looked these over",
  },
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
    base: (f) =>
      f.familiesJoined > 0
        ? { state: "done", fact: `${n(f.familiesJoined, "student's family has", "students' families have")} signed in` }
        : { state: "todo", fact: "Each family joins with a code: print a class of them, or send them" },
  },

  // What came before the first day, for the records rather than for opening the doors.
  {
    key: "before.attendance",
    module: "before",
    title: "Attendance before your first day",
    midYear: true,
    show: (f) => isMidYear(f),
    needs: ["people.students"],
    base: (f) => {
      const a = f.answers.attendanceBefore;
      if (a === "leave") return { state: "def", fact: "Left out: those days don't count for anyone" };
      const brought = f.sectionsBefore;
      const total = f.sectionsInUse;
      if (a === "import" || a === "totals") {
        const how = a === "import" ? "from the paper register" : "from monthly totals";
        if (total > 0 && brought >= total) return { state: "done", fact: `Every section brought in ${how}` };
        return { state: "todo", fact: brought > 0 ? `${brought} of ${n(total, "section")} brought in ${how}` : `Bring in each section ${how}` };
      }
      return brought > 0
        ? { state: "todo", fact: `${n(brought, "section")} brought in; decide for the rest` }
        : { state: "todo", fact: "Not decided yet: bring in the register, type totals, or leave it out" };
    },
  },
  {
    key: "before.termOneMarks",
    module: "before",
    title: "Marks from exams already held",
    midYear: true,
    needs: ["people.students"],
    show: (f) => isMidYear(f) && f.answers.examHeld === "yes",
    base: (f) =>
      // An old answer, no longer offered: a term is left out on the draft screen now.
      f.answers.termOneMarks === "never"
        ? { state: "def", fact: "You left these marks out" }
        : f.oldExams > 0 && f.oldExamsMarked === f.oldExams
          ? { state: "done", fact: `Marks are in for ${n(f.oldExamsMarked, "exam")} held before your first day` }
          : f.oldExams > 0
            ? { state: "todo", fact: `${n(f.oldExams - f.oldExamsMarked, "exam")} still waiting for marks` }
            : f.pastTermsLeftOut.length > 0
              ? { state: "def", fact: `Left out of the final result: ${f.pastTermsLeftOut.join(", ")}` }
              : { state: "todo", fact: "Make the exam with its old dates, then enter each paper's marks" },
  },

  // Staff attendance and payroll: a school can run without either, so "not now"
  // on the first step leaves the rest out. The other steps show once it starts.
  {
    key: "staffAttendance.start",
    module: "staffAttendance",
    title: "Start staff attendance",
    needs: ["people.teachers"],
    base: (f) =>
      f.staffAttendance
        ? { state: "done", fact: `Running from ${day(f.staffAttendance.startsOn)}` }
        : { state: "todo", fact: "The first day, and which days teachers and office staff work" },
  },
  {
    key: "staffAttendance.leaveTaken",
    module: "staffAttendance",
    title: "Leave already taken this year",
    show: startedMidLeaveYear,
    base: (f) =>
      f.staffAttendance!.leaveTakenPeople > 0
        ? { state: "done", fact: `Typed for ${n(f.staffAttendance!.leaveTakenPeople, "person", "people")}` }
        : { state: "todo", fact: "Days each person used since April. Skip it if nobody took any" },
  },
  {
    key: "staffAttendance.calendar",
    module: "staffAttendance",
    title: "Staff calendar",
    show: (f) => f.staffAttendance !== null,
    base: (f) =>
      f.staffAttendance!.calendarChanges > 0
        ? { state: "done", fact: `The school calendar, with ${n(f.staffAttendance!.calendarChanges, "day")} changed for staff` }
        : { state: "def", fact: "The same holidays as the school calendar" },
  },
  {
    key: "staffAttendance.leaveTypes",
    module: "staffAttendance",
    title: "Leave types",
    show: (f) => f.staffAttendance !== null,
    base: (f) => ({ state: "def", fact: f.staffAttendance!.leaveTypes ? n(f.staffAttendance!.leaveTypes, "leave type") : "No leave types" }),
  },
  {
    key: "staffAttendance.startTimes",
    module: "staffAttendance",
    title: "Start times",
    show: (f) => f.staffAttendance !== null,
    base: (f) => {
      const office = clock(f.staffAttendance!.officeStartsAt);
      const follows = f.timetable === "published" && f.staffAttendance!.teachersFromTimetable;
      return { state: "def", fact: follows ? `Teachers from the timetable, office staff by ${office}` : `Teachers by ${clock(f.staffAttendance!.teachingStartsAt)}, office staff by ${office}` };
    },
  },
  {
    key: "staffAttendance.checkIn",
    module: "staffAttendance",
    title: "Check-in on their own phone",
    show: (f) => f.staffAttendance !== null,
    base: (f) => (f.staffAttendance!.checkIn ? { state: "done", fact: "On" } : { state: "def", fact: "Off. The office marks everyone" }),
  },
  {
    key: "payroll.start",
    module: "payroll",
    title: "Salaries and first month",
    needs: ["people.teachers"],
    base: (f) =>
      f.payroll
        ? { state: "done", fact: `${f.payroll.full ? "Full payroll" : "Tracking payments"} from ${monthName(f.payroll.firstMonth)}` }
        : { state: "todo", fact: "Type each salary once, then track payments or run full payroll" },
  },
  {
    key: "payroll.salaries",
    module: "payroll",
    title: "A salary for everyone",
    show: (f) => f.payroll !== null,
    base: (f) =>
      f.payroll!.noSalary === 0
        ? { state: "done", fact: "Nobody is missing one" }
        : { state: "todo", fact: `${n(f.payroll!.noSalary, "person has", "people have")} no salary yet`, warn: true },
  },
  {
    key: "payroll.dayBasis",
    module: "payroll",
    title: "One day's pay",
    show: (f) => Boolean(f.payroll?.full),
    base: (f) => ({ state: "def", fact: f.payroll!.dayBasis === "month" ? "Salary ÷ days in the month" : `Salary ÷ ${f.payroll!.dayBasis === "fixed_26" ? 26 : 30}` }),
  },
  {
    key: "payroll.dueDay",
    module: "payroll",
    title: "Pay day",
    show: (f) => f.payroll !== null,
    base: (f) => ({ state: "def", fact: `Due on day ${f.payroll!.dueDay} of the next month` }),
  },
];

/**
 * Skipped for good, not just for the session it was skipped in: these belong
 * to the school, so a new session doesn't ask for them again.
 */
export const SCHOOL_STEPS = new Set(["school.details", "school.logo", "fees.heads", "exams.subjectTypes", "exams.grading", "exams.passRules", "exams.reportCard", "golive.whoMarks", "golive.defaults", "golive.staffLogins", "staffAttendance.start", "payroll.start"]);

/** The first step of a module a school can run without. */
const MODULE_STARTS = new Set(["staffAttendance.start", "payroll.start"]);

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
    if (b.state === "todo" && d.confirmed && skipped.has(d.key)) bases.set(d.key, { state: "done", fact: d.confirmed(facts) });
    else if (b.state === "todo" && skipped.has(d.key)) {
      state.set(d.key, "skip");
      continue;
    }
    state.set(d.key, bases.get(d.key)!.state);
  }
  const waits = (d: StepDef) => (d.open?.(facts) ? [] : (d.needs ?? []));
  // A "first" step that is ready to do takes "next" ahead of the list order.
  const firstReady = shown.find(
    (d) => d.first && state.get(d.key) === "todo" && waits(d).every((k) => !state.has(k) || SETTLED.includes(state.get(k)!)),
  );
  let nextGiven = false;
  for (const d of shown) {
    const b = bases.get(d.key)!;
    const later = Boolean(d.later?.(facts));
    let s = state.get(d.key)!;
    let waitsOn: string | null = null;
    if (s === "todo") {
      const unmet = waits(d).find((k) => state.has(k) && !SETTLED.includes(state.get(k)!));
      if (unmet) {
        s = "wait";
        waitsOn = titles.get(unmet) ?? null;
      } else if (!nextGiven && !later && (!firstReady || firstReady === d)) {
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
      // Once it's made, it isn't waiting for later any more.
      later: later && b.state === "todo",
      // "Not now" leaves a whole module out, so it isn't work done either.
      counted: !later && b.state !== "def" && !(s === "skip" && MODULE_STARTS.has(d.key)),
    });
  }
  return out;
}

/** Steps a school may skip on purpose, and those it confirms by the same call ("Looks right"). Required ones (session, classes…) can't be. */
export const SKIPPABLE = new Set([
  "school.details",
  "school.logo",
  "session.terms",
  "session.calendar",
  "people.classTeachers",
  "people.subjectTeachers",
  "before.oldDues",
  "before.feesTaken",
  "before.oldPayments",
  "before.attendance",
  "before.termOneMarks",
  "fees.heads",
  "fees.plans",
  "fees.billing",
  "exams.subjectTypes",
  "exams.grading",
  "exams.passRules",
  "exams.reportCard",
  "people.timetable",
  "golive.whoMarks",
  "golive.defaults",
  "golive.staffLogins",
  "golive.families",
  "staffAttendance.start",
  "staffAttendance.leaveTaken",
  "payroll.start",
]);
