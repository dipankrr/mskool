import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { payrollSettings, schools, staffAttendanceSettings, staffLeaveTypes } from "@repo/db/schema";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import { payrollService } from "./payroll.service";
import { inBranch, payOutTypes, settingsOf, type Branch, type PayActor } from "./payroll-store";
import { refuse } from "./service-error";
import { attendanceSettings, inAttendance, staffBranch, startedSettings } from "./staff-attendance-store";

const OK = { ok: true as const };
const NOT_STARTED = "That branch has nothing to copy yet.";

/**
 * COPYING RULES FROM ANOTHER BRANCH (rule G12): leave types and attendance
 * rules, or pay settings. Only rules: never people, salaries, dates, or where
 * the school is. The router has checked the caller's right in both branches.
 */
export const branchSettingsCopyService = {
  /** Of these branches, the ones that have started it. */
  async sources(organizationId: string, schoolIds: readonly string[], what: "attendance" | "payroll") {
    if (!schoolIds.length) return [];
    const settings = what === "attendance" ? staffAttendanceSettings : payrollSettings;
    return db
      .select({ id: schools.id, name: schools.name })
      .from(schools)
      .innerJoin(settings, eq(settings.schoolId, schools.id))
      .where(and(eq(schools.organizationId, organizationId), eq(schools.isActive, true), inArray(schools.id, [...schoolIds])))
      .orderBy(asc(schools.name));
  },

  /**
   * A leave type with the same name takes the other branch's rules, a new one
   * is added, and one only this branch has stays. Leave already recorded keeps
   * how it was counted.
   */
  async attendance(scope: DataScope, fromSchoolId: string) {
    const b = staffBranch(scope);
    const from: Branch = { organizationId: b.organizationId, schoolId: fromSchoolId };
    return inAttendance(b, async (tx) => {
      await startedSettings(tx, b);
      const other = await attendanceSettings(tx, from);
      if (!other) throw refuse("CONFLICT", NOT_STARTED);
      const live = (x: Branch) =>
        tx
          .select()
          .from(staffLeaveTypes)
          .where(and(inBranch(staffLeaveTypes, x), isNull(staffLeaveTypes.archivedAt)))
          .orderBy(asc(staffLeaveTypes.position));
      const [theirs, ours] = [await live(from), await live(b)];
      let position = Math.max(0, ...ours.map((t) => t.position));
      for (const type of theirs) {
        const { name, kind, daysPerYear, halfDays, everyDay, carryLimit } = type;
        const same = ours.find((t) => t.name.toLowerCase() === name.toLowerCase());
        const rules = { daysPerYear, halfDays, everyDay, carryLimit };
        if (same) {
          // A paid "Casual" here never turns into an unpaid one.
          if (same.kind === kind) await tx.update(staffLeaveTypes).set(rules).where(and(inBranch(staffLeaveTypes, b), eq(staffLeaveTypes.id, same.id)));
          // Every branch has its one "earned" type already, whatever it is called.
        } else if (kind !== "earned") await tx.insert(staffLeaveTypes).values({ ...b, name, kind, ...rules, position: (position += 1) });
      }
      const { countDaysOffInLeave, dayOffChoice, teachingStartsAt, officeStartsAt, teachingDayStarts, officeDayStarts, teachersFromTimetable, spareMinutes } = other;
      await tx
        .update(staffAttendanceSettings)
        .set({ countDaysOffInLeave, dayOffChoice, teachingStartsAt, officeStartsAt, teachingDayStarts, officeDayStarts, teachersFromTimetable, spareMinutes })
        .where(inBranch(staffAttendanceSettings, b));
      return OK;
    });
  },

  /** Pay day, one day's pay, where unpaid days come from, and the leave paid out to a leaver. */
  async payroll(scope: DataScope, actor: PayActor, fromSchoolId: string) {
    const b = staffBranch(scope);
    const from: Branch = { organizationId: b.organizationId, schoolId: fromSchoolId };
    const [other, attendance, theirs, ours] = await Promise.all([settingsOf(db, from), attendanceSettings(db, b), payOutTypes(db, from), payOutTypes(db, b)]);
    if (!other) throw refuse("CONFLICT", NOT_STARTED);
    const payOut = theirs.find((t) => t.id === other.unusedLeaveTypeId)?.name.toLowerCase();
    const same = ours.find((t) => t.name.toLowerCase() === payOut);
    return payrollService.updateSettings(scope, actor, {
      dueDay: other.dueDay,
      dayBasis: other.dayBasis,
      // Not from attendance where nobody is marked yet.
      ...(other.unpaidFrom === "attendance" && !attendance ? {} : { unpaidFrom: other.unpaidFrom }),
      // A leave type this branch doesn't have leaves the choice as it was.
      ...(payOut && !same ? {} : { unusedLeaveTypeId: same?.id ?? null }),
    });
  },
};
