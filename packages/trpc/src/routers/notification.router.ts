import {
  notificationTextSettingsSchema,
  resetNotificationTextInput,
  saveNotificationTextInput,
  setNotificationBanglaDatesInput,
  setNotificationNightInput,
  setNotificationOnInput,
} from "@repo/contracts";
import { deskRemindersService, notificationService, notificationTextService } from "@repo/services";
import { z } from "zod";

import { branchListSchema, fromBranchInput, otherBranches, requireAt } from "../other-branch";
import { protectedProcedure, router, staffProcedure, studentProcedure } from "../trpc";

/**
 * NOTIFICATIONS (plan: .kilo/plans/2026-11-09-notifications.md).
 *
 * `notifications.*` — the caller's OWN staff inbox and their own phones.
 * protectedProcedure is the right level: every query is filtered by the
 * session's user id and nothing else, so there is no input that reaches
 * someone else's rows (an id that is not yours matches nothing).
 *
 * `portalNotifications.*` — the family inbox, ownership only like every
 * portal door: rows for the children this login covers, and a "seen up to"
 * time for the login.
 */

const pageInput = z
  .object({
    before: z.object({ updatedAt: z.iso.datetime({ offset: true }), id: z.uuid() }).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .optional();

export const notificationRouter = router({
  list: protectedProcedure
    .input(pageInput)
    .query(({ ctx, input }) => notificationService.staffList(ctx.session.user.id, input ?? {})),

  unreadCount: protectedProcedure.query(({ ctx }) => notificationService.staffUnreadCount(ctx.session.user.id)),

  markRead: protectedProcedure
    .input(z.object({ ids: z.array(z.uuid()).min(1).max(100) }))
    .mutation(({ ctx, input }) => notificationService.staffMarkRead(ctx.session.user.id, input.ids)),

  markAllRead: protectedProcedure.mutation(({ ctx }) => notificationService.staffMarkAllRead(ctx.session.user.id)),

  /** The phone's Expo push token, saved for this login (any kind of user). */
  registerDevice: protectedProcedure
    .input(
      z.object({
        token: z.string().min(10).max(255),
        platform: z.enum(["android", "ios"]),
        appVersion: z.string().max(32).optional(),
      }),
    )
    .mutation(({ ctx, input }) => notificationService.registerDevice(ctx.session.user.id, input)),

  /** Sign-out: this phone stops getting this login's pushes. */
  unregisterDevice: protectedProcedure
    .input(z.object({ token: z.string().min(10).max(255) }))
    .mutation(({ ctx, input }) => notificationService.unregisterDevice(ctx.session.user.id, input.token)),
});

export const portalNotificationRouter = router({
  list: studentProcedure
    .input(pageInput)
    .query(({ ctx, input }) => notificationService.familyList(ctx.userId, ctx.studentIds, input ?? {})),

  unseenCount: studentProcedure.query(({ ctx }) => notificationService.familyUnseenCount(ctx.userId, ctx.studentIds)),

  markSeen: studentProcedure.mutation(({ ctx }) => notificationService.familyMarkSeen(ctx.userId)),
});

/**
 * SETTINGS → NOTIFICATIONS (ADR-094): a branch's own words for each
 * notification, Bangla dates for them, and which ones it sends at all.
 */
const settings = () => staffProcedure("school_settings:update").input(z.object({ schoolId: z.uuid() }));
const ok = z.object({ ok: z.literal(true) });

export const notificationTextRouter = router({
  get: settings()
    .output(notificationTextSettingsSchema)
    .query(({ ctx }) => notificationTextService.get(ctx.scope)),

  save: settings()
    .input(saveNotificationTextInput)
    .output(ok)
    .mutation(({ ctx, input }) => notificationTextService.save(ctx.scope, ctx.userId, input)),

  reset: settings()
    .input(resetNotificationTextInput)
    .output(ok)
    .mutation(({ ctx, input }) => notificationTextService.reset(ctx.scope, input)),

  setOn: settings()
    .input(setNotificationOnInput)
    .output(ok)
    .mutation(({ ctx, input }) => notificationTextService.setOn(ctx.scope, input)),

  setBanglaDates: settings()
    .input(setNotificationBanglaDatesInput)
    .output(ok)
    .mutation(({ ctx, input }) => notificationTextService.setBanglaDates(ctx.scope, input.on)),

  setNight: settings()
    .input(setNotificationNightInput)
    .output(ok)
    .mutation(({ ctx, input }) => notificationTextService.setNight(ctx.scope, { from: input.from, to: input.to })),

  /** Other branches this person may change settings in, to copy from. */
  copySources: settings()
    .output(branchListSchema)
    .query(async ({ ctx, input }) =>
      notificationTextService.branches(ctx.organizationId, await otherBranches(ctx, input.schoolId, "school_settings:update")),
    ),

  copyFrom: settings()
    .input(fromBranchInput)
    .output(ok)
    .mutation(async ({ ctx, input }) => {
      await requireAt(ctx, input.fromSchoolId, ["school_settings:update"]);
      return notificationTextService.copyFrom(ctx.scope, ctx.userId, input.fromSchoolId);
    }),
});

/**
 * REMINDERS SENT FROM THE DESK: the office presses Remind and the people
 * concerned get an app notification. Each answers with counts the button's
 * toast reads ("Sent to 3 teachers · 1 section has no teacher").
 */
const at = { schoolId: z.uuid() };
const counts = z.object({ sent: z.number().int(), recently: z.number().int() }).passthrough();

export const deskReminderRouter = router({
  attendance: staffProcedure("attendance:read")
    .input(z.object({ ...at, sectionIds: z.array(z.uuid()).min(1).max(300) }))
    .output(counts)
    .mutation(({ ctx, input }) => deskRemindersService.attendance(ctx.scope, input.sectionIds)),

  fees: staffProcedure("fee_report:read")
    .input(z.object({ ...at, studentIds: z.array(z.uuid()).min(1).max(2000) }))
    .output(counts)
    .mutation(({ ctx, input }) => deskRemindersService.fees(ctx.scope, input.studentIds)),

  marks: staffProcedure("exam:update")
    .input(z.object({ ...at, examId: z.uuid() }))
    .output(counts)
    .mutation(({ ctx, input }) => deskRemindersService.marks(ctx.scope, input.examId)),

  /** Whether each absent or late child's family was told in the app. */
  familyNotices: staffProcedure("attendance:read")
    .input(z.object({ ...at, date: z.iso.date(), studentIds: z.array(z.uuid()).max(2000) }))
    .output(
      z.array(
        z.object({ studentId: z.uuid(), state: z.enum(["told", "soon", "no_app", "not_sent"]), at: z.string().nullable() }),
      ),
    )
    .query(({ ctx, input }) => deskRemindersService.familyNotices(ctx.scope, input.date, input.studentIds)),
});
