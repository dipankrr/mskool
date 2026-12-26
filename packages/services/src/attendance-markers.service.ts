import { can, isAssignmentExpired, type ScopeNode, type UserAuthCache } from "@repo/authz";
import type {
  AttendanceRosterRow,
  GiveCoverInput,
  MarkerCandidate,
  MarkerOverview,
  MarkerRow,
  MarkerSections,
  RequestMarkingInput,
  SectionMarkers,
  SetChosenInput,
  WhoMarks,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  attendanceMarkers as M,
  attendancePolicies,
  classes,
  orgRolePermissions,
  roleAssignments,
  sections,
  sectionTeacherAssignments as STA,
  staff,
  studentEnrollments,
  students,
} from "@repo/db/schema";
import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

import { assignmentIsCurrent } from "./assignment-access.service";
import { todayInIst } from "./enrollment-status";
import { notificationService, type EmitInput } from "./notify/notification.service";
import { refuse } from "./service-error";
import { timetableCoverService } from "./timetable-cover.service";
import { timetableService } from "./timetable.service";

/**
 * WHO MARKS A SECTION'S ATTENDANCE (ADR-105).
 *
 * One question, asked by the save, the marking screens, Home and the
 * reminders: may this person mark this section on this date? In order:
 *
 *   1. the office: a role other than teaching that holds `attendance:create`
 *      over the section;
 *   2. the school's choice (`attendance_policies.who_marks`);
 *   3. someone else named for that day (a dated `attendance_markers` row), or
 *      whoever covers the periods of the one who marks it (ADR-109).
 *
 * When the choice gives a section nobody (no timetable yet, nobody picked),
 * its own teachers mark it, so a class is never left without one.
 */

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
type Branch = { organizationId: string; schoolId: string };
type Person = { staffId: string; name: string; joined: boolean };
export type MarkVerdict = { ok: true; via: "office" | "choice" | "cover" } | { ok: false; message: string };

const TEACHING: ReadonlySet<string> = new Set(["class_teacher", "subject_teacher"]);
const MARK = "attendance:create" as const;

const nameOf = (r: { firstName: string; lastName: string | null }) => `${r.firstName} ${r.lastName ?? ""}`.trim();
const teaching = (cache: UserAuthCache, want: boolean): UserAuthCache => ({
  ...cache,
  assignments: cache.assignments.filter((a) => TEACHING.has(a.roleType) === want),
});
const sectionNode = (b: Branch, s: { id: string; classId: string }): ScopeNode => ({
  id: s.id,
  type: "section",
  organizationId: b.organizationId,
  schoolId: b.schoolId,
  classId: s.classId,
});
const holds = (cache: UserAuthCache, b: Branch, node: ScopeNode, permission: "attendance:create" | "attendance:read" = MARK) =>
  can(cache, permission, { organizationId: b.organizationId, nodeId: node.id, node });

/** A dated row that counts on `date`, and whose last day has not passed. */
const coverOn = (date: string) =>
  and(eq(M.status, "active"), lte(M.fromDate, date), gte(M.toDate, date), gte(M.toDate, todayInIst()));

const branchRows = (b: Branch) => and(eq(M.organizationId, b.organizationId), eq(M.schoolId, b.schoolId));

const rowColumns = {
  id: M.id,
  sectionId: M.sectionId,
  sectionName: sections.name,
  className: classes.name,
  staffId: M.staffId,
  firstName: staff.firstName,
  lastName: staff.lastName,
  userId: staff.userId,
  fromDate: M.fromDate,
  toDate: M.toDate,
  note: M.note,
  createdAt: M.createdAt,
};

