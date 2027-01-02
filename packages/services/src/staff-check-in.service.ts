import type { DataScope } from "@repo/authz";
import type { DayOffChoice } from "./staff-attendance-maths";
import type { CheckInSettings, MyStaffDay, MyStaffMonth, StaffCheckInInput, StaffCheckInResult, StaffMarkInput, UpdateCheckInInput } from "@repo/contracts";
import { db } from "@repo/db";
import { staff, staffAttendanceSettings, staffCheckIns } from "@repo/db/schema";
import { and, between, eq, inArray, ne } from "drizzle-orm";

import { datesBetween } from "./calendar-tools";
import { todayInIst } from "./enrollment-status";
import { monthEnd, monthStart } from "./payroll-maths";
import { inBranch, type Branch } from "./payroll-store";
import { refuse } from "./service-error";
import { leaveYearOf, ruleFor, totalsOf } from "./staff-attendance-maths";
import { attendanceSettings, dayShift, inAttendance, openBook, shownTypes, staffBranch, staffOfUser, startedSettings, writeMarks, type Book } from "./staff-attendance-store";
import { staffAttendanceService } from "./staff-attendance.service";
import { MAX_ACCURACY, SENT_LATER_AFTER_MS, dayOfTap, lateBy, metresBetween, reasonsFor } from "./staff-check-in-maths";
import { checkInsOn, otherOwnerOf, phoneOf, setPhone, toCheckIn, toDue } from "./staff-check-in-store";
import { dueFor, startRulesOf } from "./staff-start-times-store";
import { tidyStarts } from "./staff-start-times";
import { staffLeaveService } from "./staff-leave.service";
import { notificationService } from "./notify/notification.service";
import { fullName } from "./portal-child";

/** How long a tap can wait on a phone with no network. After this the office marks the day. */
const OLDEST_TAP_DAYS = 7;
const OK = { ok: true as const };

type Settings = Book["settings"];
const weekOfStarts = (starts: (string | null)[] | null) => starts ?? Array<string | null>(7).fill(null);

export const checkInSettingsOf = (s: Settings): CheckInSettings => ({
  way: s.checkInWay,
  place: s.placeLat !== null && s.placeLng !== null ? { lat: s.placeLat, lng: s.placeLng } : null,
  radius: s.placeRadius,
  startsAt: startRulesOf(s).startsAt,
  dayStarts: { teaching: weekOfStarts(s.teachingDayStarts), office: weekOfStarts(s.officeDayStarts) },
  teachersFromTimetable: s.teachersFromTimetable,
  spareMinutes: s.spareMinutes,
});

/**
 * CHECKING IN ON A PHONE (ADR-090), and everything a staff member sees of
 * their own attendance. A check-in never becomes a second kind of mark: when
 * it counts, it writes the same mark the office would have.
 */
export class StaffCheckInService {
  // -------------------------------------------------------------------------
  // For the person themselves. Found from their login, never from an id sent in.
  // -------------------------------------------------------------------------

  async today(organizationId: string, userId: string): Promise<MyStaffDay | null> {
    const me = await staffOfUser(db, organizationId, userId);
    if (!me || !(await attendanceSettings(db, me.branch))) return null;
    const date = todayInIst();
    const [book, checkIns] = await Promise.all([
      openBook(db, me.branch, userId, { from: date, to: date, staffIds: [me.staffId] }),
      checkInsOn(db, me.branch, date, me.staffId),
    ]);
    const days = book.of(me.staffId);
    if (!days) return null;
    const state = days.state(date);
    if (state.kind === "out" && date >= book.settings.startsOn) return null;
    const rule = ruleFor(book.cal, days.person, date);
    const s = book.settings;
    const due = s.checkInWay === "off" || me.suspended || date < s.startsOn ? null : await dueFor(db, me.branch, book, me.staffId, date);
    return {
      today: date,
      startsOn: s.startsOn,
      state,
      off: { off: rule.off, name: rule.name },
      leaveName: book.allTypes.find((t) => t.id === state.typeId)?.name ?? null,
      checkIn: due && { way: s.checkInWay, startsAt: due.at, startsFrom: due.from, spareMinutes: s.spareMinutes },
      latest: checkIns.get(me.staffId) ?? null,
    };
  }

