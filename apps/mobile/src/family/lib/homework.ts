import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { addDays, isoOf, mondayOf, weekdayOf } from "./days";

/**
 * The family homework rules that are worked out on the phone: the word a row
 * shows, which week and day the list opens on, and what each day still holds.
 * Pure, so they are unit-tested without a screen.
 */

export type PortalItem = inferRouterOutputs<AppRouter>["portalHomework"]["list"][number];
export type PortalDetail = inferRouterOutputs<AppRouter>["portalHomework"]["get"];

/** The server's words plus "done": a ticked homework says Done, not Sent. */
export type ShownWord = PortalItem["word"] | "done";

export function shownWord(item: Pick<PortalItem, "word" | "comesBack">): ShownWord {
  return item.word === "sent" && item.comesBack === "tick" ? "done" : item.word;
}

/** Still the child's to act on: not sent, or sent back. */
export function isOpen(item: Pick<PortalItem, "word">): boolean {
  return item.word === "to_do" || item.word === "redo";
}

export type Countdown =
  | { kind: "left"; amount: number; unit: "m" | "h" | "d"; tone: "critical" | "caution" | "neutral" }
  /** Past due, but the teacher's late window is still open. */
  | { kind: "lateOpen"; amount: number; unit: "m" | "h" | "d" }
  | { kind: "closed" };

function span(ms: number): { amount: number; unit: "m" | "h" | "d" } {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return { amount: minutes, unit: "m" };
  const hours = Math.round(minutes / 60);
  if (hours < 24) return { amount: hours, unit: "h" };
  return { amount: Math.round(hours / 24), unit: "d" };
}

/** "40m left", "13h left", "5d left"; after the due time, the late window or closed. */
export function countdown(dueAt: Date | string, closeAt: Date | string, now = new Date()): Countdown {
  const due = new Date(dueAt).getTime();
  const close = new Date(closeAt).getTime();
  const t = now.getTime();
  if (t < due) {
    const ms = due - t;
    const tone = ms < 3_600_000 ? "critical" : ms < 86_400_000 ? "caution" : "neutral";
    return { kind: "left", ...span(ms), tone };
  }
  if (t < close) return { kind: "lateOpen", ...span(close - t) };
  return { kind: "closed" };
}

// ---- The week

/** A homework as the list holds it. `ready`: ticked on this phone only, for work that sends nothing back. */
export type HomeworkItem = PortalItem & { ready?: boolean };

export function withReady(items: readonly PortalItem[], ticks: ReadonlySet<string>): HomeworkItem[] {
  return items.map((item) => (item.word === "to_do" && ticks.has(item.studentAssignmentId) && sendsNothing(item) ? { ...item, ready: true } : item));
}

/** Brought to class, or nothing to show for it: the app has nothing to send. */
export const sendsNothing = (item: Pick<PortalItem, "comesBack">) => item.comesBack === "brought" || item.comesBack === "none";

export const dueDay = (item: Pick<PortalItem, "dueAt">) => isoOf(new Date(item.dueAt));

/** What one homework means for its day: still to do, needs care (late, sent back), missed, or done with. */
export type DayMark = "open" | "care" | "missed" | "done";

export function dayMark(item: Pick<HomeworkItem, "word" | "dueAt" | "ready">, now: Date): DayMark {
  if (item.word === "redo") return "care";
  if (item.word === "to_do") {
    if (item.ready) return "done";
    return new Date(item.dueAt).getTime() <= now.getTime() ? "care" : "open";
  }
  return item.word === "missed" ? "missed" : "done";
}

/** Checked, but not good enough: shown in the colour of work that needs care. */
export const needsWork = (item: Pick<PortalItem, "checkStatus" | "gradingMode" | "remark">) =>
  item.checkStatus === "incomplete" || (item.gradingMode === "remark" && item.remark === "bad");

const byDue = (a: PortalItem, b: PortalItem) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
const ORDER: Record<DayMark, number> = { care: 0, open: 1, missed: 2, done: 3 };

export type Day = { iso: string; items: HomeworkItem[]; marks: DayMark[]; left: number; missed: number; done: number; minutes: number };

