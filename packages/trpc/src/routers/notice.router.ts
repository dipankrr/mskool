import { getDataScopes, type DataScope, type UserAuthCache } from "@repo/authz";
import {
  answerNoticeInput,
  createNoticeInput,
  listNoticesInput,
  noticeAudienceSchema,
  noticeCountsSchema,
  noticeDetailSchema,
  noticeListSchema,
  noticeMessageSchema,
  noticeOptionsSchema,
  noticeReachSchema,
  noticeStateSchema,
  noticeThreadRowSchema,
  noticeUploadInput,
  portalNoticeListInput,
  portalNoticeListSchema,
  portalNoticeSchema,
  portalReplyNoticeInput,
  replyNoticeInput,
  returnNoticeInput,
  updateNoticeInput,
  uploadTicketSchema,
} from "@repo/contracts";
import { noticeService } from "@repo/services";
import { z } from "zod";

import { router, staffListProcedure, staffProcedure, studentProcedure } from "../trpc";

/**
 * NOTICES (ADR-119).
 *
 * WHY WRITES USE THE LIST BUILDER. A notice can go to several sections at
 * once, and a teacher covers her sections but never the branch the notice
 * belongs to, so "do you cover this one node" is the wrong question. The
 * builder proves the permission reaches into this branch; the service then
 * checks EVERY picked class and section against the clipped scopes, strictly,
 * and refuses the whole notice if one is not covered.
 *
 * `portalNotice.*` is the family door: ownership only, never can().
 */
type Ctx = { organizationId: string; schoolId: string; userId: string; authCache: UserAuthCache };

function actor(ctx: Ctx) {
  const branch: DataScope = { organizationId: ctx.organizationId, schoolId: ctx.schoolId, classId: null, sectionId: null };
  return {
    organizationId: ctx.organizationId,
    schoolId: ctx.schoolId,
    userId: ctx.userId,
    read: getDataScopes(ctx.authCache, "announcement:read", branch),
    create: getDataScopes(ctx.authCache, "announcement:create", branch),
    publish: getDataScopes(ctx.authCache, "announcement:publish", branch),
  };
}

const byId = z.object({ noticeId: z.uuid() });
const ok = z.object({ ok: z.literal(true) });
const saved = z.object({ id: z.uuid(), state: noticeStateSchema });
const approval = z.object({ approval: z.boolean() });
const read = () => staffListProcedure("announcement:read");
const write = () => staffListProcedure("announcement:create");
const publish = () => staffListProcedure("announcement:publish");

export const noticeRouter = router({
  list: read()
    .input(listNoticesInput)
    .output(noticeListSchema)
    .query(({ ctx, input }) => noticeService.list(actor(ctx), input)),

  counts: read()
    .output(noticeCountsSchema)
    .query(({ ctx }) => noticeService.counts(actor(ctx))),

  get: read()
    .input(byId)
    .output(noticeDetailSchema)
    .query(({ ctx, input }) => noticeService.get(actor(ctx), input.noticeId)),

  /** What the write screen may offer: classes, whole school, staff, approval. */
  options: write()
    .output(noticeOptionsSchema)
    .query(({ ctx }) => noticeService.options(actor(ctx))),

  reach: write()
    .input(z.object({ audience: noticeAudienceSchema }))
    .output(noticeReachSchema)
    .query(({ ctx, input }) => noticeService.reach(actor(ctx), input.audience)),

  /** Upload links for photos and PDFs (then PUT, `storage.complete`, and name them in create/update). */
  fileUpload: write()
    .input(noticeUploadInput)
    .output(z.array(uploadTicketSchema))
    .mutation(({ ctx, input }) => noticeService.uploadTickets(actor(ctx), input)),

  create: write()
    .input(createNoticeInput)
    .output(saved)
    .mutation(({ ctx, input }) => noticeService.create(actor(ctx), input)),

  update: write()
    .input(updateNoticeInput)
    .output(saved)
    .mutation(({ ctx, input }) => noticeService.update(actor(ctx), input)),

  takeBack: write()
    .input(byId)
    .output(ok)
    .mutation(async ({ ctx, input }) => {
      await noticeService.takeBack(actor(ctx), input.noticeId);
      return { ok: true as const };
    }),

  approve: publish()
    .input(byId)
    .output(saved)
    .mutation(({ ctx, input }) => noticeService.approve(actor(ctx), input.noticeId)),

  sendBack: publish()
    .input(returnNoticeInput)
    .output(ok)
    .mutation(async ({ ctx, input }) => {
      await noticeService.sendBack(actor(ctx), input.noticeId, input.note);
      return { ok: true as const };
    }),

  /** Everyone who wrote back, with their messages. Only the writer and approvers. */
  threads: read()
    .input(byId)
    .output(z.array(noticeThreadRowSchema))
    .query(({ ctx, input }) => noticeService.threads(actor(ctx), input.noticeId)),

  answer: read()
    .input(answerNoticeInput)
    .output(ok)
    .mutation(async ({ ctx, input }) => {
      await noticeService.answer(actor(ctx), input);
      return { ok: true as const };
    }),

  /** No answer needed. */
  markAnswered: read()
    .input(z.object({ threadId: z.uuid() }))
    .output(ok)
    .mutation(async ({ ctx, input }) => {
      await noticeService.markAnswered(actor(ctx), input.threadId);
      return { ok: true as const };
    }),

  /** A staff member who got the notice writes back. */
  reply: read()
    .input(replyNoticeInput)
    .output(z.array(noticeMessageSchema))
    .mutation(({ ctx, input }) => noticeService.reply(actor(ctx), input)),

  settings: staffProcedure("school_settings:read")
    .input(z.object({ schoolId: z.uuid() }))
    .output(approval)
    .query(({ ctx, input }) => noticeService.settings(ctx.organizationId, input.schoolId)),

  setApproval: staffProcedure("school_settings:update")
    .input(z.object({ schoolId: z.uuid(), on: z.boolean() }))
    .output(approval)
    .mutation(({ ctx, input }) => noticeService.setApproval(ctx.organizationId, input.schoolId, input.on)),
});

const portalById = z.object({ studentId: z.uuid(), noticeId: z.uuid() });

export const portalNoticeRouter = router({
  list: studentProcedure
    .meta({ openapi: { method: "GET", path: "/portal/notices", tags: ["portal"], summary: "Notices the school sent this child's family", protect: true } })
    .input(portalNoticeListInput)
    .output(portalNoticeListSchema)
    .query(({ ctx, input }) => noticeService.portalList(ctx.studentIds, input)),

  get: studentProcedure
    .meta({ openapi: { method: "GET", path: "/portal/notices/{noticeId}", tags: ["portal"], summary: "One notice, its files and this family's replies", protect: true } })
    .input(portalById)
    .output(portalNoticeSchema)
    .query(({ ctx, input }) => noticeService.portalGet(ctx.studentIds, ctx.userId, input.studentId, input.noticeId)),

  reply: studentProcedure
    .meta({ openapi: { method: "POST", path: "/portal/notices/{noticeId}/replies", tags: ["portal"], summary: "Write back to the school", protect: true } })
    .input(portalReplyNoticeInput)
    .output(z.array(noticeMessageSchema))
    .mutation(({ ctx, input }) => noticeService.portalReply(ctx.studentIds, ctx.userId, input)),
});
