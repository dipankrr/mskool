import { pickCopy } from "@/lib/i18n";

import { checkCopyBn } from "./copy.bn";

/** "Check how things work": each line says what happens today, read from the settings. */
const checkCopyEn = {
  title: "Check how things work",
  lede: "This is how mskool runs your school until you say otherwise. Change anything that isn't how you do it.",
  back: "Back to setup",
  change: "Change",
  ok: "Looks right",
  okNote: "You can change any of these later in Settings.",
  saved: "Checked. Setup is up to date.",
  checked: "You've looked these over.",
  yes: "Yes",
  no: "No",
  failed: "Couldn't load this part.",
  groups: { attendance: "Attendance", fees: "Fees", exams: "Exams", messages: "Notices and messages" },

  mode: { daily: "Attendance is taken once a day.", period_wise: "Attendance is taken every period." },
  late: (n: number) => (n ? `A child who comes more than ${n} minutes after the start is late.` : "Nobody is marked late for the time they come."),
  latePresent: { on: "A late day still counts as present.", off: "A late day doesn't count as present." },
  latePresentAsk: "Does a late day count as present?",
  rank: { on: "Parents see the top 10 in their child's section by attendance.", off: "Parents see only their own child's attendance rank." },
  rankAsk: "Can parents see the top 10 by attendance?",
  rankYes: "They see the names and attendance of the top 10 in the section.",
  rankNo: "They see only their own child's rank.",

  noLateFee: "There is no late fee.",
  lateFee: (amount: string) => `Late fee: ${amount}.`,
  bills: { monthly_auto: "Each month's bills are made by themselves on the 1st.", monthly_manual: "Each month's bills are made when the office clicks Make bills." },

  marks: { on: "A second person checks the marks of each new exam.", off: "Marks don't need a second person to check them." },
  marksAsk: "Should a second person check marks?",
  marksYes: "New exams start with this on.",
  marksNo: "The teacher's marks are enough.",

  notices: { on: "A teacher's notice waits until a school admin or principal approves it.", off: "A teacher's notice goes out without anyone approving it." },
  noticesAsk: "Should someone approve teachers' notices?",
  noticesYes: "It waits for a school admin or principal.",
  noticesNo: "It goes out when the teacher sends it.",
  language: { en: "WhatsApp messages to parents are in English.", bn: "WhatsApp messages to parents are in Bangla." },
  languageAsk: "Language of WhatsApp messages",
};

export type CheckCopyEn = typeof checkCopyEn;

export const checkCopy = pickCopy(checkCopyEn, checkCopyBn);
