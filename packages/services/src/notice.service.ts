import type { DataScope } from "@repo/authz";
import type {
  CreateNoticeInput,
  FileUploadRequest,
  NoticeAudience,
  NoticeDetail,
  NoticeFile,
  NoticeMessage,
  NoticeOptions,
  NoticeReach,
  NoticeRow,
  NoticeState,
  NoticeTag,
  NoticeThreadRow,
  PortalNotice,
  PortalNoticeRow,
  UpdateNoticeInput,
  UploadTicket,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  noticeFiles,
  noticeMessages,
  notices,
  noticeTargets,
  noticeThreads,
  schools,
  sections,
  storageObjects,
  studentPortalAccess,
  students,
  user,
} from "@repo/db/schema";
import { and, asc, count, desc, eq, gt, ilike, inArray, lte, ne, or, sql, type SQL } from "drizzle-orm";

import { notificationService } from "./notify";
import { noticeStaff, noticeStudents, staffNameOf } from "./notify/kinds-notice";
import { fullName } from "./portal-child";
import { refuse } from "./service-error";
import { storageService } from "./storage.service";

/**
 * NOTICES (ADR-119).
 *
 * WHO MAY DO WHAT comes in as scopes, already clipped to one branch:
 *   create   may write to exactly the classes and sections these cover
 *   publish  over the whole branch: sends without approval, approves, and
 *            may change, take back and answer anyone's notice there
 *   read     sees sent notices for these classes, the whole school or staff
 * The writer always sees and manages their own.
 *
 * A notice whose time has not come is `live` with a future `publishAt`; no
 * job has to flip it. Every read compares the time, and the notification
 * event carries the same time.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;
type Notice = typeof notices.$inferSelect;

/** The caller, as the router resolved them for one branch. */
export type NoticeActor = {
  organizationId: string;
  schoolId: string;
  userId: string;
  read: DataScope[];
  create: DataScope[];
  publish: DataScope[];
};

const PAGE = 25;
const NOT_FOUND = "This notice is not here any more.";
// A notice set for less than this ahead just goes now.
const SOON_MS = 60_000;
const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;

const TAG_WORDS: Record<NoticeTag, string> = {
  general: "Notice",
  academics: "Academics",
  exams: "Exams",
  fees: "Fees",
  events: "Events",
  holidays: "Holidays",
  meetings: "Meetings",
  sports: "Sports",
  transport: "Transport",
};

const wholeBranch = (scopes: DataScope[]) => scopes.some((s) => !s.classId && !s.sectionId);
const coversClass = (scopes: DataScope[], classId: string) =>
  scopes.some((s) => !s.sectionId && (!s.classId || s.classId === classId));
const coversSection = (scopes: DataScope[], classId: string, sectionId: string) =>
  coversClass(scopes, classId) || scopes.some((s) => s.sectionId === sectionId);

const isApprover = (a: NoticeActor) => wholeBranch(a.publish);
const managesAny = (a: NoticeActor, n: Pick<Notice, "createdBy">) => n.createdBy === a.userId || isApprover(a);

const oneLine = (s: string, max: number) => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
};

function stateOf(n: Pick<Notice, "status" | "publishAt">, now = new Date()): NoticeState {
  if (n.status !== "live") return n.status;
  return n.publishAt! > now ? "scheduled" : "sent";
}

const isOut = () => and(eq(notices.status, "live"), lte(notices.publishAt, new Date()))!;

/** "Class 7" stands for the class; a section reads "7 A" the way the rest of the app writes it. */
const sectionLabel = (className: string, sectionName: string) => `${className} ${sectionName}`;

const eventParams = (n: Pick<Notice, "title" | "body" | "tag">) => ({
  title: n.title,
  text: oneLine(n.body, 180),
  tag: TAG_WORDS[n.tag as NoticeTag] ?? TAG_WORDS.general,
});

class NoticeService {
  // ── Writing ───────────────────────────────────────────────────────────────

  async options(a: NoticeActor): Promise<NoticeOptions> {
    const [year, approval, rows] = await Promise.all([
      this.currentYear(a),
      this.approvalOn(a),
      db
        .select({ classId: classes.id, className: classes.name, sectionId: sections.id, sectionName: sections.name })
        .from(classes)
        .leftJoin(
          sections,
          and(
            eq(sections.classId, classes.id),
            eq(sections.status, "active"),
            sql`${sections.academicYearId} IN (SELECT id FROM academic_years WHERE school_id = ${a.schoolId} AND is_current)`,
          ),
        )
        .where(and(eq(classes.organizationId, a.organizationId), eq(classes.schoolId, a.schoolId), eq(classes.isActive, true)))
        .orderBy(asc(classes.numericOrder), asc(sections.name)),
    ]);
    const byClass = new Map<string, NoticeOptions["classes"][number]>();
    for (const r of rows) {
      const whole = coversClass(a.create, r.classId);
      const mine = r.sectionId ? coversSection(a.create, r.classId, r.sectionId) : false;
      if (!whole && !mine) continue;
      const entry = byClass.get(r.classId) ?? { id: r.classId, name: r.className, whole, sections: [] };
      if (r.sectionId && mine) entry.sections.push({ id: r.sectionId, name: r.sectionName! });
      byClass.set(r.classId, entry);
    }
    const all = wholeBranch(a.create);
    return {
      mayWholeSchool: all && Boolean(year),
      mayStaff: all,
      needsApproval: approval && !isApprover(a),
      hasSession: Boolean(year),
      classes: year ? [...byClass.values()] : [],
    };
  }

  /** How many it would reach, for the write screen. */
  async reach(a: NoticeActor, audience: NoticeAudience): Promise<NoticeReach> {
    const year = await this.currentYear(a);
    const picked = await this.checkAudience(a, audience, year?.id ?? null);
    return this.countReach(a, { ...audience, ...picked, academicYearId: year?.id ?? null, authorId: a.userId });
  }

