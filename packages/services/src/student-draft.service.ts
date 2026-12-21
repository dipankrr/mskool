import { requireSchoolId } from "./academic.service";
import { admissionService } from "./admission.service";
import { ENROLLED_STATUSES } from "./enrollment-status";
import { enrollmentService } from "./enrollment.service";
import { guardianService } from "./guardian.service";
import { refuse, ServiceRefusal } from "./service-error";
import { buildTemplate, readFile } from "./student-draft-excel";
import { storageService } from "./storage.service";
import { studentService } from "./student.service";
import type { DataScope } from "@repo/authz";
import type {
  AdmitStudentInput,
  DraftApplyInput,
  DraftBoard,
  DraftProblemView,
  DraftReadFileInput,
  DraftReadFileOutput,
  DraftRowView,
  DraftSaveOutput,
  DraftSheet,
  DraftTargetInput,
  DraftTemplateOutput,
  SavedSheet,
  SavedUpdateInput,
  SavedUpdateOutput,
  UpdateStudentInput,
} from "@repo/contracts";
import {
  GENDER_SHOW,
  RELATION_SHOW,
  readBloodGroup,
  readDate,
  readGender,
  readPhone,
  readRelation,
  readRow,
  sameChildKey,
  showDate,
  splitName,
  type DraftFieldKey,
  type DraftValues,
  type ReadRow,
} from "@repo/contracts/student-draft";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  guardians,
  schools,
  sections,
  studentDraftRows,
  studentEnrollments,
  studentGuardians,
  studentPhotos,
  students,
  user,
} from "@repo/db/schema";
import { and, asc, count, eq, inArray, isNull, sql } from "drizzle-orm";

/** Families saved side by side; the pool is 10, so leave room for the rest. */
const SAVE_AT_ONCE = 4;

type DraftRow = typeof studentDraftRows.$inferSelect;

/** Turns any failure of one row's save into a sentence for the clerk. */
function sayWhy(error: unknown): string {
  if (error instanceof ServiceRefusal) return error.message;
  const text = error instanceof Error ? error.message : String(error);
  const cause = (error as { cause?: { code?: string; constraint_name?: string } })?.cause;
  const code = (error as { code?: string })?.code ?? cause?.code;
  const constraint = (error as { constraint_name?: string })?.constraint_name ?? cause?.constraint_name ?? "";
  if (code === "23505" && /admission_number/.test(constraint + text)) {
    return "That admission number is already taken.";
  }
  if (code === "23505" && /roll/.test(constraint + text)) return "That roll number is already used in this section.";
  if (/roll number/i.test(text)) return text;
  console.error("[add many] row not saved:", error);
  return "Couldn't save this row. Try again.";
}

function admitInputOf(
  read: ReadRow,
  place: { academicYearId: string; classId: string; sectionId: string },
): AdmitStudentInput {
  return {
    student: {
      admissionNumber: read.admissionNumber ?? undefined,
      firstName: read.firstName,
      middleName: read.middleName,
      lastName: read.lastName,
      dateOfBirth: read.dateOfBirth,
      gender: read.gender,
      ...(read.admissionDate ? { admissionDate: read.admissionDate } : {}),
      ...read.extra,
    },
    enrollment: {
      academicYearId: place.academicYearId,
      classId: place.classId,
      sectionId: place.sectionId,
      rollNumber: read.rollNumber,
      isNewAdmission: read.isNewAdmission,
    },
    guardians: read.guardian
      ? [
          {
            firstName: read.guardian.firstName,
            lastName: read.guardian.lastName,
            relation: read.guardian.relation,
            phone: read.guardian.phone,
            whatsappPhone: read.guardian.whatsappPhone,
            isPrimary: true,
            isEmergencyContact: true,
            canAccessPortal: true,
          },
        ]
      : [],
  };
}

/**
 * ADD MANY STUDENTS (ADR-084). A section's draft is its rows in
 * `student_draft_rows`; this service reads them with their problems, stores
 * the sheet's edits, and saves ready rows through the admit flow's one save.
 * It also reads a section's saved students into the same sheet and writes
 * their edits through the services that own each piece.
 */
export class StudentDraftService {
  // -------------------------------------------------------------------------
  // Where we are
  // -------------------------------------------------------------------------

  private async year(scope: DataScope, academicYearId: string) {
    const schoolId = requireSchoolId(scope);
    const [year] = await db
      .select({ id: academicYears.id, name: academicYears.name })
      .from(academicYears)
      .where(
        and(
          eq(academicYears.id, academicYearId),
          eq(academicYears.organizationId, scope.organizationId),
          eq(academicYears.schoolId, schoolId),
        ),
      );
    if (!year) throw refuse("NOT_FOUND", "That session is not in this school.");
    return { schoolId, year };
  }

