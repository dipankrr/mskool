import type { DataScope } from "@repo/authz";
import type { SaveStaffDayInput, StaffAttendanceInfo, StaffDay, StaffDayState, StaffMarkInput, StaffRegister } from "@repo/contracts";
import { db } from "@repo/db";
import { academicCalendar, attendanceWeekPatterns, staff, staffAttendanceHistory, staffAttendanceMarks, staffLeaves, user } from "@repo/db/schema";
import { and, desc, eq, gte, isNotNull, lte, sql } from "drizzle-orm";

import { datesBetween } from "./calendar-tools";
import { todayInIst } from "./enrollment-status";
import { monthEnd, monthStart } from "./payroll-maths";
import { inBranch, type Branch, type Reader, type Tx } from "./payroll-store";
import { refuse } from "./service-error";
import { suspendedOn } from "./staff-breaks";
import { dayRule, fingerprint, ruleFor, totalsOf, type Mark } from "./staff-attendance-maths";
import { checkInsOn, countWaiting, noteWaiting, waitingByDay } from "./staff-check-in-store";
import {
  attendanceSettings,
  bare,
  cancelLeaves,
  closedSaying,
  carve,
  dayShift,
  gapsIn,
  inAttendance,
  leftOn,
  openBook,
  shownTypes,
  staffBranch,
  writeMarks,
  type Book,
  type MarkWrite,
} from "./staff-attendance-store";

/** How far back a forgotten day is brought up again. */
const LOOK_BACK = 60;
const later = (a: string, b: string) => (a > b ? a : b);

/** What a wanted mark looks like as a day, to tell whether a save changes anything. */
function wanted(mark: StaffMarkInput): string | null {
  if (mark.kind === "clear") return null;
  return fingerprint({
    kind: mark.kind,
    ...(mark.kind === "late" ? { minutes: mark.minutes } : {}),
    ...(mark.kind === "worked_off" ? { choice: mark.choice } : {}),
    ...(mark.kind === "leave" || mark.kind === "half" ? { typeId: mark.typeId } : {}),
    ...(mark.kind === "half" ? { half: mark.half } : {}),
  });
}

/**
 * STAFF ATTENDANCE, THE DAY AND THE REGISTER (ADR-089). Leave is
 * staff-leave.service; the calendar and settings are staff-calendar.service.
 */
export class StaffAttendanceService {
  async info(scope: DataScope, userId: string): Promise<StaffAttendanceInfo> {
    const b = staffBranch(scope);
    const today = todayInIst();
    const [settings, counts, patterns, school, toCheck] = await Promise.all([

      attendanceSettings(db, b),
      db
        .select({ teaches: staff.teachesClasses, n: sql<number>`count(*)::int` })
        .from(staff)
        .where(and(inBranch(staff, b), sql`${staff.status} in ('active', 'on_leave')`))
        .groupBy(staff.teachesClasses),
      db.select().from(attendanceWeekPatterns).where(inBranch(attendanceWeekPatterns, b)).orderBy(desc(attendanceWeekPatterns.fromDate)),
      db.select({ id: academicCalendar.id }).from(academicCalendar).where(inBranch(academicCalendar, b)).limit(1),
      countWaiting(db, b),
    ]);
    const pattern = patterns.find((p) => p.fromDate <= today) ?? patterns.at(-1);
    const from = settings ? later(settings.startsOn, dayShift(today, -LOOK_BACK)) : today;
    const unmarkedDays = from < today ? gapsIn(await openBook(db, b, userId, { from, to: today }), from, dayShift(today, -1)).length : 0;
    return {
      today,
      settings: settings && { startsOn: settings.startsOn, countDaysOffInLeave: settings.countDaysOffInLeave, dayOffChoice: settings.dayOffChoice },
      unmarkedDays,
      checkInWay: settings?.checkInWay ?? "off",
      toCheck,
      groups: { teaching: counts.find((c) => c.teaches)?.n ?? 0, office: counts.find((c) => !c.teaches)?.n ?? 0 },
      suggestedWeek: pattern ? pattern.weekdays.map((d) => d !== "weekend" && d !== "holiday") : [false, true, true, true, true, true, true],
      hasSchoolCalendar: school.length > 0,
    };
  }

