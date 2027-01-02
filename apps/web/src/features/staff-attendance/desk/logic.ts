import { num, staffAttCopy as c } from "./copy";
import type { DayPerson, LeaveType, StaffDayState, StaffMark } from "./data";

/** The order every week is shown in. The server's weeks run from Sunday. */
export const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0] as const;

/** "Sat 7:30 am", or "Mon, Tue 6:30 am, Sat 7:30 am". Nothing for a week that says nothing. */
export function sayStarts(starts: readonly (string | null)[], clock: (at: string) => string): string {
  const at = new Map<string, string[]>();
  for (const day of MONDAY_FIRST) if (starts[day]) at.set(starts[day], [...(at.get(starts[day]) ?? []), c.weekdays[day]!]);
  return [...at].map(([time, days]) => `${days.join(", ")} ${clock(time)}`).join(", ");
}

/** What the marking page and the register work out for themselves. Pure, so it is tested. */

/** The six marks a working day can have, in the order every screen shows them. */
export const MARKS = ["present", "late", "half", "absent", "leave", "on_duty"] as const;
export type MarkKind = (typeof MARKS)[number];

/** What is chosen for one person and not saved yet. `null` = nothing chosen. */
export type Draft = StaffMark | null;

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

/** Where marking starts: everyone present, so only the exceptions are clicked (A1). */
export function firstDraft(p: Pick<DayPerson, "state" | "recordSaysAway">): Draft {
  if (p.state.kind === "unmarked") return p.recordSaysAway ? null : { kind: "present" };
  return draftOf(p.state);
}

/** Where everyone stands on a day staff check in on their phones. */
export function sortCheckIns<T extends Pick<DayPerson, "state" | "checkIn">>(people: readonly T[]) {
  const waiting = people.filter((p) => p.checkIn?.state === "waiting");
  const rest = people.filter((p) => p.checkIn?.state !== "waiting");
  const is = (...kinds: StaffDayState["kind"][]) => rest.filter((p) => kinds.includes(p.state.kind));
  return { waiting, notIn: is("unmarked"), marked: is("present", "late", "half", "on_duty", "absent", "worked_off"), leave: is("leave"), off: is("off") };
}

const key = (d: Draft) =>
  d === null ? "" : [d.kind, "minutes" in d ? (d.minutes ?? "") : "", "typeId" in d ? d.typeId : "", "half" in d ? d.half : "", "choice" in d ? d.choice : ""].join(":");
export const sameDraft = (a: Draft, b: Draft) => key(a) === key(b);

/** Whether saving this would change what is there. */
export const isChange = (state: StaffDayState, draft: Draft) => !sameDraft(draftOf(state), draft);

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

/** "6 left before this", or what it costs. */
export function leftNote(types: readonly LeaveType[], left: readonly LeftRow[], typeId: string, need: number): { text: string; bad: boolean } {
  const type = types.find((t) => t.id === typeId);
  if (!type || type.kind === "unpaid") return { text: c.day.noPay, bad: false };
  const days = leftOf(left, typeId)?.days;
  if (days === null || days === undefined) return { text: "", bad: false };
  if (days >= need) return { text: c.day.leftBefore(num(days)), bad: false };
  return days > 0 ? { text: c.day.partLeft(num(days)), bad: true } : { text: c.day.noneLeft, bad: true };
}

/** "Casual leave, unpaid", for titles, history and print. */
export function describe(s: StaffDayState, types: readonly LeaveType[]): string {
  const type = types.find((t) => t.id === s.typeId);
  const leave = type ? c.leaveName(type.name) : c.status.leave;
  const cost = type?.kind !== "unpaid" && s.days !== undefined && (s.paid ?? 0) < s.days ? `, ${c.unpaid}` : "";
  if (s.kind === "late" && s.minutes) return c.lateBy(s.minutes);
  if (s.kind === "leave") return leave + cost;
  if (s.kind === "half") return `${c.status.half}, ${leave.toLowerCase()}${cost}`;
  if (s.kind === "worked_off") return s.choice ? `${c.status.worked_off}: ${c.choiceDone[s.choice].toLowerCase()}` : c.status.worked_off;
  return c.status[s.kind];
}

