import {
  approveCheckInsInput,
  archiveLeaveTypeInput,
  cancelStaffLeaveInput,
  clearStaffDaysInput,
  fillStaffDaysInput,
  myStaffDaySchema,
  myStaffMonthSchema,
  refuseCheckInInput,
  saveLeaveBalancesInput,
  saveLeaveTypeInput,
  saveStaffDayInput,
  saveStaffDayResultSchema,
  saveStaffLeaveInput,
  setGroupWeekInput,
  setStaffDaysInput,
  setStaffProfileInput,
  setStaffStartsInput,
  staffAttendanceInfoSchema,
  staffAttendanceSettingsPageSchema,
  staffCalendarPreviewInput,
  staffCalendarPreviewSchema,
  staffCalendarSchema,
  staffCellInput,
  staffCellSchema,
  staffCheckInInput,
  staffCheckInResultSchema,
  staffDayInput,
  staffDaySchema,
  staffLeavePageInput,
  staffLeavePageSchema,
  staffLeavePreviewInput,
  staffLeavePreviewSchema,
  staffMonthInput,
  staffRegisterSchema,
  startStaffAttendanceInput,
  updateCheckInInput,
  updateStaffAttendanceInput,
} from "@repo/contracts";
import { branchSettingsCopyService, staffAttendanceService, staffCalendarService, staffCheckInService, staffLeaveService } from "@repo/services";
import { z } from "zod";
import { branchListSchema, fromBranchInput, otherBranches, requireAt } from "../other-branch";
import { protectedProcedure, router, staffProcedure } from "../trpc";

/**
 * STAFF ATTENDANCE (ADR-089). Thin: gate, validate, call the service.
 *
 *   staff_attendance:read    see days, the register, leave and the calendar
 *   staff_attendance:mark    save a day, correct one, record leave
 *   staff_attendance:manage  the calendar, working weeks, leave types, settings
 *
 * The strict builder throughout, lists included: a class-scoped grant must not
 * open the branch's staff. `staffBranch` in the services refuses one.
 *
 * `my.*` needs no permission: it answers only about the staff record behind
 * the login, and takes no staff id.
 */
const atSchool = { schoolId: z.uuid() };
const ok = z.object({ ok: z.literal(true) });
const changed = z.object({ changed: z.number().int() });

const read = () => staffProcedure("staff_attendance:read").input(z.object(atSchool));
const mark = () => staffProcedure("staff_attendance:mark").input(z.object(atSchool));
const manage = () => staffProcedure("staff_attendance:manage").input(z.object(atSchool));