  async day(scope: DataScope, userId: string, date: string): Promise<StaffDay> {
    const b = staffBranch(scope);
    const today = todayInIst();
    const back = dayShift(today, -LOOK_BACK);
    const [book, [last], checkIns, waiting] = await Promise.all([

      openBook(db, b, userId, { from: date < back ? date : back, to: later(date, today) }),
      db
        .select({ by: user.name, at: staffAttendanceMarks.updatedAt })
        .from(staffAttendanceMarks)
        .leftJoin(user, eq(user.id, staffAttendanceMarks.markedBy))
        .where(and(inBranch(staffAttendanceMarks, b), eq(staffAttendanceMarks.date, date), isNotNull(staffAttendanceMarks.status)))
        .orderBy(desc(staffAttendanceMarks.updatedAt))
        .limit(1),
      checkInsOn(db, b, date),
      waitingByDay(db, b),
    ]);
    const { checkInWay, checkInSince } = book.settings;
    const ruleOf = (group: "teaching" | "office") => {
      const { off, name } = dayRule(book.cal, group, date);
      return { off, name };
    };
    return {
      date,
      closed: book.closed(date),
      today,
      startsOn: book.settings.startsOn,
      groups: { teaching: ruleOf("teaching"), office: ruleOf("office") },
      people: book.people
        .filter((p) => !suspendedOn(p, date))
        .flatMap((p) => {
          const days = book.of(p.staffId)!;
          const state = days.state(date);
          if (state.kind === "out") return [];
          return [{ ...bare(p, date), state, seen: fingerprint(state), left: leftOn(book, days, date), recordSaysAway: p.recordSaysAway, checkIn: checkIns.get(p.staffId) ?? null }];
        }),
      checkIn: checkInWay !== "off" && checkInSince && date >= checkInSince ? { way: checkInWay } : null,
      waiting: waiting.filter((w) => w.date !== date),
      types: shownTypes(book),
      lastSaved: last ? { by: last.by, at: last.at.toISOString() } : null,
      gaps: gapsIn(book, later(book.settings.startsOn, back), dayShift(today, -1)).filter((g) => g.date !== date),
    };
  }

  async register(scope: DataScope, userId: string, month: string): Promise<StaffRegister> {
    const b = staffBranch(scope);
    const [from, to] = [monthStart(month), monthEnd(month)];
    const book = await openBook(db, b, userId, { from, to });
    const dates = datesBetween(from, to);
    const teaching = dates.map((d) => dayRule(book.cal, "teaching", d));
    const office = dates.map((d) => dayRule(book.cal, "office", d));
    const asOf = to < book.cal.today ? to : book.cal.today;
    return {
      month,
      closed: book.closed(from),
      today: book.cal.today,
      startsOn: book.settings.startsOn,
      dates,
      off: { teaching: teaching.map((r) => r.off), office: office.map((r) => r.off) },
      names: dates.map((_, i) => teaching[i]!.name ?? office[i]!.name),
      types: shownTypes(book),
      rows: book.people.flatMap((p) => {
        const days = book.of(p.staffId)!;
        const states = dates.map((d) => days.state(d));
        return states.every((s) => s.kind === "out") ? [] : [{ person: bare(p, asOf), states, totals: totalsOf(states) }];
      }),
    };
  }

  /** One person's day: what it is now, and everything that was ever saved for it (A9). */
  async cell(scope: DataScope, userId: string, staffId: string, date: string) {
    const b = staffBranch(scope);
    const book = await openBook(db, b, userId, { from: date, to: date, staffIds: [staffId] });
    const days = book.of(staffId);
    if (!days) throw refuse("NOT_FOUND", "Staff member not found.");
    const [marks, leaves, [owner], checkIns] = await Promise.all([

      db
        .select({ row: staffAttendanceHistory, by: user.name })
        .from(staffAttendanceHistory)
        .leftJoin(user, eq(user.id, staffAttendanceHistory.markedBy))
        .where(and(eq(staffAttendanceHistory.organizationId, b.organizationId), eq(staffAttendanceHistory.staffId, staffId), eq(staffAttendanceHistory.date, date))),
      db
        .select({ row: staffLeaves, by: user.name })
        .from(staffLeaves)
        .leftJoin(user, eq(user.id, staffLeaves.createdBy))
        .where(and(eq(staffLeaves.organizationId, b.organizationId), eq(staffLeaves.staffId, staffId), lte(staffLeaves.fromDate, date), gte(staffLeaves.toDate, date))),
      db.select({ userId: staff.userId }).from(staff).where(and(eq(staff.organizationId, b.organizationId), eq(staff.id, staffId))),
      checkInsOn(db, b, date, staffId),
    ]);
    const state = days.state(date);
    const rule = ruleFor(book.cal, days.person, date);
    const isSelf = (who: string | null) => who !== null && who === owner?.userId;
    return {
      closed: book.closed(date),
      state,
      seen: fingerprint(state),
      off: { off: rule.off, name: rule.name },
      left: leftOn(book, days, date),
      checkIn: checkIns.get(staffId) ?? null,
      history: [
        // Recording leave takes the old mark off in the same save. That is one thing, so it is one line.
        ...marks.filter(({ row }) => row.status !== null || !leaves.some((l) => l.row.createdAt.getTime() === row.createdAt.getTime())).map(({ row, by }) => ({
          at: row.createdAt.toISOString(),
          by,
          self: isSelf(row.markedBy),
          entry: { kind: "mark" as const, status: row.status, minutes: row.lateMinutes, choice: row.dayOffChoice },
        })),
        ...leaves.map(({ row, by }) => ({
          at: row.createdAt.toISOString(),
          by,
          self: isSelf(row.createdBy),
          entry: { kind: "leave" as const, typeId: row.typeId, from: row.fromDate, to: row.toDate, half: row.half, cancelled: row.cancelledAt !== null },
        })),
      ].sort((x, y) => (x.at < y.at ? 1 : -1)),
    };
  }

