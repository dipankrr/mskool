import type { AppIconName } from "../../components/app-icon";

/**
 * Settings on the phone (ADR-098, `prototype/settings.html`): the band, the
 * ten sections and their colours. The section hues are the mockup's; each
 * section keeps one, and rows that open an area wear that area's pill.
 */
export const BAND = "#0B5C33";
export const BAND_WASH = "rgba(255, 255, 255, 0.16)";
export const BAND_MUTED = "rgba(255, 255, 255, 0.78)";
export const PAGE = "#F4F6F8";
export const LINE = "#E6E9EE";
export const FAINT = "#98A2B3";
export const ACT = "#0F7A44";
export const TINT = "#E8F5EE";
export const AMBER = "#B54708";
export const AMBER_TINT = "#FFFAEB";
export const AMBER_LINE = "#FEDF89";
export const AMBER_DOT = "#F5B54A";
export const FLASH = "#FEF0C7";

export type Hue = { fg: string; bg: string };

export const HUE = {
  school: { fg: "#5B3E86", bg: "#EFE9F7" },
  sessions: { fg: "#4F46E5", bg: "#EEEDFD" },
  students: { fg: "#0E7490", bg: "#E3F5F8" },
  attendance: { fg: "#0B6B3A", bg: "#E8F5EE" },
  fees: { fg: "#1D63C7", bg: "#E8F1FD" },
  exams: { fg: "#C4520A", bg: "#FFF0E3" },
  print: { fg: "#475467", bg: "#F2F4F7" },
  staff: { fg: "#9E3C8E", bg: "#FBEAF7" },
  payroll: { fg: "#6E5306", bg: "#F5EBC8" },
  notif: { fg: "#1B5689", bg: "#DAEBF8" },
  me: { fg: "#0B5C33", bg: "#DCEFE3" },
} as const satisfies Record<string, Hue>;

export type SectionId = Exclude<keyof typeof HUE, "me"> | "me";

export const SECTIONS: { id: Exclude<SectionId, "me">; title: string; sum: string; icon: AppIconName }[] = [
  { id: "school", title: "School & branches", sum: "Name, logo, branches", icon: "branches" },
  { id: "sessions", title: "Sessions & terms", sum: "The school year and its terms", icon: "sessions" },
  { id: "students", title: "Students & classes", sum: "Admission numbers, class teachers", icon: "students" },
  { id: "attendance", title: "Attendance", sum: "How it's marked, late, days", icon: "attendance" },
  { id: "fees", title: "Fees", sum: "Due day, late fee, receipts", icon: "fees" },
  { id: "exams", title: "Exams & results", sum: "Grades, pass rules, checking marks", icon: "exams" },
  { id: "print", title: "Print designs", sum: "Report cards, ID cards", icon: "print" },
  { id: "staff", title: "Staff & check-in", sum: "Roles, leave, phone check-in", icon: "shield" },
  { id: "payroll", title: "Payroll", sum: "Salary due day and how it's counted", icon: "wallet" },
  { id: "notif", title: "Notifications & website", sum: "What goes out, notices, the website", icon: "bell" },
];

export const ME_TITLE = "My account";

export function sectionTitle(id: SectionId): string {
  return id === "me" ? ME_TITLE : (SECTIONS.find((s) => s.id === id)?.title ?? "");
}

/** Every setting the search can find: its row id, words and where it lives. */
export type IndexRow = { id: string; section: SectionId; label: string; group?: string; words: string };

