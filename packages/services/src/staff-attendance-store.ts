import type { DataScope } from "@repo/authz";
import type { AttendancePerson, StaffLeaveTypeRow } from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicCalendar,
  payrollMonths,
  staff,
  staffAttendanceHistory,
  staffAttendanceMarks,
  staffAttendanceSettings,
  staffCalendarChanges,
  staffGroupWeeks,
  staffLeaveBalances,
  staffLeaves,
  staffLeaveTypes,
  staffWorkProfiles,
} from "@repo/db/schema";
import { and, asc, between, desc, eq, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";

import { datesBetween, dayShift } from "./calendar-tools";
import { todayInIst } from "./enrollment-status";
import { inBranch, type Branch, type Reader, type Tx } from "./payroll-store";
import { refuse } from "./service-error";
import { breaksOf, suspendedOn, type Breaks } from "./staff-breaks";
import {
  PersonDays,
  groupOn,
  leaveYearEnd,
  leaveYearOf,
  type Calendar,
  type Group,
  type Leave,
  type Mark,
  type Person,
} from "./staff-attendance-maths";

/**
 * What the staff attendance services share (ADR-089): the branch, the write
 * lock, and `openBook`, which loads the facts for a stretch of days once and
 * hands back one `PersonDays` per person to ask.
 */

/** Staff attendance is about a whole branch, so a class or section scope is refused, not widened. */
export function staffBranch(scope: DataScope): Branch {
  if (!scope.schoolId || scope.classId || scope.sectionId) throw refuse("NOT_FOUND", "Pick a branch to see its staff attendance.");
  return { organizationId: scope.organizationId, schoolId: scope.schoolId };
}

/** Saves in one branch run one at a time, so "what did they see" is checked against what is really there. */
export async function inAttendance<T>(b: Branch, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await lockAttendance(tx, b);
    return work(tx);
  });
}

