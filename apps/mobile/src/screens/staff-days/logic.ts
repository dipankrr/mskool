import { formatClock, weekdaySpan } from "../../lib/format";
import { num, staffDaysCopy as c } from "./copy";
import type { DayPerson, Due, LeaveType, StaffDayState, StaffMark } from "./data";

/** What the marking and month screens work out for themselves. Pure, so it is tested. */

/** The marks a working day can have, in the order the sheet shows them. */
export const MARKS = ["present", "on_duty", "late", "half", "absent", "leave"] as const;
export type MarkKind = (typeof MARKS)[number];

/** What is chosen for one person and not saved yet. `null` = nothing chosen. */
export type Draft = StaffMark | null;
export type Edits = Readonly<Record<string, { mark: Draft; seen: string }>>;

const SAVED = new Set<string>(["present", "late", "absent", "on_duty", "worked_off", "half", "leave"]);
export const isMarked = (s: StaffDayState) => SAVED.has(s.kind);

/** A saved day as the marks on screen. */
export function draftOf(s: StaffDayState): Draft {
  switch (s.kind) {
    case "present":
    case "absent":
    case "on_duty":
      return { kind: s.kind };
    case "late":
      return { kind: "late", minutes: s.minutes ?? null };
    case "leave":
      return s.typeId ? { kind: "leave", typeId: s.typeId } : null;
    case "half":
      return s.typeId ? { kind: "half", typeId: s.typeId, half: s.half ?? "second" } : null;
    case "worked_off":
      return { kind: "worked_off", choice: s.choice ?? "note" };
    default:
      return null;
  }
}

/** Where marking starts: everyone present, so only the exceptions are tapped (A1). */
export function firstDraft(p: Pick<DayPerson, "state" | "recordSaysAway">): Draft {
  if (p.state.kind === "unmarked") return p.recordSaysAway ? null : { kind: "present" };
  return draftOf(p.state);
}

const key = (d: Draft) =>
  d === null ? "" : [d.kind, "minutes" in d ? (d.minutes ?? "") : "", "typeId" in d ? d.typeId : "", "half" in d ? d.half : "", "choice" in d ? d.choice : ""].join(":");
export const sameDraft = (a: Draft, b: Draft) => key(a) === key(b);
/** Whether saving this would change what is there. */
export const isChange = (state: StaffDayState, draft: Draft) => !sameDraft(draftOf(state), draft);

export type Tally = { present: number; late: number; half: number; absent: number; leave: number; in: number; out: number; none: number };
/** The strip's figures. On duty counts as present; late and half days count as in. */
export function tally(drafts: readonly Draft[]): Tally {
  const n = { present: 0, late: 0, half: 0, absent: 0, leave: 0, none: 0 };
  for (const d of drafts) {
    if (!d || d.kind === "clear") n.none += 1;
    else if (d.kind === "on_duty" || d.kind === "worked_off") n.present += 1;
    else n[d.kind] += 1;
  }
  return { ...n, in: n.present + n.late + n.half, out: n.absent + n.leave };
}

type LeftRow = { typeId: string; days: number | null };
export const leftOf = (left: readonly LeftRow[], typeId: string) => left.find((l) => l.typeId === typeId);

/** The leave someone can be given for one day: long leave is recorded with its dates, and earned days must be there. */
export function pickable(types: readonly LeaveType[], left: readonly LeftRow[], half: boolean, current?: string): LeaveType[] {
  return types.filter(
    (t) => t.id === current || (!t.archived && !t.everyDay && (!half || t.halfDays) && (t.kind !== "earned" || (leftOf(left, t.id)?.days ?? 0) > 0)),
  );
}

/** The type picked first: one with enough days left, so nobody goes unpaid by a default. */
export function firstType(types: readonly LeaveType[], left: readonly LeftRow[], half: boolean): string | null {
  const can = pickable(types, left, half);
  const need = half ? 0.5 : 1;
  const enough = can.find((t) => {
    if (t.kind !== "normal") return false;
    const days = leftOf(left, t.id)?.days;
    return days === null || (days ?? 0) >= need;
  });
  return (enough ?? can.find((t) => t.kind === "normal") ?? can[0])?.id ?? null;
}