  async month(organizationId: string, userId: string, month: string): Promise<MyStaffMonth | null> {
    const me = await staffOfUser(db, organizationId, userId);
    if (!me || !(await attendanceSettings(db, me.branch))) return null;
    const [from, to] = [monthStart(month), monthEnd(month)];
    const [book, taps] = await Promise.all([
      openBook(db, me.branch, userId, { from, to, staffIds: [me.staffId] }),
      db
        .select({ date: staffCheckIns.date, at: staffCheckIns.tappedAt, startsAt: staffCheckIns.startsAt, startsFrom: staffCheckIns.startsFrom })
        .from(staffCheckIns)
        .where(and(eq(staffCheckIns.organizationId, organizationId), eq(staffCheckIns.staffId, me.staffId), between(staffCheckIns.date, from, to), ne(staffCheckIns.state, "refused"))),
    ]);
    const days = book.of(me.staffId);
    if (!days) return null;
    const tapOn = new Map(taps.map((t) => [t.date, t]));
    const dates = datesBetween(from, to);
    const states = dates.map((d) => days.state(d));
    const today = book.cal.today;
    return {
      month,
      today,
      startsOn: book.settings.startsOn,
      joinedOn: days.person.joinedOn,
      days: dates.map((date, i) => {
        const rule = ruleFor(book.cal, days.person, date);
        const tap = tapOn.get(date);
        return { date, state: states[i]!, off: rule.off, name: rule.name, checkedInAt: tap?.at.toISOString() ?? null, due: tap ? toDue(tap) : null };
      }),
      totals: totalsOf(states),
      types: shownTypes(book),
      balances: book.types.map((t) => ({ staffId: me.staffId, typeId: t.id, ...days.balance(t.id, leaveYearOf(today)) })),
      ahead: book.leaves
        .filter((l) => l.toDate >= today)
        .map((l) => ({ id: l.id, staffId: l.staffId, typeId: l.typeId, from: l.fromDate, to: l.toDate, half: l.half, note: null, ...staffLeaveService.useOf(book, l.staffId, l.id) })),
    };
  }

