/**
 * Pure rules for the family Exams screen: the chooser's list, which exam opens
 * first, how far away a paper is, and how two marks compare. Marks travel as
 * decimal strings and are compared as whole hundredths, never as floats.
 */

export type ExamState = "upcoming" | "ongoing" | "marks_being_checked" | "results_out";

type ExamLike = { id: string; state: ExamState; firstDate: string | null; lastDate: string | null };

/** Whole days from `today` to `date` (both ISO); negative when past. */
export function daysUntil(date: string, today: string): number {
  const [y1, m1, d1] = today.split("-").map(Number);
  const [y2, m2, d2] = date.split("-").map(Number);
  const a = Date.UTC(y1!, m1! - 1, d1!);
  const b = Date.UTC(y2!, m2! - 1, d2!);
  return Math.round((b - a) / 86_400_000);
}

// ---- Marks

/** "72.50" → 7250. */
export function hundredths(value: string): number {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?/.exec(value.trim());
  if (!match) return 0;
  const whole = Number(match[2]) * 100 + Number((match[3] ?? "").padEnd(2, "0"));
  return match[1] ? -whole : whole;
}

const fromHundredths = (value: number) => `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;

/** The percentage as the screen's big figure shows it: "86.80" → 87. */
export const wholePercent = (percent: string) => Math.floor((hundredths(percent) + 50) / 100);

export type AgainstClass = { kind: "highest" | "same" } | { kind: "above" | "below"; by: string };

/** A class average as a family reads it: "48.89" → "49"; one decimal when the paper is out of 20 or less. */
export function plainAverage(average: string, full: string | null): string {
  const step = full !== null && hundredths(full) <= 2000 ? 10 : 100;
  return fromHundredths(Math.floor((hundredths(average) + step / 2) / step) * step);
}

/** How a mark stands beside the class, against the average as it is shown. Null when there is nothing to compare with. */
export function againstClass(marks: string | null, average: string | null, highest: string | null, full: string | null = null): AgainstClass | null {
  if (marks === null || average === null || highest === null) return null;
  const mine = hundredths(marks);
  const gap = mine - hundredths(plainAverage(average, full));
  // Everyone on the same mark: nobody is the highest.
  if (mine >= hundredths(highest) && mine > hundredths(average)) return { kind: "highest" };
  if (gap === 0) return { kind: "same" };
  return { kind: gap > 0 ? "above" : "below", by: fromHundredths(Math.abs(gap)) };
}

/** How full a column stands, 0 to 1. */
export function share(marks: string | null, full: string | null): number {
  if (marks === null || full === null || hundredths(full) <= 0) return 0;
  return Math.min(1, Math.max(0, hundredths(marks) / hundredths(full)));
}

// ---- The chooser

type SubjectLike = { subjectId: string; counts: boolean; marks: string | null };
type ResultLike = { id: string; kind: "exam" | "term" | "final"; examId: string | null; label: string } & (
  | { state: "withheld" }
  | { state: "published"; publishedAt: string; percent: string | null; subjects: readonly SubjectLike[] }
);

/** One row of the chooser: an exam, its result, or a term's or the year's result. */
export type ExamEntry<E, R> = { key: string; name: string; exam: E | null; result: R | null; group: "coming" | "done" };

const NO_DATE = "9999-99-99";

/** Coming up, soonest first; then done, latest first. A result joins its own exam. */
export function examEntries<E extends ExamLike & { name: string }, R extends ResultLike>(exams: readonly E[], results: readonly R[]): ExamEntry<E, R>[] {
  const byExam = new Map(results.flatMap((r) => (r.examId ? [[r.examId, r] as const] : [])));
  const known = new Set(exams.map((e) => e.id));
  const coming: { entry: ExamEntry<E, R>; date: string }[] = [];
  const done: { entry: ExamEntry<E, R>; date: string }[] = [];
  for (const exam of exams) {
    const result = byExam.get(exam.id) ?? null;
    const ahead = result === null && (exam.state === "upcoming" || exam.state === "ongoing");
    const entry: ExamEntry<E, R> = { key: exam.id, name: exam.name, exam, result, group: ahead ? "coming" : "done" };
    if (ahead) coming.push({ entry, date: exam.firstDate ?? NO_DATE });
    else done.push({ entry, date: exam.lastDate ?? "" });
  }
  // A held result says no date, so it goes last.
  const issued = (r: R) => (r.state === "published" ? r.publishedAt.slice(0, 10) : "");
  for (const result of results) {
    if (result.examId && known.has(result.examId)) continue;
    done.push({ entry: { key: result.id, name: result.label, exam: null, result, group: "done" }, date: issued(result) });
  }
  coming.sort((a, b) => a.date.localeCompare(b.date) || a.entry.name.localeCompare(b.entry.name));
  done.sort((a, b) => b.date.localeCompare(a.date) || a.entry.name.localeCompare(b.entry.name));
  return [...coming, ...done].map((x) => x.entry);
}

/** An old result found on a new phone is not news. */
const NEWS_DAYS = 30;

/** Published lately, and this version of the card has not been opened on this phone. */
export function isNewResult(result: ResultLike | null, seen: ReadonlySet<string>, today: string): boolean {
  return (
    result !== null &&
    result.state === "published" &&
    !seen.has(result.id) &&
    daysUntil(today, result.publishedAt.slice(0, 10)) <= NEWS_DAYS
  );
}

const SOON_DAYS = 14;

/**
 * Which one opens first: an exam going on now, else a result not seen yet,
 * else an exam starting within two weeks, else the latest result, else the
 * next exam, else whatever is left.
 */
export function firstEntry<E extends ExamLike, R extends ResultLike>(
  entries: readonly ExamEntry<E, R>[],
  seen: ReadonlySet<string>,
  today: string,
): ExamEntry<E, R> | null {
  const coming = entries.filter((e) => e.group === "coming");
  const results = entries.filter((e) => e.result !== null);
  const next = coming[0];
  const starts = next?.exam?.firstDate;
  return (
    coming.find((e) => e.exam?.state === "ongoing") ??
    results.find((e) => isNewResult(e.result, seen, today)) ??
    (starts && daysUntil(starts, today) <= SOON_DAYS ? next : undefined) ??
    results.find((e) => e.result?.state === "published") ??
    results[0] ??
    next ??
    entries[0] ??
    null
  );
}

/**
 * The result to hold this one against: the one before it of the same kind,
 * when at least half the subjects are the same (a science practical says
 * nothing about a half-yearly). `change` is in whole percent, as shown.
 */
export function changeFrom<E extends ExamLike, R extends ResultLike>(entries: readonly ExamEntry<E, R>[], key: string): { name: string; change: number } | null {
  const at = entries.findIndex((e) => e.key === key);
  const mine = entries[at]?.result;
  if (!mine || mine.state !== "published" || mine.percent === null || mine.kind === "final") return null;
  const subjects = (r: { subjects: readonly SubjectLike[] }) => new Set(r.subjects.filter((s) => s.counts && s.marks !== null).map((s) => s.subjectId));
  const own = subjects(mine);
  for (const earlier of entries.slice(at + 1)) {
    const r = earlier.result;
    if (!r || r.state !== "published" || r.percent === null || r.kind !== mine.kind) continue;
    const theirs = subjects(r);
    const both = [...own].filter((id) => theirs.has(id)).length;
    if (both === 0 || both * 2 < Math.max(own.size, theirs.size)) continue;
    return { name: earlier.name, change: wholePercent(mine.percent) - wholePercent(r.percent) };
  }
  return null;
}

// ---- Papers

type PaperLike = { examDate: string; startTime: string; durationMinutes: number };

const minutesOf = (clock: string) => {
  const [h, m] = clock.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** "10:00" and 90 → "11:30". */
export function endTime(startTime: string, durationMinutes: number): string {
  const end = (minutesOf(startTime) + durationMinutes) % (24 * 60);
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
}

/** `clock` is the phone's time, "14:05". */
export function paperDone(paper: PaperLike, today: string, clock: string): boolean {
  if (paper.examDate !== today) return paper.examDate < today;
  return minutesOf(paper.startTime) + paper.durationMinutes <= minutesOf(clock);
}

/** The first paper still to finish; papers come in date order. */
export function nextPaper<T extends PaperLike>(papers: readonly T[], today: string, clock: string): T | null {
  return papers.find((p) => !paperDone(p, today, clock)) ?? null;
}

/** The one room of every paper, else null. */
export function oneRoom(papers: readonly { venue: string | null }[]): string | null {
  const rooms = new Set(papers.map((p) => p.venue));
  return rooms.size === 1 ? (papers[0]?.venue ?? null) : null;
}
