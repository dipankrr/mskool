import type { SetupModuleKey } from "@repo/contracts";

/**
 * Words for the setup hub (ADR-087, mockup docs/design/web/prototype/setup-v4.html frame 4).
 * Each step has a title, where it's done, and for the ones that need the school,
 * how long it takes and why it matters.
 */

/**
 * `act` opens the very thing the step asks for (the form, the tab, the class
 * that's missing one). `href` is the page it lives on, for looking again later.
 */
export type StepCopy = { title: string; cta: string; act: (step: { warn: boolean }) => string; href: string; time?: string; why?: string };

export const STEPS: Record<string, StepCopy> = {
  "school.details": { title: "School details", cta: "Fill them in", act: () => "/branches?create=details", href: "/branches", time: "2 min", why: "Phone and address print on receipts and report cards." },
  "school.admissionNumbers": { title: "Admission numbers", cta: "Review", act: () => "/admission-numbers", href: "/admission-numbers" },
  "session.create": { title: "Session", cta: "Add session", act: () => "/setup/start", href: "/sessions", time: "1 min", why: "Every class, fee and mark belongs to a session." },
  "session.firstDay": { title: "Where your school is now", cta: "Answer", act: () => "/setup/start", href: "/setup/start", time: "3 min", why: "Joining partway? This keeps fees and attendance right from your first day." },
  "session.classes": { title: "Classes", cta: "Draft them", act: () => "/setup/template", href: "/classes", time: "5 min", why: "Everything else hangs off your classes. We'll draft them for you to check." },
  "session.sections": { title: "Sections", cta: "Add sections", act: () => "/classes?create=section", href: "/classes", time: "5 min", why: "Students, attendance and fees are kept per section." },
  "session.terms": { title: "Terms", cta: "Add a term", act: () => "/terms?create=1", href: "/terms", time: "2 min", why: "Exams and report cards are grouped by term." },
  "session.subjects": { title: "Subjects", cta: "Add a subject", act: () => "/subjects?create=1", href: "/subjects", time: "5 min", why: "Marks, timetables and teachers need subjects." },
  "session.classSubjects": { title: "Subjects for each class", cta: "Tick subjects", act: (s) => (s.warn ? "/classes?create=subjects" : "/subjects?view=grid"), href: "/subjects?view=grid", time: "10 min", why: "Report cards list a class's own subjects." },
  "session.calendar": { title: "Holidays and working days", cta: "Set the week", act: () => "/attendance/calendar", href: "/attendance/calendar", time: "5 min", why: "Attendance can only be marked on working days." },
  "people.teachers": { title: "Teachers", cta: "Add teachers", act: () => "/staff?create=1", href: "/staff", time: "About 10 min", why: "Class and subject teachers wait on this." },
  "people.students": { title: "Bring in your students", cta: "Add students", act: () => "/students/add-many", href: "/students", time: "About 15 min", why: "Attendance, fees and the family app all need students." },
  "people.subjectTeachers": { title: "Subject teachers", cta: "Assign", act: () => "/teaching?gaps=1", href: "/teaching", time: "10 min", why: "Teachers enter marks only for their own subjects." },
  "people.classTeachers": { title: "Class teachers", cta: "Assign", act: () => "/teaching?gaps=1", href: "/teaching", time: "5 min", why: "Class teachers mark attendance for their section." },
  "before.oldDues": { title: "Old dues", cta: "Add dues", act: () => "/fees/setup?step=prev&create=1", href: "/fees/setup?step=prev", time: "About 10 min", why: "So money owed from before is collected with the rest." },
  "before.feesTaken": { title: "Fees taken before mskool", cta: "Pick fees", act: () => "/fees/setup?step=taken", href: "/fees/setup?step=taken", time: "2 min", why: "So families aren't billed twice." },
  "before.attendance": { title: "Attendance before your first day", cta: "Change", act: () => "/setup/start", href: "/setup/start" },
  "before.termOneMarks": { title: "Term 1 marks", cta: "Open", act: () => "/exams", href: "/exams" },
  "fees.settings": { title: "Months and due day", cta: "Review", act: () => "/fees/setup?step=months", href: "/fees/setup?step=months" },
  "fees.heads": { title: "Fee types", cta: "Add a fee type", act: () => "/fees/setup?step=types&create=1", href: "/fees/setup?step=types", time: "5 min", why: "Fee plans are made of fee types." },
  "fees.plans": { title: "Fee plans", cta: "Make a plan", act: () => "/fees/setup?step=plans&find=missing&create=1", href: "/fees/setup?step=plans", time: "About 20 min", why: "A class without a plan can't be billed." },
  "fees.receipt": { title: "Next receipt number", cta: "Review", act: () => "/fees/setup?step=receipts", href: "/fees/setup?step=receipts", time: "1 min", why: "So receipts carry on from your paper book." },
  "fees.billing": { title: "Start billing", cta: "Start billing", act: () => "/fees/setup?step=plans&find=unbilled", href: "/fees/setup?step=plans", time: "2 min", why: "Dues appear for families only after this." },
  "exams.subjectTypes": { title: "Subject types", cta: "Add them", act: () => "/exams/setup?tab=types", href: "/exams/setup?tab=types", time: "2 min", why: "A starter set is one click." },
  "exams.grading": { title: "Grading scale", cta: "Make a scale", act: () => "/exams/setup?tab=scales&create=1", href: "/exams/setup?tab=scales", time: "3 min", why: "How marks turn into grades on report cards." },
  "exams.passRules": { title: "Pass rules", cta: "Set the rule", act: () => "/exams/setup?tab=rules&create=1", href: "/exams/setup?tab=rules", time: "3 min", why: "Who passes, and how grace marks work." },
  "exams.reportCard": { title: "Report card design", cta: "Pick a design", act: () => "/print/designs?create=report", href: "/print/designs#report", time: "About 10 min", why: "Needed before the first report cards." },
  "golive.staffLogins": { title: "Staff can sign in", cta: "Give codes", act: () => "/staff?tab=notOnApp", href: "/staff?tab=notOnApp", time: "5 min", why: "Teachers mark attendance and marks from their phones." },
  "golive.families": { title: "Families can sign in", cta: "Open", act: () => "/students", href: "/students" },
};

