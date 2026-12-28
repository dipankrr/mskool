import { intlLocale, monthStyle } from "@/lib/i18n";
import { startCopy as t } from "./copy";

/**
 * The first-login screen's rules, kept apart from the drawing so they read in
 * one place: what the gap before the first day is, which questions show, what
 * gets saved, and what "Your setup will include" lists.
 */

export type YesNo = "yes" | "no";
export type Owe = "yes" | "no" | "unsure";
/** "mark" is an old answer, no longer offered: it reads as "later". */
export type AttendanceBefore = "import" | "totals" | "leave" | "later";
export type TermOneMarks = "now" | "later" | "never";

export type StartAnswers = {
  oldDues?: Owe;
  feesCollected?: YesNo;
  paidAhead?: YesNo;
  /** Undefined = not picked yet; the default follows the gap. */
  attendanceBefore?: AttendanceBefore | "mark";
  examHeld?: YesNo;
  termOneMarks?: TermOneMarks;
};

const DAY = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, timeZone: "UTC" });
const DAY_YEAR = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, year: "numeric", timeZone: "UTC" });
const MONTH_LONG = new Intl.DateTimeFormat(intlLocale, { month: "long", timeZone: "UTC" });

function parts(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y: y!, m: m!, d: d! };
}

/** `2026-12-15` → `15 Dec`, or `15 Dec 2026` with the year. */
export function dayLabel(iso: string, withYear = false): string {
  const { y, m, d } = parts(iso);
  // en-IN says "Sept"; this page always said "Sep".
  return (withYear ? DAY_YEAR : DAY).format(new Date(Date.UTC(y, m - 1, d))).replace("Sept", "Sep");
}

/** `2026-12-15` → `December`. */
export function monthName(iso: string): string {
  const { y, m } = parts(iso);
  return MONTH_LONG.format(new Date(Date.UTC(y, m - 1, 1)));
}

/**
 * Working days from the session start up to (not including) the first day.
 * An approximation: Monday to Saturday, no holidays. The school calendar may
 * not exist yet on day one.
 */
export function workingDaysBetween(startIso: string, firstDayIso: string): number {
  const a = parts(startIso);
  const b = parts(firstDayIso);
  const from = Date.UTC(a.y, a.m - 1, a.d);
  const to = Date.UTC(b.y, b.m - 1, b.d);
  let n = 0;
  for (let ms = from; ms < to; ms += 86_400_000) {
    if (new Date(ms).getUTCDay() !== 0) n += 1;
  }
  return n;
}

/** Nothing chosen (or an old answer): decide later, and the step stays open. */
export function attendanceAnswer(a: StartAnswers["attendanceBefore"]): AttendanceBefore {
  return a === undefined || a === "mark" ? "later" : a;
}

export function clampIso(iso: string, min: string, max: string): string {
  return iso < min ? min : iso > max ? max : iso;
}

/** `2026-04-01` to `2027-03-31` → `2026-27`; inside one year → `2026`. */
export function sessionName(start: string, end: string): string {
  const a = start.slice(0, 4);
  const b = end.slice(0, 4);
  return b > a ? `${a}-${b.slice(2)}` : a;
}

/** The last day of the year that starts on `start`. */
export function yearFrom(start: string): string {
  const { y, m, d } = parts(start);
  return new Date(Date.UTC(y + 1, m - 1, d - 1)).toISOString().slice(0, 10);
}

/**
 * A new school's first session, April to March around today. From January on, a
 * school may be joining for the session that is ending or for the next one, and only
 * it knows which: `other` is then the next one, and the page asks.
 */
export function firstSessions(today: string): { now: { startDate: string; endDate: string }; other: { startDate: string; endDate: string } | null } {
  const { y, m } = parts(today);
  const year = m >= 4 ? y : y - 1;
  const from = (start: number) => ({ startDate: `${start}-04-01`, endDate: `${start + 1}-03-31` });
  return { now: from(year), other: m <= 3 ? from(year + 1) : null };
}

