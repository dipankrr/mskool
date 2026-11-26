import type { DataScope } from "@repo/authz";
import type {
  SaveCombinedSubjectInput,
  SaveSubjectPartsInput,
  SetStudentStreamInput,
  SetStudentSubjectsInput,
  StudentSubjectsOutput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  classSubjectMappings,
  classSubjectResultSettings,
  examComponents,
  examSubjectSchedules,
  gradingScales,
  sections,
  studentEnrollments,
  studentSubjectExceptionEvents,
  studentSubjectExceptions,
  students as studentsTable,
  subjectParts,
  subjects,
} from "@repo/db/schema";
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { ENROLLED_STATUSES } from "./enrollment-status";
import { byRoll } from "./roll-order";
import { refuse } from "./service-error";
import { subjectsTaken } from "./subject-lookup";

/**
 * CLASS SUBJECT SETUP and WHO TAKES WHAT (ADR-079): a class subject's parts,
 * whether it is combined from others, its grading scale; and each student's
 * exceptions to the class subject list. Every write is a fixed number of
 * queries, whatever the number of students or parts.
 */

const key = (name: string) => name.trim().toLowerCase();

export class ClassSubjectSetupService {
  /** One class's subjects with their parts and result settings. Three queries. */
  async classSubjects(scope: DataScope, input: { academicYearId: string; classId: string }) {
    const schoolId = requireSchoolId(scope);
    const mappings = await db
      .select({
        mappingId: classSubjectMappings.id,
        subjectId: classSubjectMappings.subjectId,
        name: subjects.name,
        isElective: classSubjectMappings.isElective,
        subjectTypeId: classSubjectMappings.subjectTypeId,
        combineMethod: classSubjectResultSettings.combineMethod,
        combinedIntoMappingId: classSubjectResultSettings.combinedIntoMappingId,
        gradingScaleId: classSubjectResultSettings.gradingScaleId,
      })
      .from(classSubjectMappings)
      .innerJoin(subjects, eq(subjects.id, classSubjectMappings.subjectId))
      .leftJoin(classSubjectResultSettings, eq(classSubjectResultSettings.mappingId, classSubjectMappings.id))
      .where(and(eq(classSubjectMappings.schoolId, schoolId), eq(classSubjectMappings.classId, input.classId), eq(classSubjectMappings.academicYearId, input.academicYearId)))
      .orderBy(asc(classSubjectMappings.sequenceNumber), asc(subjects.name));
    const parts = mappings.length
      ? await db.select().from(subjectParts).where(and(inArray(subjectParts.mappingId, mappings.map((m) => m.mappingId)), eq(subjectParts.isActive, true))).orderBy(asc(subjectParts.sequence))
      : [];
    return mappings.map((m) => ({
      ...m,
      parts: parts
        .filter((p) => p.mappingId === m.mappingId)
        .map((p) => ({ id: p.id, name: p.name, sequence: p.sequence, defaultMaxMarks: p.defaultMaxMarks, defaultPassPercent: p.defaultPassPercent, mustPassOnOwn: p.mustPassOnOwn, gradingScaleId: p.gradingScaleId })),
    }));
  }