/** One day's homework, what is left on top. */
export function dayOf(items: readonly HomeworkItem[], iso: string, now: Date): Day {
  const its = items
    .filter((item) => dueDay(item) === iso)
    .sort((a, b) => ORDER[dayMark(a, now)] - ORDER[dayMark(b, now)] || byDue(a, b));
  const marks = its.map((item) => dayMark(item, now));
  const left = its.filter((_, i) => marks[i] === "open" || marks[i] === "care");
  const missed = marks.filter((m) => m === "missed").length;
  return {
    iso,
    items: its,
    marks,
    left: left.length,
    missed,
    done: its.length - left.length - missed,
    minutes: left.reduce((sum, item) => sum + (item.estimatedMinutes ?? 0), 0),
  };
}

/** Monday to Saturday; Sunday joins only in a week when something is due on it. */
export function weekDays(items: readonly HomeworkItem[], monday: string): string[] {
  const sunday = addDays(monday, 6);
  const days = Array.from({ length: 6 }, (_, i) => addDays(monday, i));
  return items.some((item) => dueDay(item) === sunday) ? [...days, sunday] : days;
}

/**
 * The day to open on: the next one with homework, done or not, so finishing it
 * still says "All done". Today only counts while something is left for it.
 */
export function openingDay(items: readonly HomeworkItem[], now: Date): string {
  const ahead = items.filter((item) => new Date(item.dueAt).getTime() > now.getTime()).sort(byDue);
  const today = isoOf(now);
  const left = (item: HomeworkItem) => ["open", "care"].includes(dayMark(item, now));
  const next = ahead.find((item) => dueDay(item) !== today || left(item)) ?? ahead[0];
  if (next) return dueDay(next);
  // A quiet Sunday has no place in the strip: show the Monday after it.
  return weekdayOf(today) === "0" && !items.some((item) => dueDay(item) === today) ? addDays(today, 1) : today;
}

/** The day to land on after moving to another week. */
export function landingDay(items: readonly HomeworkItem[], monday: string, now: Date): string {
  const opens = openingDay(items, now);
  if (mondayOf(opens) === monday) return opens;
  const withWork = weekDays(items, monday).filter((iso) => items.some((item) => dueDay(item) === iso));
  const past = monday < mondayOf(isoOf(now));
  return (past ? withWork.at(-1) : withWork[0]) ?? monday;
}

/** The first and last weeks worth turning to, by their Mondays. */
export function weekSpan(items: readonly HomeworkItem[], now: Date): { first: string; last: string } {
  const mondays = [mondayOf(openingDay(items, now)), mondayOf(isoOf(now)), ...items.map((item) => mondayOf(dueDay(item)))].sort();
  return { first: mondays[0]!, last: mondays.at(-1)! };
}

/**
 * What stands under the opening day, each homework once: work that needs care
 * from other days, news from a teacher, and what is due after.
 */
export function around(items: readonly HomeworkItem[], iso: string, now: Date): { care: HomeworkItem[]; news: HomeworkItem[]; later: HomeworkItem[] } {
  const others = items.filter((item) => dueDay(item) !== iso).sort(byDue);
  const care = others.filter((item) => dayMark(item, now) === "care");
  const later = others.filter((item) => dayMark(item, now) === "open" && dueDay(item) > iso);
  const news = others.filter((item) => !care.includes(item) && !later.includes(item) && (item.isNew || item.newReplies > 0)).reverse();
  return { care, news, later };
}

/** The next open homework after this one, for "Next: …" after sending. */
export function nextOpen(items: readonly PortalItem[], afterId: string): PortalItem | null {
  return (
    [...items]
      .filter((item) => item.word === "to_do" && item.studentAssignmentId !== afterId)
      .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0] ?? null
  );
}

/** A stable colour slot (0–4) for a subject, by its name. */
export function subjectSlot(name: string, slots = 5): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return hash % slots;
}

/** Marks as stored ("8.00") without the decimals; halves keep them. */
export function trimMarks(value: string | null): string | null {
  if (value === null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : value;
}

/** The short result inside a Checked word: "9/10", "A", "Excellent"; null when none. */
export function resultLabel(
  item: Pick<PortalItem, "gradingMode" | "marks" | "maxMarks" | "grade" | "remark">,
): { value: string; unit?: string } | { remark: NonNullable<PortalItem["remark"]> } | null {
  if (item.gradingMode === "marks" && item.marks !== null) {
    return { value: trimMarks(item.marks) ?? "", unit: item.maxMarks ? `/${trimMarks(item.maxMarks)}` : undefined };
  }
  if (item.gradingMode === "grade" && item.grade) return { value: item.grade };
  if (item.gradingMode === "remark" && item.remark) return { remark: item.remark };
  return null;
}
