/** What Home works out from its reads. Pure: no React, no copy. */

// ── Dates ──────────────────────────────────────────────────────────────────

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Monday. */
export const weekdayOf = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;

export function shiftMonth(month: string, n: number): string {
  const at = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}`;
}

export function daysIn(month: string): number {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
}

/** The Monday-first weeks a month is drawn in, with the days around it. */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const lead = weekdayOf(first);
  const cells = Math.ceil((lead + daysIn(month)) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => addDays(first, i - lead));
}

// ── The calendar: school days, exams and fee due dates in one list ──────────

export type EventKind = "exam" | "fees" | "event" | "half" | "holiday";
export type HomeEvent = { from: string; to: string; kind: EventKind; title: string; detail: string };
type CalendarDay = { date: string; dayType: string; reason: string | null };

/**
 * Holidays, half days and named working days as events. Days next to each other
 * with the same reason are one event; a weekend in the middle doesn't split it.
 */
export function calendarEvents(days: readonly CalendarDay[], label: Record<"holiday" | "half" | "exam", string>, withExams: boolean): HomeEvent[] {
  const out: HomeEvent[] = [];
  let open: HomeEvent | null = null;
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    if (d.dayType === "weekend") continue;
    const kind: EventKind | null =
      d.dayType === "holiday" ? "holiday" : d.dayType === "half_day" ? "half" : d.dayType === "exam_day" ? (withExams ? "exam" : null) : d.reason ? "event" : null;
    if (!kind) {
      open = null;
      continue;
    }
    const title: string = d.reason || (kind === "holiday" ? label.holiday : kind === "half" ? label.half : label.exam);
    if (open && open.kind === kind && open.title === title) open.to = d.date;
    else out.push((open = { from: d.date, to: d.date, kind, title, detail: d.reason && kind === "half" ? label.half : d.reason && kind === "holiday" ? label.holiday : "" }));
  }
  return out;
}

/** The dates the school's fees fall due, leaving out a date only a few students have (a late joiner, a one-off). */
export function mainDueDates<T extends { students: number }>(dates: readonly T[]): T[] {
  const most = Math.max(0, ...dates.map((d) => d.students));
  return dates.filter((d) => d.students * 4 >= most);
}

export const eventsOn = (events: readonly HomeEvent[], date: string) => events.filter((e) => e.from <= date && date <= e.to);

/** The first day after `date` that isn't a holiday or weekend, from the calendar. Null when it doesn't say. */
export function nextSchoolDay(days: readonly CalendarDay[], date: string): string | null {
  return (
    [...days]
      .sort((a, b) => a.date.localeCompare(b.date))
      .find((d) => d.date > date && d.dayType !== "holiday" && d.dayType !== "weekend")?.date ?? null
  );
}

// ── Fees ───────────────────────────────────────────────────────────────────

/** Running totals of a month, one per day from the 1st to `upTo`. In rupees, for drawing only. */
export function runningTotal(daily: readonly { date: string; amount: string }[], month: string, upTo: number): number[] {
  const of = new Map(daily.map((d) => [d.date, Number(d.amount)]));
  let sum = 0;
  return Array.from({ length: Math.min(upTo, daysIn(month)) }, (_, i) => (sum += of.get(`${month}-${String(i + 1).padStart(2, "0")}`) ?? 0));
}

/** A round top for an axis, and its steps: at most five lines, never below the data. */
export function axis(max: number): { top: number; ticks: number[] } {
  if (max <= 0) return { top: 1, ticks: [0] };
  const raw = max / 3;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * unit).find((n) => n >= raw)!;
  const top = Math.ceil(max / step) * step;
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}

// ── The timetable ──────────────────────────────────────────────────────────

export type Teacher = { staffId: string; name: string; away: boolean; isMe: boolean; /** Whose period this is, when they take it for someone away. */ coverFor: string | null };
export type Lesson = { period: number; a: number; b: number; what: string | null; teachers: Teacher[] };
export type SectionDay = { sectionId: string; className: string; sectionName: string; lessons: Lesson[]; breaks: { name: string; a: number; b: number }[] };
export type Bell = { a: number; b: number; period: number | null; name: string };

/** One section's day in clock order, periods and breaks. */
export function bellsOf(s: SectionDay): Bell[] {
  return [
    ...s.lessons.map((l) => ({ a: l.a, b: l.b, period: l.period, name: "" })),
    ...s.breaks.map((b) => ({ ...b, period: null })),
  ].sort((x, y) => x.a - y.a);
}

/** The bells most sections follow that day, and whether some follow others. */
export function commonBells(sections: readonly SectionDay[]): { bells: Bell[]; mixed: boolean } {
  const count = new Map<string, { n: number; bells: Bell[] }>();
  for (const s of sections) {
    const bells = bellsOf(s);
    if (bells.length === 0) continue;
    const key = JSON.stringify(bells.map((b) => [b.a, b.b, b.period]));
    const had = count.get(key);
    if (had) had.n++;
    else count.set(key, { n: 1, bells });
  }
  const best = [...count.values()].sort((x, y) => y.n - x.n)[0];
  return { bells: best?.bells ?? [], mixed: count.size > 1 };
}

/** The bell a time falls in; before school the first, after it none. */
export function bellAt(bells: readonly Bell[], minute: number): number {
  if (bells.length === 0 || minute >= bells.at(-1)!.b) return -1;
  return Math.max(0, bells.filter((b) => b.a <= minute).length - 1);
}

export type CellState = "ok" | "away" | "no_teacher" | "empty";

/** `away`: everyone teaching it is away. One of two teachers left is enough. */
export function stateOf(l: Lesson): CellState {
  if (l.what === null) return "empty";
  if (l.teachers.length === 0) return "no_teacher";
  return l.teachers.every((t) => t.away) ? "away" : "ok";
}

/** What a section is doing at a time. */
export function doingAt(s: SectionDay, minute: number): { lesson: Lesson } | { breakName: string } | null {
  const lesson = s.lessons.find((l) => l.a <= minute && minute < l.b);
  if (lesson) return { lesson };
  const rest = s.breaks.find((b) => b.a <= minute && minute < b.b);
  return rest ? { breakName: rest.name } : null;
}

/** Periods still to come (or running) whose teacher is away. */
export function uncovered(sections: readonly SectionDay[], fromMinute: number) {
  return sections.flatMap((s) => s.lessons.filter((l) => l.b > fromMinute && stateOf(l) === "away").map((lesson) => ({ section: s, lesson })));
}