function rows(ex: Executor) {
  return ex
    .select(rowColumns)
    .from(M)
    .innerJoin(sections, eq(sections.id, M.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .innerJoin(staff, eq(staff.id, M.staffId));
}
type Row = Awaited<ReturnType<typeof rows>>[number];
const toRow = (r: Row): MarkerRow => ({
  id: r.id,
  sectionId: r.sectionId,
  sectionName: r.sectionName,
  className: r.className,
  staffId: r.staffId,
  staffName: nameOf(r),
  fromDate: r.fromDate!,
  toDate: r.toDate!,
  note: r.note,
  createdAt: r.createdAt.toISOString(),
});

export class AttendanceMarkersService {
  private async policyOf(b: Branch): Promise<{ who: WhoMarks; everyPeriod: boolean }> {
    const [p] = await db
      .select({ who: attendancePolicies.whoMarks, mode: attendancePolicies.markingMode })
      .from(attendancePolicies)
      .where(and(eq(attendancePolicies.organizationId, b.organizationId), eq(attendancePolicies.schoolId, b.schoolId)));
    return { who: p?.who ?? "section_teachers", everyPeriod: p?.mode === "period_wise" };
  }

  /** The caller's own staff record in the organisation, while they work there. */
  async staffOf(organizationId: string, userId: string): Promise<string | null> {
    const [me] = await db
      .select({ id: staff.id })
      .from(staff)
      .where(and(eq(staff.organizationId, organizationId), eq(staff.userId, userId), eq(staff.status, "active")));
    return me?.id ?? null;
  }

  /** Who marks each section on a date: the school's choice, and anyone named for the day. */
  async markersOn(b: Branch, sectionIds: string[], date: string, preview?: WhoMarks): Promise<Map<string, SectionMarkers>> {
    const out = new Map<string, SectionMarkers>();
    if (sectionIds.length === 0) return out;
    const policy = await this.policyOf(b);
    const who = preview ?? policy.who;

    const [first, chosen, dated, taught, takers] = await Promise.all([
      who === "timetable" ? timetableService.firstTeachersOn(b, sectionIds, date, policy.everyPeriod) : new Map<string, string[]>(),
      who === "chosen"
        ? db.select({ sectionId: M.sectionId, staffId: M.staffId }).from(M).where(and(branchRows(b), inArray(M.sectionId, sectionIds), isNull(M.fromDate)))
        : [],
      db.select({ sectionId: M.sectionId, staffId: M.staffId }).from(M).where(and(branchRows(b), inArray(M.sectionId, sectionIds), coverOn(date))),
      who === "any_teacher"
        ? []
        : db
            .selectDistinct({ sectionId: STA.sectionId, staffId: STA.staffId, role: STA.role })
            .from(STA)
            .where(and(eq(STA.organizationId, b.organizationId), eq(STA.schoolId, b.schoolId), inArray(STA.sectionId, sectionIds), assignmentIsCurrent())),
      date >= todayInIst() && (who === "section_teachers" || who === "chosen") ? timetableCoverService.takersOn(b, sectionIds, date) : [],
    ]);
    // The one who marks the class is away: whoever takes their first period there marks it.
    const marksIt = who === "chosen" ? chosen : taught.filter((t) => t.role === "class_teacher");
    const covers = [...dated, ...takers.filter((t) => marksIt.some((m) => m.sectionId === t.sectionId && m.staffId === t.awayId))];
    const ids = new Set<string>([...first.values()].flat());
    for (const r of [...chosen, ...covers, ...taught]) ids.add(r.staffId);
    const people = ids.size
      ? await db
          .select({ id: staff.id, firstName: staff.firstName, lastName: staff.lastName, userId: staff.userId })
          .from(staff)
          .where(and(eq(staff.organizationId, b.organizationId), inArray(staff.id, [...ids]), inArray(staff.status, ["active", "on_leave"])))
      : [];
    const known = new Map(people.map((p) => [p.id, { staffId: p.id, name: nameOf(p), joined: p.userId !== null }]));
    const named = (staffIds: string[]): Person[] =>
      [...new Set(staffIds)].flatMap((id) => known.get(id) ?? []).sort((x, y) => x.name.localeCompare(y.name));
    const of = (list: { sectionId: string; staffId: string }[], id: string) => named(list.filter((r) => r.sectionId === id).map((r) => r.staffId));

    for (const id of sectionIds) {
      const picked = who === "timetable" ? named(first.get(id) ?? []) : who === "chosen" ? of(chosen, id) : [];
      const fallback = (who === "timetable" || who === "chosen") && picked.length === 0;
      out.set(id, {
        anyTeacher: who === "any_teacher",
        usual: who === "section_teachers" || fallback ? of(taught, id) : picked,
        fallback,
        covers: of(covers, id),
      });
    }
    return out;
  }

  /** The save's and the marking screen's own check: one section, one date, one person. */
  async mayMark(cache: UserAuthCache, userId: string, b: Branch, section: { id: string; classId: string }, date: string): Promise<MarkVerdict> {
    const node = sectionNode(b, section);
    if (holds(teaching(cache, false), b, node)) return { ok: true, via: "office" };

    const { who } = await this.policyOf(b);
    const teachesIt = holds(teaching(cache, true), b, node);
    // The two choices the role grants alone can answer; nothing more is read.
    if (who === "section_teachers" && teachesIt) return { ok: true, via: "choice" };
    if (who === "any_teacher" && (await this.teachesInBranch(cache, b))) return { ok: true, via: "choice" };

    const me = await this.staffOf(b.organizationId, userId);
    const markers = (await this.markersOn(b, [section.id], date)).get(section.id)!;
    if (markers.fallback && teachesIt) return { ok: true, via: "choice" };
    if (me && !markers.fallback && who !== "section_teachers" && markers.usual.some((p) => p.staffId === me)) return { ok: true, via: "choice" };
    if (me && markers.covers.some((p) => p.staffId === me)) return { ok: true, via: "cover" };

    const others = [...markers.covers, ...markers.usual].map((p) => p.name);
    return {
      ok: false,
      message: others.length
        ? `${others.slice(0, 2).join(" and ")} ${others.length > 1 ? "mark" : "marks"} this section's attendance that day. Ask the office if you need to.`
        : "You can't mark this section's attendance that day. Ask the office if you need to.",
    };
  }

  /** Holds a teaching role, with the marking permission, somewhere in the branch. */
  private async teachesInBranch(cache: UserAuthCache, b: Branch): Promise<boolean> {
    const perms = cache.orgPermissions[b.organizationId];
    if (!perms) return false;
    const now = new Date();
    const mine = cache.assignments.filter(
      (a) => a.organizationId === b.organizationId && TEACHING.has(a.roleType) && !isAssignmentExpired(a, now) && perms[a.roleType]?.includes(MARK),
    );
    if (mine.length === 0) return false;
    if (mine.some((a) => a.scopeType === "org" || (a.scopeType === "school" && a.scopeId === b.schoolId))) return true;
    const ids = mine.map((a) => a.scopeId).filter((x): x is string => Boolean(x));
    if (ids.length === 0) return false;
    const [hit] = await db
      .select({ id: sections.id })
      .from(sections)
      .where(and(eq(sections.organizationId, b.organizationId), eq(sections.schoolId, b.schoolId), or(inArray(sections.id, ids), inArray(sections.classId, ids))))
      .limit(1);
    return Boolean(hit);
  }

  /**
   * Every section of the session as the caller sees it: which they may mark
   * that day, which they may only look at, who marks the rest, and what they
   * have asked for. The same answers as `mayMark`, for the whole branch.
   */
  async sections(cache: UserAuthCache, userId: string, b: Branch, academicYearId: string, date: string): Promise<MarkerSections> {
    const list = await db
      .select({ id: sections.id, name: sections.name, classId: classes.id, className: classes.name })
      .from(sections)
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(
        and(
          eq(sections.organizationId, b.organizationId),
          eq(sections.schoolId, b.schoolId),
          eq(sections.academicYearId, academicYearId),
          eq(sections.status, "active"),
        ),
      )
      .orderBy(asc(classes.numericOrder), asc(sections.name));
    const ids = list.map((s) => s.id);
    const [{ who }, markers, me] = await Promise.all([this.policyOf(b), this.markersOn(b, ids, date), this.staffOf(b.organizationId, userId)]);
    const mine =
      me && ids.length
        ? await db
            .select({ id: M.id, sectionId: M.sectionId, fromDate: M.fromDate, toDate: M.toDate, status: M.status })
            .from(M)
            .where(and(branchRows(b), eq(M.staffId, me), inArray(M.sectionId, ids), isNotNull(M.fromDate), gte(M.toDate, todayInIst())))
        : [];
    const officeCache = teaching(cache, false);
    const teacherCache = teaching(cache, true);
    const anyTeacher = who === "any_teacher" && (await this.teachesInBranch(cache, b));
    let office = list.length > 0;

    const out = list.map((s) => {
      const node = sectionNode(b, s);
      const m = markers.get(s.id)!;
      const isOffice = holds(officeCache, b, node);
      if (!isOffice) office = false;
      const teachesIt = holds(teacherCache, b, node);
      const byChoice =
        who === "any_teacher" ? anyTeacher : who === "section_teachers" || m.fallback ? teachesIt : m.usual.some((p) => p.staffId === me);
      const byCover = m.covers.some((p) => p.staffId === me);
      const rowsHere = mine.filter((r) => r.sectionId === s.id);
      const asked = rowsHere.find((r) => r.status === "requested") ?? rowsHere.find((r) => r.status === "declined");
      const cover = rowsHere
        .filter((r) => r.status === "active" && r.fromDate! <= date && r.toDate! >= date)
        .map((r) => r.toDate!)
        .sort()
        .at(-1);
      return {
        sectionId: s.id,
        sectionName: s.name,
        classId: s.classId,
        className: s.className,
        canMark: isOffice || byChoice || byCover,
        canView: holds(cache, b, node, "attendance:read"),
        coverUntil: !isOffice && !byChoice && cover ? cover : null,
        markers: m,
        request: asked ? { id: asked.id, fromDate: asked.fromDate!, toDate: asked.toDate!, status: asked.status as "requested" | "declined" } : null,
      };
    });
    return { whoMarks: who, office, sections: out };
  }

  /** The office's view: requests waiting, who else marks from today, and each section. */
  async overview(b: Branch, academicYearId: string, date: string, preview?: WhoMarks): Promise<MarkerOverview> {
    const today = todayInIst();
    const list = await db
      .select({ id: sections.id, name: sections.name, classId: classes.id, className: classes.name })
      .from(sections)
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(
        and(
          eq(sections.organizationId, b.organizationId),
          eq(sections.schoolId, b.schoolId),
          eq(sections.academicYearId, academicYearId),
          eq(sections.status, "active"),
        ),
      )
      .orderBy(asc(classes.numericOrder), asc(sections.name));
    const [{ who }, markers, dated, standing] = await Promise.all([
      this.policyOf(b),
      this.markersOn(b, list.map((s) => s.id), date, preview),
      rows(db)
        .where(and(branchRows(b), eq(M.academicYearId, academicYearId), gte(M.toDate, today), inArray(M.status, ["active", "requested"]), eq(staff.status, "active")))
        .orderBy(asc(M.fromDate), asc(classes.numericOrder), asc(sections.name)),
      db
        .select({ sectionId: M.sectionId, staffId: M.staffId, firstName: staff.firstName, lastName: staff.lastName, userId: staff.userId })
        .from(M)
        .innerJoin(staff, eq(staff.id, M.staffId))
        .where(and(branchRows(b), eq(M.academicYearId, academicYearId), isNull(M.fromDate), inArray(staff.status, ["active", "on_leave"])))
        .orderBy(asc(staff.firstName), asc(staff.lastName)),
    ]);
    const requested = new Set(
      dated.length
        ? (await db.select({ id: M.id }).from(M).where(and(inArray(M.id, dated.map((r) => r.id)), eq(M.status, "requested")))).map((r) => r.id)
        : [],
    );
    return {
      whoMarks: who,
      requests: dated.filter((r) => requested.has(r.id)).map(toRow),
      covers: dated.filter((r) => !requested.has(r.id)).map(toRow),
      sections: list.map((s) => ({
        sectionId: s.id,
        sectionName: s.name,
        classId: s.classId,
        className: s.className,
        chosen: standing.filter((r) => r.sectionId === s.id).map((r) => ({ staffId: r.staffId, name: nameOf(r), joined: r.userId !== null })),
        markers: markers.get(s.id)!,
      })),
    };
  }

  /** The branch's staff who can be named, and why the others can't yet. */
  async candidates(b: Branch): Promise<MarkerCandidate[]> {
    const people = await db
      .select({ staffId: staff.id, userId: staff.userId, firstName: staff.firstName, lastName: staff.lastName, designation: staff.designation, teaches: staff.teachesClasses })
      .from(staff)
      .where(and(eq(staff.organizationId, b.organizationId), eq(staff.schoolId, b.schoolId), eq(staff.status, "active")))
      .orderBy(asc(staff.firstName), asc(staff.lastName));
    const userIds = people.map((p) => p.userId).filter((x): x is string => Boolean(x));
    const grants = userIds.length
      ? await db
          .selectDistinct({
            userId: roleAssignments.userId,
            roleType: roleAssignments.roleType,
            scopeType: roleAssignments.scopeType,
            scopeId: roleAssignments.scopeId,
            permission: orgRolePermissions.permission,
          })
          .from(roleAssignments)
          .innerJoin(
            orgRolePermissions,
            and(
              eq(orgRolePermissions.organizationId, roleAssignments.organizationId),
              eq(orgRolePermissions.roleType, roleAssignments.roleType),
              inArray(orgRolePermissions.permission, [MARK, "attendance:read"]),
            ),
          )
          .where(
            and(
              eq(roleAssignments.organizationId, b.organizationId),
              inArray(roleAssignments.userId, userIds),
              isNull(roleAssignments.revokedAt),
              or(isNull(roleAssignments.expiresAt), gt(roleAssignments.expiresAt, sql`now()`)),
            ),
          )
      : [];
    const here = new Set(
      (
        await db
          .select({ id: sections.id, classId: sections.classId })
          .from(sections)
          .where(and(eq(sections.organizationId, b.organizationId), eq(sections.schoolId, b.schoolId)))
      ).flatMap((s) => [s.id, s.classId]),
    );
    const branchWide = (g: (typeof grants)[number]) => g.scopeType === "org" || (g.scopeType === "school" && g.scopeId === b.schoolId);
    return people
      .map((p) => {
        const mine = grants.filter((g) => g.userId === p.userId);
        const isOffice = mine.some((g) => g.permission === MARK && !TEACHING.has(g.roleType) && branchWide(g));
        const inside = mine.some((g) => g.permission === "attendance:read" && (branchWide(g) || here.has(g.scopeId)));
        const state = !p.userId ? "no_login" : isOffice ? "office" : inside ? "ready" : "no_classes";
        return { staffId: p.staffId, name: nameOf(p), designation: p.designation, state, teaches: p.teaches } as const;
      })
      // Someone who neither teaches nor holds a role here is not a candidate at all.
      .filter((p) => p.state === "ready" || p.state === "office" || p.teaches)
      .map(({ teaches: _teaches, ...p }) => p);
  }

  /** One section of the branch, in a session that is still open. */
  private async sectionOf(ex: Executor, b: Branch, sectionId: string) {
    const [s] = await ex
      .select({
        id: sections.id,
        name: sections.name,
        classId: classes.id,
        className: classes.name,
        academicYearId: sections.academicYearId,
        startDate: academicYears.startDate,
        endDate: academicYears.endDate,
        yearStatus: academicYears.status,
      })
      .from(sections)
      .innerJoin(classes, eq(classes.id, sections.classId))
      .innerJoin(academicYears, eq(academicYears.id, sections.academicYearId))
      .where(and(eq(sections.id, sectionId), eq(sections.organizationId, b.organizationId), eq(sections.schoolId, b.schoolId), eq(sections.status, "active")));
    if (!s) throw refuse("NOT_FOUND", "That section is not in this branch.");
    if (s.yearStatus === "closed") throw refuse("CONFLICT", "This session is closed.");
    return { ...s, label: `${s.className} ${s.name}` };
  }

  private checkDays(s: { startDate: string; endDate: string }, d: { fromDate: string; toDate: string }) {
    if (d.fromDate < todayInIst()) throw refuse("BAD_REQUEST", "Choose today or a later day.");
    if (d.fromDate < s.startDate || d.toDate > s.endDate) throw refuse("BAD_REQUEST", "Choose days inside this session.");
  }

  /** Someone else marks a section for a day or a range (inclusive). */
  async giveCover(b: Branch, input: GiveCoverInput, actorId: string): Promise<MarkerRow> {
    const person = (await this.candidates(b)).find((p) => p.staffId === input.staffId);
    if (!person) throw refuse("NOT_FOUND", "That teacher is not in this branch.");
    if (person.state === "office") throw refuse("CONFLICT", `${person.name} can already mark every section.`);
    if (person.state === "no_login") throw refuse("CONFLICT", `${person.name} has not joined the app yet.`);
    if (person.state === "no_classes") throw refuse("CONFLICT", `${person.name} has no classes yet. Add one in Teaching first.`);

    return db.transaction(async (tx) => {
      const s = await this.sectionOf(tx, b, input.sectionId);
      this.checkDays(s, input);
      // A request of theirs for these days is answered by this.
      await tx
        .delete(M)
        .where(and(branchRows(b), eq(M.sectionId, s.id), eq(M.staffId, input.staffId), inArray(M.status, ["requested", "declined"]), lte(M.fromDate, input.toDate), gte(M.toDate, input.fromDate)));
      const id = await this.openDays(tx, b, s.academicYearId, input, actorId);
      const [row] = await rows(tx).where(eq(M.id, id));
      await this.tell(tx, b, "attendance.cover_given", row!, { dedupe: `given:${input.fromDate}:${input.toDate}`, actorId });
      return toRow(row!);
    });
  }

  /** Writes the active days, joined with any of the same teacher's days they touch. */
  private async openDays(tx: Executor, b: Branch, academicYearId: string, d: GiveCoverInput, actorId: string): Promise<string> {
    const touching = await tx
      .select({ id: M.id, fromDate: M.fromDate, toDate: M.toDate })
      .from(M)
      .where(and(branchRows(b), eq(M.sectionId, d.sectionId), eq(M.staffId, d.staffId), eq(M.status, "active"), lte(M.fromDate, d.toDate), gte(M.toDate, d.fromDate)))
      .for("update");
    if (touching.length) await tx.delete(M).where(inArray(M.id, touching.map((r) => r.id)));
    const [row] = await tx
      .insert(M)
      .values({
        organizationId: b.organizationId,
        schoolId: b.schoolId,
        academicYearId,
        sectionId: d.sectionId,
        staffId: d.staffId,
        fromDate: [d.fromDate, ...touching.map((r) => r.fromDate!)].sort()[0]!,
        toDate: [d.toDate, ...touching.map((r) => r.toDate!)].sort().at(-1)!,
        createdBy: actorId,
        decidedBy: actorId,
        decidedAt: new Date(),
      })
      .returning({ id: M.id });
    return row!.id;
  }

  /** The office takes back days it gave. */
  async removeCover(b: Branch, id: string, actorId: string): Promise<{ removed: boolean }> {
    return db.transaction(async (tx) => {
      const [row] = await rows(tx).where(and(branchRows(b), eq(M.id, id), eq(M.status, "active"), isNotNull(M.fromDate)));
      if (!row) return { removed: false };
      await tx.delete(M).where(eq(M.id, id));
      if (row.toDate! >= todayInIst()) await this.tell(tx, b, "attendance.cover_removed", row, { dedupe: "removed", actorId });
      return { removed: true };
    });
  }

  /** The standing teachers of one section, for a school that picks them. */
  async setChosen(b: Branch, input: SetChosenInput, actorId: string): Promise<{ staffIds: string[] }> {
    const wanted = [...new Set(input.staffIds)];
    return db.transaction(async (tx) => {
      const s = await this.sectionOf(tx, b, input.sectionId);
      if (wanted.length) {
        const ours = await tx
          .select({ id: staff.id })
          .from(staff)
          .where(and(eq(staff.organizationId, b.organizationId), eq(staff.schoolId, b.schoolId), inArray(staff.id, wanted), inArray(staff.status, ["active", "on_leave"])));
        if (ours.length !== wanted.length) throw refuse("NOT_FOUND", "That teacher is not in this branch.");
      }
      const have = await tx.select({ id: M.id, staffId: M.staffId }).from(M).where(and(branchRows(b), eq(M.sectionId, s.id), isNull(M.fromDate)));
      const gone = have.filter((r) => !wanted.includes(r.staffId)).map((r) => r.id);
      const added = wanted.filter((id) => !have.some((r) => r.staffId === id));
      if (gone.length) await tx.delete(M).where(inArray(M.id, gone));
      if (added.length) {
        await tx
          .insert(M)
          .values(added.map((staffId) => ({ organizationId: b.organizationId, schoolId: b.schoolId, academicYearId: s.academicYearId, sectionId: s.id, staffId, createdBy: actorId })))
          .onConflictDoNothing();
      }
      return { staffIds: wanted };
    });
  }

  /** A teacher asks to mark a section they can't. Asking again changes the open request. */
  async request(cache: UserAuthCache, userId: string, b: Branch, input: RequestMarkingInput): Promise<{ id: string }> {
    const me = await this.staffOf(b.organizationId, userId);
    if (!me) throw refuse("CONFLICT", "Your login has no staff record in this school.");
    const s = await this.sectionOf(db, b, input.sectionId);
    this.checkDays(s, input);
    if (input.fromDate === input.toDate && (await this.mayMark(cache, userId, b, s, input.fromDate)).ok) {
      throw refuse("CONFLICT", `You can already mark ${s.label} that day.`);
    }
    return db.transaction(async (tx) => {
      const mine = and(branchRows(b), eq(M.sectionId, s.id), eq(M.staffId, me));
      await tx.delete(M).where(and(mine, eq(M.status, "declined")));
      const days = { fromDate: input.fromDate, toDate: input.toDate, note: input.note || null };
      const [open] = await tx.update(M).set({ ...days, createdAt: new Date() }).where(and(mine, eq(M.status, "requested"))).returning({ id: M.id });
      const [row] = open
        ? [open]
        : await tx
            .insert(M)
            .values({ organizationId: b.organizationId, schoolId: b.schoolId, academicYearId: s.academicYearId, sectionId: s.id, staffId: me, ...days, status: "requested", createdBy: userId })
            .returning({ id: M.id });
      const [full] = await rows(tx).where(eq(M.id, row!.id));
      await notificationService.emit(tx, {
        kind: "attendance.request",
        organizationId: b.organizationId,
        schoolId: b.schoolId,
        sourceId: full!.id,
        params: { ...this.words(full!), askerUserId: userId },
        dedupeKey: `attendance.request:${full!.id}:${input.fromDate}:${input.toDate}`,
      });
      return { id: full!.id };
    });
  }

  /** The asker takes a request back, or clears a "no" they have read. */
  async cancelRequest(b: Branch, userId: string, id: string): Promise<{ removed: boolean }> {
    const me = await this.staffOf(b.organizationId, userId);
    if (!me) return { removed: false };
    const gone = await db
      .delete(M)
      .where(and(branchRows(b), eq(M.id, id), eq(M.staffId, me), inArray(M.status, ["requested", "declined"])))
      .returning({ id: M.id });
    return { removed: gone.length > 0 };
  }

  /** The office answers. A yes for a range that has begun counts from today. */
  async decide(b: Branch, id: string, allow: boolean, actorId: string): Promise<{ allowed: boolean }> {
    return db.transaction(async (tx) => {
      const [found] = await tx.select().from(M).where(and(branchRows(b), eq(M.id, id))).for("update");
      if (!found || found.status !== "requested") throw refuse("CONFLICT", "This request was already answered or taken back.");
      const [row] = await rows(tx).where(eq(M.id, id));
      if (!allow) {
        await tx.update(M).set({ status: "declined", decidedBy: actorId, decidedAt: new Date() }).where(eq(M.id, id));
        await this.tell(tx, b, "attendance.request_answered", row!, { dedupe: "answered", actorId, answer: "declined" });
        return { allowed: false };
      }
      const today = todayInIst();
      if (found.toDate! < today) throw refuse("CONFLICT", "Those days have passed.");
      await tx.delete(M).where(eq(M.id, id));
      const days = { sectionId: found.sectionId, staffId: found.staffId, fromDate: found.fromDate! < today ? today : found.fromDate!, toDate: found.toDate! };
      const newId = await this.openDays(tx, b, found.academicYearId, days, actorId);
      const [given] = await rows(tx).where(eq(M.id, newId));
      await this.tell(tx, b, "attendance.request_answered", given!, { dedupe: `answered:${id}`, actorId, answer: "approved" });
      return { allowed: true };
    });
  }

  private words(r: Row) {
    return { sectionId: r.sectionId, section: `${r.className} ${r.sectionName}`, staffName: nameOf(r), from: r.fromDate, to: r.toDate };
  }

  /** One notification to the teacher the row names; nobody is told of their own act. */
  private async tell(
    tx: Executor,
    b: Branch,
    kind: "attendance.cover_given" | "attendance.cover_removed" | "attendance.request_answered",
    r: Row,
    o: { dedupe: string; actorId: string; answer?: "approved" | "declined" },
  ) {
    if (!r.userId || r.userId === o.actorId) return;
    await notificationService.emit(tx, {
      kind,
      organizationId: b.organizationId,
      schoolId: b.schoolId,
      recipientUserId: r.userId,
      sourceId: r.id,
      params: { ...this.words(r), ...(o.answer ? { answer: o.answer } : {}) },
      dedupeKey: `${kind}:${r.id}:${o.dedupe}`,
    } satisfies EmitInput);
  }

  /**
   * Who to remind about each unmarked section: someone else named for the
   * day; else whoever the timetable or the list gives; else the class teacher
   * (with `orAll`, everyone who teaches the section when it has none).
   */
  async remindUsers(b: Branch, sectionIds: string[], date: string, orAll: boolean): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    if (sectionIds.length === 0) return out;
    const [markers, taught] = await Promise.all([
      this.markersOn(b, sectionIds, date),
      db
        .select({ sectionId: STA.sectionId, role: STA.role, staffId: STA.staffId })
        .from(STA)
        .where(and(eq(STA.organizationId, b.organizationId), eq(STA.schoolId, b.schoolId), inArray(STA.sectionId, sectionIds), assignmentIsCurrent(date))),
    ]);
    const { who } = await this.policyOf(b);
    const named = new Map<string, string[]>();
    for (const id of sectionIds) {
      const m = markers.get(id)!;
      const mine = taught.filter((t) => t.sectionId === id);
      const classTeachers = mine.filter((t) => t.role === "class_teacher");
      const usual = classTeachers.length ? classTeachers : orAll ? mine : [];
      named.set(
        id,
        m.covers.length
          ? m.covers.map((p) => p.staffId)
          : (who === "timetable" || who === "chosen") && !m.fallback
            ? m.usual.map((p) => p.staffId)
            : usual.map((t) => t.staffId),
      );
    }
    const ids = [...new Set([...named.values()].flat())];
    const users = new Map(
      ids.length
        ? (
            await db
              .select({ id: staff.id, userId: staff.userId })
              .from(staff)
              .where(and(inArray(staff.id, ids), isNotNull(staff.userId), inArray(staff.status, ["active", "on_leave"])))
          ).map((r) => [r.id, r.userId!])
        : [],
    );
    for (const [id, list] of named) out.set(id, [...new Set(list.flatMap((s) => users.get(s) ?? []))]);
    return out;
  }

  /** The section's students as marking needs them: names, rolls and their dates. */
  async roster(b: Branch, sectionId: string): Promise<AttendanceRosterRow[]> {
    const list = await db
      .select({
        enrollment: {
          sectionId: studentEnrollments.sectionId,
          rollNumber: studentEnrollments.rollNumber,
          enrollmentStatus: studentEnrollments.enrollmentStatus,
          enrollmentDate: studentEnrollments.enrollmentDate,
          leftOn: studentEnrollments.leftOn,
        },
        student: { id: students.id, firstName: students.firstName, middleName: students.middleName, lastName: students.lastName },
      })
      .from(studentEnrollments)
      .innerJoin(students, eq(students.id, studentEnrollments.studentId))
      .innerJoin(sections, and(eq(sections.id, studentEnrollments.sectionId), eq(sections.academicYearId, studentEnrollments.academicYearId)))
      .where(and(eq(studentEnrollments.organizationId, b.organizationId), eq(studentEnrollments.schoolId, b.schoolId), eq(studentEnrollments.sectionId, sectionId)));
    return list.map((r) => ({ ...r, enrollment: { ...r.enrollment, sectionId } }));
  }
}

/** Dated rows go when their session closes (owner, 2026-12-24). */
export async function clearMarkerDays(tx: Executor, organizationId: string, academicYearId: string): Promise<void> {
  await tx.delete(M).where(and(eq(M.organizationId, organizationId), eq(M.academicYearId, academicYearId), isNotNull(M.fromDate)));
}

export const attendanceMarkersService = new AttendanceMarkersService();
