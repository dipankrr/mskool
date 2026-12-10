/**
 * Pure helpers for the Exams & results desk: the lifecycle as people see it,
 * date arithmetic for the date sheet, marking presets and number formatting.
 * No React here.
 */

export const EXAM_STATUSES = ["draft", "scheduled", "ongoing", "marks_entry", "under_verification", "published", "locked"] as const;
export type ExamStatus = (typeof EXAM_STATUSES)[number];

/** The five steps the desk shows: Papers → Exam days → Marks → Results → Published. */
export type StepKey = "papers" | "days" | "marks" | "results" | "published";
export const STEPS: readonly StepKey[] = ["papers", "days", "marks", "results", "published"];

export function stepOf(status: string): StepKey {
  switch (status) {
    case "draft":
    case "scheduled":
      return "papers";
    case "ongoing":
      return "days";
    case "marks_entry":
      return "marks";
    case "under_verification":
      return "results";
    default:
      return "published";
  }
}

/** Papers can be changed only before exam days start (the server freezes them then). */
export function papersEditable(status: string): boolean {
  return status === "draft" || status === "scheduled";
}

/** Marks can be typed in these two stages. */
export function entryOpen(status: string): boolean {
  return status === "marks_entry" || status === "under_verification";
}

export function resultsOpen(status: string): boolean {
  return status === "under_verification" || status === "published" || status === "locked";
}

/** The server's transition map, mirrored only to decide which buttons show. */
const NEXT: Record<ExamStatus, readonly ExamStatus[]> = {
  draft: ["scheduled"],
  scheduled: ["ongoing", "draft"],
  ongoing: ["marks_entry"],
  marks_entry: ["under_verification"],
  under_verification: ["marks_entry"],
  published: ["locked"],
  locked: [],
};

export type Move = { target: ExamStatus; kind: "forward" | "back" };

export function movesFrom(status: string): { forward: Move | null; back: Move[] } {
  const list = (NEXT as Record<string, readonly ExamStatus[]>)[status] ?? [];
  const at = EXAM_STATUSES.indexOf(status as ExamStatus);
  const forward = list.find((target) => EXAM_STATUSES.indexOf(target) > at && target !== "locked");
  const back = list.filter((target) => EXAM_STATUSES.indexOf(target) < at);
  return { forward: forward ? { target: forward, kind: "forward" } : null, back: back.map((target) => ({ target, kind: "back" })) };
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

export function isoToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parts(iso: string): [number, number, number] {
  return [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))];
}

export function isoAdd(iso: string, days: number): string {
  const d = new Date(...parts(iso));
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function weekday(iso: string): number {
  return new Date(...parts(iso)).getDay();
}

export type Rhythm = "everyDay" | "everyOtherDay" | "skipSaturdays";

/** One paper a day in order from `from`, never on a Sunday. */
export function layDates(count: number, from: string, rhythm: Rhythm): string[] {
  const ok = (iso: string) => weekday(iso) !== 0 && !(rhythm === "skipSaturdays" && weekday(iso) === 6);
  const out: string[] = [];
  let day = from;
  while (!ok(day)) day = isoAdd(day, 1);
  while (out.length < count) {
    out.push(day);
    const gap = rhythm === "everyOtherDay" ? 2 : 1;
    for (let moved = 0; moved < gap; ) {
      day = isoAdd(day, 1);
      if (ok(day)) moved += 1;
    }
  }
  return out;
}

/** Copied papers keep their order and gaps (in calendar days) from a new first day. */
export function shiftDates(dates: readonly string[], newFirst: string): string[] {
  if (dates.length === 0) return [];
  const first = [...dates].sort()[0]!;
  const base = Date.UTC(...parts(first));
  return dates.map((d) => isoAdd(newFirst, Math.round((Date.UTC(...parts(d)) - base) / 86_400_000)));
}

const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const DAY_YEAR = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: "UTC" });
const asUtc = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
export const fmtDay = (iso: string) => DAY.format(asUtc(iso));
export const fmtDate = (iso: string) => DAY_YEAR.format(asUtc(iso));
export const fmtWeekday = (iso: string) => WEEKDAY.format(asUtc(iso));

/** "4 – 12 Mar", "4 Mar – 2 Apr", or one day. */
export function dateRange(first: string | null, last: string | null): string | null {
  if (!first) return null;
  const a = first.slice(0, 10);
  const b = (last ?? first).slice(0, 10);
  if (a === b) return fmtDay(a);
  if (a.slice(0, 7) === b.slice(0, 7)) return `${Number(a.slice(8, 10))} – ${fmtDay(b)}`;
  return `${fmtDay(a)} – ${fmtDay(b)}`;
}

/** "just now", "12 min ago", "today 10:40", else "2 Nov". */
export function ago(at: Date | string | null): string {
  if (!at) return "";
  const d = typeof at === "string" ? new Date(at) : at;
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (d.toDateString() === new Date().toDateString()) return `today ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return DAY.format(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
}

export function durationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${h} h ${m} min`;
  if (h) return `${h} h`;
  return `${m} min`;
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

/** "72.50" → "72.5", "80.00" → "80", null → "–". */
export function plain(value: string | number | null | undefined): string {
  if (value == null || value === "") return "–";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return String(Math.round(n * 100) / 100);
}

/** Typed marks: digits and one dot, at most two decimals (and a minus when negative marking is on). */
export function cleanMarks(raw: string, allowNegative = false): string {
  let s = raw.replace(allowNegative ? /[^\d.-]/g : /[^\d.]/g, "");
  if (allowNegative) s = s.replace(/(?!^)-/g, "");
  const dot = s.indexOf(".");
  if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "").slice(0, 2);
  return s.slice(0, 7);
}