export const MODULES: { key: SetupModuleKey; name: string; hue: string }[] = [
  { key: "school", name: "School details", hue: "settings" },
  { key: "session", name: "Session and classes", hue: "classes" },
  { key: "people", name: "People", hue: "students" },
  { key: "before", name: "Before mskool", hue: "attendance" },
  { key: "fees", name: "Fees", hue: "fees" },
  { key: "exams", name: "Exams and report cards", hue: "exams" },
  { key: "golive", name: "Go live", hue: "staff" },
];

export const setupCopy = {
  title: (school: string) => `Set up ${school}`,
  lede: "Each step shows what's true in your school right now. Do them in any order.",
  template: "Templates and copying",
  hidden: "Hidden from the sidebar. Open it any time from School settings, under School setup.",
  joined: (day: string) => `Joined partway · ${day}`,
  of: "of",
  done: "Done",
  skipped: "Skipped on purpose",
  left: "Left",
  defaults: (n: number) => `+ ${n} more using defaults, which you can review any time`,
  open: "Open",
  review: "Review",
  usingDefault: "Using default",
  undo: "Undo",
  skippedToast: (title: string) => `Skipped: ${title}`,
  skip: "Skip: not something we do",
  show: "Show",
  hide: "Hide",
  allDone: "Done",
  joinedPartway: "Joined partway",
  later: "Next release",
  waitsOn: (on: string, n: number) => [`After ${on.toLowerCase()}`, n === 1 ? "1 step unlocks" : `${n} steps unlock`] as const,
  toDo: (n: number) => `${n} to do`,
  waiting: (n: number) => `${n} waiting`,
  nDone: (n: number) => `${n} done`,
  nDefaults: (n: number) => `${n} using defaults`,
  nSkipped: (n: number) => `${n} skipped`,
  nLater: (n: number) => `${n} next release`,
  nextUp: "Next up",
  continue: "Continue",
  stuck: "Stuck?",
  messageUs: "Message us",
  onWhatsapp: "on WhatsApp",
  allSet: "Setup is done",
  allSetBody: "Everything your school needs is in. Steps marked next release will show up here when they land.",
  menu: {
    answers: "Change your day-one answers",
    hide: "Hide setup from the sidebar",
    show: "Show setup in the sidebar",
    over: "Start setup over…",
    overNote: "Only until the first student or payment",
    overTitle: "Start setup over?",
    overBody: "This clears your day-one answers and skipped steps. Classes, subjects and the rest stay as they are.",
    overDo: "Start over",
  },
  locked: "An organisation admin does this one",
  works: "What works already",
  worksSkipped: "You skipped a step this needs",
  worksRows: [
    { key: "students", label: "Adding students", ok: "Classes and sections are ready", needs: "Needs classes and sections", req: ["session.sections"] },
    { key: "attendance", label: "Marking attendance", ok: "Working days are set", needs: "Needs students and working days", req: ["people.students", "session.calendar"] },
    { key: "fees", label: "Collecting fees", ok: "Fee plans are billing", needs: "Needs fee plans, students, then billing", req: ["fees.billing"] },
    { key: "marks", label: "Entering marks", ok: "Subjects and teachers are set", needs: "Needs subject teachers", req: ["session.classSubjects", "people.subjectTeachers"] },
    { key: "family", label: "The family app", ok: "Families can sign in", needs: "Needs students with a phone number", req: ["people.students"] },
  ],
  firstLogin: { title: "Start here: a few questions", body: "About 10 minutes. Tell us your session and where your school is now, and we'll draft your classes, subjects, terms and grading for you to check.", cta: "Start" },
  guide: { lead: "Setting up:", back: "Back to setup", next: (title: string) => `Next: ${title}`, close: "Hide this bar" },
  noAccess: "Only the school's admin sets the school up.",
  milestone: {
    session: "Session and classes are done. You can bring in your students now.",
    people: "Your people are in. Attendance can start tomorrow.",
    fees: "Fees are billing. Families see their dues from today.",
  } as Partial<Record<SetupModuleKey, string>>,
  navLabel: "Set up your school",
  navSub: (done: number, total: number) => `${done} of ${total} done`,
};