export const INDEX: IndexRow[] = [
  { id: "details", section: "school", label: "School details", group: "This school", words: "name address phone branch" },
  { id: "logo", section: "school", label: "School logo", group: "This school", words: "logo crest picture image receipt report card id" },
  { id: "branches", section: "school", label: "Branches", group: "Branches", words: "campus branch add pause" },
  { id: "setup", section: "school", label: "Setup guide", group: "Branches", words: "start onboarding guide" },
  { id: "sessions", section: "sessions", label: "Sessions", words: "academic year close rollover session" },
  { id: "terms", section: "sessions", label: "Terms", words: "term half yearly quarterly" },
  { id: "admno", section: "students", label: "Admission numbers", group: "Admission", words: "admission number format prefix auto" },
  { id: "classTeachers", section: "students", label: "Class teachers", group: "Classes", words: "class teacher homeroom" },
  { id: "classes", section: "students", label: "Classes and sections", group: "Classes", words: "class section" },
  { id: "subjects", section: "students", label: "Subjects", group: "Classes", words: "subject" },
  { id: "teaching", section: "students", label: "Who teaches what", group: "Classes", words: "teacher assignment teaching" },
  { id: "familyCodes", section: "students", label: "Family joining codes", group: "Family app", words: "parent family join code portal" },
  { id: "mode", section: "attendance", label: "How it's marked", group: "Marking", words: "period daily mode" },
  { id: "late", section: "attendance", label: "Late after", group: "Marking", words: "late minutes" },
  { id: "latePresent", section: "attendance", label: "Late counts as present", group: "Marking", words: "late present" },
  { id: "moreRules", section: "attendance", label: "More attendance rules", group: "Marking", words: "period daily status rule" },
  { id: "calendar", section: "attendance", label: "Working days and holidays", group: "Days", words: "working days holiday vacation calendar saturday" },
  { id: "familyRank", section: "attendance", label: "Families see class rank", group: "Families", words: "family parent rank ranking" },
  { id: "structures", section: "fees", label: "Fee heads and structures", group: "What's charged", words: "fee head structure amount tuition plan" },
  { id: "months", section: "fees", label: "Months charged", group: "What's charged", words: "months charged skip" },
  { id: "taken", section: "fees", label: "Fees taken before mskool", group: "What's charged", words: "previous dues before old" },
  { id: "due", section: "fees", label: "Due day", group: "Billing", words: "due date reminder" },
  { id: "lateFee", section: "fees", label: "Late fee", group: "Billing", words: "late fine penalty grace" },
  { id: "bills", section: "fees", label: "Bills are made", group: "Billing", words: "generate bills monthly auto" },
  { id: "receipts", section: "fees", label: "Receipts and printing", group: "Receipts", words: "receipt print header footer signature upi qr" },
  { id: "receiptNo", section: "fees", label: "Receipt numbers", group: "Receipts", words: "receipt number prefix" },
  { id: "modes", section: "fees", label: "Payment modes", group: "Receipts", words: "payment mode cash upi cheque" },
  { id: "grades", section: "exams", label: "Grades and pass rules", words: "grade grading scale pass fail subject type" },
  { id: "checkMarks", section: "exams", label: "Second person checks marks", words: "check verify marks" },
  { id: "designs", section: "print", label: "Report card and ID card designs", words: "report card id card design template" },
  { id: "roles", section: "staff", label: "Roles and access", group: "People", words: "role permission access admin teacher accountant" },
  { id: "staffCodes", section: "staff", label: "Staff joining codes", group: "People", words: "invite join code staff" },
  { id: "leaveTypes", section: "staff", label: "Leave types", group: "People", words: "leave casual sick earned" },
  { id: "sandwich", section: "staff", label: "Sandwich leave", group: "Staff days", words: "sandwich leave" },
  { id: "staffDays", section: "staff", label: "Staff days", group: "Staff days", words: "start date day off working week" },
  { id: "checkIn", section: "staff", label: "Check-in from phone", group: "Phone check-in", words: "check in gps staff attendance" },
  { id: "place", section: "staff", label: "School location", group: "Phone check-in", words: "gps location map radius place" },
  { id: "startTimes", section: "staff", label: "Start times", group: "Phone check-in", words: "start time teaching office grace" },
  { id: "payDue", section: "payroll", label: "Salary due day", words: "salary pay day due" },
  { id: "basis", section: "payroll", label: "Count a month as", words: "days 30 26 basis" },
  { id: "unpaid", section: "payroll", label: "Unpaid days from", words: "unpaid absent deduction" },
  { id: "salaries", section: "payroll", label: "Salaries", words: "salary amount" },
  { id: "noticeApproval", section: "notif", label: "Check teachers' notices first", group: "Notices", words: "notice approval approve announcement check" },
  { id: "which", section: "notif", label: "What goes out", group: "Notifications", words: "notification push message turn off" },
  { id: "bangla", section: "notif", label: "Bangla dates in messages", group: "Notifications", words: "bangla bengali date" },
  { id: "wording", section: "notif", label: "Message wording", group: "Notifications", words: "template wording text" },
  { id: "waLanguage", section: "notif", label: "Messages are in", group: "WhatsApp to parents", words: "whatsapp language bangla bengali english parents message" },
  { id: "waWording", section: "notif", label: "What each message says", group: "WhatsApp to parents", words: "whatsapp wording template text message" },
  { id: "website", section: "notif", label: "School website", group: "Website", words: "website site public" },
  { id: "profile", section: "me", label: "Profile", group: "You", words: "name phone photo profile" },
  { id: "password", section: "me", label: "Password", group: "You", words: "password" },
  { id: "language", section: "me", label: "Language", group: "This phone", words: "language bangla bengali english" },
];

export const TRY = ["Late fee", "Logo", "Holidays", "Check-in", "Receipt", "Password", "Due day"];

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9%]+/g, " ")}`;

/** Word starts, not the section title (a section's name must not list all its rows). */
export function searchIndex(q: string, rows: IndexRow[] = INDEX): IndexRow[] {
  const query = q.trim().toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();
  if (!query) return [];
  return rows.filter((row) => norm(`${row.label} ${row.words}`).includes(` ${query}`));
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

export const WHITE = "#FFFFFF";
export const RED = "#B42318";
export const SLATE = "#475467";