  private async mappingOf(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], schoolId: string, mappingId: string) {
    const [m] = await tx.select().from(classSubjectMappings).where(and(eq(classSubjectMappings.id, mappingId), eq(classSubjectMappings.schoolId, schoolId)));
    if (!m) throw refuse("NOT_FOUND", "That class subject was not found.");
    return m;
  }

  /**
   * Replaces a subject's parts. A part a paper uses can't be removed; a
   * renamed part renames its components, so marks follow the part.
   */
  async saveParts(scope: DataScope, userId: string, input: SaveSubjectPartsInput) {
    const schoolId = requireSchoolId(scope);
    const names = input.parts.map((p) => key(p.name));
    if (new Set(names).size !== names.length) throw refuse("BAD_REQUEST", "Two parts have the same name.");
    return db.transaction(async (tx) => {
      await this.mappingOf(tx, schoolId, input.mappingId);
      const scaleIds = [...new Set(input.parts.map((p) => p.gradingScaleId).filter((x): x is string => !!x))];
      const [current, scales] = await Promise.all([
        tx.select().from(subjectParts).where(and(eq(subjectParts.mappingId, input.mappingId), eq(subjectParts.isActive, true))),
        scaleIds.length ? tx.select({ id: gradingScales.id }).from(gradingScales).where(and(eq(gradingScales.schoolId, schoolId), inArray(gradingScales.id, scaleIds))) : Promise.resolve([]),
      ]);
      if (scales.length !== scaleIds.length) throw refuse("BAD_REQUEST", "A grading scale on these parts isn't this school's.");
      const keep = new Set(input.parts.map((p) => p.id).filter((x): x is string => !!x));
      if ([...keep].some((id) => !current.some((c) => c.id === id))) throw refuse("NOT_FOUND", "A part was not found on this subject.");
      const removed = current.filter((c) => !keep.has(c.id));
      if (removed.length) {
        const used = await tx.select({ partId: examComponents.partId }).from(examComponents).where(inArray(examComponents.partId, removed.map((r) => r.id))).limit(1);
        if (used.length) {
          const name = removed.find((r) => r.id === used[0]!.partId)?.name ?? "A part";
          throw refuse("CONFLICT", `${name} is used by a paper, so it can't be removed. Rename it instead.`);
        }
        await tx.update(subjectParts).set({ isActive: false }).where(inArray(subjectParts.id, removed.map((r) => r.id)));
      }
      const values = (p: SaveSubjectPartsInput["parts"][number], i: number) => ({
        name: p.name.trim(),
        sequence: i,
        defaultMaxMarks: p.defaultMaxMarks,
        defaultPassPercent: p.defaultPassPercent,
        mustPassOnOwn: p.mustPassOnOwn,
        gradingScaleId: p.gradingScaleId,
      });
      const renamed: { id: string; name: string }[] = [];
      for (const p of input.parts) {
        if (!p.id) continue;
        const before = current.find((c) => c.id === p.id)!;
        if (before.name !== p.name.trim()) renamed.push({ id: p.id, name: p.name.trim() });
      }
      // Updates are one statement per changed part; a subject has at most ten.
      for (const [i, p] of input.parts.entries()) if (p.id) await tx.update(subjectParts).set(values(p, i)).where(eq(subjectParts.id, p.id));
      const fresh = input.parts.map((p, i) => ({ p, i })).filter(({ p }) => !p.id);
      if (fresh.length) {
        await tx.insert(subjectParts).values(fresh.map(({ p, i }) => ({ organizationId: scope.organizationId, schoolId, mappingId: input.mappingId, createdBy: userId, ...values(p, i) })));
      }
      for (const r of renamed) await tx.update(examComponents).set({ name: r.name }).where(eq(examComponents.partId, r.id));
      // Papers made before the part existed link to it by name, so a later
      // rename follows them too. One statement, this subject's papers only.
      await tx.execute(sql`
        UPDATE exam_components c SET part_id = p.id
        FROM subject_parts p, class_subject_mappings m, exam_subject_schedules s, exams e
        WHERE p.mapping_id = ${input.mappingId} AND p.is_active
          AND m.id = p.mapping_id
          AND s.id = c.schedule_id AND s.class_id = m.class_id AND s.subject_id = m.subject_id
          AND e.id = s.exam_id AND e.academic_year_id = m.academic_year_id
          AND c.part_id IS NULL
          AND lower(trim(p.name)) = lower(trim(c.name))`);
      return tx.select().from(subjectParts).where(and(eq(subjectParts.mappingId, input.mappingId), eq(subjectParts.isActive, true))).orderBy(asc(subjectParts.sequence));
    });
  }

  /** Makes a subject combined from others (or not). Members keep their papers; the combined one has none. */
  async saveCombined(scope: DataScope, userId: string, input: SaveCombinedSubjectInput) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const target = await this.mappingOf(tx, schoolId, input.mappingId);
      const memberIds = input.combine?.memberMappingIds ?? [];
      if (memberIds.includes(input.mappingId)) throw refuse("BAD_REQUEST", "A subject can't be made from itself.");
      const [members, settings, papers] = await Promise.all([
        memberIds.length ? tx.select().from(classSubjectMappings).where(and(eq(classSubjectMappings.schoolId, schoolId), inArray(classSubjectMappings.id, memberIds))) : Promise.resolve([]),
        tx.select().from(classSubjectResultSettings).where(and(eq(classSubjectResultSettings.schoolId, schoolId), inArray(classSubjectResultSettings.mappingId, [input.mappingId, ...memberIds]))),
        input.combine
          ? tx.select({ id: examSubjectSchedules.id }).from(examSubjectSchedules).where(and(eq(examSubjectSchedules.classId, target.classId), eq(examSubjectSchedules.subjectId, target.subjectId))).limit(1)
          : Promise.resolve([]),
      ]);
      if (members.length !== memberIds.length || members.some((m) => m.classId !== target.classId || m.academicYearId !== target.academicYearId)) {
        throw refuse("BAD_REQUEST", "Every member must be a subject of the same class and year.");
      }
      if (papers.length) throw refuse("CONFLICT", "This subject has papers of its own. A combined subject gets its marks only from its members.");
      if (settings.some((s) => memberIds.includes(s.mappingId) && s.combineMethod)) throw refuse("BAD_REQUEST", "A combined subject can't be a member of another.");
      if (settings.some((s) => s.mappingId === input.mappingId && s.combinedIntoMappingId)) throw refuse("BAD_REQUEST", "This subject is already part of another combined subject.");
      const otherParent = settings.find((s) => memberIds.includes(s.mappingId) && s.combinedIntoMappingId && s.combinedIntoMappingId !== input.mappingId);
      if (otherParent) throw refuse("BAD_REQUEST", "A member is already part of another combined subject.");

      const upsert = async (mappingId: string, set: { combineMethod?: "average" | "add_up" | null; combinedIntoMappingId?: string | null }) => {
        await tx
          .insert(classSubjectResultSettings)
          .values({ organizationId: scope.organizationId, schoolId, mappingId, createdBy: userId, ...set })
          .onConflictDoUpdate({ target: classSubjectResultSettings.mappingId, set });
      };
      // Old members that are no longer members go back to normal subjects.
      await tx
        .update(classSubjectResultSettings)
        .set({ combinedIntoMappingId: null })
        .where(and(eq(classSubjectResultSettings.combinedIntoMappingId, input.mappingId), memberIds.length ? notInArray(classSubjectResultSettings.mappingId, memberIds) : sql`true`));
      await upsert(input.mappingId, { combineMethod: input.combine?.method ?? null });
      if (memberIds.length) {
        await tx
          .insert(classSubjectResultSettings)
          .values(memberIds.map((mappingId) => ({ organizationId: scope.organizationId, schoolId, mappingId, createdBy: userId, combinedIntoMappingId: input.mappingId })))
          .onConflictDoUpdate({ target: classSubjectResultSettings.mappingId, set: { combinedIntoMappingId: input.mappingId } });
      }
      return { mappingId: input.mappingId };
    });
  }

  async saveSubjectScale(scope: DataScope, userId: string, input: { mappingId: string; gradingScaleId: string | null }) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      await this.mappingOf(tx, schoolId, input.mappingId);
      if (input.gradingScaleId) {
        const [s] = await tx.select({ id: gradingScales.id }).from(gradingScales).where(and(eq(gradingScales.id, input.gradingScaleId), eq(gradingScales.schoolId, schoolId)));
        if (!s) throw refuse("NOT_FOUND", "That grading scale was not found.");
      }
      await tx
        .insert(classSubjectResultSettings)
        .values({ organizationId: scope.organizationId, schoolId, mappingId: input.mappingId, createdBy: userId, gradingScaleId: input.gradingScaleId })
        .onConflictDoUpdate({ target: classSubjectResultSettings.mappingId, set: { gradingScaleId: input.gradingScaleId } });
      return { mappingId: input.mappingId };
    });
  }

  // ---- Who takes which subject -------------------------------------------

  /** The class's subjects and what each student takes. Three queries. */
  async studentSubjects(scope: DataScope, input: { academicYearId: string; classId: string }): Promise<StudentSubjectsOutput> {
    const schoolId = requireSchoolId(scope);
    const [mappings, roster] = await Promise.all([
      db
        .select({ mappingId: classSubjectMappings.id, subjectId: classSubjectMappings.subjectId, name: subjects.name, isElective: classSubjectMappings.isElective })
        .from(classSubjectMappings)
        .innerJoin(subjects, eq(subjects.id, classSubjectMappings.subjectId))
        .where(and(eq(classSubjectMappings.schoolId, schoolId), eq(classSubjectMappings.classId, input.classId), eq(classSubjectMappings.academicYearId, input.academicYearId)))
        .orderBy(asc(classSubjectMappings.sequenceNumber), asc(subjects.name)),
      db
        .select({
          studentId: studentEnrollments.studentId,
          firstName: studentsTable.firstName,
          lastName: studentsTable.lastName,
          rollNumber: studentEnrollments.rollNumber,
          sectionId: studentEnrollments.sectionId,
          sectionName: sections.name,
          ownStream: studentEnrollments.stream,
          sectionStream: sections.stream,
        })
        .from(studentEnrollments)
        .innerJoin(studentsTable, eq(studentsTable.id, studentEnrollments.studentId))
        .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
        .where(and(eq(studentEnrollments.schoolId, schoolId), eq(studentEnrollments.classId, input.classId), eq(studentEnrollments.academicYearId, input.academicYearId), inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES])))
        .orderBy(...byRoll(studentEnrollments.rollNumber), asc(studentsTable.lastName)),
    ]);
    const ids = roster.map((r) => r.studentId);
    const exceptions = ids.length
      ? await db
          .select({ studentId: studentSubjectExceptions.studentId, mappingId: studentSubjectExceptions.mappingId, takes: studentSubjectExceptions.takes })
          .from(studentSubjectExceptions)
          .where(and(eq(studentSubjectExceptions.schoolId, schoolId), eq(studentSubjectExceptions.academicYearId, input.academicYearId), eq(studentSubjectExceptions.isActive, true), inArray(studentSubjectExceptions.studentId, ids)))
      : [];
    const taken = subjectsTaken(mappings, ids, exceptions);
    const mappingOfSubject = new Map(mappings.map((m) => [m.subjectId, m.mappingId]));
    const optional = mappings.filter((m) => m.isElective);
    return {
      subjects: mappings,
      students: roster.map((r) => ({ ...r, takes: [...(taken.get(r.studentId) ?? [])].map((s) => mappingOfSubject.get(s)!) })),
      noOptionalPicked: optional.length ? roster.filter((r) => !optional.some((o) => taken.get(r.studentId)?.has(o.subjectId))).length : 0,
    };
  }

  /**
   * Single or bulk ticks, one call. Stores only what differs from the class
   * list: "takes" on an optional subject, "does not take" on a compulsory
   * one. Every change is logged.
   */
  async setStudentSubjects(scope: DataScope, userId: string, input: SetStudentSubjectsInput) {
    const schoolId = requireSchoolId(scope);
    const studentIds = [...new Set(input.changes.map((c) => c.studentId))];
    const mappingIds = [...new Set(input.changes.map((c) => c.mappingId))];
    return db.transaction(async (tx) => {
      const [mappings, enrolled] = await Promise.all([
        tx.select({ id: classSubjectMappings.id, isElective: classSubjectMappings.isElective }).from(classSubjectMappings).where(and(eq(classSubjectMappings.schoolId, schoolId), eq(classSubjectMappings.classId, input.classId), eq(classSubjectMappings.academicYearId, input.academicYearId), inArray(classSubjectMappings.id, mappingIds))),
        // Children on the books only: one who has left keeps the subjects they had.
        tx.select({ studentId: studentEnrollments.studentId }).from(studentEnrollments).where(and(eq(studentEnrollments.schoolId, schoolId), eq(studentEnrollments.classId, input.classId), eq(studentEnrollments.academicYearId, input.academicYearId), inArray(studentEnrollments.studentId, studentIds), inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]))),
      ]);
      if (mappings.length !== mappingIds.length) throw refuse("BAD_REQUEST", "A subject isn't one of this class's subjects.");
      if (new Set(enrolled.map((e) => e.studentId)).size !== studentIds.length) throw refuse("BAD_REQUEST", "A student isn't studying in this class this year. Children who have left can't have their subjects changed.");
      const elective = new Map(mappings.map((m) => [m.id, m.isElective]));
      // Last change per pair wins.
      const last = new Map<string, { studentId: string; mappingId: string; takes: boolean }>();
      for (const c of input.changes) last.set(`${c.studentId}|${c.mappingId}`, c);
      const changes = [...last.values()];

      await tx
        .update(studentSubjectExceptions)
        .set({ isActive: false })
        .where(
          and(
            eq(studentSubjectExceptions.schoolId, schoolId),
            eq(studentSubjectExceptions.isActive, true),
            inArray(studentSubjectExceptions.studentId, studentIds),
            inArray(studentSubjectExceptions.mappingId, mappingIds),
            sql`(${studentSubjectExceptions.studentId}, ${studentSubjectExceptions.mappingId}) IN (${sql.join(changes.map((c) => sql`(${c.studentId}::uuid, ${c.mappingId}::uuid)`), sql`, `)})`,
          ),
        );
      // An exception exists only when it differs from the class list.
      const rows = changes.filter((c) => c.takes === elective.get(c.mappingId));
      const tenant = { organizationId: scope.organizationId, schoolId };
      if (rows.length) {
        await tx.insert(studentSubjectExceptions).values(rows.map((c) => ({ ...tenant, academicYearId: input.academicYearId, studentId: c.studentId, mappingId: c.mappingId, takes: c.takes, createdBy: userId })));
      }
      await tx.insert(studentSubjectExceptionEvents).values(
        changes.map((c) => ({ ...tenant, studentId: c.studentId, mappingId: c.mappingId, takes: c.takes, action: c.takes === elective.get(c.mappingId) ? ("set" as const) : ("cleared" as const), changedBy: userId })),
      );
      return { changed: changes.length };
    });
  }

  /** A student's own stream (null = follow the section). Updates this year's enrolment only. */
  async setStudentStream(scope: DataScope, input: SetStudentStreamInput) {
    const schoolId = requireSchoolId(scope);
    // One transaction: a refusal must leave every stream as it was.
    return db.transaction(async (tx) => {
      const rows = await tx
        .update(studentEnrollments)
        .set({ stream: input.stream })
        .where(and(eq(studentEnrollments.schoolId, schoolId), eq(studentEnrollments.classId, input.classId), eq(studentEnrollments.academicYearId, input.academicYearId), inArray(studentEnrollments.studentId, input.studentIds), inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES])))
        .returning({ studentId: studentEnrollments.studentId });
      if (rows.length !== new Set(input.studentIds).size) throw refuse("BAD_REQUEST", "A student isn't studying in this class this year. Children who have left can't have their stream changed.");
      return { changed: rows.length };
    });
  }
}

export const classSubjectSetupService = new ClassSubjectSetupService();