  async uploadTickets(a: NoticeActor, input: { noticeId?: string; files: FileUploadRequest[] }): Promise<UploadTicket[]> {
    if (input.noticeId) {
      const n = await this.load(db, a, input.noticeId);
      if (!managesAny(a, n)) throw refuse("NOT_FOUND", NOT_FOUND);
    }
    return storageService.createUploads({
      organizationId: a.organizationId,
      schoolId: a.schoolId,
      purpose: "notice_file",
      parentId: input.noticeId ?? null,
      uploadedBy: a.userId,
      files: input.files,
    });
  }

  async create(a: NoticeActor, input: CreateNoticeInput): Promise<{ id: string; state: NoticeState }> {
    const year = await this.currentYear(a);
    const picked = await this.checkAudience(a, input.audience, year?.id ?? null);
    const publishAt = this.checkTime(input.publishAt);
    const waits = !isApprover(a) && (await this.approvalOn(a));

    return db.transaction(async (tx) => {
      const [made] = await tx
        .insert(notices)
        .values({
          organizationId: a.organizationId,
          schoolId: a.schoolId,
          academicYearId: input.audience.toFamilies ? year!.id : null,
          clientKey: input.clientKey,
          tag: input.tag,
          title: input.title,
          body: input.body,
          toFamilies: input.audience.toFamilies,
          toStaff: input.audience.toStaff,
          wholeSchool: input.audience.toFamilies && input.audience.wholeSchool,
          repliesOn: input.repliesOn,
          status: waits ? "waiting" : "live",
          publishAt: waits ? publishAt : (publishAt ?? new Date()),
          createdBy: a.userId,
        })
        .onConflictDoNothing({ target: [notices.organizationId, notices.clientKey] })
        .returning();
      if (!made) {
        // The same Send, arriving again: answer with what the first one did.
        const [before] = await tx
          .select()
          .from(notices)
          .where(and(eq(notices.organizationId, a.organizationId), eq(notices.clientKey, input.clientKey), eq(notices.createdBy, a.userId)));
        if (!before) throw refuse("CONFLICT", "This notice was already sent.");
        return { id: before.id, state: stateOf(before) };
      }
      await this.saveTargets(tx, made.id, picked);
      await this.saveFiles(tx, a, made.id, input.files);
      await this.announce(tx, a, made);
      return { id: made.id, state: stateOf(made) };
    });
  }

  async update(a: NoticeActor, input: UpdateNoticeInput): Promise<{ id: string; state: NoticeState }> {
    const [year, approval] = await Promise.all([this.currentYear(a), this.approvalOn(a)]);
    const picked = input.audience ? await this.checkAudience(a, input.audience, year?.id ?? null) : null;

    return db.transaction(async (tx) => {
      const before = await this.load(tx, a, input.noticeId, true);
      if (!managesAny(a, before)) throw refuse("NOT_FOUND", NOT_FOUND);
      const state = stateOf(before);
      if (state === "taken_back") throw refuse("CONFLICT", "This notice was taken back. Write a new one.");
      const waits = approval && !isApprover(a);
      const words = { tag: input.tag, title: input.title, body: input.body, repliesOn: input.repliesOn };

      if (state === "sent") {
        if (input.audience || input.publishAt !== undefined) {
          throw refuse("CONFLICT", "This notice has already gone out, so who gets it can't change. Take it back and send a new one.");
        }
        if (waits) throw refuse("CONFLICT", "This notice was approved and sent, so it can't change. You can take it back and write a new one.");
        const filesChanged = await this.saveFiles(tx, a, before.id, input.files);
        const changed = filesChanged || before.title !== words.title || before.body !== words.body || before.tag !== words.tag;
        const [after] = await tx
          .update(notices)
          .set({ ...words, ...(changed ? { editedAt: new Date() } : {}) })
          .where(eq(notices.id, before.id))
          .returning();
        if (changed) {
          if (before.toFamilies) await notificationService.reword(tx, "school.notice", before.id, eventParams(after!));
          if (before.toStaff) await notificationService.reword(tx, "staff.notice", before.id, eventParams(after!));
        }
        return { id: before.id, state: stateOf(after!) };
      }

      // Not out yet: anything may change, and its announcement is written afresh.
      const publishAt = input.publishAt === undefined ? this.stillAhead(before.publishAt) : this.checkTime(input.publishAt);
      const audience = input.audience;
      // An approver tidying up a teacher's waiting notice leaves it waiting:
      // saving is not approving.
      const status = waits || (before.status === "waiting" && before.createdBy !== a.userId) ? "waiting" : "live";
      if (before.toFamilies) await notificationService.retract(tx, "school.notice", before.id);
      if (before.toStaff) await notificationService.retract(tx, "staff.notice", before.id);
      await notificationService.retract(tx, "staff.notice_waiting", before.id);
      const [after] = await tx
        .update(notices)
        .set({
          ...words,
          ...(audience
            ? {
                toFamilies: audience.toFamilies,
                toStaff: audience.toStaff,
                wholeSchool: audience.toFamilies && audience.wholeSchool,
                academicYearId: audience.toFamilies ? year!.id : null,
              }
            : {}),
          status,
          publishAt: status === "waiting" ? publishAt : (publishAt ?? new Date()),
          returnNote: null,
        })
        .where(eq(notices.id, before.id))
        .returning();
      if (picked) {
        await tx.delete(noticeTargets).where(eq(noticeTargets.noticeId, before.id));
        await this.saveTargets(tx, before.id, picked);
      }
      await this.saveFiles(tx, a, before.id, input.files);
      await this.announce(tx, a, after!);
      return { id: before.id, state: stateOf(after!) };
    });
  }