  /**
   * Save a day, for everyone or for one person. When somebody's day says
   * something else than the screen did, nothing is saved and they are named,
   * unless the person saving has seen that and chosen to replace it (A10).
   */
  async saveDay(scope: DataScope, userId: string, input: SaveStaffDayInput) {
    const b = staffBranch(scope);
    const { date } = input;
    return inAttendance(b, async (tx) => {
      const book = await openBook(tx, b, userId, { from: date, to: date, staffIds: input.people.map((p) => p.staffId) });
      if (date < book.settings.startsOn) throw refuse("CONFLICT", "Staff attendance starts after this day.");
      if (book.closed(date)) throw refuse("CONFLICT", closedSaying(date));
      const names = new Map(book.people.map((p) => [p.staffId, p.name]));
      const conflicts: { staffId: string; name: string; by: string | null; state: StaffDayState }[] = [];
      const todo: { staffId: string; mark: StaffMarkInput }[] = [];
      const done = new Set<string>();
      for (const row of input.people) {
        const days = book.of(row.staffId);
        if (!days || done.has(row.staffId)) throw refuse("NOT_FOUND", "One of these people isn't on this branch's staff any more. Open the day again.");
        done.add(row.staffId);
        const name = names.get(row.staffId)!;
        const now = days.state(date);
        const print = fingerprint(now);
        if (print === wanted(row.mark)) continue;
        if (print !== row.seen && !input.replace) {
          conflicts.push({ staffId: row.staffId, name, by: await this.lastMarker(tx, b, row.staffId, date), state: now });
          continue;
        }
        this.checkMark(book, name, now, ruleFor(book.cal, days.person, date).off, date, row.mark);
        todo.push(row);
      }
      if (conflicts.length) return { saved: 0, conflicts };
      await this.applyMarks(tx, b, userId, book, date, todo);
      // The office has answered for these people, so a check-in still waiting is only a time to show (K12).
      await noteWaiting(tx, b, userId, date, todo.filter((t) => t.mark.kind !== "clear").map((t) => t.staffId));
      return { saved: input.people.length, conflicts };
    });
  }

  /** Write marks that have been checked: the only place a day's marks and its leave are kept in step. */
  async applyMarks(tx: Tx, b: Branch, userId: string, book: Book, date: string, todo: readonly { staffId: string; mark: StaffMarkInput }[]) {
    const writes: MarkWrite[] = [];
    const taken: (typeof staffLeaves.$inferInsert)[] = [];
    const cancelled: string[] = [];
    for (const { staffId, mark } of todo) {
      const leave = book.leaves.find((l) => l.staffId === staffId && l.fromDate <= date && l.toDate >= date);
      const hasMark = book.of(staffId)!.person.marks.has(date);
      if (mark.kind === "leave" || mark.kind === "half") {
        const half = mark.kind === "half" ? mark.half : null;
        if (hasMark) writes.push({ staffId, date, mark: null });
        if (leave && leave.typeId === mark.typeId && leave.half === half) continue;
        if (leave) await carve(tx, b, userId, leave, date);
        taken.push({ ...b, staffId, typeId: mark.typeId, fromDate: date, toDate: date, half, createdBy: userId });
        continue;
      }
      // A one-day leave goes away with the new mark. A longer one stays, and the mark speaks for this day (A4).
      if (leave && leave.fromDate === leave.toDate) cancelled.push(leave.id);
      if (mark.kind === "clear") {
        if (leave && leave.fromDate !== leave.toDate && !hasMark) await carve(tx, b, userId, leave, date);
        if (hasMark) writes.push({ staffId, date, mark: null });
        continue;
      }
      const next: Mark =
        mark.kind === "late" ? { status: "late", minutes: mark.minutes } : mark.kind === "worked_off" ? { status: "worked_off", choice: mark.choice } : { status: mark.kind };
      writes.push({ staffId, date, mark: next });
    }
    await cancelLeaves(tx, b, userId, cancelled);
    if (taken.length) await tx.insert(staffLeaves).values(taken);
    await writeMarks(tx, b, userId, writes);
  }