/** The same for something chosen but not saved. */
export const describeDraft = (d: Draft, types: readonly LeaveType[]) => (d === null || d.kind === "clear" ? c.status.unmarked : describe({ ...d } as StaffDayState, types));

/** One letter per leave type that no other mark or type uses. */
export function lettersOf(types: readonly LeaveType[]): Map<string, string> {
  const used = new Set(["P", "L", "A", "D"]);
  const out = new Map<string, string>();
  for (const t of types) {
    const wanted = t.kind === "earned" ? ["E"] : [];
    const letter = [...wanted, ...t.name.toUpperCase().replace(/[^A-Z]/g, ""), ..."VWXYZQRTNMHKG"].find((x) => !used.has(x)) ?? "V";
    used.add(letter);
    out.set(t.id, letter);
  }
  return out;
}

export function letterOf(s: StaffDayState, letters: ReadonlyMap<string, string>): string {
  switch (s.kind) {
    case "present":
      return "P";
    case "late":
      return "L";
    case "absent":
      return "A";
    case "on_duty":
      return "D";
    case "half":
      return "½";
    case "worked_off":
      return "+";
    case "leave":
      return letters.get(s.typeId ?? "") ?? "V";
    case "unmarked":
      return "?";
    case "out":
      return "·";
    default:
      return "";
  }
}

/** "" when empty, the number when it is whole or half days, null when it isn't. */
export function readDays(text: string): number | "" | null {
  const t = text.trim().replace("½", ".5").replace(",", ".");
  if (!t || t === "-" || t === "–") return "";
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 366 && Number.isInteger(n * 2) ? n : null;
}

/** Paste a block of cells from Excel: the box clicked is the top left, and what runs off the edge is dropped. */
export function pasteDays(
  grid: Readonly<Record<string, string>>,
  rows: readonly string[],
  cols: readonly string[],
  at: { row: string; col: string },
  text: string,
): { grid: Record<string, string>; cells: number } {
  const next = { ...grid };
  const [top, left] = [rows.indexOf(at.row), cols.indexOf(at.col)];
  let cells = 0;
  text
    .replace(/\r/g, "")
    .replace(/\n$/, "")
    .split("\n")
    .forEach((line, r) =>
      line.split("\t").forEach((cell, i) => {
        const [row, col] = [rows[top + r], cols[left + i]];
        const value = readDays(cell);
        if (!row || !col || value === null) return;
        next[`${row}|${col}`] = value === "" ? "" : String(value);
        cells += 1;
      }),
    );
  return { grid: next, cells };
}

/**
 * The place in a pasted Google Maps address, or in "22.57, 88.36". A short link
 * holds no place until it is opened. The pin (!3d!4d) wins over the middle of
 * the map (@), because the map may have been dragged away from it.
 */
export function parsePlace(text: string): { lat: number; lng: number } | "short" | null {
  let t = text.trim();
  try {
    t = decodeURIComponent(t);
  } catch {
    // A stray % is not an address; read it as it is.
  }
  const n = "(-?\\d{1,3}(?:\\.\\d+)?)";
  const pins = [...t.matchAll(new RegExp(`!3d${n}!4d${n}`, "g"))];
  const hit = pins.at(-1) ?? t.match(new RegExp(`[?&](?:q|query|ll|destination)=(?:loc:)?${n},[\\s+]*${n}`)) ?? t.match(new RegExp(`@${n},${n}`)) ?? t.match(new RegExp(`^${n}\\s*,\\s*${n}$`));
  if (!hit) return /^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl)\//.test(t) ? "short" : null;
  const [lat, lng] = [Number(hit[1]), Number(hit[2])];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

type CalDay = { date: string; students: string; name: string | null; groups: Record<"teaching" | "office", { in: boolean; why: string }> };
export const staffDiffer = (d: CalDay) => d.groups.teaching.in !== d.groups.office.in || (d.students !== "unset" && (d.students !== "off") !== d.groups.teaching.in);
const isEvent = (d: CalDay) => d.groups.teaching.why === "holiday" || d.groups.office.why === "holiday" || d.groups.teaching.why === "change" || d.groups.office.why === "change";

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