  async approve(a: NoticeActor, noticeId: string): Promise<{ id: string; state: NoticeState }> {
    if (!isApprover(a)) throw refuse("NOT_FOUND", NOT_FOUND);
    return db.transaction(async (tx) => {
      const before = await this.load(tx, a, noticeId, true);
      if (before.status !== "waiting") throw refuse("CONFLICT", "Someone has already decided on this notice.");
      const [after] = await tx
        .update(notices)
        .set({ status: "live", publishAt: this.stillAhead(before.publishAt) ?? new Date(), decidedBy: a.userId, decidedAt: new Date() })
        .where(eq(notices.id, noticeId))
        .returning();
      await notificationService.retract(tx, "staff.notice_waiting", noticeId);
      await this.announce(tx, a, after!);
      await this.tellWriter(tx, a, after!, null);
      return { id: noticeId, state: stateOf(after!) };
    });
  }

  async sendBack(a: NoticeActor, noticeId: string, note: string): Promise<void> {
    if (!isApprover(a)) throw refuse("NOT_FOUND", NOT_FOUND);
    await db.transaction(async (tx) => {
      const before = await this.load(tx, a, noticeId, true);
      if (before.status !== "waiting") throw refuse("CONFLICT", "Someone has already decided on this notice.");
      await tx
        .update(notices)
        .set({ status: "returned", returnNote: note, decidedBy: a.userId, decidedAt: new Date() })
        .where(eq(notices.id, noticeId));
      await notificationService.retract(tx, "staff.notice_waiting", noticeId);
      await this.tellWriter(tx, a, before, note);
    });
  }

  async takeBack(a: NoticeActor, noticeId: string): Promise<void> {
    await db.transaction(async (tx) => {
      const before = await this.load(tx, a, noticeId, true);
      if (!managesAny(a, before)) throw refuse("NOT_FOUND", NOT_FOUND);
      if (before.status === "taken_back") return;
      await tx
        .update(notices)
        .set({ status: "taken_back", takenBackBy: a.userId, takenBackAt: new Date() })
        .where(eq(notices.id, noticeId));
      for (const kind of ["school.notice", "staff.notice", "staff.notice_waiting"] as const) {
        await notificationService.retract(tx, kind, noticeId);
      }
    });
  }

  // ── Reading, staff ────────────────────────────────────────────────────────

  async list(
    a: NoticeActor,
    input: { view: "all" | "mine" | "to_approve" | "scheduled" | "need_answer"; tag?: NoticeTag; q?: string; page: number },
  ): Promise<{ rows: NoticeRow[]; hasMore: boolean }> {
    const q = input.q ? `%${input.q.replace(/[\\%_]/g, "\\$&")}%` : null;
    const view: Record<typeof input.view, SQL | undefined> = {
      all: undefined,
      mine: eq(notices.createdBy, a.userId),
      to_approve: isApprover(a) ? eq(notices.status, "waiting") : sql`false`,
      scheduled: and(eq(notices.status, "live"), gt(notices.publishAt, new Date())),
      need_answer: and(eq(notices.status, "live"), this.managed(a), this.hasUnanswered()),
    };
    const found = await db
      .select()
      .from(notices)
      .where(
        and(
          this.visible(a),
          view[input.view],
          input.tag ? eq(notices.tag, input.tag) : undefined,
          q ? or(ilike(notices.title, q), ilike(notices.body, q)) : undefined,
        ),
      )
      // Waiting ones have no time yet: their written time stands in.
      .orderBy(desc(sql`coalesce(${notices.publishAt}, ${notices.createdAt})`), desc(notices.id))
      .limit(PAGE + 1)
      .offset((input.page - 1) * PAGE);
    const page = found.slice(0, PAGE);
    return { rows: await this.toRows(a, page), hasMore: found.length > PAGE };
  }

  async counts(a: NoticeActor): Promise<{ toApprove: number; needAnswer: number }> {
    const branch = and(eq(notices.organizationId, a.organizationId), eq(notices.schoolId, a.schoolId));
    const [[wait], [answer]] = await Promise.all([
      isApprover(a) ? db.select({ n: count() }).from(notices).where(and(branch, eq(notices.status, "waiting"))) : [{ n: 0 }],
      db
        .select({ n: count() })
        .from(noticeThreads)
        .innerJoin(notices, eq(notices.id, noticeThreads.noticeId))
        .where(and(branch, eq(notices.status, "live"), this.managed(a), eq(noticeThreads.needsAnswer, true))),
    ]);
    return { toApprove: wait?.n ?? 0, needAnswer: answer?.n ?? 0 };
  }

  async get(a: NoticeActor, noticeId: string): Promise<NoticeDetail> {
    const [n] = await db.select().from(notices).where(and(eq(notices.id, noticeId), this.visible(a)));
    if (!n) throw refuse("NOT_FOUND", NOT_FOUND);
    const mine = managesAny(a, n);
    const [[row], files, targets, approval, decidedByName, myMessages] = await Promise.all([
      this.toRows(a, [n]),
      this.files(a.organizationId, n.id),
      db.select().from(noticeTargets).where(eq(noticeTargets.noticeId, n.id)),
      this.approvalOn(a),
      n.decidedBy ? this.nameOf(a.organizationId, n.decidedBy) : null,
      this.messagesOf({ noticeId: n.id, userId: a.userId }, a),
    ]);
    const picked = {
      classIds: targets.filter((t) => !t.sectionId).map((t) => t.classId),
      sectionIds: targets.flatMap((t) => (t.sectionId ? [t.sectionId] : [])),
    };
    const reach = await this.countReach(a, {
      toFamilies: n.toFamilies,
      toStaff: n.toStaff,
      wholeSchool: n.wholeSchool,
      ...picked,
      academicYearId: n.academicYearId,
      authorId: n.createdBy,
    });
    const state = row!.state;
    const before = state === "waiting" || state === "returned" || state === "scheduled";
    return {
      ...row!,
      body: n.body,
      files,
      edited: Boolean(n.editedAt),
      returnNote: n.status === "returned" ? n.returnNote : null,
      decidedByName,
      picked,
      reach,
      may: {
        edit: mine && (before || (state === "sent" && (!approval || isApprover(a)))),
        editAudience: mine && before,
        takeBack: mine && state !== "taken_back",
        approve: isApprover(a) && state === "waiting",
        answer: mine && state !== "waiting" && state !== "returned",
        reply: state === "sent" && n.toStaff && n.repliesOn && n.createdBy !== a.userId,
      },
      myMessages,
    };
  }