export const staffAttendanceRouter = router({
  info: read().output(staffAttendanceInfoSchema).query(({ ctx }) => staffAttendanceService.info(ctx.scope, ctx.userId)),

  // ── Days ─────────────────────────────────────────────────────────────────
  day: read()
    .input(staffDayInput)
    .output(staffDaySchema)
    .query(({ ctx, input }) => staffAttendanceService.day(ctx.scope, ctx.userId, input.date)),
  register: read()
    .input(staffMonthInput)
    .output(staffRegisterSchema)
    .query(({ ctx, input }) => staffAttendanceService.register(ctx.scope, ctx.userId, input.month)),
  cell: read()
    .input(staffCellInput)
    .output(staffCellSchema)
    .query(({ ctx, input }) => staffAttendanceService.cell(ctx.scope, ctx.userId, input.staffId, input.date)),
  saveDay: mark()
    .input(saveStaffDayInput)
    .output(saveStaffDayResultSchema)
    .mutation(({ ctx, input }) => staffAttendanceService.saveDay(ctx.scope, ctx.userId, input)),
  fillDays: mark()
    .input(fillStaffDaysInput)
    .output(z.object({ marks: z.number().int() }))
    .mutation(({ ctx, input }) => staffAttendanceService.fillDays(ctx.scope, ctx.userId, input.dates)),

  // ── Checking in on a phone ───────────────────────────────────────────────
  my: router({
    today: protectedProcedure
      .input(z.object({ organizationId: z.uuid() }))
      .output(myStaffDaySchema.nullable())
      .query(({ ctx, input }) => staffCheckInService.today(input.organizationId, ctx.session.user.id)),
    month: protectedProcedure
      .input(staffMonthInput.extend({ organizationId: z.uuid() }))
      .output(myStaffMonthSchema.nullable())
      .query(({ ctx, input }) => staffCheckInService.month(input.organizationId, ctx.session.user.id, input.month)),
    checkIn: protectedProcedure
      .input(staffCheckInInput)
      .output(staffCheckInResultSchema)
      .mutation(({ ctx, input }) => staffCheckInService.checkIn(ctx.session.user.id, input)),
  }),
  checkIns: router({
    approve: mark()
      .input(approveCheckInsInput)
      .output(z.object({ approved: z.number().int() }))
      .mutation(({ ctx, input }) => staffCheckInService.approve(ctx.scope, ctx.userId, input)),
    refuse: mark()
      .input(refuseCheckInInput)
      .output(ok)
      .mutation(({ ctx, input }) => staffCheckInService.refuse(ctx.scope, ctx.userId, input)),
  }),

  // ── Leave ────────────────────────────────────────────────────────────────
  leave: router({
    page: read()
      .input(staffLeavePageInput)
      .output(staffLeavePageSchema)
      .query(({ ctx, input }) => staffLeaveService.page(ctx.scope, ctx.userId, input)),
    preview: mark()
      .input(staffLeavePreviewInput)
      .output(staffLeavePreviewSchema)
      .query(({ ctx, input }) => staffLeaveService.preview(ctx.scope, ctx.userId, input)),
    save: mark()
      .input(saveStaffLeaveInput)
      .output(z.object({ paid: z.number(), unpaid: z.number() }))
      .mutation(({ ctx, input }) => staffLeaveService.save(ctx.scope, ctx.userId, input)),
    cancel: mark()
      .input(cancelStaffLeaveInput)
      .output(ok)
      .mutation(({ ctx, input }) => staffLeaveService.cancel(ctx.scope, ctx.userId, input.leaveId)),
    /** Days already taken and days of their own: these change what is paid, so they need `manage`. */
    saveBalances: manage()
      .input(saveLeaveBalancesInput)
      .output(ok)
      .mutation(({ ctx, input }) => staffLeaveService.saveBalances(ctx.scope, ctx.userId, input)),
  }),

  // ── The staff calendar ───────────────────────────────────────────────────
  calendar: router({
    month: read()
      .input(staffMonthInput)
      .output(staffCalendarSchema)
      .query(({ ctx, input }) => staffCalendarService.month(ctx.scope, input.month)),
    preview: manage()
      .input(staffCalendarPreviewInput)
      .output(staffCalendarPreviewSchema)
      .query(({ ctx, input }) => staffCalendarService.preview(ctx.scope, ctx.userId, input)),
    setDays: manage()
      .input(setStaffDaysInput)
      .output(changed)
      .mutation(({ ctx, input }) => staffCalendarService.setDays(ctx.scope, ctx.userId, input)),
    clearDays: manage()
      .input(clearStaffDaysInput)
      .output(changed)
      .mutation(({ ctx, input }) => staffCalendarService.clearDays(ctx.scope, input)),
  }),

  // ── Starting and settings ────────────────────────────────────────────────
  start: manage()
    .input(startStaffAttendanceInput)
    .output(ok)
    .mutation(({ ctx, input }) => staffCalendarService.start(ctx.scope, ctx.userId, input)),
  settings: router({
    page: read().output(staffAttendanceSettingsPageSchema).query(({ ctx }) => staffCalendarService.settings(ctx.scope, ctx.userId)),
    update: manage()
      .input(updateStaffAttendanceInput)
      .output(ok)
      .mutation(({ ctx, input: { startsOn, countDaysOffInLeave, dayOffChoice } }) =>
        staffCalendarService.updateSettings(ctx.scope, { startsOn, countDaysOffInLeave, dayOffChoice }),
      ),
    updateCheckIn: manage()
      .input(updateCheckInInput)
      .output(ok)
      .mutation(({ ctx, input: { way, place, radius, startsAt, dayStarts, teachersFromTimetable, spareMinutes } }) =>
        staffCheckInService.updateSettings(ctx.scope, { way, place, radius, startsAt, dayStarts, teachersFromTimetable, spareMinutes }),
      ),
    setGroupWeek: manage()
      .input(setGroupWeekInput)
      .output(ok)
      .mutation(({ ctx, input }) => staffCalendarService.setGroupWeek(ctx.scope, ctx.userId, input.group, input.weekdays)),
    setProfile: manage()
      .input(setStaffProfileInput)
      .output(ok)
      .mutation(({ ctx, input }) => staffCalendarService.setProfile(ctx.scope, ctx.userId, input)),
    setStarts: manage()
      .input(setStaffStartsInput)
      .output(changed)
      .mutation(({ ctx, input }) => staffCalendarService.setStarts(ctx.scope, ctx.userId, input)),
    saveType: manage()
      .input(saveLeaveTypeInput)
      .output(ok)
      .mutation(({ ctx, input }) => staffCalendarService.saveType(ctx.scope, input)),
    /** Leave types and attendance rules from another branch this person runs too (G12). */
    copySources: manage()
      .output(branchListSchema)
      .query(async ({ ctx, input }) => branchSettingsCopyService.sources(ctx.organizationId, await otherBranches(ctx, input.schoolId, "staff_attendance:manage"), "attendance")),
    copyFrom: manage()
      .input(fromBranchInput)
      .output(ok)
      .mutation(async ({ ctx, input }) => {
        await requireAt(ctx, input.fromSchoolId, ["staff_attendance:manage"]);
        return branchSettingsCopyService.attendance(ctx.scope, input.fromSchoolId);
      }),
    archiveType: manage()
      .input(archiveLeaveTypeInput)
      .output(ok)
      .mutation(({ ctx, input }) => staffCalendarService.archiveType(ctx.scope, input.id)),
  }),
});