  /** "I'm here" (K2 to K13). */
  async checkIn(userId: string, input: StaffCheckInInput): Promise<StaffCheckInResult> {
    const me = await staffOfUser(db, input.organizationId, userId);
    if (!me || me.suspended) throw refuse("NOT_FOUND", "You aren't on this school's staff list. Ask the office.");
    if (input.accuracy > MAX_ACCURACY) throw refuse("CONFLICT", "The phone isn't sure where it is. Go near a window or outside and try again.");
    const { branch: b, staffId } = me;
    return inAttendance(b, async (tx) => {
      const [again] = await tx
        .select()
        .from(staffCheckIns)
        .where(and(eq(staffCheckIns.organizationId, b.organizationId), eq(staffCheckIns.staffId, staffId), eq(staffCheckIns.tapId, input.tapId)));
      if (again) return { checkIn: toCheckIn(again, null), distance: again.distance };
      const s = await startedSettings(tx, b);
      if (s.checkInWay === "off" || s.placeLat === null || s.placeLng === null) throw refuse("CONFLICT", "Your school marks attendance itself now. You don't need to check in.");

      // The server's clock decides. The phone's is used only for a tap it kept, and the office sees that (K8).
      const now = new Date();
      const tapped = input.tappedAt ? new Date(input.tappedAt) : now;
      const sentLater = now.getTime() - tapped.getTime() > SENT_LATER_AFTER_MS;
      const at = sentLater ? tapped : now;
      const date = dayOfTap(at);
      if (date < s.startsOn || date < dayShift(dayOfTap(now), -OLDEST_TAP_DAYS)) throw refuse("CONFLICT", "That check-in is too old to send. Ask the office to mark that day.");

      const standing = (await checkInsOn(tx, b, date, staffId)).get(staffId);
      if (standing && standing.state !== "refused") return { checkIn: standing, distance: standing.distance };

      const book = await openBook(tx, b, userId, { from: date, to: date, staffIds: [staffId] });
      const days = book.of(staffId);
      const day = days?.state(date).kind;
      if (!days || !day || day === "out") throw refuse("CONFLICT", "You aren't on the staff list for this day. Ask the office.");

      const distance = metresBetween({ lat: s.placeLat, lng: s.placeLng }, input.place);
      const [knownPhone, phoneOwnerId] = await Promise.all([phoneOf(tx, b, staffId), otherOwnerOf(tx, b, staffId, input.phoneId)]);
      const reasons = reasonsFor({
        distance,
        accuracy: input.accuracy,
        radius: s.placeRadius,
        knownPhone,
        phoneId: input.phoneId,
        usedByAnother: phoneOwnerId !== null,
        fakeLocation: input.fakeLocation,
        sentLater,
        day: day === "off" ? "off" : day === "leave" ? "leave" : "working",
      });
      const open = !book.closed(date) && (day === "unmarked" || day === "off" || day === "leave");
      // A tap kept on the phone can't be asked about any more, so it goes to the office as it is.
      if (open && reasons.includes("far") && !input.evenIfFar && !sentLater) return { checkIn: null, distance };
      const state = !open ? "noted" : reasons.length > 0 || s.checkInWay === "office" ? "waiting" : "counted";
      const due = day === "off" ? null : await dueFor(tx, b, book, staffId, date);
      const lateMinutes = due && lateBy(at, due.at, s.spareMinutes);
      const phone = { phoneId: input.phoneId, phoneName: input.phoneName || null };
      const [row] = await tx
        .insert(staffCheckIns)
        .values({ ...b, staffId, date, tappedAt: at, tapId: input.tapId, distance, accuracy: Math.round(input.accuracy), ...phone, phoneOwnerId, reasons, note: input.note || null, lateMinutes, startsAt: due?.at, startsFrom: due?.from, state })
        .returning();
      if (state === "waiting") {
        const [who] = await tx
          .select({ firstName: staff.firstName, middleName: staff.middleName, lastName: staff.lastName })
          .from(staff)
          .where(eq(staff.id, staffId));
        await notificationService.emit(tx, {
          kind: "staff.checkin_waiting",
          organizationId: b.organizationId,
          schoolId: b.schoolId,
          sourceId: row!.id,
          params: { date, staffName: who ? fullName(who) : "A staff member", tapperUserId: userId },
          dedupeKey: `staff.checkin_waiting:${row!.id}`,
        });
      }
      if (state === "counted") {
        await writeMarks(tx, b, userId, [{ staffId, date, mark: lateMinutes === null ? { status: "present" } : { status: "late", minutes: lateMinutes } }]);
        await setPhone(tx, b, staffId, phone);
      }
      return { checkIn: toCheckIn(row!, null), distance };
    });
  }

  // -------------------------------------------------------------------------
  // For the office
  // -------------------------------------------------------------------------