  /** Everyone who wrote back, those waiting for an answer first. */
  async threads(a: NoticeActor, noticeId: string): Promise<NoticeThreadRow[]> {
    const n = await this.load(db, a, noticeId);
    if (!managesAny(a, n)) throw refuse("NOT_FOUND", NOT_FOUND);
    const rows = await db
      .select({ t: noticeThreads, firstName: students.firstName, middleName: students.middleName, lastName: students.lastName })
      .from(noticeThreads)
      .leftJoin(students, eq(students.id, noticeThreads.studentId))
      .where(eq(noticeThreads.noticeId, noticeId))
      .orderBy(desc(noticeThreads.needsAnswer), desc(noticeThreads.lastMessageAt))
      .limit(500);
    if (rows.length === 0) return [];
    const childIds = rows.flatMap((r) => (r.t.studentId ? [r.t.studentId] : []));
    const [messages, places] = await Promise.all([
      db
        .select({ m: noticeMessages, name: user.name })
        .from(noticeMessages)
        .innerJoin(user, eq(user.id, noticeMessages.authorUserId))
        .where(inArray(noticeMessages.threadId, rows.map((r) => r.t.id)))
        .orderBy(asc(noticeMessages.createdAt), asc(noticeMessages.id)),
      childIds.length && n.academicYearId ? this.placesOf(childIds, n.academicYearId) : new Map<string, string>(),
    ]);
    const staffNames = new Map(
      await Promise.all(
        rows.flatMap((r) => (r.t.userId ? [this.nameOf(a.organizationId, r.t.userId).then((name) => [r.t.userId!, name] as const)] : [])),
      ),
    );
    return rows.map(({ t, firstName, middleName, lastName }) => {
      const own = messages.filter((x) => x.m.threadId === t.id).map((x) => this.toMessage(x.m, x.name, a.userId));
      const last = own.at(-1);
      return {
        id: t.id,
        from: t.studentId ? "family" : "staff",
        name: t.studentId ? fullName({ firstName: firstName ?? "", middleName, lastName: lastName ?? "" }) : (staffNames.get(t.userId!) ?? "Staff"),
        detail: t.studentId ? (places.get(t.studentId) ?? null) : null,
        lastBody: last?.body ?? "",
        lastFromSchool: last?.fromSchool ?? false,
        lastAt: t.lastMessageAt.toISOString(),
        needsAnswer: t.needsAnswer,
        messages: own,
      };
    });
  }

  async answer(a: NoticeActor, input: { threadId: string; clientKey: string; body: string }): Promise<void> {
    await db.transaction(async (tx) => {
      const [t] = await tx.select().from(noticeThreads).where(eq(noticeThreads.id, input.threadId)).for("update");
      if (!t) throw refuse("NOT_FOUND", NOT_FOUND);
      const n = await this.load(tx, a, t.noticeId);
      if (!managesAny(a, n)) throw refuse("NOT_FOUND", NOT_FOUND);
      if (n.status !== "live") throw refuse("CONFLICT", "This notice was taken back, so nobody would see your answer.");
      // The writer of a reply can't answer it as the school too.
      if (t.userId === a.userId) throw refuse("CONFLICT", "This is your own reply. Someone else has to answer it.");
      if (!(await this.addMessage(tx, t.id, { ...input, fromSchool: true, userId: a.userId }))) return;
      await notificationService.emit(tx, {
        kind: t.studentId ? "school.notice_answer" : "staff.notice_answer",
        organizationId: n.organizationId,
        schoolId: n.schoolId,
        studentId: t.studentId,
        recipientUserId: t.userId,
        sourceId: n.id,
        params: eventParams(n),
      });
    });
  }

  /** Nothing to say back ("Thank you"): takes it off the waiting list. */
  async markAnswered(a: NoticeActor, threadId: string): Promise<void> {
    const [t] = await db.select().from(noticeThreads).where(eq(noticeThreads.id, threadId));
    if (!t) throw refuse("NOT_FOUND", NOT_FOUND);
    const n = await this.load(db, a, t.noticeId);
    if (!managesAny(a, n)) throw refuse("NOT_FOUND", NOT_FOUND);
    await db.update(noticeThreads).set({ needsAnswer: false }).where(eq(noticeThreads.id, threadId));
  }

  /** A staff member who got the notice writes back. */
  async reply(a: NoticeActor, input: { noticeId: string; clientKey: string; body: string }): Promise<NoticeMessage[]> {
    const [n] = await db.select().from(notices).where(and(eq(notices.id, input.noticeId), this.visible(a), isOut()));
    if (!n || !n.toStaff) throw refuse("NOT_FOUND", NOT_FOUND);
    if (n.createdBy === a.userId) throw refuse("CONFLICT", "This is your own notice.");
    await this.writeBack(n, { userId: a.userId }, input, a.userId, (await this.nameOf(a.organizationId, a.userId)) || "A staff member");
    return this.messagesOf({ noticeId: n.id, userId: a.userId }, a);
  }

  // ── The branch's choice ───────────────────────────────────────────────────

  async settings(organizationId: string, schoolId: string): Promise<{ approval: boolean }> {
    return { approval: await this.approvalOn({ organizationId, schoolId }) };
  }

