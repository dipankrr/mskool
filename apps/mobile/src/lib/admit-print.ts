/**
 * The Print screen's plain logic (ADR-077): which rows a filter shows, the
 * exam the screen opens on, the exam picker's groups, the dues day and the
 * small labels. No React here, so it is tested on its own.
 *
 * The page count itself comes from `planAdmitCards`, shared with the server.
 */

export type AdmitFilter = "all" | "clear" | "dues";
export type DuesDayChoice = { kind: "exam" } | { kind: "today" } | { kind: "date"; date: string };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const parts = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return { y: y ?? 1970, m: m ?? 1, d: d ?? 1 };
};

/** "14 Dec". */
export function dayMonth(iso: string): string {
  const { m, d } = parts(iso);
  return `${d} ${MONTHS[m - 1] ?? ""}`;
}

/** "Mon 14 Dec". */
export function weekdayDayMonth(iso: string): string {
  const { y, m, d } = parts(iso);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${dayMonth(iso)}`;
}

/** The month and day on the exam picker's date tile. */
export function monthDay(iso: string | null): { month: string; day: string } | null {
  if (!iso) return null;
  const { m, d } = parts(iso);
  return { month: MONTHS[m - 1] ?? "", day: String(d) };
}

export function filterStudents<T extends { hasDues: boolean | null }>(rows: readonly T[], filter: AdmitFilter): T[] {
  if (filter === "clear") return rows.filter((row) => row.hasDues !== true);
  if (filter === "dues") return rows.filter((row) => row.hasDues === true);
  return [...rows];
}

type ExamRowLike = {
  id: string;
  firstDate: string | null;
  lastDate: string | null;
  paperCount: number;
};

/**
 * The exam the screen opens on: the running or next exam with papers, nearest
 * first; otherwise the one held most recently.
 */
export function defaultExam<T extends ExamRowLike>(rows: readonly T[], today: string): T | null {
  const withPapers = rows.filter((row) => row.paperCount > 0 && row.firstDate);
  const ahead = withPapers
    .filter((row) => (row.lastDate ?? row.firstDate ?? "") >= today)
    .sort((a, b) => (a.firstDate ?? "").localeCompare(b.firstDate ?? ""));
  if (ahead[0]) return ahead[0];
  const past = withPapers.sort((a, b) => (b.lastDate ?? "").localeCompare(a.lastDate ?? ""));
  return past[0] ?? null;
}

/** The exam picker: coming and running exams nearest first (no dates last), then held ones newest first. */
export function examGroups<T extends ExamRowLike>(rows: readonly T[], today: string): { ahead: T[]; held: T[] } {
  const held = rows
    .filter((row) => row.lastDate !== null && row.lastDate < today)
    .sort((a, b) => (b.lastDate ?? "").localeCompare(a.lastDate ?? ""));
  const ahead = rows
    .filter((row) => !(row.lastDate !== null && row.lastDate < today))
    .sort((a, b) => {
      if (!a.firstDate) return b.firstDate ? 1 : 0;
      if (!b.firstDate) return -1;
      return a.firstDate.localeCompare(b.firstDate);
    });
  return { ahead, held };
}

/** The day dues are counted to, for a choice. */
export function duesDay(choice: DuesDayChoice, defaults: { examStart: string; today: string }): string {
  if (choice.kind === "today") return defaults.today;
  if (choice.kind === "date") return choice.date;
  return defaults.examStart;
}

/** Initials for a photo-less row. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0]!.charAt(0);
  const second = words.length > 1 ? words[words.length - 1]!.charAt(0) : words[0]!.charAt(1);
  return (first + second).toUpperCase();
}

/** The mockup's avatar colours, picked by name so a student keeps theirs. */
const HUES = ["#6E59C9", "#C2417A", "#2F7FB8", "#2E8B6A", "#B8642F", "#8A4FB5", "#3E6FB0", "#3C8C4F", "#B5476A", "#596FA8"];
export function hueOf(key: string): string {
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) hash = (hash * 31 + key.charCodeAt(index)) >>> 0;
  return HUES[hash % HUES.length]!;
}

