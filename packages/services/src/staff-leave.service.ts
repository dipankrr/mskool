import type { DataScope } from "@repo/authz";
import type { SaveLeaveBalancesInput, SaveStaffLeaveInput, StaffLeavePage, StaffLeavePreview } from "@repo/contracts";
import { db } from "@repo/db";
import { staff, staffLeaveBalances, staffLeaves } from "@repo/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { datesBetween } from "./calendar-tools";
import { todayInIst } from "./enrollment-status";
import type { Branch, Reader, Tx } from "./payroll-store";
import { notificationService } from "./notify/notification.service";
import { refuse } from "./service-error";
import { PersonDays, employedOn, leaveDays, leaveYearEnd, leaveYearOf, leaveYearStart, ruleFor, type Leave } from "./staff-attendance-maths";
import { bare, cancelLeaves, closedSaying, inAttendance, openBook, shownTypes, staffBranch, writeMarks, type Book, type LeaveRow } from "./staff-attendance-store";

const DAY = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const say = (date: string) => DAY.format(new Date(`${date}T00:00:00Z`)).replace(",", "");
const span = (from: string, to: string) => (from === to ? `on ${say(from)}` : `from ${say(from)} to ${say(to)}`);
const NEW = "new";

type Ask = Omit<SaveStaffLeaveInput, "note" | "half"> & { half?: SaveStaffLeaveInput["half"] };

/** STAFF LEAVE (ADR-089): recording it, changing it, and the days each person has left. */
export class StaffLeaveService {
  async page(scope: DataScope, userId: string, input: { year?: number }): Promise<StaffLeavePage> {
    const b = staffBranch(scope);
    const today = todayInIst();
    const thisYear = leaveYearOf(today);
    const year = input.year ?? thisYear;
    const book = await openBook(db, b, userId, { from: today, to: leaveYearEnd(year) });
    const first = leaveYearOf(book.settings.startsOn);
    const last = Math.max(thisYear, ...book.leaves.map((l) => leaveYearOf(l.toDate)));
    const [from, to] = [leaveYearStart(year), leaveYearEnd(year)];
    // People who left stay on the page for the year they left in.
    const people = book.people.filter((p) => (!p.leftOn || p.leftOn >= from) && (!p.joinedOn || p.joinedOn <= to));
    return {
      today,
      startsOn: book.settings.startsOn,
      year,
      years: Array.from({ length: last - first + 1 }, (_, i) => first + i),
      people: people.map((p) => bare(p, today)),
      types: shownTypes(book),
      balances: people.flatMap((p) => book.types.map((t) => ({ staffId: p.staffId, typeId: t.id, ...book.of(p.staffId)!.balance(t.id, year) }))),
      typed: people.flatMap((p) =>
        p.balances.filter((x) => x.year === year).map((x) => ({ staffId: p.staffId, typeId: x.typeId, takenBefore: x.takenBefore, allowance: x.allowance })),
      ),
      leaves: book.leaves
        .filter((l) => l.toDate >= from && l.fromDate <= to)
        .map((l) => {
          const used = this.useOf(book, l.staffId, l.id);
          return { id: l.id, staffId: l.staffId, typeId: l.typeId, from: l.fromDate, to: l.toDate, half: l.half, note: l.note, ...used };
        }),
    };
  }

  /** What saving this leave would do, in full, before anything is saved (L2). */
  async preview(scope: DataScope, userId: string, input: Ask): Promise<StaffLeavePreview> {
    return (await this.work(db, staffBranch(scope), userId, input)).preview;
  }

