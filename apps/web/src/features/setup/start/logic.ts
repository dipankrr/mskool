import { startCopy as t } from "./copy";

/**
 * The first-login screen's rules, kept apart from the drawing so they read in
 * one place: what the gap before the first day is, which questions show, what
 * gets saved, and what "Your setup will include" lists.
 */

export type YesNo = "yes" | "no";
export type Owe = "yes" | "no" | "unsure";
export type AttendanceBefore = "mark" | "totals" | "leave";
export type TermOneMarks = "now" | "later" | "never";

export type StartAnswers = {
  oldDues?: Owe;
  feesCollected?: YesNo;
  paidAhead?: YesNo;
  /** Undefined = not picked yet; the default follows the gap. */
  attendanceBefore?: AttendanceBefore;
  examHeld?: YesNo;
  termOneMarks?: TermOneMarks;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

function parts(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y: y!, m: m!, d: d! };
}

/** `2026-12-15` → `15 Dec`, or `15 Dec 2026` with the year. */
export function dayLabel(iso: string, withYear = false): string {
  const { y, m, d } = parts(iso);
  return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ""}`;
}

/** `2026-12-15` → `December`. */
export function monthName(iso: string): string {
  return MONTHS_LONG[parts(iso).m - 1]!;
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

/** Up to this many working days, marking them by hand is the suggestion. */
export const MARK_DAYS_LIMIT = 10;

export function defaultAttendance(gapDays: number): AttendanceBefore {
  return gapDays <= MARK_DAYS_LIMIT ? "mark" : "leave";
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
  const attendance = a.attendanceBefore ?? defaultAttendance(gapDays);
  // Marking the earlier days only moves where attendance counts from: billing
  // still starts on the first day.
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
  if (a.oldDues === "yes") add("oldDues", L.oldDues, L.oldDuesHint);
  if (a.oldDues === "unsure") add("oldDuesLater", L.oldDuesLater, L.oldDuesLaterHint);
  if (a.feesCollected === "yes") add("feesTaken", L.feesTaken, L.feesTakenHint);
  if (a.feesCollected === "yes" && a.paidAhead === "yes") add("paidUpTo", L.paidUpTo, L.paidUpToHint);

  if (v.gap) {
    if (v.attendance === "mark") {
      add("markFrom", L.markFromStart(start), L.markFromStartHint(day));
    } else {
      add("workingDays", L.workingDays(day), L.workingDaysHint);
      if (v.attendance === "totals") add("totals", L.totals, L.totalsHint);
      else add("leftOut", L.leftOut(day), L.leftOutHint, false);
    }
    if (a.examHeld === "yes") {
      if (a.termOneMarks === "now") add("marksNow", L.marksNow, L.marksNowHint);
      else if (a.termOneMarks === "later") add("marksLater", L.marksLater, L.marksLaterHint);
      else if (a.termOneMarks === "never") add("marksNever", L.marksNever, L.marksNeverHint, false);
    }
  }

  add("billing", L.billing(monthName(v.countFrom)), L.billingHint);
  return out;
}
