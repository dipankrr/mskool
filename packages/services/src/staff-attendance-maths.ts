import { datesBetween, weekdayOf } from "./calendar-tools";
import { inSpan, type Span } from "./payroll-maths";

/**
 * STAFF ATTENDANCE, THE RULES (ADR-089). Pure: facts in, answers out. Numbers
 * like A3 or C11 are the rows of docs/design/staff-pay-rules.md.
 *
 * Nothing worked out here is stored. A day off, "not marked", whether a day of
 * leave is paid and how many days are left all come from the same few facts,
 * so they can't disagree with each other or go stale.
 */

export type Group = "teaching" | "office";
export type Half = "first" | "second";
export type DayOffChoice = "pay" | "off" | "note";
/** Seven entries, index 0 = Sunday. */
export type Week = readonly boolean[];

export type Mark =
  | { status: "present" | "absent" | "on_duty" }
  | { status: "late"; minutes: number | null }
  | { status: "worked_off"; choice: DayOffChoice };

export type Leave = { id: string; typeId: string; from: string; to: string; half: Half | null; daysOff: "none" | "inside" | "all" };
export type LeaveType = {
  id: string;
  name: string;
  kind: "normal" | "earned" | "unpaid";
  daysPerYear: number | null;
  halfDays: boolean;
  everyDay: boolean;
  carryLimit: number;
};
export type BalanceFact = { typeId: string; year: number; takenBefore: number; allowance: number | null };

export type Calendar = {
  startsOn: string;
  today: string;
  /** Holidays in the school calendar: date → name. Weekly days off are not holidays (C13). */
  holidays: ReadonlyMap<string, string | null>;
  /** `date|group` → what the office decided. */
  changes: ReadonlyMap<string, { working: boolean; name: string | null }>;
  /** Newest first. */
  weeks: Record<Group, readonly { from: string; weekdays: Week }[]>;
};

export type Person = {
  staffId: string;
  joinedOn: string | null;
  leftOn: string | null;
  /** Between leaving once and coming back. */
  away?: readonly Span[];
  teaches: boolean;
  /** Newest first. */
  profiles: readonly { from: string; group: Group | null; weekdays: Week | null; starts?: readonly (string | null)[] | null }[];
  marks: ReadonlyMap<string, Mark>;
  leaves: readonly Leave[];
  balances: readonly BalanceFact[];
};

export type DayState = {
  kind: "out" | "off" | "future" | "unmarked" | "present" | "late" | "absent" | "on_duty" | "worked_off" | "half" | "leave";
  minutes?: number | null;
  choice?: DayOffChoice;
  typeId?: string;
  leaveId?: string;
  half?: Half;
  /** For leave: how much of the day is leave, and how much of that is paid. */
  days?: number;
  paid?: number;
};

export type DayRule = { off: boolean; why: "change" | "holiday" | "own_week" | "group_week"; name: string | null };

/** The leave year a date is in: 2026 is April 2026 to March 2027. */
export const leaveYearOf = (date: string): number => Number(date.slice(0, 4)) - (date.slice(5) < "04-01" ? 1 : 0);
export const leaveYearStart = (year: number): string => `${year}-04-01`;
export const leaveYearEnd = (year: number): string => `${year + 1}-03-31`;
const toHalf = (n: number) => Math.round(n * 2) / 2;

/** The newest entry that has begun. Before the oldest one, the oldest counts for a week and nothing does for a person. */
export const inForce = <T extends { from: string }>(rows: readonly T[], date: string): T | undefined => rows.find((r) => r.from <= date);

export function groupOn(person: Person, date: string): Group {
  return inForce(person.profiles, date)?.group ?? (person.teaches ? "teaching" : "office");
}

export function groupWeekOn(cal: Calendar, group: Group, date: string): Week {
  const rows = cal.weeks[group];
  return (inForce(rows, date) ?? rows.at(-1))?.weekdays ?? [false, true, true, true, true, true, true];
}

/** C11: a staff change, then a holiday, then the person's own week, then their group's week. */
export function dayRule(cal: Calendar, group: Group, date: string, own?: Week | null): DayRule {
  const change = cal.changes.get(`${date}|${group}`);
  if (change) return { off: !change.working, why: "change", name: change.name ?? cal.holidays.get(date) ?? null };
  if (cal.holidays.has(date)) return { off: true, why: "holiday", name: cal.holidays.get(date) ?? null };
  if (own) return { off: !own[weekdayOf(date)], why: "own_week", name: null };
  return { off: !groupWeekOn(cal, group, date)[weekdayOf(date)], why: "group_week", name: null };
}