/** "6 left", "None left, unpaid", "No pay". */
export function leftNote(type: LeaveType, left: readonly LeftRow[]): { text: string; bad: boolean } {
  if (type.kind === "unpaid") return { text: c.mark.noPay, bad: false };
  const days = leftOf(left, type.id)?.days;
  if (days === null || days === undefined) return { text: "", bad: false };
  return days > 0 ? { text: c.mark.left(num(days)), bad: false } : { text: c.mark.noneLeft, bad: true };
}

/** "Casual leave, unpaid" */
export function describe(s: StaffDayState, types: readonly LeaveType[]): string {
  const type = types.find((t) => t.id === s.typeId);
  const leave = type ? c.leaveName(type.name) : c.status.leave;
  const cost = type?.kind !== "unpaid" && s.days !== undefined && (s.paid ?? 0) < s.days ? `, ${c.unpaid}` : "";
  if (s.kind === "late" && s.minutes) return c.lateBy(s.minutes);
  if (s.kind === "leave") return leave + cost;
  if (s.kind === "half") return `${c.halfOff[s.half ?? "second"]}, ${leave.toLowerCase()}${cost}`;
  if (s.kind === "worked_off") return s.choice ? `${c.status.worked_off}, ${c.choiceDone[s.choice]}` : c.status.worked_off;
  return c.status[s.kind];
}
export const describeDraft = (d: Draft, types: readonly LeaveType[]) => (d === null || d.kind === "clear" ? c.status.unmarked : describe({ ...d } as StaffDayState, types));

/** How a day is coloured in a month: one thin box, or one calendar square. */
export type DayTone = "in" | "part" | "absent" | "leave" | "worked" | "unmarked" | "off" | "none";
export function toneOf(s: StaffDayState, types: readonly LeaveType[]): DayTone {
  switch (s.kind) {
    case "present":
    case "on_duty":
      return "in";
    case "late":
    case "half":
      return "part";
    case "absent":
      return "absent";
    case "leave": {
      const unpaid = types.find((t) => t.id === s.typeId)?.kind === "unpaid" || (s.days !== undefined && (s.paid ?? 0) === 0);
      return unpaid ? "absent" : "leave";
    }
    case "worked_off":
      return "worked";
    case "unmarked":
      return "unmarked";
    case "out":
      return "none";
    default:
      return "off";
  }
}

/** The letter in a small square. */
export function letterOf(s: StaffDayState): string {
  const letters: Partial<Record<StaffDayState["kind"], string>> = { present: "P", late: "L", absent: "A", on_duty: "D", half: "½", leave: "OL", worked_off: "+", unmarked: "?" };
  return letters[s.kind] ?? "";
}

/** The last working days before a date, oldest first: what the squares under a name show. */
export function lastDays(dates: readonly string[], states: readonly StaffDayState[], before: string, n = 5): { date: string; state: StaffDayState }[] {
  return dates
    .map((date, i) => ({ date, state: states[i]! }))
    .filter((d) => d.date < before && !["off", "out", "future"].includes(d.state.kind))
    .slice(-n);
}

/** "" when empty, the number when it is whole or half days, null when it isn't. */
export function readDays(text: string): number | "" | null {
  const t = text.trim().replace("½", ".5").replace(",", ".");
  if (!t) return "";
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 366 && Number.isInteger(n * 2) ? n : null;
}

/** "Mon to Sat", "Mon, Wed and Fri", or the days off when there are few. */
export function weekText(week: readonly boolean[]): string {
  const on = week.flatMap((x, i) => (x ? [i] : []));
  if (on.length === 7) return "every day";
  if (on.length > 2 && on.at(-1)! - on[0]! === on.length - 1) return `${c.weekdays[on[0]!]} to ${c.weekdays[on.at(-1)!]}`;
  return on.map((i) => c.weekdays[i]).join(", ");
}