export type StartView = {
  /** The first day is after the session start: section 3 shows. */
  gap: boolean;
  gapDays: number;
  attendance: AttendanceBefore;
  /** The first day that will be saved (null = the session start). */
  savedFirstDay: string | null;
  /** The day billing starts from, for the live list. */
  countFrom: string;
  /** Visible questions not answered yet. */
  left: number;
};

export function viewOf(a: StartAnswers, sessionStart: string, firstDay: string): StartView {
  const gap = firstDay > sessionStart;
  const gapDays = gap ? workingDaysBetween(sessionStart, firstDay) : 0;
  const attendance = attendanceAnswer(a.attendanceBefore);
  const savedFirstDay = gap ? firstDay : null;

  let left = 0;
  if (!a.oldDues) left += 1;
  if (!a.feesCollected) left += 1;
  if (a.feesCollected === "yes" && !a.paidAhead) left += 1;
  if (gap) {
    if (!a.examHeld) left += 1;
    if (a.examHeld === "yes" && !a.termOneMarks) left += 1;
  }

  return { gap, gapDays, attendance, savedFirstDay, countFrom: savedFirstDay ?? sessionStart, left };
}

/** Only the answers whose questions are on screen are saved. */
export function answersToSave(a: StartAnswers, v: StartView) {
  return {
    oldDues: a.oldDues,
    feesCollected: a.feesCollected,
    paidAhead: a.feesCollected === "yes" ? a.paidAhead : undefined,
    attendanceBefore: v.gap ? v.attendance : undefined,
    examHeld: v.gap ? a.examHeld : undefined,
    termOneMarks: v.gap && a.examHeld === "yes" ? a.termOneMarks : undefined,
  };
}

export type LiveItem = { key: string; title: string; hint: string; adds: boolean };

/** "Your setup will include": grows and shrinks with the answers. */
export function liveList(a: StartAnswers, v: StartView, sessionStart: string, firstDay: string): LiveItem[] {
  const L = t.live;
  const out: LiveItem[] = [];
  const add = (key: string, title: string, hint: string, adds = true) => out.push({ key, title, hint, adds });
  const day = dayLabel(firstDay);
  const start = dayLabel(sessionStart);

  add("basics", L.basics, L.basicsHint);
  // Joined partway or already took fees: money from before goes on a sheet per class (ADR-113).
  const sheet = v.gap || a.feesCollected === "yes";
  if (a.oldDues === "yes") add("oldDues", L.oldDues, sheet ? L.oldDuesOnSheet : L.oldDuesHint);
  if (a.oldDues === "unsure") add("oldDuesLater", L.oldDuesLater, L.oldDuesLaterHint);
  if (a.feesCollected === "yes") add("feesPaid", L.feesPaid, L.feesPaidHint);
  if (a.feesCollected === "yes" && a.paidAhead === "yes") add("paidAhead", L.paidAhead, L.paidAheadHint);

  if (v.gap) {
    add("workingDays", L.workingDays(day), L.workingDaysHint);
    if (v.attendance === "import") add("import", L.imported(start), L.importedHint);
    else if (v.attendance === "totals") add("totals", L.totals(start), L.totalsHint);
    else if (v.attendance === "later") add("attLater", L.attLater, L.attLaterHint);
    else add("leftOut", L.leftOut(day), L.leftOutHint, false);
    if (a.examHeld === "yes") {
      if (a.termOneMarks === "now") add("marksNow", L.marksNow, L.marksNowHint);
      else if (a.termOneMarks === "later") add("marksLater", L.marksLater, L.marksLaterHint);
      else if (a.termOneMarks === "never") add("marksNever", L.marksNever, L.marksNeverHint, false);
    }
  }

  if (sheet) add("billing", L.billingSheet, L.billingSheetHint);
  else add("billing", L.billing(monthName(v.countFrom)), L.billingHint);
  return out;
}