export function ruleFor(cal: Calendar, person: Person, date: string): DayRule {
  return dayRule(cal, groupOn(person, date), date, inForce(person.profiles, date)?.weekdays);
}

/** A12, A13, A17: before joining, after leaving and before attendance began are blank. */
export const employedOn = (cal: Calendar, person: Person, date: string): boolean =>
  date >= cal.startsOn && employed(person, date);
const employed = (person: Person, date: string): boolean =>
  (!person.joinedOn || date >= person.joinedOn) && (!person.leftOn || date <= person.leftOn) && !inSpan(person.away ?? [], date);

/** The days of one leave that count, before any mark: days off are skipped unless the leave says otherwise (L3, L9). */
export function leaveDays(cal: Calendar, person: Person, leave: Pick<Leave, "from" | "to" | "half" | "daysOff">): string[] {
  const all = datesBetween(leave.from, leave.to).filter((d) => employed(person, d));
  if (leave.daysOff === "all") return all;
  const working = all.filter((d) => !ruleFor(cal, person, d).off);
  if (leave.daysOff === "none" || !working.length) return working;
  return all.filter((d) => d >= working[0]! && d <= working.at(-1)!);
}

type Balance = { total: number | null; used: number; left: number | null; unpaid: number };

/**
 * One person's answers. Built once per person per request: the leave days are
 * walked one time, in date order, and everything else reads from that.
 */
export class PersonDays {
  private readonly onLeave = new Map<string, Leave>();
  private readonly counted = new Map<string, Map<string, { days: number; paid: number }>>();
  private readonly balanceCache = new Map<string, Balance>();
  private readonly types: ReadonlyMap<string, LeaveType>;

  constructor(
    readonly cal: Calendar,
    readonly person: Person,
    types: readonly LeaveType[],
  ) {
    this.types = new Map(types.map((t) => [t.id, t]));
    for (const leave of person.leaves) for (const d of leaveDays(cal, person, leave)) this.onLeave.set(d, leave);
  }

  /** A leave day somebody turned up on is not leave (A4). */
  private leaveOn(date: string): Leave | undefined {
    const leave = this.onLeave.get(date);
    if (!leave) return undefined;
    const mark = this.person.marks.get(date);
    if (!mark) return leave;
    // A mark only speaks for a day it applies to: on a day off, only "worked" does.
    return ruleFor(this.cal, this.person, date).off && mark.status !== "worked_off" ? leave : undefined;
  }

  state(date: string): DayState {
    const { cal, person } = this;
    if (!employedOn(cal, person, date)) return { kind: "out" };
    const off = ruleFor(cal, person, date).off;
    const mark = person.marks.get(date);
    if (mark && (!off || mark.status === "worked_off")) {
      if (mark.status === "late") return { kind: "late", minutes: mark.minutes };
      if (mark.status === "worked_off") return off ? { kind: "worked_off", choice: mark.choice } : { kind: "present" };
      return { kind: mark.status };
    }
    const leave = this.leaveOn(date);
    if (leave) {
      const use = this.use(leave.typeId, leaveYearOf(date)).get(date) ?? { days: leave.half ? 0.5 : 1, paid: 0 };
      return { kind: leave.half ? "half" : "leave", typeId: leave.typeId, leaveId: leave.id, ...(leave.half ? { half: leave.half } : {}), ...use };
    }
    if (off) return { kind: "off" };
    return { kind: date > cal.today ? "future" : "unmarked" };
  }

  /** What counts as leave of one type in one leave year, with the paid part, oldest day first (L2, L4, L5). */
  private use(typeId: string, year: number): Map<string, { days: number; paid: number }> {
    const key = `${typeId}|${year}`;
    const done = this.counted.get(key);
    if (done) return done;
    const type = this.types.get(typeId);
    const out = new Map<string, { days: number; paid: number }>();
    const days = [...this.onLeave.keys()]
      .filter((d) => leaveYearOf(d) === year && this.leaveOn(d)?.typeId === typeId)
      .sort();
    let left = this.room(type, year);
    for (const d of days) {
      const n = this.onLeave.get(d)!.half ? 0.5 : 1;
      const paid = left === null ? n : Math.min(n, Math.max(0, left));
      if (left !== null) left -= paid;
      out.set(d, { days: n, paid });
    }
    this.counted.set(key, out);
    return out;
  }