/** Finalising a pay month takes this too, so no mark can land between reading the month and locking it. */
export async function lockAttendance(tx: Tx, b: Branch) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('staff_attendance'), hashtext(${b.schoolId}))`);
}

/** Months whose pay is final (P5). Their marks and leave can't change; only the pay of a later month can. */
export async function closedMonths(tx: Reader, b: Branch): Promise<ReadonlySet<string>> {
  const rows = await tx
    .select({ month: payrollMonths.month })
    .from(payrollMonths)
    .where(and(inBranch(payrollMonths, b), eq(payrollMonths.way, "full"), isNull(payrollMonths.reopenedAt)));
  return new Set(rows.map((r) => r.month));
}
const MONTH = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" });
export const closedSaying = (date: string) => `${MONTH.format(new Date(`${date}T00:00:00Z`))}'s pay is final, so its attendance can't change.`;

export { dayShift };

export async function attendanceSettings(tx: Reader, b: Branch) {
  const [row] = await tx
    .select({
      startsOn: staffAttendanceSettings.startsOn,
      countDaysOffInLeave: staffAttendanceSettings.countDaysOffInLeave,
      dayOffChoice: staffAttendanceSettings.dayOffChoice,
      checkInWay: staffAttendanceSettings.checkInWay,
      checkInSince: staffAttendanceSettings.checkInSince,
      placeLat: staffAttendanceSettings.placeLat,
      placeLng: staffAttendanceSettings.placeLng,
      placeRadius: staffAttendanceSettings.placeRadius,
      teachingStartsAt: staffAttendanceSettings.teachingStartsAt,
      officeStartsAt: staffAttendanceSettings.officeStartsAt,
      teachingDayStarts: staffAttendanceSettings.teachingDayStarts,
      officeDayStarts: staffAttendanceSettings.officeDayStarts,
      teachersFromTimetable: staffAttendanceSettings.teachersFromTimetable,
      spareMinutes: staffAttendanceSettings.spareMinutes,
    })
    .from(staffAttendanceSettings)
    .where(inBranch(staffAttendanceSettings, b));
  return row ?? null;
}

/**
 * The staff record behind a login, for the pages about yourself (W5). It may
 * be in another branch than the one the app is showing. Someone who left has
 * none.
 */
export async function staffOfUser(tx: Reader, organizationId: string, userId: string) {
  const [row] = await tx
    .select({ staffId: staff.id, schoolId: staff.schoolId, status: staff.status })
    .from(staff)
    .where(and(eq(staff.organizationId, organizationId), eq(staff.userId, userId), sql`${staff.status} not in ('resigned', 'retired', 'terminated')`))
    .limit(1);
  return row ? { staffId: row.staffId, suspended: row.status === "suspended", branch: { organizationId, schoolId: row.schoolId } satisfies Branch } : null;
}

export async function startedSettings(tx: Reader, b: Branch) {
  const settings = await attendanceSettings(tx, b);
  if (!settings) throw refuse("CONFLICT", "Staff attendance isn't started in this branch yet.");
  return settings;
}

const toLeaveType = (r: typeof staffLeaveTypes.$inferSelect): StaffLeaveTypeRow => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  daysPerYear: r.daysPerYear === null ? null : Number(r.daysPerYear),
  halfDays: r.halfDays,
  everyDay: r.everyDay,
  carryLimit: Number(r.carryLimit),
  archived: r.archivedAt !== null,
});

const LEFT: readonly string[] = ["resigned", "retired", "terminated"];

export type BookPerson = Person & {
  name: string;
  employeeCode: string;
  designation: string | null;
  isMe: boolean;
  /** Suspended people aren't on the marking list for those days (A14). */
  suspensions: Breaks["suspensions"];
  recordSaysAway: boolean;
};

async function peopleIn(tx: Reader, b: Branch, userId: string, staffIds?: readonly string[], movedToo = false) {
  const rows = await tx
    .select({
      staffId: staff.id,
      userId: staff.userId,
      firstName: staff.firstName,
      middleName: staff.middleName,
      lastName: staff.lastName,
      employeeCode: staff.employeeCode,
      designation: staff.designation,
      teaches: staff.teachesClasses,
      joinedOn: staff.dateOfJoining,
      leftOn: staff.dateOfLeaving,
      status: staff.status,
    })
    .from(staff)
    .where(
      and(
        movedToo ? eq(staff.organizationId, b.organizationId) : inBranch(staff, b),
        // Someone marked as left with no date can't be placed on any day.
        or(isNotNull(staff.dateOfLeaving), sql`${staff.status} not in ('resigned', 'retired', 'terminated')`),
        staffIds ? inArray(staff.id, [...staffIds]) : undefined,
      ),
    )
    .orderBy(asc(staff.firstName), asc(staff.lastName), asc(staff.id));
  const breaks = await breaksOf(tx, b.organizationId, rows);
  return rows.map((r) => ({
    ...breaks.get(r.staffId)!,
    staffId: r.staffId,
    name: [r.firstName, r.middleName, r.lastName].filter(Boolean).join(" "),
    employeeCode: r.employeeCode,
    designation: r.designation,
    teaches: r.teaches,
    joinedOn: r.joinedOn,
    // A leaving date on someone who is back at work is from an earlier stay.
    leftOn: LEFT.includes(r.status) ? r.leftOn : null,
    isMe: r.userId !== null && r.userId === userId,
    recordSaysAway: r.status === "on_leave",
  }));
}

export async function calendarOf(tx: Reader, b: Branch, startsOn: string, from: string, to: string): Promise<Calendar> {
  const [holidays, changes, weeks] = await Promise.all([
    tx
      .select({ date: academicCalendar.date, reason: academicCalendar.reason })
      .from(academicCalendar)
      .where(and(inBranch(academicCalendar, b), eq(academicCalendar.dayType, "holiday"), between(academicCalendar.date, from, to))),
    tx
      .select({ date: staffCalendarChanges.date, group: staffCalendarChanges.group, working: staffCalendarChanges.working, name: staffCalendarChanges.name })
      .from(staffCalendarChanges)
      .where(and(inBranch(staffCalendarChanges, b), isNull(staffCalendarChanges.removedAt), between(staffCalendarChanges.date, from, to))),
    tx.select().from(staffGroupWeeks).where(inBranch(staffGroupWeeks, b)).orderBy(desc(staffGroupWeeks.effectiveFrom)),
  ]);
  const of = (group: Group) => weeks.filter((w) => w.group === group).map((w) => ({ from: w.effectiveFrom, weekdays: w.weekdays }));
  return {
    startsOn,
    today: todayInIst(),
    holidays: new Map(holidays.map((r) => [r.date, r.reason])),
    changes: new Map(changes.map((c) => [`${c.date}|${c.group}`, { working: c.working, name: c.name }])),
    weeks: { teaching: of("teaching"), office: of("office") },
  };
}

const toMark = (r: Pick<typeof staffAttendanceMarks.$inferSelect, "status" | "lateMinutes" | "dayOffChoice">): Mark | null => {
  if (r.status === null) return null;
  if (r.status === "late") return { status: "late", minutes: r.lateMinutes };
  if (r.status === "worked_off") return { status: "worked_off", choice: r.dayOffChoice ?? "note" };
  return { status: r.status };
};

export type LeaveRow = typeof staffLeaves.$inferSelect;
export const toLeave = (r: LeaveRow): Leave => ({ id: r.id, typeId: r.typeId, from: r.fromDate, to: r.toDate, half: r.half, daysOff: r.daysOff });

export type Book = {
  settings: NonNullable<Awaited<ReturnType<typeof attendanceSettings>>>;
  cal: Calendar;
  /** The types people can still be given, in order. */
  types: StaffLeaveTypeRow[];
  /** Every type a leave may point to, the ones no longer used included. */
  allTypes: StaffLeaveTypeRow[];
  people: BookPerson[];
  leaves: LeaveRow[];
  /** Is this day in a month whose pay is final? */
  closed: (date: string) => boolean;
  /** `null` for someone who isn't on this branch's staff. */
  of: (staffId: string) => PersonDays | null;
};

function byStaff<T extends { staffId: string }>(rows: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(r.staffId);
    if (list) list.push(r);
    else out.set(r.staffId, [r]);
  }
  return out;
}

/**
 * Everything needed to answer for `from` to `to`. Leave, days off earned and
 * the days somebody turned up on leave are loaded from the start whatever the
 * range, because a balance is the sum of all of them. `movedToo` is for payroll,
 * which names the people it pays, one who moved to another branch among them.
 */
export async function openBook(tx: Reader, b: Branch, userId: string, range: { from: string; to: string; staffIds?: readonly string[]; movedToo?: boolean }): Promise<Book> {
  const [settings, closed, typeRows, people] = await Promise.all([
    startedSettings(tx, b),
    closedMonths(tx, b),
    tx.select().from(staffLeaveTypes).where(eq(staffLeaveTypes.organizationId, b.organizationId)).orderBy(asc(staffLeaveTypes.position), asc(staffLeaveTypes.id)),
    peopleIn(tx, b, userId, range.staffIds, range.staffIds && range.movedToo),
  ]);
  const ids = people.map((p) => p.staffId);
  type StaffColumn = typeof staffLeaves.staffId | typeof staffAttendanceMarks.staffId | typeof staffWorkProfiles.staffId | typeof staffLeaveBalances.staffId;
  const mine = (column: StaffColumn): SQL => (ids.length ? inArray(column, ids) : sql`false`);
  const [leaves, profiles, balances, marks] = await Promise.all([
    tx
      .select()
      .from(staffLeaves)
      .where(and(eq(staffLeaves.organizationId, b.organizationId), mine(staffLeaves.staffId), isNull(staffLeaves.cancelledAt)))
      .orderBy(asc(staffLeaves.fromDate)),
    tx
      .select()
      .from(staffWorkProfiles)
      .where(and(eq(staffWorkProfiles.organizationId, b.organizationId), mine(staffWorkProfiles.staffId)))
      .orderBy(desc(staffWorkProfiles.effectiveFrom)),
    tx
      .select()
      .from(staffLeaveBalances)
      .where(and(eq(staffLeaveBalances.organizationId, b.organizationId), mine(staffLeaveBalances.staffId))),
    tx
      .select()
      .from(staffAttendanceMarks)
      .where(
        and(
          eq(staffAttendanceMarks.organizationId, b.organizationId),
          mine(staffAttendanceMarks.staffId),
          isNotNull(staffAttendanceMarks.status),
          or(
            between(staffAttendanceMarks.date, range.from, range.to),
            eq(staffAttendanceMarks.status, "worked_off"),
            sql`exists (select 1 from staff_leaves l where l.staff_id = ${staffAttendanceMarks.staffId} and l.cancelled_at is null and ${staffAttendanceMarks.date} between l.from_date and l.to_date)`,
          ),
        ),
      ),
  ]);
  const lastNeeded = [leaveYearEnd(leaveYearOf(range.to)), ...leaves.map((l) => l.toDate)].sort().at(-1)!;
  const cal = await calendarOf(tx, b, settings.startsOn, range.from < settings.startsOn ? range.from : settings.startsOn, lastNeeded);

  // Someone who moved here keeps their leave: a type from the other branch is
  // read as this branch's type of the same name.
  const here = typeRows.filter((t) => t.schoolId === b.schoolId);
  const byName = new Map(here.filter((t) => !t.archivedAt).map((t) => [t.name.toLowerCase(), t.id]));
  const local = new Map(typeRows.map((t) => [t.id, t.schoolId === b.schoolId ? t.id : (byName.get(t.name.toLowerCase()) ?? t.id)]));
  const asLocal = (id: string) => local.get(id) ?? id;
  for (const l of leaves) l.typeId = asLocal(l.typeId);

  const [marksOf, leavesOf, profilesOf, balancesOf] = [byStaff(marks), byStaff(leaves), byStaff(profiles), byStaff(balances)];
  const full: BookPerson[] = people.map((p) => ({
    ...p,
    profiles: (profilesOf.get(p.staffId) ?? []).map((r) => ({ from: r.effectiveFrom, group: r.group, weekdays: r.weekdays, starts: r.starts })),
    marks: new Map(
      (marksOf.get(p.staffId) ?? []).flatMap((r) => {
        const mark = toMark(r);
        return mark ? [[r.date, mark] as const] : [];
      }),
    ),
    leaves: (leavesOf.get(p.staffId) ?? []).map(toLeave),
    balances: (balancesOf.get(p.staffId) ?? []).map((r) => ({
      typeId: asLocal(r.typeId),
      year: r.leaveYear,
      takenBefore: Number(r.takenBefore),
      allowance: r.allowance === null ? null : Number(r.allowance),
    })),
  }));
  const allTypes = typeRows.map(toLeaveType);
  const byId = new Map(full.map((p) => [p.staffId, p]));
  const built = new Map<string, PersonDays>();
  return {
    settings,
    cal,
    types: here.filter((t) => !t.archivedAt).map(toLeaveType),
    allTypes,
    people: full,
    leaves,
    closed: (date) => closed.has(date.slice(0, 7)),
    of(staffId) {
      const person = byId.get(staffId);
      if (!person) return null;
      let days = built.get(staffId);
      if (!days) {
        days = new PersonDays(cal, person, allTypes);
        built.set(staffId, days);
      }
      return days;
    },
  };
}

export const bare = (p: BookPerson, date: string): AttendancePerson => ({
  staffId: p.staffId,
  name: p.name,
  employeeCode: p.employeeCode,
  designation: p.designation,
  group: groupOn(p, date),
  joinedOn: p.joinedOn,
  leftOn: p.leftOn,
  isMe: p.isMe,
});

/** What a screen needs to name every leave on it: the types in use, and removed ones that old leave still has. */
export function shownTypes(book: Book): StaffLeaveTypeRow[] {
  const ids = new Set([...book.types.map((t) => t.id), ...book.leaves.map((l) => l.typeId)]);
  return book.allTypes.filter((t) => ids.has(t.id));
}

/** Days there are to use on one date: what is left, plus what this day's own leave already takes. */
export function leftOn(book: Book, days: PersonDays, date: string) {
  const state = days.state(date);
  const year = leaveYearOf(date);
  return book.types
    .filter((t) => t.kind !== "unpaid")
    .map((t) => {
      const { left } = days.balance(t.id, year);
      return { typeId: t.id, days: left === null ? null : left + (state.typeId === t.id ? (state.paid ?? 0) : 0) };
    });
}

/** Working days in the range with someone who has no mark, newest first (A2). */
export function gapsIn(book: Book, from: string, to: string) {
  if (from > to) return [];
  return datesBetween(from, to)
    // A change to the calendar can leave gaps in a month that is already final. There is nothing to do about them.
    .filter((date) => !book.closed(date))
    .reverse()
    .map((date) => ({ date, names: book.people.filter((p) => !suspendedOn(p, date) && book.of(p.staffId)!.state(date).kind === "unmarked").map((p) => p.name) }))
    .filter((g) => g.names.length > 0);
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export type MarkWrite = { staffId: string; date: string; mark: Mark | null };

/** The only writer of marks. Every save adds to the history. */
export async function writeMarks(tx: Tx, b: Branch, userId: string, writes: readonly MarkWrite[]) {
  if (!writes.length) return;
  const closed = await closedMonths(tx, b);
  const late = writes.find((w) => closed.has(w.date.slice(0, 7)));
  if (late) throw refuse("CONFLICT", closedSaying(late.date));
  const rows = writes.map(({ staffId, date, mark }) => ({
    ...b,
    staffId,
    date,
    status: mark?.status ?? null,
    lateMinutes: mark?.status === "late" ? mark.minutes : null,
    dayOffChoice: mark?.status === "worked_off" ? mark.choice : null,
    markedBy: userId,
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    await tx
      .insert(staffAttendanceMarks)
      .values(part)
      .onConflictDoUpdate({
        target: [staffAttendanceMarks.staffId, staffAttendanceMarks.date],
        set: {
          schoolId: sql`excluded.school_id`,
          status: sql`excluded.status`,
          lateMinutes: sql`excluded.late_minutes`,
          dayOffChoice: sql`excluded.day_off_choice`,
          markedBy: sql`excluded.marked_by`,
          updatedAt: new Date(),
        },
        setWhere: eq(staffAttendanceMarks.organizationId, b.organizationId),
      });
    await tx.insert(staffAttendanceHistory).values(part);
  }
}

export async function cancelLeaves(tx: Tx, b: Branch, userId: string, ids: readonly string[]) {
  if (!ids.length) return;
  await tx
    .update(staffLeaves)
    .set({ cancelledAt: new Date(), cancelledBy: userId })
    .where(and(eq(staffLeaves.organizationId, b.organizationId), inArray(staffLeaves.id, [...ids]), isNull(staffLeaves.cancelledAt)));
}

/** Take one date out of a leave. What is left before and after it stays. */
export async function carve(tx: Tx, b: Branch, userId: string, leave: LeaveRow, date: string) {
  await cancelLeaves(tx, b, userId, [leave.id]);
  const parts = [
    { fromDate: leave.fromDate, toDate: dayShift(date, -1) },
    { fromDate: dayShift(date, 1), toDate: leave.toDate },
  ].filter((p) => p.fromDate <= p.toDate);
  if (!parts.length) return;
  await tx.insert(staffLeaves).values(
    parts.map((p) => ({ ...b, staffId: leave.staffId, typeId: leave.typeId, daysOff: leave.daysOff, note: leave.note, createdBy: userId, ...p })),
  );
}