  async save(scope: DataScope, userId: string, input: SaveStaffLeaveInput) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      const { preview, daysOff, replaced } = await this.work(tx, b, userId, input);
      if (preview.problem || !daysOff) throw refuse("CONFLICT", preview.problem ?? "This leave can't be saved.");
      if (input.leaveId) await cancelLeaves(tx, b, userId, [input.leaveId]);
      const [leave] = await tx.insert(staffLeaves).values({
        ...b,
        staffId: input.staffId,
        typeId: input.typeId,
        fromDate: input.from,
        toDate: input.to,
        half: input.half,
        daysOff,
        note: input.note || null,
        createdBy: userId,
      }).returning({ id: staffLeaves.id });
      // A new leave tells the person (an edit replaces the row, so it is told only the first time).
      if (!input.leaveId) {
        const [person] = await tx.select({ userId: staff.userId }).from(staff).where(eq(staff.id, input.staffId));
        if (person?.userId) {
          await notificationService.emit(tx, {
            kind: "staff.leave_recorded",
            organizationId: b.organizationId,
            schoolId: b.schoolId,
            recipientUserId: person.userId,
            sourceId: leave!.id,
            params: { from: input.from, to: input.to },
            dedupeKey: `staff.leave:${leave!.id}`,
          });
        }
      }
      // The leave speaks for its days now: a mark left behind would hide it (L10).
      await writeMarks(tx, b, userId, replaced.map((date) => ({ staffId: input.staffId, date, mark: null })));
      return { paid: preview.paid, unpaid: preview.unpaid };
    });
  }

  async cancel(scope: DataScope, userId: string, leaveId: string) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      const [row] = await tx
        .select({ staffId: staffLeaves.staffId })
        .from(staffLeaves)
        .where(and(eq(staffLeaves.id, leaveId), eq(staffLeaves.organizationId, b.organizationId), isNull(staffLeaves.cancelledAt)));
      const book = row ? await openBook(tx, b, userId, { from: todayInIst(), to: todayInIst(), staffIds: [row.staffId] }) : null;
      if (!row || !book?.of(row.staffId)) throw refuse("NOT_FOUND", "That leave isn't there any more.");
      await this.cancelOpenDays(tx, b, userId, book, book.leaves.find((l) => l.id === leaveId)!);
      return { ok: true as const };
    });
  }

  /** Cancelling a leave that reaches back into a month whose pay is final keeps that part of it. */
  private async cancelOpenDays(tx: Tx, b: Branch, userId: string, book: Book, leave: LeaveRow) {
    const final = datesBetween(leave.fromDate, leave.toDate).filter((d) => book.closed(d));
    const last = final.at(-1);
    if (last === leave.toDate) throw refuse("CONFLICT", closedSaying(last));
    await cancelLeaves(tx, b, userId, [leave.id]);
    if (!last) return;
    const { typeId, daysOff, note } = leave;
    await tx.insert(staffLeaves).values({ ...b, staffId: leave.staffId, typeId, fromDate: leave.fromDate, toDate: last, half: leave.half, daysOff, note, createdBy: userId });
  }

  /** Days taken before mskool, and days of their own (G5, L6, L11). Many people at once. */
  async saveBalances(scope: DataScope, userId: string, input: SaveLeaveBalancesInput) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      const today = todayInIst();
      const book = await openBook(tx, b, userId, { from: today, to: today, staffIds: [...new Set(input.rows.map((r) => r.staffId))] });
      for (const row of input.rows) {
        const type = book.types.find((t) => t.id === row.typeId);
        if (!book.of(row.staffId) || !type) throw refuse("NOT_FOUND", "Someone here, or a leave type, isn't in this branch any more. Open the page again.");
        if (type.kind !== "normal") throw refuse("CONFLICT", `${type.name} leave has no days to type.`);
        const [mine] = await tx
          .select({ id: staffLeaveBalances.id, allowance: staffLeaveBalances.allowance })
          .from(staffLeaveBalances)
          .where(
            and(
              eq(staffLeaveBalances.organizationId, b.organizationId),
              eq(staffLeaveBalances.staffId, row.staffId),
              eq(staffLeaveBalances.typeId, row.typeId),
              eq(staffLeaveBalances.leaveYear, input.year),
            ),
          );
        const values = {
          takenBefore: String(row.takenBefore),
          allowance: row.allowance === undefined ? (mine?.allowance ?? null) : row.allowance === null ? null : String(row.allowance),
          setBy: userId,
        };
        if (mine) await tx.update(staffLeaveBalances).set(values).where(eq(staffLeaveBalances.id, mine.id));
        else if (row.takenBefore || row.allowance != null) await tx.insert(staffLeaveBalances).values({ ...b, staffId: row.staffId, typeId: row.typeId, leaveYear: input.year, ...values });
      }
      return { ok: true as const };
    });
  }

  useOf(book: Book, staffId: string, leaveId: string) {
    const days = book.of(staffId)!;
    const leave = days.person.leaves.find((l) => l.id === leaveId)!;
    return count(days, leave);
  }

  /** The one place a leave is checked and counted, for the preview and the save alike. */
  private async work(tx: Reader, b: Branch, userId: string, input: Ask) {
    const empty: StaffLeavePreview = { problem: null, clashId: null, days: [], skipped: [], paid: 0, unpaid: 0, leftAfter: null, replacesAbsent: 0, replacesPresent: 0 };
    const no = (problem: string, clashId: string | null = null) => ({ preview: { ...empty, problem, clashId }, daysOff: null, replaced: [] as string[] });
    if (input.to < input.from) return no("The last day is before the first day.");
    if (input.half && input.from !== input.to) return no("A half day is for one date only.");
    if (datesBetween(input.from, input.to).length > 366) return no("That is more than a year.");

    const book = await openBook(tx, b, userId, { from: input.from, to: input.to, staffIds: [input.staffId] });
    const person = book.people.find((p) => p.staffId === input.staffId);
    if (!person) throw refuse("NOT_FOUND", "Staff member not found.");
    const before = input.leaveId ? person.leaves.find((l) => l.id === input.leaveId) : undefined;
    if (input.leaveId && !before) return no("This leave was changed by someone else. Open the page again.");
    const type = book.types.find((t) => t.id === input.typeId);
    if (!type) return no("That leave type isn't used any more.");
    if (input.half && !type.halfDays) return no(`${type.name} leave can't be taken as half a day.`);
    if (input.from < book.settings.startsOn) return no(`Staff attendance starts on ${say(book.settings.startsOn)}. Type older leave as days already taken.`);
    const clash = person.leaves.find((l) => l.id !== input.leaveId && l.from <= input.to && l.to >= input.from);
    if (clash) {
      const name = book.allTypes.find((t) => t.id === clash.typeId)?.name.toLowerCase() ?? "other";
      return no(`${person.name} already has ${name} leave ${span(clash.from, clash.to)}. Change that one instead.`, clash.id);
    }

    // Days already paid for stay exactly as they were.
    const covers = (l: Pick<Leave, "from" | "to" | "typeId" | "half"> | undefined, d: string) => (l && l.from <= d && l.to >= d ? `${l.typeId}|${l.half ?? ""}` : "");
    const first = before && before.from < input.from ? before.from : input.from;
    const until = before && before.to > input.to ? before.to : input.to;
    const asked = { from: input.from, to: input.to, typeId: input.typeId, half: input.half ?? null };
    const shut = datesBetween(first, until).find((d) => book.closed(d) && covers(before, d) !== covers(asked, d));
    if (shut) return no(closedSaying(shut));

    const daysOff: Leave["daysOff"] = type.everyDay ? "all" : book.settings.countDaysOffInLeave && input.from !== input.to ? "inside" : "none";
    const leave: Leave = { id: NEW, typeId: input.typeId, from: input.from, to: input.to, half: input.half ?? null, daysOff };
    const counted = leaveDays(book.cal, person, leave).filter((d) => employedOn(book.cal, person, d));
    if (!counted.length) {
      return no(datesBetween(input.from, input.to).some((d) => employedOn(book.cal, person, d)) ? "These are all days off. No leave is needed." : `${person.name} wasn't working here then.`);
    }
    const replaced = counted.filter((d) => person.marks.has(d) && !(person.marks.get(d)!.status === "worked_off" && ruleFor(book.cal, person, d).off && daysOff !== "all"));
    const marks = new Map(person.marks);
    for (const d of replaced) marks.delete(d);
    const after = new PersonDays(book.cal, { ...person, marks, leaves: [...person.leaves.filter((l) => l.id !== input.leaveId), leave] }, book.allTypes);
    const on = new Set(counted);
    const was = (d: string) => person.marks.get(d)?.status;
    const preview: StaffLeavePreview = {
      ...empty,
      days: counted.map((date) => {
        const s = after.state(date);
        return { date, days: s.days ?? 0, paid: s.paid ?? 0 };
      }),
      skipped: datesBetween(input.from, input.to)
        .filter((d) => !on.has(d))
        .map((date) => ({ date, name: ruleFor(book.cal, person, date).name })),
      ...count(after, leave),
      leftAfter: after.balance(type.id, leaveYearOf(input.to)).left,
      replacesAbsent: replaced.filter((d) => was(d) === "absent").length,
      replacesPresent: replaced.filter((d) => was(d) !== "absent").length,
    };
    return { preview, daysOff, replaced };
  }
}

function count(days: PersonDays, leave: Leave) {
  let paid = 0;
  let unpaid = 0;
  for (const d of leaveDays(days.cal, days.person, leave)) {
    const s = days.state(d);
    if (s.leaveId !== leave.id) continue;
    paid += s.paid ?? 0;
    unpaid += (s.days ?? 0) - (s.paid ?? 0);
  }
  return { paid, unpaid };
}

export const staffLeaveService = new StaffLeaveService();