  /** Paid days there are to use in a year, before any is used. Null = no limit. */
  private room(type: LeaveType | undefined, year: number): number | null {
    if (!type || type.kind === "unpaid") return 0;
    const total = this.total(type, year);
    if (total === null) return null;
    return total - this.fact(type.id, year).takenBefore - (type.kind === "earned" ? this.earnedUsedBefore(type.id, year) : 0);
  }

  private fact(typeId: string, year: number): BalanceFact {
    return this.person.balances.find((b) => b.typeId === typeId && b.year === year) ?? { typeId, year, takenBefore: 0, allowance: null };
  }

  /** Days for the year: their own figure, or the type's less the months before they joined (L6), plus what was carried (L12). */
  private total(type: LeaveType, year: number): number | null {
    if (type.kind === "earned") return this.earned();
    const own = this.fact(type.id, year).allowance;
    const full = own ?? (type.daysPerYear === null ? null : type.everyDay ? type.daysPerYear : prorated(type.daysPerYear, this.person.joinedOn, year));
    return full === null ? null : full + this.carried(type, year);
  }

  private carried(type: LeaveType, year: number): number {
    if (type.kind !== "normal" || type.everyDay || !type.carryLimit || year <= leaveYearOf(this.cal.startsOn)) return 0;
    if (this.person.joinedOn && leaveYearOf(this.person.joinedOn) >= year) return 0;
    return Math.min(type.carryLimit, this.balance(type.id, year - 1).left ?? 0);
  }

  /** Days off earned by working on one (A7). They don't run out at the year's end. */
  private earned(): number {
    let n = 0;
    for (const [d, m] of this.person.marks) if (m.status === "worked_off" && m.choice === "off" && this.state(d).kind === "worked_off") n += 1;
    return n;
  }

  private earnedUsedBefore(typeId: string, year: number): number {
    let n = 0;
    for (let y = leaveYearOf(this.cal.startsOn); y < year; y++) for (const u of this.use(typeId, y).values()) n += u.paid;
    return n;
  }

  balance(typeId: string, year: number): Balance {
    const key = `${typeId}|${year}`;
    const hit = this.balanceCache.get(key);
    if (hit) return hit;
    const type = this.types.get(typeId);
    let paid = 0;
    let unpaid = 0;
    for (const u of this.use(typeId, year).values()) {
      paid += u.paid;
      unpaid += u.days - u.paid;
    }
    const room = this.room(type, year);
    const before = this.fact(typeId, year).takenBefore;
    const total = !type || type.kind === "unpaid" ? null : type.kind === "earned" ? Math.max(0, room ?? 0) : this.total(type, year);
    const out: Balance = {
      total,
      used: paid + (type?.kind === "earned" ? 0 : before),
      left: !type || type.kind === "unpaid" || room === null ? null : Math.max(0, room - paid),
      unpaid,
    };
    this.balanceCache.set(key, out);
    return out;
  }
}

/** Days for someone who joined part-way: whole months left, the joining month included, to a half day. */
export function prorated(days: number, joinedOn: string | null, year: number): number {
  if (!joinedOn || joinedOn <= leaveYearStart(year)) return days;
  if (joinedOn > leaveYearEnd(year)) return 0;
  const month = Number(joinedOn.slice(5, 7));
  const monthsLeft = month >= 4 ? 16 - month : 4 - month;
  return toHalf((days * monthsLeft) / 12);
}

export type MonthTotals = { worked: number; leave: number; unpaid: number; late: number; unmarked: number };

/** The register's columns. Half a day of leave is half a day worked. */
export function totalsOf(states: readonly DayState[]): MonthTotals {
  const t: MonthTotals = { worked: 0, leave: 0, unpaid: 0, late: 0, unmarked: 0 };
  for (const s of states) {
    if (s.kind === "present" || s.kind === "late" || s.kind === "on_duty" || s.kind === "worked_off") t.worked += 1;
    if (s.kind === "late") t.late += 1;
    if (s.kind === "absent") t.unpaid += 1;
    if (s.kind === "unmarked") t.unmarked += 1;
    if (s.kind === "leave" || s.kind === "half") {
      t.worked += 1 - (s.days ?? 1);
      t.leave += s.paid ?? 0;
      t.unpaid += (s.days ?? 1) - (s.paid ?? 0);
    }
  }
  return t;
}

/**
 * What a screen had in front of it when someone pressed Save. If the day says
 * something else by then, someone else got there first (A10).
 */
export function fingerprint(s: DayState): string {
  return [s.kind, s.minutes ?? "", s.choice ?? "", s.typeId ?? "", s.half ?? ""].join(":");
}