  private async classOf(scope: DataScope, academicYearId: string, classId: string) {
    const { schoolId } = await this.year(scope, academicYearId);
    const [klass] = await db
      .select({ id: classes.id, name: classes.name })
      .from(classes)
      .where(and(eq(classes.id, classId), eq(classes.schoolId, schoolId)));
    if (!klass) throw refuse("NOT_FOUND", "That class is not in this school.");
    const secs = await db
      .select({ id: sections.id, name: sections.name })
      .from(sections)
      .where(
        and(
          eq(sections.classId, classId),
          eq(sections.academicYearId, academicYearId),
          eq(sections.status, "active"),
        ),
      )
      .orderBy(asc(sections.name));
    return { schoolId, klass, sections: secs };
  }

  // -------------------------------------------------------------------------
  // The board
  // -------------------------------------------------------------------------

  async board(scope: DataScope, academicYearId: string): Promise<DraftBoard> {
    const { schoolId, year } = await this.year(scope, academicYearId);
    const [school] = await db
      .select({ name: schools.name, code: schools.code })
      .from(schools)
      .where(eq(schools.id, schoolId));

    const rows = await db
      .select({
        classId: classes.id,
        className: classes.name,
        sectionId: sections.id,
        sectionName: sections.name,
      })
      .from(sections)
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(
        and(
          eq(sections.schoolId, schoolId),
          eq(sections.academicYearId, academicYearId),
          eq(sections.status, "active"),
          eq(classes.isActive, true),
        ),
      )
      .orderBy(asc(classes.numericOrder), asc(classes.name), asc(sections.name));

    const saved = await db
      .select({ sectionId: studentEnrollments.sectionId, n: count() })
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.schoolId, schoolId),
          eq(studentEnrollments.academicYearId, academicYearId),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
        ),
      )
      .groupBy(studentEnrollments.sectionId);
    const savedBy = new Map(saved.map((r) => [r.sectionId, r.n]));

    const drafts = await db
      .select({
        sectionId: studentDraftRows.sectionId,
        n: count(),
        editedAt: sql<string>`max(${studentDraftRows.updatedAt})::text`,
        editedBy: sql<string | null>`(array_agg(${user.name} order by ${studentDraftRows.updatedAt} desc))[1]`,
      })
      .from(studentDraftRows)
      .leftJoin(user, eq(user.id, studentDraftRows.updatedBy))
      .where(
        and(
          eq(studentDraftRows.schoolId, schoolId),
          eq(studentDraftRows.academicYearId, academicYearId),
        ),
      )
      .groupBy(studentDraftRows.sectionId);
    const draftBy = new Map(drafts.map((r) => [r.sectionId, r]));

    const byClass = new Map<string, DraftBoard["classes"][number]>();
    for (const r of rows) {
      let c = byClass.get(r.classId);
      if (!c) {
        c = { classId: r.classId, className: r.className, sections: [] };
        byClass.set(r.classId, c);
      }
      const d = draftBy.get(r.sectionId);
      c.sections.push({
        sectionId: r.sectionId,
        sectionName: r.sectionName,
        saved: savedBy.get(r.sectionId) ?? 0,
        draft: d?.n ?? 0,
        editedBy: d?.editedBy ?? null,
        editedAt: d?.editedAt ?? null,
      });
    }
    const list = [...byClass.values()];
    return {
      classes: list,
      saved: list.reduce((n, c) => n + c.sections.reduce((m, s) => m + s.saved, 0), 0),
      draft: list.reduce((n, c) => n + c.sections.reduce((m, s) => m + s.draft, 0), 0),
      schoolName: school?.name ?? "",
      schoolCode: school?.code ?? "",
      sessionName: year.name,
    };
  }

  // -------------------------------------------------------------------------
  // The sheet and its checks
  // -------------------------------------------------------------------------

  private async rowsOf(schoolId: string, target: DraftTargetInput): Promise<DraftRow[]> {
    return db
      .select()
      .from(studentDraftRows)
      .where(
        and(
          eq(studentDraftRows.schoolId, schoolId),
          eq(studentDraftRows.academicYearId, target.academicYearId),
          eq(studentDraftRows.classId, target.classId),
          target.sectionId ? eq(studentDraftRows.sectionId, target.sectionId) : undefined,
        ),
      )
      .orderBy(asc(studentDraftRows.sectionId), asc(studentDraftRows.position));
  }

  /** Whether a blank admission number is given the school's next one on save. */
  private async autoNumbers(scope: DataScope, schoolId: string): Promise<boolean> {
    const [row] = await db
      .select({ auto: schools.admissionNumberAuto })
      .from(schools)
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    return row?.auto ?? true;
  }

  /**
   * Every problem on these rows: their own cells (shared rules), then the ones
   * that need the rest of the school: admission numbers, and the same child
   * twice, already saved, or in another section's draft.
   */
  private async check(
    scope: DataScope,
    schoolId: string,
    academicYearId: string,
    rows: DraftRow[],
  ): Promise<DraftRowView[]> {
    const ids = new Set(rows.map((r) => r.id));
    const views = rows.map((r) => {
      const { problems } = readRow(r.values as DraftValues, r.unsure);
      const list: DraftProblemView[] = r.missingLine
        ? [{
            kind: "missing_line",
            message: `Line ${r.line ?? "?"} on page ${r.page ?? "?"} wasn't in the chatbot's answer`,
            blocks: true,
          }]
        : problems.map((p) => ({ ...p }));
      if (r.saveError) list.push({ kind: "save_failed", message: r.saveError, blocks: false });
      return { row: r, problems: list };
    });

    // A school that types its numbers by hand can't save a row without one.
    if (!(await this.autoNumbers(scope, schoolId))) {
      for (const v of views) {
        if (v.row.missingLine || ((v.row.values as DraftValues).admissionNumber ?? "").trim()) continue;
        if (v.problems.some((p) => p.field === "admissionNumber")) continue;
        v.problems.push({
          kind: "missing",
          field: "admissionNumber",
          message: "Type the admission number. This school gives them by hand.",
          blocks: true,
        });
      }
    }

    // Admission numbers: twice in the school's drafts, or already taken.
    const numbers = views
      .filter((v) => !v.row.missingLine)
      .map((v) => ((v.row.values as DraftValues).admissionNumber ?? "").trim())
      .filter(Boolean);
    if (numbers.length > 0) {
      const taken = await db
        .select({ n: students.admissionNumber, first: students.firstName, last: students.lastName })
        .from(students)
        .where(
          and(
            eq(students.organizationId, scope.organizationId),
            eq(students.schoolId, schoolId),
            inArray(students.admissionNumber, numbers),
          ),
        );
      const takenBy = new Map(taken.map((t) => [t.n, `${t.first} ${t.last}`]));
      const inDrafts = await db
        .select({
          id: studentDraftRows.id,
          n: sql<string>`trim(${studentDraftRows.values}->>'admissionNumber')`,
        })
        .from(studentDraftRows)
        .where(
          and(
            eq(studentDraftRows.schoolId, schoolId),
            eq(studentDraftRows.academicYearId, academicYearId),
            inArray(sql<string>`trim(${studentDraftRows.values}->>'admissionNumber')`, numbers),
          ),
        );
      for (const v of views) {
        const n = ((v.row.values as DraftValues).admissionNumber ?? "").trim();
        if (!n || v.row.missingLine) continue;
        const owner = takenBy.get(n);
        if (owner) {
          v.problems.push({
            kind: "number_taken",
            field: "admissionNumber",
            message: `Adm. no ${n} is ${owner}'s`,
            blocks: true,
          });
        } else if (inDrafts.filter((d) => d.n === n).length > 1) {
          v.problems.push({
            kind: "number_twice",
            field: "admissionNumber",
            message: `Adm. no ${n} is on another draft row too`,
            blocks: true,
          });
        }
      }
    }

    // The same child: by name and birth date.
    const keyed = views
      .map((v) => ({ v, key: v.row.missingLine ? null : sameChildKey(v.row.values as DraftValues) }))
      .filter((k): k is { v: (typeof views)[number]; key: string } => k.key !== null);
    if (keyed.length > 0) {
      const keys = [...new Set(keyed.map((k) => k.key))];
      const keySql = sql<string>`lower(trim(${students.firstName})) || '|' || lower(trim(${students.lastName})) || '|' || ${students.dateOfBirth}::text`;
      const saved = await db
        .select({
          id: students.id,
          key: keySql,
          first: students.firstName,
          last: students.lastName,
          className: classes.name,
          sectionName: sections.name,
        })
        .from(students)
        .leftJoin(
          studentEnrollments,
          and(
            eq(studentEnrollments.studentId, students.id),
            eq(studentEnrollments.academicYearId, academicYearId),
          ),
        )
        .leftJoin(classes, eq(classes.id, studentEnrollments.classId))
        .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
        .where(
          and(
            eq(students.organizationId, scope.organizationId),
            eq(students.schoolId, schoolId),
            eq(students.status, "active"),
            inArray(keySql, keys),
          ),
        );
      const others = await db
        .select({
          id: studentDraftRows.id,
          values: studentDraftRows.values,
          notSameAs: studentDraftRows.notSameAs,
          sectionName: sections.name,
          className: classes.name,
        })
        .from(studentDraftRows)
        .innerJoin(sections, eq(sections.id, studentDraftRows.sectionId))
        .innerJoin(classes, eq(classes.id, studentDraftRows.classId))
        .where(
          and(
            eq(studentDraftRows.schoolId, schoolId),
            eq(studentDraftRows.academicYearId, academicYearId),
            eq(studentDraftRows.missingLine, false),
          ),
        );
      const otherKeys = others
        .filter((o) => !ids.has(o.id))
        .map((o) => ({ ...o, key: sameChildKey(o.values as DraftValues) }))
        .filter((o) => o.key && keys.includes(o.key));

      for (const { v, key } of keyed) {
        const notSame = new Set(v.row.notSameAs);
        // "Different children" said on either row clears the pair.
        const twin = keyed.find(
          (k) => k.key === key && k.v !== v && !notSame.has(k.v.row.id) && !k.v.row.notSameAs.includes(v.row.id),
        );
        if (twin) {
          v.problems.push({
            kind: "duplicate_in_draft",
            message: twin.v.row.line
              ? `Twice in this draft: also page ${twin.v.row.page ?? 1}, line ${twin.v.row.line}`
              : "Twice in this draft",
            blocks: true,
            otherRowId: twin.v.row.id,
          });
        }
        const match = saved.find((s) => s.key === key && !notSame.has(s.id));
        if (match) {
          const where = match.className
            ? `${match.className}${match.sectionName ? ` ${match.sectionName}` : ""}`
            : "this school";
          v.problems.push({
            kind: "already_saved",
            message: `Same name and birth date as ${match.first} ${match.last}, ${where}`,
            blocks: true,
            studentId: match.id,
          });
        }
        const other = otherKeys.find(
          (o) => o.key === key && !notSame.has(o.id) && !((o.notSameAs as string[] | null) ?? []).includes(v.row.id),
        );
        if (other) {
          v.problems.push({
            kind: "in_other_draft",
            message: `Also in the ${other.className} ${other.sectionName} draft`,
            blocks: true,
            otherRowId: other.id,
          });
        }
      }
    }

    return views.map(({ row, problems }) => ({
      id: row.id,
      sectionId: row.sectionId,
      position: row.position,
      page: row.page,
      line: row.line,
      missingLine: row.missingLine,
      values: row.values as Record<string, string>,
      unsure: row.unsure,
      notSameAs: row.notSameAs,
      problems,
      ready: !problems.some((p) => p.blocks),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async sheet(scope: DataScope, target: DraftTargetInput): Promise<DraftSheet> {
    const { schoolId, klass, sections: secs } = await this.classOf(scope, target.academicYearId, target.classId);
    if (target.sectionId && !secs.some((s) => s.id === target.sectionId)) {
      throw refuse("NOT_FOUND", "That section is not in this class.");
    }
    const rows = await this.rowsOf(schoolId, target);
    const counted = await db
      .select({ sectionId: studentEnrollments.sectionId, n: count() })
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.schoolId, schoolId),
          eq(studentEnrollments.academicYearId, target.academicYearId),
          eq(studentEnrollments.classId, target.classId),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
        ),
      )
      .groupBy(studentEnrollments.sectionId);
    return {
      classId: klass.id,
      className: klass.name,
      sections: secs,
      rows: await this.check(scope, schoolId, target.academicYearId, rows),
      autoNumbers: await this.autoNumbers(scope, schoolId),
      savedCounts: Object.fromEntries(
        counted.filter((c) => c.sectionId).map((c) => [c.sectionId as string, c.n]),
      ),
    };
  }

  // -------------------------------------------------------------------------
  // Excel (mockups D3/D4)
  // -------------------------------------------------------------------------

  /** Our template for the class, or one section of it. */
  async template(scope: DataScope, target: DraftTargetInput): Promise<DraftTemplateOutput> {
    const { schoolId, klass, sections: secs } = await this.classOf(scope, target.academicYearId, target.classId);
    const section = target.sectionId ? secs.find((s) => s.id === target.sectionId) : null;
    if (target.sectionId && !section) throw refuse("NOT_FOUND", "That section is not in this class.");
    if (secs.length === 0) throw refuse("BAD_REQUEST", "This class has no sections yet.");
    const [school] = await db.select({ name: schools.name }).from(schools).where(eq(schools.id, schoolId));
    return buildTemplate({
      classId: klass.id,
      className: klass.name,
      sectionId: section?.id ?? null,
      sectionName: section?.name ?? null,
      sectionNames: secs.map((s) => s.name),
      schoolName: school?.name ?? "",
    });
  }

  /** Reads a filled file (ours or another program's) into columns and rows; nothing is stored. */
  async readFile(scope: DataScope, input: DraftReadFileInput): Promise<DraftReadFileOutput> {
    const { sections: secs } = await this.classOf(scope, input.academicYearId, input.classId);
    if (input.sectionId && !secs.some((s) => s.id === input.sectionId)) {
      throw refuse("NOT_FOUND", "That section is not in this class.");
    }
    const { marker, ...out } = await readFile(input.fileName, input.base64);
    return {
      ...out,
      otherTarget:
        marker !== null &&
        (marker.classId !== input.classId || (marker.sectionId ?? null) !== (input.sectionId ?? null)),
    };
  }

  /** Stores the sheet's edits: new and changed rows, deleted rows, re-sent pages. */
  async apply(scope: DataScope, actorUserId: string, input: DraftApplyInput): Promise<DraftSheet> {
    const { schoolId, sections: secs } = await this.classOf(scope, input.academicYearId, input.classId);
    const sectionIds = new Set(secs.map((s) => s.id));
    const upserts = input.upserts ?? [];
    for (const u of upserts) {
      if (!sectionIds.has(u.sectionId)) throw refuse("BAD_REQUEST", "A row names a section not in this class.");
      if (input.sectionId && u.sectionId !== input.sectionId) {
        throw refuse("BAD_REQUEST", "A row names another section.");
      }
    }

    await db.transaction(async (tx) => {
      const mine = and(
        eq(studentDraftRows.schoolId, schoolId),
        eq(studentDraftRows.academicYearId, input.academicYearId),
        eq(studentDraftRows.classId, input.classId),
      );
      const deletes = input.deletes ?? [];
      if (deletes.length > 0) {
        await tx.delete(studentDraftRows).where(and(mine, inArray(studentDraftRows.id, deletes)));
      }
      if (input.replacePages && input.replacePages.length > 0) {
        const keep = upserts.map((u) => u.id);
        await tx
          .delete(studentDraftRows)
          .where(
            and(
              mine,
              input.sectionId ? eq(studentDraftRows.sectionId, input.sectionId) : undefined,
              inArray(studentDraftRows.page, input.replacePages),
              keep.length > 0 ? sql`${studentDraftRows.id} not in ${keep}` : undefined,
            ),
          );
      }
      if (upserts.length === 0) return;

      // A row id from another school must not be taken over.
      const existing = await tx
        .select({ id: studentDraftRows.id, schoolId: studentDraftRows.schoolId })
        .from(studentDraftRows)
        .where(inArray(studentDraftRows.id, upserts.map((u) => u.id)));
      if (existing.some((e) => e.schoolId !== schoolId)) {
        throw refuse("NOT_FOUND", "That draft row is not in this school.");
      }
      const all = upserts.map((u) => {
        const values: Record<string, string> = {};
        for (const [k, v] of Object.entries(u.values)) if (v.trim()) values[k] = v;
        return {
          id: u.id,
          organizationId: scope.organizationId,
          schoolId,
          academicYearId: input.academicYearId,
          classId: input.classId,
          createdBy: actorUserId,
          sectionId: u.sectionId,
          position: u.position,
          page: u.page ?? null,
          line: u.line ?? null,
          missingLine: u.missingLine ?? false,
          values,
          // A field stays unsure while it still holds the chatbot's ?.
          unsure: (u.unsure ?? []).filter((k) => (values[k] ?? "").includes("?")),
          notSameAs: u.notSameAs ?? [],
          saveError: null,
          updatedBy: actorUserId,
        };
      });
      // One statement per 200 rows, not one per row (an import sends hundreds).
      const fresh = (col: string) => sql.raw(`excluded."${col}"`);
      for (let i = 0; i < all.length; i += 200) {
        await tx
          .insert(studentDraftRows)
          .values(all.slice(i, i + 200))
          .onConflictDoUpdate({
            target: studentDraftRows.id,
            set: {
              sectionId: fresh("section_id"),
              position: fresh("position"),
              page: fresh("page"),
              line: fresh("line"),
              missingLine: fresh("missing_line"),
              values: fresh("values"),
              unsure: fresh("unsure"),
              notSameAs: fresh("not_same_as"),
              saveError: sql`null`,
              updatedBy: fresh("updated_by"),
            },
          });
      }
    });
    return this.sheet(scope, {
      academicYearId: input.academicYearId,
      classId: input.classId,
      sectionId: input.sectionId,
    });
  }

  // -------------------------------------------------------------------------
  // Save
  // -------------------------------------------------------------------------

  /** Admits every ready row (or the ones named) through the admit flow's save. */
  async save(
    scope: DataScope,
    actorUserId: string,
    input: DraftTargetInput & { rowIds?: string[] },
  ): Promise<DraftSaveOutput> {
    const sheet = await this.sheet(scope, input);
    const { schoolId } = await this.year(scope, input.academicYearId);
    const wanted = input.rowIds ? new Set(input.rowIds) : null;
    const ready = sheet.rows.filter((r) => r.ready && (!wanted || wanted.has(r.id)));

    // Families already here: a saved child whose guardian phone is one of them is a sibling.
    const phones = ready
      .map((r) => readPhone(r.values.phone ?? ""))
      .filter((p): p is string => p !== null);
    const known = phones.length
      ? await db
          .select({ phone: guardians.phone })
          .from(guardians)
          .where(and(eq(guardians.organizationId, scope.organizationId), inArray(guardians.phone, phones)))
      : [];
    const knownPhones = new Set(known.map((k) => k.phone));

    const out: DraftSaveOutput = { saved: [], failed: [], siblings: 0 };
    // Several families at once (each admit is many round trips to the
    // database); one family's children in order, so siblings share one
    // guardian. Admission numbers are already locked per school.
    const families = new Map<string, typeof ready>();
    for (const row of ready) {
      const key = readPhone(row.values.phone ?? "") ?? row.id;
      families.set(key, [...(families.get(key) ?? []), row]);
    }
    const queue = [...families.values()];
    const worker = async () => {
      for (let family = queue.shift(); family; family = queue.shift()) {
        for (const row of family) await saveOne(row);
      }
    };
    // Blank numbers are given out first, in sheet order, so the admits don't
    // queue on the school's number lock.
    const blank = ready.filter((r) => !(r.values.admissionNumber ?? "").trim());
    const numbers = blank.length > 1 ? await admissionService.nextNumbers(scope, blank.length) : null;
    const numberOf = new Map(numbers ? blank.map((r, i) => [r.id, numbers[i]!]) : []);

    const saveOne = async (row: (typeof ready)[number]) => {
      const { row: read } = readRow(row.values as DraftValues, row.unsure);
      if (!read) return;
      try {
        const admit = admitInputOf(read, {
          academicYearId: input.academicYearId,
          classId: input.classId,
          sectionId: row.sectionId,
        });
        const given = numberOf.get(row.id);
        if (given) admit.student = { ...admit.student, admissionNumber: given };
        const result = await admissionService.admit(scope, actorUserId, admit);
        await db
          .delete(studentDraftRows)
          .where(and(eq(studentDraftRows.id, row.id), eq(studentDraftRows.schoolId, schoolId)));
        if (read.guardian && knownPhones.has(read.guardian.phone)) out.siblings += 1;
        if (read.guardian) knownPhones.add(read.guardian.phone);
        out.saved.push({
          rowId: row.id,
          studentId: result.student.id,
          admissionNumber: result.student.admissionNumber,
          sectionId: row.sectionId,
          name: `${result.student.firstName} ${result.student.lastName}`,
        });
      } catch (error) {
        const message = sayWhy(error);
        await db
          .update(studentDraftRows)
          .set({ saveError: message })
          .where(and(eq(studentDraftRows.id, row.id), eq(studentDraftRows.schoolId, schoolId)));
        out.failed.push({ rowId: row.id, message });
      }
    };
    await Promise.all(Array.from({ length: Math.min(SAVE_AT_ONCE, queue.length) }, worker));
    // Back in sheet order.
    const at = new Map(ready.map((r, i) => [r.id, i]));
    out.saved.sort((a, b) => at.get(a.rowId)! - at.get(b.rowId)!);
    out.failed.sort((a, b) => at.get(a.rowId)! - at.get(b.rowId)!);
    return out;
  }

  // -------------------------------------------------------------------------
  // Saved students in the same sheet
  // -------------------------------------------------------------------------

  private async sectionOf(scope: DataScope, academicYearId: string, sectionId: string) {
    const { schoolId } = await this.year(scope, academicYearId);
    const [section] = await db
      .select({
        id: sections.id,
        name: sections.name,
        classId: classes.id,
        className: classes.name,
      })
      .from(sections)
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(
        and(
          eq(sections.id, sectionId),
          eq(sections.schoolId, schoolId),
          eq(sections.academicYearId, academicYearId),
        ),
      );
    if (!section) throw refuse("NOT_FOUND", "That section is not in this session.");
    return { schoolId, section };
  }

  async savedSheet(scope: DataScope, academicYearId: string, sectionId: string): Promise<SavedSheet> {
    const { schoolId, section } = await this.sectionOf(scope, academicYearId, sectionId);
    const rows = await db
      .select({
        student: students,
        enrollmentId: studentEnrollments.id,
        rollNumber: studentEnrollments.rollNumber,
        isNewAdmission: studentEnrollments.isNewAdmission,
        photoObjectId: studentPhotos.objectId,
      })
      .from(studentEnrollments)
      .innerJoin(students, eq(students.id, studentEnrollments.studentId))
      .leftJoin(studentPhotos, eq(studentPhotos.studentId, students.id))
      .where(
        and(
          eq(studentEnrollments.schoolId, schoolId),
          eq(studentEnrollments.academicYearId, academicYearId),
          eq(studentEnrollments.sectionId, sectionId),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
        ),
      )
      .orderBy(asc(students.firstName), asc(students.lastName));

    const ids = rows.map((r) => r.student.id);
    const family = ids.length
      ? await db
          .select({
            studentId: studentGuardians.studentId,
            guardianId: guardians.id,
            firstName: guardians.firstName,
            lastName: guardians.lastName,
            phone: guardians.phone,
            whatsappPhone: guardians.whatsappPhone,
            relation: studentGuardians.relation,
            isPrimary: studentGuardians.isPrimary,
          })
          .from(studentGuardians)
          .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
          .where(and(inArray(studentGuardians.studentId, ids), isNull(studentGuardians.endedOn)))
      : [];
    const guardianOf = new Map<string, (typeof family)[number]>();
    for (const g of family) {
      const had = guardianOf.get(g.studentId);
      if (!had || (g.isPrimary && !had.isPrimary)) guardianOf.set(g.studentId, g);
    }
    const photos = await storageService.imageRefs(
      scope.organizationId,
      rows.map((r) => r.photoObjectId),
    );

    return {
      sectionId: section.id,
      sectionName: section.name,
      classId: section.classId,
      className: section.className,
      rows: rows.map((r) => {
        const s = r.student;
        const g = guardianOf.get(s.id);
        const values: Record<string, string> = {};
        const put = (k: DraftFieldKey, v: string | null | undefined) => {
          if (v) values[k] = v;
        };
        put("name", [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" "));
        put("admissionNumber", s.admissionNumber);
        put("dateOfBirth", showDate(s.dateOfBirth));
        put("gender", GENDER_SHOW[s.gender as keyof typeof GENDER_SHOW]);
        put("admissionDate", s.admissionDate ? showDate(s.admissionDate) : null);
        put("isNewAdmission", r.isNewAdmission === null ? null : r.isNewAdmission ? "Yes" : "No");
        put("rollNumber", r.rollNumber);
        put("address", s.addressLine1);
        put("bloodGroup", s.bloodGroup ? s.bloodGroup.replace("_positive", "+").replace("_negative", "-").toUpperCase() : null);
        put("religion", s.religion);
        put("category", s.category);
        put("motherTongue", s.motherTongue);
        put("aadhaarNumber", s.aadhaarNumber);
        put("email", s.email);
        put("city", s.city);
        put("state", s.state);
        put("pincode", s.pincode);
        put("medicalConditions", s.medicalConditions);
        put("emergencyContactName", s.emergencyContactName);
        put("emergencyContactPhone", s.emergencyContactPhone);
        if (g) {
          put("guardianName", [g.firstName, g.lastName].filter(Boolean).join(" "));
          put("relation", RELATION_SHOW[g.relation as keyof typeof RELATION_SHOW]);
          put("phone", g.phone);
          put("whatsappPhone", g.whatsappPhone);
        }
        return {
          studentId: s.id,
          enrollmentId: r.enrollmentId,
          values,
          photo: r.photoObjectId ? (photos.get(r.photoObjectId) ?? null) : null,
          guardianId: g?.guardianId ?? null,
        };
      }),
    };
  }

  /**
   * Writes a saved sheet's edits, each through the service that owns it, and
   * admits the rows typed at the bottom. One student's refusal doesn't stop the rest.
   */
  async updateSaved(scope: DataScope, actorUserId: string, input: SavedUpdateInput): Promise<SavedUpdateOutput> {
    const { schoolId, section } = await this.sectionOf(scope, input.academicYearId, input.sectionId);
    const out: SavedUpdateOutput = { updated: 0, added: [], failed: [] };
    const changes = input.changes ?? [];
    const ids = changes.map((c) => c.studentId);
    const enrolled = ids.length
      ? await db
          .select({ studentId: studentEnrollments.studentId, enrollmentId: studentEnrollments.id })
          .from(studentEnrollments)
          .where(
            and(
              eq(studentEnrollments.schoolId, schoolId),
              eq(studentEnrollments.academicYearId, input.academicYearId),
              eq(studentEnrollments.sectionId, input.sectionId),
              inArray(studentEnrollments.studentId, ids),
            ),
          )
      : [];
    const enrollmentOf = new Map(enrolled.map((e) => [e.studentId, e.enrollmentId]));

    for (const change of changes) {
      const enrollmentId = enrollmentOf.get(change.studentId);
      if (!enrollmentId) {
        out.failed.push({ studentId: change.studentId, key: null, message: "Not in this section any more." });
        continue;
      }
      try {
        const v = change.values as DraftValues;
        const patch: UpdateStudentInput = {};
        const has = (k: DraftFieldKey) => Object.prototype.hasOwnProperty.call(v, k);
        const text = (k: DraftFieldKey) => (v[k] ?? "").trim();
        const bad = (msg: string) => {
          throw refuse("BAD_REQUEST", msg);
        };
        if (has("name")) {
          const n = splitName(text("name"));
          if (!n.firstName || !n.lastName) bad("Write a first and a last name.");
          patch.firstName = n.firstName;
          patch.middleName = n.middleName;
          patch.lastName = n.lastName!;
        }
        if (has("dateOfBirth")) {
          const d = readDate(text("dateOfBirth"));
          if (!d) bad(`Birth date "${text("dateOfBirth")}" isn't a date.`);
          patch.dateOfBirth = d!;
        }
        if (has("gender")) {
          const g = readGender(text("gender"));
          if (!g) bad("Gender: use Boy or Girl.");
          patch.gender = g!;
        }
        if (has("admissionDate")) {
          const raw = text("admissionDate");
          const d = raw ? readDate(raw) : null;
          if (raw && !d) bad(`Admission date "${raw}" isn't a date.`);
          patch.admissionDate = d ?? undefined;
        }
        if (has("bloodGroup")) {
          const raw = text("bloodGroup");
          const b = raw ? readBloodGroup(raw) : null;
          if (raw && !b) bad(`Blood group "${raw}" isn't one we know.`);
          patch.bloodGroup = b;
        }
        if (has("emergencyContactPhone")) {
          const raw = text("emergencyContactPhone");
          const p = raw ? readPhone(raw) : null;
          if (raw && !p) bad("Emergency phone isn't 10 digits.");
          patch.emergencyContactPhone = p;
        }
        const plain: [DraftFieldKey, keyof UpdateStudentInput][] = [
          ["address", "addressLine1"],
          ["religion", "religion"],
          ["category", "category"],
          ["motherTongue", "motherTongue"],
          ["aadhaarNumber", "aadhaarNumber"],
          ["email", "email"],
          ["city", "city"],
          ["state", "state"],
          ["pincode", "pincode"],
          ["medicalConditions", "medicalConditions"],
          ["emergencyContactName", "emergencyContactName"],
        ];
        for (const [k, col] of plain) {
          if (has(k)) (patch as Record<string, string | null>)[col] = text(k) || null;
        }
        if (Object.keys(patch).length > 0) {
          const updated = await studentService.updateStudent(scope, change.studentId, patch);
          if (!updated) bad("Student not found.");
        }
        if (has("rollNumber")) {
          await enrollmentService.updateEnrollment(scope, enrollmentId, {
            rollNumber: text("rollNumber") || null,
          });
        }
        if (has("guardianName") || has("phone") || has("whatsappPhone") || has("relation")) {
          await this.writeGuardian(scope, actorUserId, change.studentId, v);
        }
        out.updated += 1;
      } catch (error) {
        out.failed.push({ studentId: change.studentId, key: null, message: sayWhy(error) });
      }
    }

    for (const row of input.added ?? []) {
      const { row: read, problems } = readRow(row.values as DraftValues);
      if (!read) {
        out.failed.push({
          studentId: null,
          key: row.key,
          message: problems.find((p) => p.blocks)?.message ?? "Can't save this row.",
        });
        continue;
      }
      try {
        const result = await admissionService.admit(
          scope,
          actorUserId,
          admitInputOf(read, {
            academicYearId: input.academicYearId,
            classId: section.classId,
            sectionId: input.sectionId,
          }),
        );
        out.added.push({ key: row.key, studentId: result.student.id, admissionNumber: result.student.admissionNumber });
      } catch (error) {
        out.failed.push({ studentId: null, key: row.key, message: sayWhy(error) });
      }
    }
    return out;
  }

  /** The sheet's guardian cells: corrects the primary guardian, or adds one. */
  private async writeGuardian(scope: DataScope, actorUserId: string, studentId: string, v: DraftValues) {
    const [current] = await db
      .select({
        guardianId: guardians.id,
        firstName: guardians.firstName,
        lastName: guardians.lastName,
        phone: guardians.phone,
        relation: studentGuardians.relation,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .where(and(eq(studentGuardians.studentId, studentId), isNull(studentGuardians.endedOn)))
      .orderBy(sql`${studentGuardians.isPrimary} desc`)
      .limit(1);

    const nameRaw = v.guardianName !== undefined ? v.guardianName.trim() : null;
    const phoneRaw = v.phone !== undefined ? v.phone.trim() : null;
    const phone = phoneRaw ? readPhone(phoneRaw) : null;
    if (phoneRaw && !phone) throw refuse("BAD_REQUEST", "Phone isn't 10 digits.");
    // A cleared WhatsApp cell means WhatsApp is back on the phone (null).
    const whatsappRaw = v.whatsappPhone !== undefined ? v.whatsappPhone.trim() : undefined;
    const whatsapp = whatsappRaw ? readPhone(whatsappRaw) : null;
    if (whatsappRaw && !whatsapp) throw refuse("BAD_REQUEST", "WhatsApp isn't 10 digits.");
    const relation = v.relation !== undefined && v.relation.trim() ? readRelation(v.relation) : null;
    if (v.relation !== undefined && v.relation.trim() && !relation) {
      throw refuse("BAD_REQUEST", "Relation isn't one we know.");
    }
    const name = nameRaw ? splitName(nameRaw) : null;

    if (current) {
      await guardianService.updateGuardian(scope, actorUserId, {
        studentId,
        guardianId: current.guardianId,
        ...(name
          ? {
              firstName: name.middleName ? `${name.firstName} ${name.middleName}` : name.firstName,
              lastName: name.lastName,
            }
          : {}),
        ...(phone ? { phone } : {}),
        ...(whatsappRaw !== undefined ? { whatsappPhone: whatsapp } : {}),
        ...(relation ? { relation } : {}),
      });
      return;
    }
    if (!name || !phone) {
      throw refuse("BAD_REQUEST", "A new guardian needs a name and a phone.");
    }
    await guardianService.addGuardian(scope, actorUserId, {
      studentId,
      firstName: name.middleName ? `${name.firstName} ${name.middleName}` : name.firstName,
      lastName: name.lastName,
      relation: relation ?? "father",
      phone,
      whatsappPhone: whatsapp,
      isPrimary: true,
      isEmergencyContact: true,
      canAccessPortal: true,
    });
  }
}

export const studentDraftService = new StudentDraftService();

