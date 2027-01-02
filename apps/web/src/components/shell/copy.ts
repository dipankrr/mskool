/**
 * Shell strings (sidebar, top bar, Ctrl K). English here, Bangla in
 * `copy.bn.ts`; `pickCopy` hands screens the one for the page (lib/i18n.ts). Whole
 * phrases only — anything with a number is a function, never a stitched
 * fragment, because other languages order words differently.
 */
import { pickCopy } from "@/lib/i18n";

import { shellCopyBn } from "./copy.bn";

const shellCopyEn = {
  today: "Today",
  setup: "Setup",
  groups: {
    daily: "Daily",
    academics: "Academics",
    office: "Office",
  },
  areas: {
    students: "Students",
    attendance: "Attendance",
    fees: "Fees",
    notices: "Notices",
    exams: "Exams & results",
    classes: "Classes & subjects",
    print: "Print & documents",
    staff: "Staff",
    payroll: "Payroll",
    settings: "School settings",
  },
  pages: {
    allStudents: "All students",
    admissions: "Admissions",
    addMany: "Add many",
    photos: "Photos",
    promotions: "Promotions",
    calendar: "Calendar",
    reports: "Reports",
    attendanceToday: "Today",
    register: "Register",
    whoMarks: "Who marks",
    attendanceSettings: "Settings",
    feesOverview: "Overview",
    dues: "Dues",
    receipts: "Receipts",
    ledger: "Ledger",
    feeReport: "Monthly report",
    feesCheck: "Fees check",
    oldFees: "Fees already paid",
    feeSetup: "Fee setup",
    allNotices: "All notices",
    exams: "Exams",
    results: "Results",
    examSetup: "Exam setup",
    classes: "Classes",
    subjects: "Subjects",
    timetable: "Timetable",
    cover: "Cover",
    teaching: "Teaching",
    terms: "Terms",
    idCards: "ID cards",
    reportCards: "Report cards",
    admitCards: "Admit cards",
    certificates: "Certificates",
    admissionSlips: "Admission slips",
    familyCodes: "Family codes",
    cardDesigns: "Card designs",
    allStaff: "All staff",
    roles: "Roles & access",
    staffAttendance: "Staff attendance",
    staffTimes: "Staff start times",
    staffLeave: "Staff leave",
    staffCalendar: "Staff calendar",
    payOverview: "Overview",
    payMonth: "This month",
    salaryDue: "Salary due",
    payLedger: "Ledger",
    salaries: "Salaries",
    advances: "Advances",
    paySettings: "Settings",
    setup: "School setup",
    branches: "Branches",
    sessions: "Sessions",
    admissionNumbers: "Admission numbers",
    notifications: "Notifications",
    whatsappMessages: "WhatsApp messages",
    website: "School website",
    enquiries: "Admission enquiries",
    settingsHub: "Settings",
  },
  actions: {
    addStudent: "Admit student",
    markAttendance: "Mark attendance",
    collectFee: "Collect fee",
    writeNotice: "Write a notice",
    newExam: "New exam",
    addClass: "Add class",
    addStaff: "Add staff",
  },
  badgeHint: (n: number) => (n === 1 ? "1 thing to set up" : `${n} things to set up`),
  payFixHint: (n: number) => (n === 1 ? "1 thing to do before payday" : `${n} things to do before payday`),
  payWaitingHint: (n: number) => (n === 1 ? "1 person not added yet" : `${n} people not added yet`),
  staffUnmarkedHint: (days: number, toCheck: number) =>
    [toCheck ? `${toCheck} phone ${toCheck === 1 ? "check-in" : "check-ins"} to check` : null, days ? `${days} past ${days === 1 ? "day" : "days"} with someone not marked` : null].filter(Boolean).join(", "),
  noticesHint: (toApprove: number, needAnswer: number) =>
    [toApprove ? `${toApprove} to approve` : null, needAnswer ? `${needAnswer} ${needAnswer === 1 ? "reply" : "replies"} waiting` : null].filter(Boolean).join(", "),
  salaryDueHint: (n: number) => (n === 1 ? "1 person is owed salary" : `${n} people are owed salary`),
  pinned: "Pinned",
  pin: (page: string) => `Pin ${page} to the top`,
  unpin: (page: string) => `Unpin ${page}`,
  moreBelow: "More below",
  areaTodo: (area: string, items: string) => `${area}: ${items}`,
  find: "Find anything",
  findShortcut: "Ctrl K",
  findPlaceholder: "Jump to a page or action…",
  findEmpty: "Nothing matches that.",
  findActions: "Actions",
  mainNav: "Main",
  openMenu: "Open menu",
  collapseSidebar: "Collapse sidebar",
  expandSidebar: "Expand sidebar",
  closeMenu: "Close menu",
  breadcrumb: "Breadcrumb",
  account: (name: string) => `Account: ${name}`,
  profile: "Profile",
  signOut: "Sign out",
  switchTrust: "Switch trust",
  switchBranch: "Switch branch",
  branchCount: (count: number) => (count === 1 ? "1 branch" : `${count} branches`),
  loading: "Loading…",
  staffMember: "Staff",
  /** The account menu item that switches to the other language; shows its own name. */
  language: "Language",
} as const;

export type ShellCopyEn = typeof shellCopyEn;

export const shellCopy = pickCopy(shellCopyEn, shellCopyBn);

/**
 * The English name of a shell label shown in Bangla, so Ctrl K still finds
 * "fees" when the menu reads ফি. Built from the two copies side by side.
 */
const englishByLabel = new Map<string, string>();
(function pair(shown: unknown, en: unknown) {
  if (typeof shown === "string" && typeof en === "string") {
    if (shown !== en && !englishByLabel.has(shown)) englishByLabel.set(shown, en);
  } else if (shown && en && typeof shown === "object" && typeof en === "object") {
    for (const key of Object.keys(en)) pair((shown as Record<string, unknown>)[key], (en as Record<string, unknown>)[key]);
  }
})(shellCopy, shellCopyEn);

export function englishLabel(label: string): string | undefined {
  return englishByLabel.get(label);
}