// ---------------------------------------------------------------------------
// Marking (a paper's parts)
// ---------------------------------------------------------------------------

export type PartDraft = {
  name: string;
  maxMarks: string;
  passMarks: string;
  weightagePercentage: string;
  isMandatoryPass: boolean;
};

export type Preset = { key: string; parts: PartDraft[] };

export const PRESETS: readonly Preset[] = [
  { key: "theory100", parts: [{ name: "Theory", maxMarks: "100", passMarks: "33", weightagePercentage: "100", isMandatoryPass: true }] },
  {
    key: "theory80internal20",
    parts: [
      { name: "Theory", maxMarks: "80", passMarks: "26", weightagePercentage: "80", isMandatoryPass: false },
      { name: "Internal", maxMarks: "20", passMarks: "7", weightagePercentage: "20", isMandatoryPass: false },
    ],
  },
  {
    key: "theory70practical30",
    parts: [
      { name: "Theory", maxMarks: "70", passMarks: "23", weightagePercentage: "70", isMandatoryPass: false },
      { name: "Practical", maxMarks: "30", passMarks: "10", weightagePercentage: "30", isMandatoryPass: false },
    ],
  },
  { key: "test25", parts: [{ name: "Written", maxMarks: "25", passMarks: "8", weightagePercentage: "100", isMandatoryPass: true }] },
  { key: "test50", parts: [{ name: "Written", maxMarks: "50", passMarks: "17", weightagePercentage: "100", isMandatoryPass: true }] },
];

/** Parts as a short line: "Theory 80 + Internal 20", or "100" for one part. */
export function partsLine(list: readonly { name: string; maxMarks: string }[]): string {
  if (list.length === 0) return "";
  if (list.length === 1) return `Out of ${plain(list[0]!.maxMarks)}`;
  return list.map((p) => `${p.name} ${plain(p.maxMarks)}`).join(" + ");
}

export function fullMarksOf(list: readonly { maxMarks: string }[]): number {
  return list.reduce((sum, p) => sum + (Number(p.maxMarks) || 0), 0);
}

export function sameParts(a: readonly PartDraft[], b: readonly PartDraft[]): boolean {
  const sig = (l: readonly PartDraft[]) =>
    JSON.stringify(l.map((p) => [p.name.trim(), Number(p.maxMarks), Number(p.passMarks), Number(p.weightagePercentage), p.isMandatoryPass]));
  return sig(a) === sig(b);
}

/** What is wrong with a paper's parts, in words, or null. */
export function partsProblem(list: readonly PartDraft[]): string | null {
  if (list.length === 0) return "A paper needs at least one part.";
  const names = new Set<string>();
  for (const p of list) {
    const name = p.name.trim();
    if (!name) return "Every part needs a name.";
    if (names.has(name.toLowerCase())) return `Two parts are called ${name}.`;
    names.add(name.toLowerCase());
    const max = Number(p.maxMarks);
    const pass = Number(p.passMarks);
    if (!p.maxMarks || !Number.isFinite(max) || max <= 0) return `Give ${name} its full marks.`;
    if (p.passMarks === "" || !Number.isFinite(pass) || pass < 0) return `Give ${name} its pass marks.`;
    if (pass > max) return `${name}'s pass marks are more than its full marks.`;
  }
  const weight = list.reduce((s, p) => s + (Number(p.weightagePercentage) || 0), 0);
  if (Math.round(weight) !== 100) return `The parts' weights add up to ${Math.round(weight)}, not 100.`;
  return null;
}

/** Weights follow full marks: Theory 80 + Internal 20 → 80 / 20. Rounds so they add to 100. */
export function weightsByMarks(list: PartDraft[]): PartDraft[] {
  const total = fullMarksOf(list);
  if (total <= 0) return list;
  let used = 0;
  return list.map((p, i) => {
    const w = i === list.length - 1 ? 100 - used : Math.round(((Number(p.maxMarks) || 0) / total) * 100);
    used += w;
    return { ...p, weightagePercentage: String(w) };
  });
}

export function rollCompare(a: { rollNumber: string | null; firstName: string; lastName: string }, b: { rollNumber: string | null; firstName: string; lastName: string }): number {
  const ra = a.rollNumber ? Number(a.rollNumber) : Number.NaN;
  const rb = b.rollNumber ? Number(b.rollNumber) : Number.NaN;
  if (Number.isFinite(ra) && Number.isFinite(rb) && ra !== rb) return ra - rb;
  if (a.rollNumber && b.rollNumber && a.rollNumber !== b.rollNumber) return a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true });
  if (a.rollNumber && !b.rollNumber) return -1;
  if (!a.rollNumber && b.rollNumber) return 1;
  return `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
}

export const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

export type ResultTarget = { kind: "exam"; examId: string } | { kind: "term"; termId: string } | { kind: "final" };

export function targetKey(t: ResultTarget): string {
  return t.kind === "exam" ? `exam:${t.examId}` : t.kind === "term" ? `term:${t.termId}` : "final";
}

export function parseTarget(key: string | null): ResultTarget | null {
  if (!key) return null;
  if (key === "final") return { kind: "final" };
  const [kind, id] = key.split(":");
  if (kind === "exam" && id) return { kind: "exam", examId: id };
  if (kind === "term" && id) return { kind: "term", termId: id };
  return null;
}
