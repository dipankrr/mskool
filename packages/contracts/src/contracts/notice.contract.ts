import { z } from "zod";

import { fileUploadRequestSchema } from "./storage.contract";

/**
 * NOTICES (ADR-119): what a school writes to families and staff in its own
 * words, and the private replies to it.
 */

/** What a notice is about. The writer picks one; readers filter by it. */
export const NOTICE_TAGS = [
  "general",
  "academics",
  "exams",
  "fees",
  "events",
  "holidays",
  "meetings",
  "sports",
  "transport",
] as const;
export const noticeTagSchema = z.enum(NOTICE_TAGS);
export type NoticeTag = z.infer<typeof noticeTagSchema>;

/** What a person sees: `scheduled` is a live notice whose time has not come. */
export const NOTICE_STATES = ["waiting", "returned", "scheduled", "sent", "taken_back"] as const;
export const noticeStateSchema = z.enum(NOTICE_STATES);
export type NoticeState = z.infer<typeof noticeStateSchema>;

export const NOTICE_TITLE_MAX = 120;
export const NOTICE_BODY_MAX = 4000;
export const NOTICE_REPLY_MAX = 1000;
export const NOTICE_FILES_MAX = 5;

const words = (max: number) => z.string().trim().min(1).max(max);
const time = z.iso.datetime({ offset: true });

/** Who gets it. Whole school, or any mix of classes and sections; staff on top. */
export const noticeAudienceSchema = z
  .object({
    toFamilies: z.boolean(),
    toStaff: z.boolean(),
    wholeSchool: z.boolean(),
    classIds: z.array(z.uuid()).max(60),
    sectionIds: z.array(z.uuid()).max(300),
  })
  .refine((a) => a.toFamilies || a.toStaff, "Choose who gets this notice.")
  .refine(
    (a) => !a.toFamilies || a.wholeSchool || a.classIds.length + a.sectionIds.length > 0,
    "Choose at least one class.",
  );
export type NoticeAudience = z.infer<typeof noticeAudienceSchema>;

const fileInput = z.object({ objectId: z.uuid(), name: words(160) });

const wordsAndFiles = {
  tag: noticeTagSchema,
  title: words(NOTICE_TITLE_MAX),
  body: words(NOTICE_BODY_MAX),
  repliesOn: z.boolean(),
  /** Every file it should have, in order. One left out is removed. */
  files: z.array(fileInput).max(NOTICE_FILES_MAX),
};

export const createNoticeInput = z.object({
  /** A new id per written notice, kept across retries. */
  clientKey: z.uuid(),
  ...wordsAndFiles,
  audience: noticeAudienceSchema,
  /** Null sends it now. */
  publishAt: time.nullable(),
});
export type CreateNoticeInput = z.infer<typeof createNoticeInput>;

/**
 * Before it goes out everything can change. After, only the words, tag, files
 * and replies: leave `audience` and `publishAt` out.
 */
export const updateNoticeInput = z.object({
  noticeId: z.uuid(),
  ...wordsAndFiles,
  audience: noticeAudienceSchema.optional(),
  publishAt: time.nullable().optional(),
});
export type UpdateNoticeInput = z.infer<typeof updateNoticeInput>;

export const noticeUploadInput = z.object({
  /** The notice being edited; left out for a new one. */
  noticeId: z.uuid().optional(),
  files: z.array(fileUploadRequestSchema).min(1).max(NOTICE_FILES_MAX),
});

/** What the write screen may offer this person. */
export const noticeOptionsSchema = z.object({
  mayWholeSchool: z.boolean(),
  mayStaff: z.boolean(),
  needsApproval: z.boolean(),
  /** False: no session is running, so only staff can be written to. */
  hasSession: z.boolean(),
  classes: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      /** May pick the class as a whole, not only some of its sections. */
      whole: z.boolean(),
      sections: z.array(z.object({ id: z.uuid(), name: z.string() })),
    }),
  ),
});
export type NoticeOptions = z.infer<typeof noticeOptionsSchema>;

export const noticeReachSchema = z.object({
  students: z.number().int(),
  /** Students whose family has the app: only they get it. */
  studentsWithApp: z.number().int(),
  staff: z.number().int(),
});
export type NoticeReach = z.infer<typeof noticeReachSchema>;

const audienceViewSchema = z.object({
  toFamilies: z.boolean(),
  toStaff: z.boolean(),
  wholeSchool: z.boolean(),
  /** "Class 7", "8 A"; empty for the whole school. In class order. */
  labels: z.array(z.string()),
});

export const noticeRowSchema = z.object({
  id: z.uuid(),
  tag: noticeTagSchema,
  title: z.string(),
  excerpt: z.string(),
  state: noticeStateSchema,
  /** When it went out or will; null while it waits with no chosen time. */
  publishAt: z.string().nullable(),
  createdAt: z.string(),
  authorName: z.string(),
  mine: z.boolean(),
  audience: audienceViewSchema,
  fileCount: z.number().int(),
  repliesOn: z.boolean(),
  /** Conversations, and how many wait for an answer. Null when not theirs to read. */
  replies: z.object({ total: z.number().int(), needAnswer: z.number().int() }).nullable(),
});
export type NoticeRow = z.infer<typeof noticeRowSchema>;

