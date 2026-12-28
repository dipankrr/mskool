/**
 * Words for the first-login screen of the school setup hub (ADR-087).
 * Mockup: docs/design/web/prototype/setup-v4.html, frame "start".
 */
import { pickCopy } from "@/lib/i18n";

import { startCopyBn } from "./copy.bn";

const startCopyEn = {
  steps: {
    after: "You can leave at any point. Nothing is saved until you press",
    afterEnd: ".",
  },

  title: "Where is your school right now?",
  lead: "Most schools join partway through a session, and that's fine. Your answers decide which steps you'll see.",

  session: {
    heading: "Your session",
    which: "Which session are you setting up?",
    whichHint: "The one running now, or the next one that starts in April.",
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
    attendanceHint: "From your paper register: every mark, or just each month's totals",
    attendanceOptions: { import: "Import the register", totals: "Just totals", leave: "Leave out", later: "Decide later" },
    importNote: "Photo the register page, ask your own chatbot to read it, paste its answer on the Register, one section's month at a time. You check it before it's saved.",
    totalsNote: "Type each student's days present per month. mskool picks which days were absences, and labels them “filled from totals”.",
    leaveNote: (day: string) => `Attendance starts on ${day}. Earlier days don't count for anyone.`,
    laterNote: "It stays on your setup list. You can bring in a section any time from the Register.",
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
    oldDuesOnSheet: "Typed next to each student, on the same sheet",
    oldDuesLater: "Old dues, decided later",
    oldDuesLaterHint: "Stays on your setup list",
    feesPaid: "Fees already paid",
    feesPaidHint: "One sheet per class: tick what each family has paid, and they aren't asked for it again",
    paidAhead: "Fees paid ahead",
    paidAheadHint: "Add the later months to the sheet and tick them too",
    workingDays: (day: string) => `Working days from ${day}`,
    workingDaysHint: "Earlier days don't count",
    imported: (start: string) => `Paper register from ${start}`,
    importedHint: "Brought in on the Register, a section's month at a time",
    totals: (start: string) => `Monthly totals from ${start}`,
    totalsHint: "Days are filled in and labelled “filled from totals”",
    attLater: "Attendance before mskool, later",
    attLaterHint: "On your setup list until you decide",
    leftOut: (day: string) => `Attendance before ${day} left out`,
    leftOutHint: "Report cards leave those days out",
    marksNow: "Term 1 marks",
    marksNowHint: "Entered paper by paper in Exams",
    marksLater: "Term 1 marks, later",
    marksLaterHint: "On your setup list until final results",
    marksNever: "No Term 1 marks",
    marksNeverHint: "Final results use Term 2 alone",
    billing: (month: string) => `Billing from ${month}`,
    billingHint: "Only months from your first day",
    billingSheet: "Billing, a class at a time",
    billingSheetHint: "Nobody is billed until you start it from that class's sheet",
  },
} as const;

export type StartCopyEn = typeof startCopyEn;

export const startCopy = pickCopy(startCopyEn, startCopyBn);
