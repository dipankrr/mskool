import type { DataScope } from "@repo/authz";
import type { SaveLeaveTypeInput, SetStaffDaysInput, StaffAttendanceSettingsPage, StaffCalendar } from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicCalendar,
  staffAttendanceMarks,
  staffAttendanceSettings,
  staffCalendarChanges,
  staffGroupWeeks,
  staffLeaves,
  staffLeaveTypes,
  staffWorkProfiles,
  user,
} from "@repo/db/schema";
import { and, asc, between, eq, inArray, isNotNull, isNull, max, min, sql } from "drizzle-orm";

import { datesBetween } from "./calendar-tools";
import { todayInIst } from "./enrollment-status";
import { monthEnd, monthStart } from "./payroll-maths";
import { inBranch, type Branch, type Tx } from "./payroll-store";
import { refuse } from "./service-error";
import { suspendedOn } from "./staff-breaks";
import { PersonDays, dayRule, groupWeekOn, leaveYearOf, leaveYearStart, type Calendar, type Group, type Week } from "./staff-attendance-maths";
import { dueWeeks } from "./staff-start-times-store";
import { tidyStarts } from "./staff-start-times";
import { checkInSettingsOf } from "./staff-check-in.service";
import { attendanceSettings, bare, calendarOf, dayShift, inAttendance, openBook, staffBranch, startedSettings, type Book } from "./staff-attendance-store";

const GROUPS = ["teaching", "office"] as const satisfies readonly Group[];
/** The first working week holds for every day before it too. */
const ALWAYS = "2000-01-01";
const OK = { ok: true as const };

const STARTING_TYPES = [
  { name: "Casual", daysPerYear: "10", halfDays: true, everyDay: false, kind: "normal" },
  { name: "Sick", daysPerYear: "8", halfDays: true, everyDay: false, kind: "normal" },
  { name: "Maternity", daysPerYear: "182", halfDays: false, everyDay: true, kind: "normal" },
  { name: "Day off earned", daysPerYear: null, halfDays: true, everyDay: false, kind: "earned" },
  { name: "Unpaid", daysPerYear: null, halfDays: true, everyDay: false, kind: "unpaid" },
] as const;

/** THE STAFF CALENDAR AND SETTINGS (ADR-089). Nothing here changes a student's day (C13). */
export class StaffCalendarService {
  async start(scope: DataScope, userId: string, input: { startsOn: string; weeks: { teaching: Week; office: Week } }) {
    const b = staffBranch(scope);
    this.checkStart(input.startsOn);
    return inAttendance(b, async (tx) => {
      if (await attendanceSettings(tx, b)) throw refuse("CONFLICT", "Staff attendance is already started in this branch.");
      await tx.insert(staffAttendanceSettings).values({ ...b, startsOn: input.startsOn, startedBy: userId });
      await tx.insert(staffGroupWeeks).values(GROUPS.map((group) => ({ ...b, group, effectiveFrom: ALWAYS, weekdays: [...input.weeks[group]], setBy: userId })));
      await tx.insert(staffLeaveTypes).values(STARTING_TYPES.map((t, position) => ({ ...b, ...t, position })));
      return OK;
    });
  }

  private checkStart(startsOn: string) {
    const today = todayInIst();
    if (startsOn < leaveYearStart(leaveYearOf(today) - 1)) throw refuse("CONFLICT", "That is too long ago. Pick a day in this school year or the last one.");
    if (startsOn > dayShift(today, 90)) throw refuse("CONFLICT", "Pick a day in the next three months.");
  }