export const NOTICE_VIEWS = ["all", "mine", "to_approve", "scheduled", "need_answer"] as const;
export const listNoticesInput = z.object({
  view: z.enum(NOTICE_VIEWS).default("all"),
  tag: noticeTagSchema.optional(),
  q: z.string().trim().max(80).optional(),
  page: z.number().int().min(1).max(1000).default(1),
});
export const noticeListSchema = z.object({ rows: z.array(noticeRowSchema), hasMore: z.boolean() });

export const noticeCountsSchema = z.object({
  /** 0 for someone who can't approve. */
  toApprove: z.number().int(),
  needAnswer: z.number().int(),
});

export const noticeFileSchema = z.object({
  objectId: z.uuid(),
  name: z.string(),
  kind: z.enum(["photo", "pdf"]),
  /** Works as it is for at least six hours. Cache by `objectId`. */
  url: z.string(),
  thumbUrl: z.string().nullable(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
});
export type NoticeFile = z.infer<typeof noticeFileSchema>;

export const noticeMessageSchema = z.object({
  id: z.uuid(),
  body: z.string(),
  /** From the school's side; false is the family or staff member who got it. */
  fromSchool: z.boolean(),
  /** Written by the person reading. */
  mine: z.boolean(),
  authorName: z.string(),
  at: z.string(),
});
export type NoticeMessage = z.infer<typeof noticeMessageSchema>;

export const noticeDetailSchema = noticeRowSchema.extend({
  body: z.string(),
  files: z.array(noticeFileSchema),
  edited: z.boolean(),
  /** Why it was sent back, for a returned one. */
  returnNote: z.string().nullable(),
  decidedByName: z.string().nullable(),
  /** The picked ids, to fill the edit screen. */
  picked: z.object({ classIds: z.array(z.uuid()), sectionIds: z.array(z.uuid()) }),
  reach: noticeReachSchema,
  may: z.object({
    edit: z.boolean(),
    /** Who gets it and when can still change. */
    editAudience: z.boolean(),
    takeBack: z.boolean(),
    approve: z.boolean(),
    /** Read and answer what people wrote back. */
    answer: z.boolean(),
    /** Got this notice themselves and may write back. */
    reply: z.boolean(),
  }),
  /** The reader's own conversation, when they got the notice as staff. */
  myMessages: z.array(noticeMessageSchema),
});
export type NoticeDetail = z.infer<typeof noticeDetailSchema>;

export const noticeThreadRowSchema = z.object({
  id: z.uuid(),
  from: z.enum(["family", "staff"]),
  /** The child, or the staff member. */
  name: z.string(),
  /** "7 A · Roll 12" for a child; null for staff. */
  detail: z.string().nullable(),
  lastBody: z.string(),
  lastFromSchool: z.boolean(),
  lastAt: z.string(),
  needsAnswer: z.boolean(),
  messages: z.array(noticeMessageSchema),
});
export type NoticeThreadRow = z.infer<typeof noticeThreadRowSchema>;

export const answerNoticeInput = z.object({
  threadId: z.uuid(),
  clientKey: z.uuid(),
  body: words(NOTICE_REPLY_MAX),
});
export const replyNoticeInput = z.object({
  noticeId: z.uuid(),
  clientKey: z.uuid(),
  body: words(NOTICE_REPLY_MAX),
});
export const returnNoticeInput = z.object({ noticeId: z.uuid(), note: words(500) });

// ── The family door ─────────────────────────────────────────────────────────

export const portalNoticeListInput = z.object({
  studentId: z.uuid(),
  tag: noticeTagSchema.optional(),
  page: z.number().int().min(1).max(1000).default(1),
});

export const portalNoticeRowSchema = z.object({
  id: z.uuid(),
  tag: noticeTagSchema,
  title: z.string(),
  excerpt: z.string(),
  at: z.string(),
  authorName: z.string(),
  fileCount: z.number().int(),
  /** The school wrote back and has the last word. */
  answered: z.boolean(),
});
export type PortalNoticeRow = z.infer<typeof portalNoticeRowSchema>;

export const portalNoticeListSchema = z.object({
  rows: z.array(portalNoticeRowSchema),
  hasMore: z.boolean(),
  /** The tags this child's notices use, so the filter offers nothing empty. */
  tags: z.array(noticeTagSchema),
});

export const portalNoticeSchema = portalNoticeRowSchema.extend({
  body: z.string(),
  edited: z.boolean(),
  /** "Whole school", or the classes it went to. */
  audience: audienceViewSchema,
  files: z.array(noticeFileSchema),
  mayReply: z.boolean(),
  messages: z.array(noticeMessageSchema),
});
export type PortalNotice = z.infer<typeof portalNoticeSchema>;

export const portalReplyNoticeInput = replyNoticeInput.extend({ studentId: z.uuid() });