  /** Say yes to one, or to everyone who looks right. Each day ends up as if the office had marked it. */
  async approve(scope: DataScope, userId: string, input: { ids: readonly string[]; dayOffChoice?: DayOffChoice }) {
    const b = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      const rows = await tx
        .select()
        .from(staffCheckIns)
        .where(and(inBranch(staffCheckIns, b), eq(staffCheckIns.state, "waiting"), inArray(staffCheckIns.id, [...input.ids])));
      if (!rows.length) throw refuse("CONFLICT", "Someone has already answered this.");
      const approved: typeof rows = [];
      for (const date of new Set(rows.map((r) => r.date))) {
        const onDate = rows.filter((r) => r.date === date);
        const book = await openBook(tx, b, userId, { from: date, to: date, staffIds: onDate.map((r) => r.staffId) });
        const todo: { staffId: string; mark: StaffMarkInput }[] = [];
        const noted: string[] = [];
        for (const r of onDate) {
          // Their month's pay is final, so the tap is only a time to show.
          const kind = book.closed(date) ? "out" : book.of(r.staffId)?.state(date).kind;
          if (kind === "off") todo.push({ staffId: r.staffId, mark: { kind: "worked_off", choice: input.dayOffChoice ?? book.settings.dayOffChoice } });
          else if (kind === "unmarked" || kind === "leave") todo.push({ staffId: r.staffId, mark: r.lateMinutes === null ? { kind: "present" } : { kind: "late", minutes: r.lateMinutes } });
          // Marked some other way since they tapped, which stays (K12).
          else noted.push(r.id);
          if (kind && kind !== "out") await setPhone(tx, b, r.staffId, { phoneId: r.phoneId, phoneName: r.phoneName });
        }
        await staffAttendanceService.applyMarks(tx, b, userId, book, date, todo);
        const done = { decidedBy: userId, decidedAt: new Date() };
        const yes = onDate.filter((r) => !noted.includes(r.id)).map((r) => r.id);
        approved.push(...onDate.filter((r) => yes.includes(r.id)));
        if (yes.length) await tx.update(staffCheckIns).set({ ...done, state: "approved" }).where(and(inBranch(staffCheckIns, b), inArray(staffCheckIns.id, yes)));
        if (noted.length) await tx.update(staffCheckIns).set({ ...done, state: "noted" }).where(and(inBranch(staffCheckIns, b), inArray(staffCheckIns.id, noted)));
      }
      // Each person hears their own answer. A tap kept only as a time ("noted": marked some other way, or a closed month) says nothing.
      await this.tellResult(tx, b.organizationId, approved, "approved");
      return { approved: rows.length };
    });
  }

  /** The day goes back to "not marked", and they see why (K14). */
  async refuse(scope: DataScope, userId: string, input: { id: string; reason: string }) {
    const b = staffBranch(scope);
    const done = await db
      .update(staffCheckIns)
      .set({ state: "refused", refusal: input.reason, decidedBy: userId, decidedAt: new Date() })
      .where(and(inBranch(staffCheckIns, b), eq(staffCheckIns.id, input.id), eq(staffCheckIns.state, "waiting")))
      .returning({ id: staffCheckIns.id, staffId: staffCheckIns.staffId, date: staffCheckIns.date });
    if (!done.length) throw refuse("CONFLICT", "Someone has already answered this.");
    await this.tellResult(db, b.organizationId, done, "refused");
    return OK;
  }

  /** "Your check-in was approved / refused", to each person with a login. */
  private async tellResult(
    ex: Parameters<typeof notificationService.emit>[0],
    organizationId: string,
    rows: readonly { id: string; staffId: string; date: string }[],
    result: "approved" | "refused",
  ) {
    const logins = await ex
      .select({ id: staff.id, userId: staff.userId })
      .from(staff)
      .where(inArray(staff.id, [...new Set(rows.map((r) => r.staffId))]));
    const userOf = new Map(logins.map((l) => [l.id, l.userId]));
    await notificationService.emitMany(
      ex,
      rows.flatMap((r) => {
        const recipientUserId = userOf.get(r.staffId);
        if (!recipientUserId) return [];
        return [{
          kind: "staff.checkin_result" as const,
          organizationId,
          recipientUserId,
          sourceId: r.id,
          params: { result, date: r.date },
          dedupeKey: `staff.checkin_result:${r.id}:${result}`,
        }];
      }),
    );
  }

  async updateSettings(scope: DataScope, input: UpdateCheckInInput) {
    const b: Branch = staffBranch(scope);
    return inAttendance(b, async (tx) => {
      const now = await startedSettings(tx, b);
      const way = input.way ?? now.checkInWay;
      if (way !== "off" && !input.place && now.placeLat === null) throw refuse("CONFLICT", "Set where the school is first.");
      await tx
        .update(staffAttendanceSettings)
        .set({
          checkInWay: way,
          // Turning it on counts from today. Going from one way to the other keeps the first day (K17).
          ...(way !== "off" && now.checkInWay === "off" ? { checkInSince: todayInIst() } : {}),
          ...(input.place ? { placeLat: input.place.lat, placeLng: input.place.lng } : {}),
          ...(input.radius ? { placeRadius: input.radius } : {}),
          ...(input.startsAt ? { teachingStartsAt: input.startsAt.teaching, officeStartsAt: input.startsAt.office } : {}),
          ...(input.dayStarts ? { teachingDayStarts: tidyStarts(input.dayStarts.teaching), officeDayStarts: tidyStarts(input.dayStarts.office) } : {}),
          ...(input.teachersFromTimetable !== undefined ? { teachersFromTimetable: input.teachersFromTimetable } : {}),
          ...(input.spareMinutes !== undefined ? { spareMinutes: input.spareMinutes } : {}),
        })
        .where(inBranch(staffAttendanceSettings, b));
      return OK;
    });
  }
}

export const staffCheckInService = new StaffCheckInService();