  async setApproval(organizationId: string, schoolId: string, on: boolean): Promise<{ approval: boolean }> {
    await db
      .update(schools)
      .set({ noticeApproval: on })
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, organizationId)));
    return { approval: on };
  }

  // ── Families ──────────────────────────────────────────────────────────────

  async portalList(ownedStudentIds: readonly string[], input: { studentId: string; tag?: NoticeTag; page: number }) {
    if (!ownedStudentIds.includes(input.studentId)) throw refuse("NOT_FOUND", "Student not found.");
    const where = this.forChild(input.studentId);
    const [found, tags] = await Promise.all([
      db
        .select()
        .from(notices)
        .where(and(where, input.tag ? eq(notices.tag, input.tag) : undefined))
        .orderBy(desc(notices.publishAt), desc(notices.id))
        .limit(PAGE + 1)
        .offset((input.page - 1) * PAGE),
      db.selectDistinct({ tag: notices.tag }).from(notices).where(where),
    ]);
    const page = found.slice(0, PAGE);
    return {
      rows: await this.portalRows(page, input.studentId),
      hasMore: found.length > PAGE,
      tags: tags.map((t) => t.tag as NoticeTag),
    };
  }

  async portalGet(ownedStudentIds: readonly string[], userId: string, studentId: string, noticeId: string): Promise<PortalNotice> {
    const n = await this.portalLoad(ownedStudentIds, studentId, noticeId);
    const [[row], files, labels, messages] = await Promise.all([
      this.portalRows([n], studentId),
      this.files(n.organizationId, n.id),
      this.labels([n.id]),
      this.messagesOf({ noticeId: n.id, studentId }, { userId, organizationId: n.organizationId }),
    ]);
    return {
      ...row!,
      body: n.body,
      edited: Boolean(n.editedAt),
      audience: { toFamilies: true, toStaff: n.toStaff, wholeSchool: n.wholeSchool, labels: labels.get(n.id) ?? [] },
      files,
      mayReply: n.repliesOn,
      messages,
    };
  }

  async portalReply(
    ownedStudentIds: readonly string[],
    userId: string,
    input: { studentId: string; noticeId: string; clientKey: string; body: string },
  ): Promise<NoticeMessage[]> {
    const n = await this.portalLoad(ownedStudentIds, input.studentId, input.noticeId);
    const [child] = await db.select({ firstName: students.firstName }).from(students).where(eq(students.id, input.studentId));
    await this.writeBack(n, { studentId: input.studentId }, input, userId, `${child?.firstName ?? "A student"}'s family`);
    return this.messagesOf({ noticeId: n.id, studentId: input.studentId }, { userId, organizationId: n.organizationId });
  }

  // ── Inside ────────────────────────────────────────────────────────────────

  private async currentYear(a: Pick<NoticeActor, "organizationId" | "schoolId">) {
    const [year] = await db
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(and(eq(academicYears.organizationId, a.organizationId), eq(academicYears.schoolId, a.schoolId), eq(academicYears.isCurrent, true)));
    return year ?? null;
  }

  private async approvalOn(a: Pick<NoticeActor, "organizationId" | "schoolId">): Promise<boolean> {
    const [s] = await db
      .select({ on: schools.noticeApproval })
      .from(schools)
      .where(and(eq(schools.id, a.schoolId), eq(schools.organizationId, a.organizationId)));
    return s?.on ?? false;
  }

  private checkTime(iso: string | null): Date | null {
    if (!iso) return null;
    const at = new Date(iso);
    if (at.getTime() - Date.now() > MAX_AHEAD_MS) throw refuse("BAD_REQUEST", "Choose a time within the next year.");
    if (at.getTime() < Date.now() - 15 * SOON_MS) throw refuse("BAD_REQUEST", "That time has passed. Choose a later one.");
    return this.stillAhead(at);
  }

  private stillAhead(at: Date | null): Date | null {
    return at && at.getTime() - Date.now() > SOON_MS ? at : null;
  }

  /**
   * Every picked class and section must be this branch's, running, and one the
   * writer covers. A section whose whole class is picked too is dropped.
   */
  private async checkAudience(a: NoticeActor, audience: NoticeAudience, yearId: string | null) {
    const none = { classIds: [] as string[], sectionIds: [] as string[], sectionClass: new Map<string, string>() };
    if ((audience.toStaff || (audience.toFamilies && audience.wholeSchool)) && !wholeBranch(a.create)) {
      throw refuse("BAD_REQUEST", audience.toStaff ? "You can't write to all staff. Choose your classes." : "You can't write to the whole school. Choose your classes.");
    }
    if (!audience.toFamilies) return none;
    if (!yearId) throw refuse("CONFLICT", "No session is running, so there are no classes to write to.");
    if (audience.wholeSchool) return none;

    const classIds = [...new Set(audience.classIds)];
    const sectionIds = [...new Set(audience.sectionIds)];
    const [classRows, sectionRows] = await Promise.all([
      classIds.length
        ? db
            .select({ id: classes.id })
            .from(classes)
            .where(and(inArray(classes.id, classIds), eq(classes.organizationId, a.organizationId), eq(classes.schoolId, a.schoolId), eq(classes.isActive, true)))
        : [],
      sectionIds.length
        ? db
            .select({ id: sections.id, classId: sections.classId })
            .from(sections)
            .where(
              and(
                inArray(sections.id, sectionIds),
                eq(sections.organizationId, a.organizationId),
                eq(sections.schoolId, a.schoolId),
                eq(sections.academicYearId, yearId),
                eq(sections.status, "active"),
              ),
            )
        : [],
    ]);
    const allowed =
      classRows.length === classIds.length &&
      sectionRows.length === sectionIds.length &&
      classRows.every((c) => coversClass(a.create, c.id)) &&
      sectionRows.every((s) => coversSection(a.create, s.classId, s.id));
    if (!allowed) throw refuse("BAD_REQUEST", "One of these classes isn't yours to write to. Choose the classes again.");
    const kept = sectionRows.filter((s) => !classIds.includes(s.classId));
    return { classIds, sectionIds: kept.map((s) => s.id), sectionClass: new Map(kept.map((s) => [s.id, s.classId])) };
  }

  private async saveTargets(tx: Tx, noticeId: string, picked: { classIds: string[]; sectionIds: string[]; sectionClass: Map<string, string> }) {
    const rows = [
      ...picked.classIds.map((classId) => ({ noticeId, classId, sectionId: null })),
      ...picked.sectionIds.map((sectionId) => ({ noticeId, classId: picked.sectionClass.get(sectionId)!, sectionId })),
    ];
    if (rows.length) await tx.insert(noticeTargets).values(rows);
  }

  /** Makes the notice's files exactly these, in this order. True when anything moved. */
  private async saveFiles(tx: Tx, a: NoticeActor, noticeId: string, files: { objectId: string; name: string }[]): Promise<boolean> {
    const wanted = [...new Map(files.map((f) => [f.objectId, f])).values()];
    const had = await tx.select().from(noticeFiles).where(eq(noticeFiles.noticeId, noticeId)).orderBy(asc(noticeFiles.position));
    if (had.length === wanted.length && had.every((h, i) => h.objectId === wanted[i]!.objectId)) return false;
    const old = new Set(had.map((h) => h.objectId));
    const fresh = wanted.filter((f) => !old.has(f.objectId)).map((f) => f.objectId);
    if (fresh.length) {
      // Uploaded by whoever is saving; the ones already here stay whoever's they were.
      await storageService.attach(tx, {
        organizationId: a.organizationId,
        purpose: "notice_file",
        parentId: noticeId,
        userId: a.userId,
        objectIds: fresh,
      });
    }
    await tx.delete(noticeFiles).where(eq(noticeFiles.noticeId, noticeId));
    if (wanted.length) {
      await tx.insert(noticeFiles).values(wanted.map((f, position) => ({ noticeId, objectId: f.objectId, name: f.name, position })));
    }
    const gone = had.map((h) => h.objectId).filter((id) => !wanted.some((f) => f.objectId === id));
    await storageService.markDeleted(tx, a.organizationId, gone);
    return true;
  }

  /** Puts the right announcement in the queue for where the notice stands now. */
  private async announce(tx: Tx, a: NoticeActor, n: Notice) {
    const base = { organizationId: n.organizationId, schoolId: n.schoolId, sourceId: n.id, params: eventParams(n) };
    if (n.status === "waiting") {
      const from = (await this.nameOf(n.organizationId, n.createdBy)) || "A teacher";
      await notificationService.emit(tx, { ...base, kind: "staff.notice_waiting", params: { ...base.params, from } });
      return;
    }
    if (n.status !== "live") return;
    const sendAt = n.publishAt;
    if (n.toFamilies) await notificationService.emit(tx, { ...base, kind: "school.notice", sendAt });
    if (n.toStaff) await notificationService.emit(tx, { ...base, kind: "staff.notice", sendAt });
  }

  private async tellWriter(tx: Tx, a: NoticeActor, n: Notice, note: string | null) {
    if (n.createdBy === a.userId) return;
    await notificationService.emit(tx, {
      kind: "staff.notice_decided",
      organizationId: n.organizationId,
      schoolId: n.schoolId,
      recipientUserId: n.createdBy,
      sourceId: n.id,
      params: { ...eventParams(n), returned: note !== null, note: note ?? "" },
    });
  }

  private async load(ex: Executor, a: NoticeActor, noticeId: string, lock = false): Promise<Notice> {
    const query = ex
      .select()
      .from(notices)
      .where(and(eq(notices.id, noticeId), eq(notices.organizationId, a.organizationId), eq(notices.schoolId, a.schoolId)));
    const [n] = await (lock ? query.for("update") : query);
    if (!n) throw refuse("NOT_FOUND", NOT_FOUND);
    return n;
  }

  /** Notices whose replies this person looks after. */
  private managed(a: NoticeActor): SQL | undefined {
    return isApprover(a) ? undefined : eq(notices.createdBy, a.userId);
  }

  private hasUnanswered(): SQL {
    return sql`EXISTS (SELECT 1 FROM notice_threads t WHERE t.notice_id = ${notices.id} AND t.needs_answer)`;
  }

  /** Hard rule 1: every staff read starts here. */
  private visible(a: NoticeActor): SQL {
    const branch = and(eq(notices.organizationId, a.organizationId), eq(notices.schoolId, a.schoolId))!;
    if (isApprover(a)) return branch;
    const mine = eq(notices.createdBy, a.userId);
    if (a.read.length === 0) return and(branch, mine)!;
    const targets = a.read.map((s) =>
      s.sectionId
        ? sql`(t.section_id = ${s.sectionId} OR (t.section_id IS NULL AND t.class_id = ${s.classId}))`
        : s.classId
          ? sql`t.class_id = ${s.classId}`
          : sql`true`,
    );
    const reaches = or(
      eq(notices.toStaff, true),
      eq(notices.wholeSchool, true),
      sql`EXISTS (SELECT 1 FROM notice_targets t WHERE t.notice_id = ${notices.id} AND (${sql.join(targets, sql` OR `)}))`,
    );
    return and(branch, or(mine, and(isOut(), reaches)))!;
  }

  /**
   * What one child's family may read: sent to the whole branch, the child's
   * class or section in that session. A notice they already wrote back on
   * stays, even after the child changes section.
   */
  private forChild(studentId: string): SQL {
    return and(
      isOut(),
      eq(notices.toFamilies, true),
      sql`EXISTS (
        SELECT 1 FROM student_enrollments e
        WHERE e.student_id = ${studentId} AND e.school_id = ${notices.schoolId} AND e.academic_year_id = ${notices.academicYearId}
          AND e.enrollment_status IN ('admitted', 'studying', 'completed', 'graduated')
          AND (${notices.wholeSchool}
            OR EXISTS (SELECT 1 FROM notice_targets t WHERE t.notice_id = ${notices.id}
              AND (t.section_id = e.section_id OR (t.section_id IS NULL AND t.class_id = e.class_id)))
            OR EXISTS (SELECT 1 FROM notice_threads th WHERE th.notice_id = ${notices.id} AND th.student_id = e.student_id)))`,
    )!;
  }

  private async portalLoad(ownedStudentIds: readonly string[], studentId: string, noticeId: string): Promise<Notice> {
    if (!ownedStudentIds.includes(studentId)) throw refuse("NOT_FOUND", NOT_FOUND);
    const [n] = await db.select().from(notices).where(and(eq(notices.id, noticeId), this.forChild(studentId)));
    if (!n) throw refuse("NOT_FOUND", NOT_FOUND);
    return n;
  }

  private async portalRows(list: Notice[], studentId: string): Promise<PortalNoticeRow[]> {
    if (list.length === 0) return [];
    const ids = list.map((n) => n.id);
    const [names, files, answered] = await Promise.all([
      this.names(list),
      this.fileCounts(ids),
      db
        .select({ noticeId: noticeThreads.noticeId })
        .from(noticeThreads)
        .where(
          and(
            inArray(noticeThreads.noticeId, ids),
            eq(noticeThreads.studentId, studentId),
            sql`(SELECT m.from_school FROM notice_messages m WHERE m.thread_id = ${noticeThreads.id} ORDER BY m.created_at DESC, m.id DESC LIMIT 1)`,
          ),
        ),
    ]);
    const done = new Set(answered.map((x) => x.noticeId));
    return list.map((n) => ({
      id: n.id,
      tag: n.tag as NoticeTag,
      title: n.title,
      excerpt: oneLine(n.body, 160),
      at: n.publishAt!.toISOString(),
      authorName: names.get(n.createdBy) ?? "The school",
      fileCount: files.get(n.id) ?? 0,
      answered: done.has(n.id),
    }));
  }

  private async toRows(a: NoticeActor, list: Notice[]): Promise<NoticeRow[]> {
    if (list.length === 0) return [];
    const ids = list.map((n) => n.id);
    const mine = list.filter((n) => managesAny(a, n)).map((n) => n.id);
    const [names, labels, files, replies] = await Promise.all([
      this.names(list),
      this.labels(ids),
      this.fileCounts(ids),
      mine.length
        ? db
            .select({
              noticeId: noticeThreads.noticeId,
              total: count(),
              needAnswer: sql<number>`count(*) FILTER (WHERE ${noticeThreads.needsAnswer})::int`,
            })
            .from(noticeThreads)
            .where(inArray(noticeThreads.noticeId, mine))
            .groupBy(noticeThreads.noticeId)
        : [],
    ]);
    const replyOf = new Map(replies.map((r) => [r.noticeId, { total: r.total, needAnswer: r.needAnswer }]));
    return list.map((n) => ({
      id: n.id,
      tag: n.tag as NoticeTag,
      title: n.title,
      excerpt: oneLine(n.body, 160),
      state: stateOf(n),
      publishAt: n.publishAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
      authorName: names.get(n.createdBy) ?? "Staff",
      mine: n.createdBy === a.userId,
      audience: { toFamilies: n.toFamilies, toStaff: n.toStaff, wholeSchool: n.wholeSchool, labels: labels.get(n.id) ?? [] },
      fileCount: files.get(n.id) ?? 0,
      repliesOn: n.repliesOn,
      replies: mine.includes(n.id) ? (replyOf.get(n.id) ?? { total: 0, needAnswer: 0 }) : null,
    }));
  }

  private async labels(noticeIds: string[]): Promise<Map<string, string[]>> {
    const rows = await db
      .select({ noticeId: noticeTargets.noticeId, className: classes.name, sectionName: sections.name })
      .from(noticeTargets)
      .innerJoin(classes, eq(classes.id, noticeTargets.classId))
      .leftJoin(sections, eq(sections.id, noticeTargets.sectionId))
      .where(inArray(noticeTargets.noticeId, noticeIds))
      .orderBy(asc(classes.numericOrder), asc(sections.name));
    const out = new Map<string, string[]>();
    for (const r of rows) {
      out.set(r.noticeId, [...(out.get(r.noticeId) ?? []), r.sectionName ? sectionLabel(r.className, r.sectionName) : r.className]);
    }
    return out;
  }

  private async fileCounts(noticeIds: string[]): Promise<Map<string, number>> {
    const rows = await db
      .select({ noticeId: noticeFiles.noticeId, n: count() })
      .from(noticeFiles)
      .where(inArray(noticeFiles.noticeId, noticeIds))
      .groupBy(noticeFiles.noticeId);
    return new Map(rows.map((r) => [r.noticeId, r.n]));
  }

  private async files(organizationId: string, noticeId: string): Promise<NoticeFile[]> {
    const rows = await db
      .select({ objectId: noticeFiles.objectId, name: noticeFiles.name, contentType: storageObjects.contentType })
      .from(noticeFiles)
      .innerJoin(storageObjects, eq(storageObjects.id, noticeFiles.objectId))
      .where(eq(noticeFiles.noticeId, noticeId))
      .orderBy(asc(noticeFiles.position));
    if (rows.length === 0) return [];
    const refs = await storageService.imageRefs(organizationId, rows.map((r) => r.objectId));
    return rows.flatMap((r) => {
      const ref = refs.get(r.objectId);
      if (!ref) return [];
      const pdf = r.contentType === "application/pdf";
      return [
        {
          objectId: r.objectId,
          name: r.name,
          kind: pdf ? ("pdf" as const) : ("photo" as const),
          url: ref.url,
          thumbUrl: pdf ? null : ref.thumbUrl,
          width: pdf ? null : ref.width,
          height: pdf ? null : ref.height,
        },
      ];
    });
  }

  private async countReach(
    a: Pick<NoticeActor, "organizationId" | "schoolId">,
    n: { toFamilies: boolean; toStaff: boolean; wholeSchool: boolean; classIds: string[]; sectionIds: string[]; academicYearId: string | null; authorId: string },
  ): Promise<NoticeReach> {
    const [ids, staffIds] = await Promise.all([
      n.toFamilies && n.academicYearId
        ? noticeStudents(db, { schoolId: a.schoolId, academicYearId: n.academicYearId, wholeSchool: n.wholeSchool, classIds: n.classIds, sectionIds: n.sectionIds })
        : [],
      n.toStaff ? noticeStaff(db, a.organizationId, a.schoolId) : [],
    ]);
    const [withApp] = ids.length
      ? await db
          .select({ n: sql<number>`count(DISTINCT ${studentPortalAccess.studentId})::int` })
          .from(studentPortalAccess)
          .where(and(inArray(studentPortalAccess.studentId, ids), eq(studentPortalAccess.isActive, true)))
      : [{ n: 0 }];
    return { students: ids.length, studentsWithApp: withApp?.n ?? 0, staff: staffIds.filter((id) => id !== n.authorId).length };
  }

  private async nameOf(organizationId: string, userId: string): Promise<string> {
    const own = await staffNameOf(db, organizationId, userId);
    if (own) return own;
    const [u] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId));
    return u?.name ?? "";
  }

  private async names(list: Notice[]): Promise<Map<string, string>> {
    const pairs = new Map(list.map((n) => [n.createdBy, n.organizationId]));
    return new Map(await Promise.all([...pairs].map(async ([userId, org]) => [userId, await this.nameOf(org, userId)] as const)));
  }

  /** "7 A · Roll 12" per child, in the notice's own session. */
  private async placesOf(studentIds: string[], yearId: string): Promise<Map<string, string>> {
    const r = await db.execute(sql`
      SELECT e.student_id, c.name AS class_name, s.name AS section_name, e.roll_number
      FROM student_enrollments e JOIN classes c ON c.id = e.class_id LEFT JOIN sections s ON s.id = e.section_id
      WHERE e.academic_year_id = ${yearId} AND e.student_id IN (${sql.join(studentIds.map((id) => sql`${id}::uuid`), sql`, `)})
      ORDER BY e.created_at`);
    const rows = [...(r as Iterable<{ student_id: string; class_name: string; section_name: string | null; roll_number: string | null }>)];
    return new Map(
      rows.map((x) => [
        x.student_id,
        [x.section_name ? sectionLabel(x.class_name, x.section_name) : x.class_name, x.roll_number ? `Roll ${x.roll_number}` : null]
          .filter(Boolean)
          .join(" · "),
      ]),
    );
  }

  private toMessage(m: typeof noticeMessages.$inferSelect, name: string, readerId: string): NoticeMessage {
    return { id: m.id, body: m.body, fromSchool: m.fromSchool, mine: m.authorUserId === readerId, authorName: name, at: m.createdAt.toISOString() };
  }

  private async messagesOf(
    who: { noticeId: string; studentId?: string; userId?: string },
    reader: { userId: string; organizationId: string },
  ): Promise<NoticeMessage[]> {
    const rows = await db
      .select({ m: noticeMessages, name: user.name })
      .from(noticeMessages)
      .innerJoin(noticeThreads, eq(noticeThreads.id, noticeMessages.threadId))
      .innerJoin(user, eq(user.id, noticeMessages.authorUserId))
      .where(
        and(
          eq(noticeThreads.noticeId, who.noticeId),
          who.studentId ? eq(noticeThreads.studentId, who.studentId) : eq(noticeThreads.userId, who.userId!),
        ),
      )
      .orderBy(asc(noticeMessages.createdAt), asc(noticeMessages.id));
    return rows.map((r) => this.toMessage(r.m, r.name, reader.userId));
  }

  /** One message; false when this very message is already there (a retried Send). */
  private async addMessage(tx: Tx, threadId: string, m: { clientKey: string; body: string; fromSchool: boolean; userId: string }): Promise<boolean> {
    const [added] = await tx
      .insert(noticeMessages)
      .values({ threadId, clientKey: m.clientKey, fromSchool: m.fromSchool, authorUserId: m.userId, body: m.body })
      .onConflictDoNothing({ target: [noticeMessages.threadId, noticeMessages.clientKey] })
      .returning({ at: noticeMessages.createdAt });
    if (!added) return false;
    await tx.update(noticeThreads).set({ lastMessageAt: added.at, needsAnswer: !m.fromSchool }).where(eq(noticeThreads.id, threadId));
    return true;
  }

  /** A family or staff member writes to the school about a notice. */
  private async writeBack(
    n: Notice,
    side: { studentId: string } | { userId: string },
    input: { clientKey: string; body: string },
    authorUserId: string,
    from: string,
  ) {
    await db.transaction(async (tx) => {
      // Read again inside: replies may have been switched off, or the notice
      // taken back, while they were typing.
      const [now] = await tx.select().from(notices).where(and(eq(notices.id, n.id), isOut())).for("share");
      if (!now) throw refuse("NOT_FOUND", NOT_FOUND);
      if (!now.repliesOn) throw refuse("CONFLICT", "The school is not taking replies to this notice.");
      await tx.insert(noticeThreads).values({ noticeId: n.id, ...side }).onConflictDoNothing();
      const mine = "studentId" in side ? eq(noticeThreads.studentId, side.studentId) : eq(noticeThreads.userId, side.userId);
      const [t] = await tx.select().from(noticeThreads).where(and(eq(noticeThreads.noticeId, n.id), mine)).for("update");
      const [recent] = await tx
        .select({ n: count() })
        .from(noticeMessages)
        .where(and(eq(noticeMessages.threadId, t!.id), eq(noticeMessages.fromSchool, false), gt(noticeMessages.createdAt, sql`now() - interval '1 hour'`), ne(noticeMessages.clientKey, input.clientKey)));
      if ((recent?.n ?? 0) >= 20) throw refuse("CONFLICT", "You have sent many replies. Wait a while, or call the school.");
      if (!(await this.addMessage(tx, t!.id, { ...input, fromSchool: false, userId: authorUserId }))) return;
      await notificationService.emit(tx, {
        kind: "staff.notice_reply",
        organizationId: n.organizationId,
        schoolId: n.schoolId,
        recipientUserId: n.createdBy,
        sourceId: n.id,
        params: { ...eventParams(n), from, threadId: t!.id },
      });
    });
  }
}

export const noticeService = new NoticeService();
