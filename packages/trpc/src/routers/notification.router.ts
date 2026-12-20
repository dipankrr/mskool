import { notificationService } from "@repo/services";
import { z } from "zod";

import { protectedProcedure, router, studentProcedure } from "../trpc";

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