type CalDay = { date: string; students: string; name: string | null; groups: Record<"teaching" | "office", { in: boolean; why: string }> };
export const staffDiffer = (d: CalDay) => d.groups.teaching.in !== d.groups.office.in || (d.students !== "unset" && (d.students !== "off") !== d.groups.teaching.in);
const isEvent = (d: CalDay) => [d.groups.teaching.why, d.groups.office.why].some((w) => w === "holiday" || w === "change");

/** Days off and changes in a row as one entry: the break is one line, not six. A plain Sunday inside it doesn't split it. */
export function calendarRuns<T extends CalDay>(days: readonly T[]): { from: T; to: T }[] {
  const id = (d: T) => [d.name, d.students, d.groups.teaching.in, d.groups.office.in].join("|");
  const out: { from: T; to: T }[] = [];
  let gap = false;
  for (const d of days) {
    if (!isEvent(d)) {
      gap = gap || d.groups.teaching.in || d.groups.office.in;
      continue;
    }
    const last = out.at(-1);
    if (last && !gap && id(last.to) === id(d)) last.to = d;
    else out.push({ from: d, to: d });
    gap = false;
  }
  return out;
}

/** Where everyone stands on a day people check in on their phones. */
export function sortCheckIns(people: readonly DayPerson[]) {
  const waiting = people.filter((p) => p.checkIn?.state === "waiting");
  const rest = people.filter((p) => p.checkIn?.state !== "waiting");
  return {
    odd: waiting.filter((p) => p.checkIn!.reasons.length),
    right: waiting.filter((p) => !p.checkIn!.reasons.length),
    notIn: rest.filter((p) => p.state.kind === "unmarked"),
    in: rest.filter((p) => ["present", "late", "half", "on_duty", "worked_off"].includes(p.state.kind)),
    out: rest.filter((p) => p.state.kind === "absent" || p.state.kind === "leave"),
  };
}

// ── Start times (ADR-137). Weeks are Sunday first; people read them Monday first. ──

/** Sunday-first positions, in the order a week is read. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export type Starts = readonly (string | null)[];
export const NO_STARTS: Starts = [null, null, null, null, null, null, null];

/** The days that share a time, in reading order: each time once, with its days counted from Monday. */
function byTime(week: Starts): { at: string; days: number[] }[] {
  const out = new Map<string, number[]>();
  WEEK_ORDER.forEach((d, i) => {
    const at = week[d];
    if (at) out.set(at, [...(out.get(at) ?? []), i]);
  });
  return [...out].map(([at, days]) => ({ at, days }));
}
const say = (x: { at: string; days: number[] }) => `${weekdaySpan(x.days)} ${formatClock(x.at)}`;

/** "Sat 7:30 am", or that every day is the same. */
export const otherDays = (starts: Starts, usual: string): string => byTime(starts.map((s) => (s === usual ? null : s))).map(say).join(", ") || c.times.same;

/** "6:30 am", or "6:30 am, Tue and Wed 10:30 am": the time most days have, then the days that differ. */
export function dueText(due: readonly (Due | null)[]): string {
  const [most, ...rest] = byTime(due.map((d) => d?.at ?? null)).sort((a, b) => b.days.length - a.days.length);
  return most ? [formatClock(most.at), ...rest.map(say)].join(", ") : c.times.noDays;
}
/** "From the timetable", or "Own time and timetable" when the days come from different places. */
export function dueFrom(due: readonly (Due | null)[]): string | null {
  const froms = (["own", "timetable", "group"] as const).filter((f) => due.some((d) => d?.from === f));
  if (froms.length < 2) return froms[0] ? c.times.from[froms[0]] : null;
  const text = `${froms.slice(0, -1).map((f) => c.times.fromPart[f]).join(", ")} and ${c.times.fromPart[froms.at(-1)!]}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Where the sheet starts: the times all of them already have, or nothing when they differ. */
export function sharedStarts(people: readonly { starts: Starts | null }[]): Starts | null {
  const [first, ...rest] = people.map((p) => p.starts);
  return first && rest.every((s) => s?.every((x, i) => x === first[i])) ? first : null;
}

/** Minutes after midnight to "9:10 am". */
export function plusMinutes(time: string, add: number): string {
  const total = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + add;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