  async updateSettings(scope: DataScope, input: { startsOn?: string; countDaysOffInLeave?: boolean; dayOffChoice?: "pay" | "off" | "note" }) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      const now = await startedSettings(tx, b);
      if (input.startsOn && input.startsOn !== now.startsOn) {
        this.checkStart(input.startsOn);
        const first = await this.firstUse(tx, b);
        if (first && input.startsOn > first) throw refuse("CONFLICT", "Days before that are already marked, so it can only move earlier.");
      }
      await tx.update(staffAttendanceSettings).set(input).where(inBranch(staffAttendanceSettings, b));
      return OK;
    });
  }

  /** The earliest day with a mark or a leave on it. */
  private async firstUse(tx: Tx | typeof db, b: Branch): Promise<string | null> {
    const [mark] = await tx.select({ d: min(staffAttendanceMarks.date) }).from(staffAttendanceMarks).where(and(inBranch(staffAttendanceMarks, b), isNotNull(staffAttendanceMarks.status)));
    const [leave] = await tx.select({ d: min(staffLeaves.fromDate) }).from(staffLeaves).where(and(inBranch(staffLeaves, b), isNull(staffLeaves.cancelledAt)));
    return [mark?.d, leave?.d].filter((d): d is string => Boolean(d)).sort()[0] ?? null;
  }

  async settings(scope: DataScope, userId: string): Promise<StaffAttendanceSettingsPage> {
    const b = staffBranch(scope);
    const today = todayInIst();
    const [book, first] = await Promise.all([openBook(db, b, userId, { from: today, to: today }), this.firstUse(db, b)]);
    const due = await dueWeeks(db, b, book, today);
    return {
      startsOn: book.settings.startsOn,
      canMoveStart: first === null,
      countDaysOffInLeave: book.settings.countDaysOffInLeave,
      dayOffChoice: book.settings.dayOffChoice,
      weeks: { teaching: [...groupWeekOn(book.cal, "teaching", today)], office: [...groupWeekOn(book.cal, "office", today)] },
      people: book.people
        .filter((p) => !p.leftOn || p.leftOn >= today)
        .map((p) => {
          const own = p.profiles.find((x) => x.from <= today);
          return { ...bare(p, today), week: own?.weekdays ? [...own.weekdays] : null, groupChosen: Boolean(own?.group), starts: own?.starts ? [...own.starts] : null, due: due.of(p.staffId) };
        }),
      types: book.types,
      checkIn: checkInSettingsOf(book.settings),
      hasTimetable: due.hasTimetable,
    };
  }

  // -------------------------------------------------------------------------
  // The calendar
  // -------------------------------------------------------------------------

  async month(scope: DataScope, month: string): Promise<StaffCalendar> {
    const b = staffBranch(scope);
    const [from, to] = [monthStart(month), monthEnd(month)];
    const settings = await startedSettings(db, b);
    const [cal, school, changed, any] = await Promise.all([
      calendarOf(db, b, settings.startsOn, from, to),
      db
        .select({ date: academicCalendar.date, dayType: academicCalendar.dayType, reason: academicCalendar.reason })
        .from(academicCalendar)
        .where(and(inBranch(academicCalendar, b), between(academicCalendar.date, from, to))),
      db
        .select({ date: staffCalendarChanges.date, by: user.name })
        .from(staffCalendarChanges)
        .leftJoin(user, eq(user.id, staffCalendarChanges.setBy))
        .where(and(inBranch(staffCalendarChanges, b), isNull(staffCalendarChanges.removedAt), between(staffCalendarChanges.date, from, to))),
      db.select({ id: academicCalendar.id }).from(academicCalendar).where(inBranch(academicCalendar, b)).limit(1),
    ]);
    const students = new Map(school.map((r) => [r.date, r]));
    return {
      month,
      today: cal.today,
      startsOn: settings.startsOn,
      hasSchoolCalendar: any.length > 0,
      days: datesBetween(from, to).map((date) => {
        const type = students.get(date)?.dayType;
        const rules = { teaching: dayRule(cal, "teaching", date), office: dayRule(cal, "office", date) };
        return {
          date,
          students: !type ? ("unset" as const) : type === "half_day" ? ("half" as const) : type === "holiday" || type === "weekend" ? ("off" as const) : ("in" as const),
          name: rules.teaching.name ?? rules.office.name ?? (type === "weekend" ? null : (students.get(date)?.reason ?? null)),
          groups: {
            teaching: { in: !rules.teaching.off, why: rules.teaching.why },
            office: { in: !rules.office.off, why: rules.office.why },
          },
          changedBy: changed.find((c) => c.date === date)?.by ?? null,
        };
      }),
    };
  }

  /**
   * What the office's choice comes to, day by day. Days that already are what
   * was asked for need no change, so a holiday added later still reaches them.
   * Over several days, a weekly day off stays one: "office comes in during the
   * break" doesn't mean on Sundays.
   */
  private plan(cal: Calendar, input: Pick<SetStaffDaysInput, "from" | "to" | "groups">) {
    const plain: Calendar = { ...cal, changes: new Map() };
    const many = input.from !== input.to;
    return datesBetween(input.from, input.to).flatMap((date) =>
      GROUPS.map((group) => {
        const base = dayRule(plain, group, date);
        const weekly = base.off && base.why === "group_week";
        const working = many && weekly && input.groups[group] ? false : input.groups[group];
        return { date, group, change: working === !base.off ? null : { working } };
      }),
    );
  }

  private checkDays(input: { from: string; to: string }, startsOn: string) {
    if (input.to < input.from) throw refuse("CONFLICT", "The last day is before the first day.");
    if (datesBetween(input.from, input.to).length > 366) throw refuse("CONFLICT", "That is more than a year.");
    if (input.from < startsOn) throw refuse("CONFLICT", "Staff attendance starts after the first of these days.");
  }

  /** What a change does to days already marked, shown before it is saved (C8, C9). */
  async preview(scope: DataScope, userId: string, input: { from: string; to: string; groups: { teaching: boolean; office: boolean } | null }) {
    const b = staffBranch(scope);
    this.checkDays(input, (await startedSettings(db, b)).startsOn);
    const book = await openBook(db, b, userId, { from: input.from, to: input.to });
    const changes = new Map(book.cal.changes);
    for (const p of input.groups ? this.plan(book.cal, { ...input, groups: input.groups }) : []) {
      if (p.change) changes.set(`${p.date}|${p.group}`, { working: p.change.working, name: null });
      else changes.delete(`${p.date}|${p.group}`);
    }
    if (!input.groups) for (const d of datesBetween(input.from, input.to)) for (const g of GROUPS) changes.delete(`${d}|${g}`);
    return this.difference(book, { ...book.cal, changes }, input.from, input.to);
  }

  private difference(book: Book, next: Calendar, from: string, to: string) {
    let marksHidden = 0;
    let leaveBack = 0;
    let toMark = 0;
    for (const p of book.people) {
      const was = book.of(p.staffId)!;
      const now = new PersonDays(next, p, book.allTypes);
      for (const d of datesBetween(from, to)) {
        const [a, z] = [was.state(d), now.state(d)];
        if (a.kind === z.kind) continue;
        if (z.kind === "unmarked" && !suspendedOn(p, d)) toMark += 1;
        if (z.kind !== "off") continue;
        if (a.kind === "leave" || a.kind === "half") leaveBack += a.days ?? 1;
        else if (a.kind !== "unmarked" && a.kind !== "future") marksHidden += 1;
      }
    }
    return { marksHidden, leaveBack, toMark };
  }

  async setDays(scope: DataScope, userId: string, input: SetStaffDaysInput) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      const { startsOn } = await startedSettings(tx, b);
      this.checkDays(input, startsOn);
      const plan = this.plan(await calendarOf(tx, b, startsOn, input.from, input.to), input);
      const removed = await this.remove(tx, b, input.from, input.to);
      const rows = plan.flatMap((p) => (p.change ? [{ ...b, date: p.date, group: p.group, working: p.change.working, name: input.name || null, setBy: userId }] : []));
      if (rows.length) await tx.insert(staffCalendarChanges).values(rows);
      else if (!removed) throw refuse("CONFLICT", "Staff already work these days like that, so there is nothing to change.");
      return { changed: new Set(rows.map((r) => r.date)).size };
    });
  }

  async clearDays(scope: DataScope, input: { from: string; to: string }) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      this.checkDays(input, (await startedSettings(tx, b)).startsOn);
      return { changed: await this.remove(tx, b, input.from, input.to) };
    });
  }

  private async remove(tx: Tx, b: Branch, from: string, to: string): Promise<number> {
    const rows = await tx
      .update(staffCalendarChanges)
      .set({ removedAt: new Date() })
      .where(and(inBranch(staffCalendarChanges, b), isNull(staffCalendarChanges.removedAt), between(staffCalendarChanges.date, from, to)))
      .returning({ date: staffCalendarChanges.date });
    return new Set(rows.map((r) => r.date)).size;
  }

  // -------------------------------------------------------------------------
  // Working weeks and groups. They count from today; past days stay.
  // -------------------------------------------------------------------------

  async setGroupWeek(scope: DataScope, userId: string, group: Group, weekdays: boolean[]) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      await startedSettings(tx, b);
      if (!weekdays.some(Boolean)) throw refuse("CONFLICT", "Keep at least one working day.");
      const effectiveFrom = todayInIst();
      await tx
        .insert(staffGroupWeeks)
        .values({ ...b, group, effectiveFrom, weekdays, setBy: userId })
        .onConflictDoUpdate({ target: [staffGroupWeeks.schoolId, staffGroupWeeks.group, staffGroupWeeks.effectiveFrom], set: { weekdays, setBy: userId } });
      return OK;
    });
  }

  async setProfile(scope: DataScope, userId: string, input: { staffId: string; group?: Group | null; weekdays?: boolean[] | null }) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      const today = todayInIst();
      const book = await openBook(tx, b, userId, { from: today, to: today, staffIds: [input.staffId] });
      const person = book.people[0];
      if (!person) throw refuse("NOT_FOUND", "Staff member not found.");
      if (input.weekdays && !input.weekdays.some(Boolean)) throw refuse("CONFLICT", "Keep at least one working day.");
      const now = person.profiles.find((p) => p.from <= today);
      const next = {
        group: input.group === undefined ? (now?.group ?? null) : input.group,
        weekdays: input.weekdays === undefined ? (now?.weekdays ? [...now.weekdays] : null) : input.weekdays,
        starts: now?.starts ? [...now.starts] : null,
        setBy: userId,
        schoolId: b.schoolId,
      };
      await tx
        .insert(staffWorkProfiles)
        .values({ ...b, staffId: input.staffId, effectiveFrom: today, ...next })
        .onConflictDoUpdate({ target: [staffWorkProfiles.staffId, staffWorkProfiles.effectiveFrom], set: next });
      return OK;
    });
  }

  /** The same start times for everyone ticked, or back to what the school uses (null). Their group and week stay. */
  async setStarts(scope: DataScope, userId: string, input: { staffIds: readonly string[]; starts: readonly (string | null)[] | null }) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      const today = todayInIst();
      const staffIds = [...new Set(input.staffIds)];
      const book = await openBook(tx, b, userId, { from: today, to: today, staffIds });
      if (book.people.length !== staffIds.length) throw refuse("NOT_FOUND", "Someone you ticked isn't on this branch's staff any more. Open the list again.");
      const starts = tidyStarts(input.starts);
      await tx
        .insert(staffWorkProfiles)
        .values(
          book.people.map((p) => {
            const now = p.profiles.find((x) => x.from <= today);
            return { ...b, staffId: p.staffId, effectiveFrom: today, group: now?.group ?? null, weekdays: now?.weekdays ? [...now.weekdays] : null, starts, setBy: userId };
          }),
        )
        .onConflictDoUpdate({
          target: [staffWorkProfiles.staffId, staffWorkProfiles.effectiveFrom],
          set: { starts, setBy: userId, schoolId: b.schoolId, updatedAt: new Date() },
        });
      return { changed: staffIds.length };
    });
  }

  // -------------------------------------------------------------------------
  // Leave types
  // -------------------------------------------------------------------------

  async saveType(scope: DataScope, input: SaveLeaveTypeInput) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      await startedSettings(tx, b);
      const rows = await tx
        .select()
        .from(staffLeaveTypes)
        .where(and(inBranch(staffLeaveTypes, b), isNull(staffLeaveTypes.archivedAt)))
        .orderBy(asc(staffLeaveTypes.position));
      const now = input.id ? rows.find((r) => r.id === input.id) : undefined;
      if (input.id && !now) throw refuse("NOT_FOUND", "That leave type isn't used any more.");
      if (rows.some((r) => r.id !== input.id && r.name.toLowerCase() === input.name.toLowerCase())) throw refuse("CONFLICT", `There is already a leave type called ${input.name}.`);
      const kind = now?.kind ?? (input.paid ? "normal" : "unpaid");
      const values = {
        name: input.name,
        halfDays: input.halfDays && !input.everyDay,
        // How a leave is counted is fixed when it is recorded, so this only touches new ones.
        everyDay: input.everyDay && kind === "normal",
        daysPerYear: kind === "normal" && input.daysPerYear !== null ? String(input.daysPerYear) : null,
        carryLimit: kind === "normal" && !input.everyDay && input.daysPerYear !== null ? String(input.carryLimit) : "0",
      };
      if (now) await tx.update(staffLeaveTypes).set(values).where(eq(staffLeaveTypes.id, now.id));
      else {
        const [top] = await tx.select({ n: max(staffLeaveTypes.position) }).from(staffLeaveTypes).where(inBranch(staffLeaveTypes, b));
        await tx.insert(staffLeaveTypes).values({ ...b, kind, position: (top?.n ?? 0) + 1, ...values });
      }
      return OK;
    });
  }

  /** Nobody can be given it any more. Leave already recorded keeps it. */
  async archiveType(scope: DataScope, id: string) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      const rows = await tx
        .select({ id: staffLeaveTypes.id, kind: staffLeaveTypes.kind })
        .from(staffLeaveTypes)
        .where(and(inBranch(staffLeaveTypes, b), isNull(staffLeaveTypes.archivedAt)));
      const type = rows.find((r) => r.id === id);
      if (!type) throw refuse("NOT_FOUND", "That leave type isn't used any more.");
      if (type.kind !== "normal" && rows.filter((r) => r.kind === type.kind).length === 1) throw refuse("CONFLICT", "This one is needed, so it can't be removed. You can rename it.");
      const [ahead] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(staffLeaves)
        .where(and(inBranch(staffLeaves, b), eq(staffLeaves.typeId, id), isNull(staffLeaves.cancelledAt), sql`${staffLeaves.toDate} >= ${todayInIst()}`));
      if (ahead?.n) throw refuse("CONFLICT", "Someone is on this leave now or has it planned. Change that first.");
      await tx.update(staffLeaveTypes).set({ archivedAt: new Date() }).where(inArray(staffLeaveTypes.id, [id]));
      return OK;
    });
  }
}

export const staffCalendarService = new StaffCalendarService();
