/**
 * Words for the first-login screen of the school setup hub (ADR-087).
 * Mockup: docs/design/web/prototype/setup-v4.html, frame "start".
 */
export const startCopy = {
  steps: {
    after: "You can leave at any point. Nothing is saved until you press",
  },

  title: "Where is your school right now?",
  lead: "Most schools join partway through a session, and that's fine. Your answers decide which steps you'll see.",

  session: {
    heading: "Your session",
    name: "Session",
    nameHint: "How it shows on report cards and receipts.",
    running: "Session",
    starts: "Session starts",
    ends: "Session ends",
    endsEarly: "The session ends before it starts. Check the dates.",
    change: "Change",
    firstDay: "First day on mskool",
    firstDayHint: "Today, unless you start later.",
    pickDay: "Pick your first day on mskool",
  },

  money: {
    heading: "Money from before mskool",
    owe: "Do any families owe money from before mskool?",
    oweHint: (day: string) => `Last session's dues, or this session's before ${day}`,
    oweOptions: { yes: "Yes", no: "No", unsure: "Not sure yet" },
    collected: (session: string) => `Have you already collected any fees for ${session}?`,
    collectedHint: "Many schools take admission and annual fees in March",
    ahead: (day: string) => `Did some families pay ahead, past ${day}?`,
    aheadHint: "A quarter or the whole year at once",
  },

  gap: {
    heading: (day: string) => `Before ${day}`,
    days: (n: number) => `about ${n} working ${n === 1 ? "day" : "days"}`,
    attendance: "Attendance so far",
    attendanceHint: "Mark the days on mskool, bring in totals per student, or leave it out",
    attendanceOptions: { mark: "Mark those days", totals: "Bring in totals", leave: "Leave out" },
    markNote: (start: string, day: string) => `Attendance counts from the first day you mark, as far back as ${start}. Fees are still billed from ${day}.`,
    totalsNote: "Bringing in totals comes in the next release. It stays on your setup list until then.",
    nextRelease: "Next release",
    exams: "Exams already held",
    examOptions: { yes: "Term 1", no: "None" },
    marks: "Term 1 marks",
    marksHint: "Later keeps it on your setup list until final results",
    marksOptions: { now: "Bring in now", later: "Later", never: "Never" },
  },

  yes: "Yes",
  no: "No",

  foot: "Every answer can be changed later from the Setup page.",
  left: (n: number) => `Answer ${n} more ${n === 1 ? "question" : "questions"} to go on.`,
  readOnly: "You can see these answers but not change them.",
  save: "Save and go to setup",
  saveNext: "Save and continue",
  saving: "Saving…",

  live: {
    heading: "Your setup will include",
    foot: "This list changes as you answer.",
    basics: "Classes, subjects, terms and grading",
    basicsHint: "Drafted for you to check",
    oldDues: "Old dues",
    oldDuesHint: "Entered student by student in Fee setup",
    oldDuesLater: "Old dues, decided later",
    oldDuesLaterHint: "Stays on your setup list",
    feesTaken: "Fees taken before mskool",
    feesTakenHint: "You pick which ones in Fee setup: they aren't billed again",
    paidUpTo: "Paid up to",
    paidUpToHint: "Marking them paid comes in the next release. Until then they'd be billed like everyone else",
    workingDays: (day: string) => `Working days from ${day}`,
    workingDaysHint: "Earlier days don't count",
    markFromStart: (start: string) => `Attendance from ${start}`,
    markFromStartHint: (day: string) => `You mark the days before ${day} too`,
    totals: "Attendance before mskool",
    totalsHint: "Totals per student, in the next release",
    leftOut: (day: string) => `Attendance before ${day} left out`,
    leftOutHint: "Report cards leave those days out",
    marksNow: "Term 1 marks",
    marksNowHint: "Entered paper by paper in Exams. Pasting a whole class comes in the next release",
    marksLater: "Term 1 marks, later",
    marksLaterHint: "On your setup list until final results",
    marksNever: "No Term 1 marks",
    marksNeverHint: "Final results use Term 2 alone",
    billing: (month: string) => `Billing from ${month}`,
    billingHint: "Only months from your first day",
  },
} as const;