  /**
   * Catching up: everyone who has no mark on these days was present. For a
   * school that starts part-way, or missed a week. Marks and leave already
   * there are never touched, a check-in still waiting is left for its own
   * answer, and someone whose record says they are away is left for a person
   * to decide.
   */
  async fillDays(scope: DataScope, userId: string, dates: readonly string[]) {
    const b = staffBranch(scope);
    const sorted = [...new Set(dates)].sort();
    return inAttendance(b, async (tx) => {
      const book = await openBook(tx, b, userId, { from: sorted[0]!, to: sorted.at(-1)! });
      const writes: MarkWrite[] = [];
      const waiting = await waitingByDay(tx, b);
      const asked = new Set(waiting.flatMap((w) => w.staffIds.map((id) => `${id}|${w.date}`)));
      for (const p of book.people) {
        if (p.recordSaysAway) continue;
        const days = book.of(p.staffId)!;
        for (const date of sorted) if (days.state(date).kind === "unmarked" && !suspendedOn(p, date) && !asked.has(`${p.staffId}|${date}`)) writes.push({ staffId: p.staffId, date, mark: { status: "present" } });
      }
      await writeMarks(tx, b, userId, writes);
      return { marks: writes.length };
    });
  }

  private checkMark(book: Book, name: string, now: StaffDayState, off: boolean, date: string, mark: StaffMarkInput) {
    if (now.kind === "out") throw refuse("CONFLICT", `${name} wasn't working here on that day.`);
    if (mark.kind === "clear") return;
    const leave = mark.kind === "leave" || mark.kind === "half";
    if (date > book.cal.today && !leave) throw refuse("CONFLICT", "This day hasn't come yet. Only leave can be entered.");
    if (mark.kind === "worked_off" ? !off : off) {
      throw refuse("CONFLICT", `The calendar changed, and this is ${off ? "a day off" : "a working day"} for ${name} now. Open the day again.`);
    }
    if (!leave) return;
    const type = book.types.find((t) => t.id === mark.typeId);
    if (!type) throw refuse("NOT_FOUND", "That leave type isn't used any more. Open the day again.");
    if (type.everyDay) throw refuse("CONFLICT", `${type.name} leave is recorded with its dates, on the Leave page.`);
    if (mark.kind === "half" && !type.halfDays) throw refuse("CONFLICT", `${type.name} leave can't be taken as half a day.`);
  }

  private async lastMarker(tx: Reader, b: Branch, staffId: string, date: string): Promise<string | null> {
    const [mark] = await tx
      .select({ by: user.name, at: staffAttendanceMarks.updatedAt })
      .from(staffAttendanceMarks)
      .leftJoin(user, eq(user.id, staffAttendanceMarks.markedBy))
      .where(and(eq(staffAttendanceMarks.organizationId, b.organizationId), eq(staffAttendanceMarks.staffId, staffId), eq(staffAttendanceMarks.date, date)));
    const [leave] = await tx
      .select({ by: user.name, at: staffLeaves.updatedAt })
      .from(staffLeaves)
      .leftJoin(user, eq(user.id, staffLeaves.createdBy))
      .where(and(eq(staffLeaves.organizationId, b.organizationId), eq(staffLeaves.staffId, staffId), lte(staffLeaves.fromDate, date), gte(staffLeaves.toDate, date)))
      .orderBy(desc(staffLeaves.updatedAt))
      .limit(1);
    if (!mark || !leave) return (mark ?? leave)?.by ?? null;
    return mark.at > leave.at ? mark.by : leave.by;
  }
}

export const staffAttendanceService = new StaffAttendanceService();
