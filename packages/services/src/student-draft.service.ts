import { requireSchoolId } from "./academic.service";
import { admissionService, type AdmitItem } from "./admission.service";
import { ENROLLED_STATUSES } from "./enrollment-status";
import { enrollmentService } from "./enrollment.service";
import { feesBillingService } from "./fees-billing.service";
import { guardianService } from "./guardian.service";
import { inHalves } from "./in-halves";
import { refuse, ServiceRefusal } from "./service-error";
import { buildTemplate, readFile } from "./student-draft-excel";
import { storageService } from "./storage.service";
import { studentService } from "./student.service";
import { invalidateUserAuthCache, type DataScope } from "@repo/authz";
import type {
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
  readYesNo,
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
  studentFeeAssignments,
  studentGuardians,
  studentPhotos,
  students,
  user,
} from "@repo/db/schema";
import { and, asc, count, eq, inArray, isNull, sql } from "drizzle-orm";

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

/** X100 and x100 are one admission number. */
const numberKey = (values: DraftValues) => (values.admissionNumber ?? "").trim().toLowerCase();

function admitItemOf(key: string, read: ReadRow, sectionId: string): AdmitItem {
  return {
    key,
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
    sectionId,
    rollNumber: read.rollNumber,
    isNewAdmission: read.isNewAdmission,
    guardian: read.guardian
      ? {
          firstName: read.guardian.firstName,
          lastName: read.guardian.lastName,
          relation: read.guardian.relation,
          phone: read.guardian.phone,
          whatsappPhone: read.guardian.whatsappPhone,
          isPrimary: true,
          isEmergencyContact: true,
          canAccessPortal: true,
        }
      : null,
  };
}

/** Saved students corrected in one save. */
const EDIT_GROUP = 50;
/** Families whose phone changes, side by side; the pool is 10, so leave room for the rest. */
const FAMILIES_AT_ONCE = 4;
const GUARDIAN_CELLS = ["guardianName", "phone", "whatsappPhone", "relation"] as const;

/** A saved sheet's changed cells as a student correction. Refuses what can't be read. */
function studentPatchOf(v: DraftValues): UpdateStudentInput {
  const patch: UpdateStudentInput = {};
  const has = (k: DraftFieldKey) => Object.prototype.hasOwnProperty.call(v, k);
  const text = (k: DraftFieldKey) => (v[k] ?? "").trim();
  const bad = (msg: string) => {
    throw refuse("BAD_REQUEST", msg);
  };
  // It has its own correction on the profile; dropping it here would look saved.
  if (has("admissionNumber")) bad("Admission number can't be changed here. Open the student to change it.");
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
  if (has("aadhaarNumber")) {
    const digits = text("aadhaarNumber").replace(/\s/g, "");
    if (digits && !/^\d{12}$/.test(digits)) bad("Aadhaar isn't 12 digits.");
    patch.aadhaarNumber = digits || null;
  }
  const plain: [DraftFieldKey, keyof UpdateStudentInput][] = [
    ["address", "addressLine1"],
    ["religion", "religion"],
    ["category", "category"],
    ["motherTongue", "motherTongue"],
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
  return patch;
}

/** The sheet's guardian cells, read. A cell left alone is undefined. */
function guardianCellsOf(v: DraftValues) {
  const phoneRaw = v.phone?.trim();
  const phone = phoneRaw ? readPhone(phoneRaw) : null;
  if (phoneRaw && !phone) throw refuse("BAD_REQUEST", "Phone isn't 10 digits.");
  // A cleared WhatsApp cell means WhatsApp is back on the phone (null).
  const whatsappRaw = v.whatsappPhone?.trim();
  const whatsapp = whatsappRaw ? readPhone(whatsappRaw) : null;
  if (whatsappRaw && !whatsapp) throw refuse("BAD_REQUEST", "WhatsApp isn't 10 digits.");
  const relationRaw = v.relation?.trim();
  const relation = relationRaw ? readRelation(relationRaw) : null;
  if (relationRaw && !relation) throw refuse("BAD_REQUEST", "Relation isn't one we know.");
  const nameRaw = v.guardianName?.trim();
  const name = nameRaw ? splitName(nameRaw) : null;
  return {
    name: name
      ? {
          firstName: name.middleName ? `${name.firstName} ${name.middleName}` : name.firstName,
          lastName: name.lastName,
        }
      : null,
    phone,
    whatsapp: whatsappRaw === undefined ? undefined : whatsapp,
    relation,
  };
}

/** A guardian for a child who has none, from the sheet's cells. */
function newGuardianOf(cells: ReturnType<typeof guardianCellsOf>) {
  if (!cells.name || !cells.phone) {
    throw refuse("BAD_REQUEST", "A new guardian needs a name and a phone.");
  }
  return {
    ...cells.name,
    relation: cells.relation ?? ("father" as const),
    phone: cells.phone,
    whatsappPhone: cells.whatsapp ?? null,
    isPrimary: true,
    isEmergencyContact: true,
    canAccessPortal: true,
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
      .map((v) => numberKey(v.row.values as DraftValues))
      .filter(Boolean);
    if (numbers.length > 0) {
      const taken = await db
        .select({ n: students.admissionNumber, first: students.firstName, last: students.lastName })
        .from(students)
        .where(
          and(
            eq(students.organizationId, scope.organizationId),
            eq(students.schoolId, schoolId),
            inArray(sql`lower(trim(${students.admissionNumber}))`, numbers),
          ),
        );
      const takenBy = new Map(taken.map((t) => [t.n.trim().toLowerCase(), `${t.first} ${t.last}`]));
      const inDrafts = await db
        .select({
          id: studentDraftRows.id,
          n: sql<string>`lower(trim(${studentDraftRows.values}->>'admissionNumber'))`,
        })
        .from(studentDraftRows)
        .where(
          and(
            eq(studentDraftRows.schoolId, schoolId),
            eq(studentDraftRows.academicYearId, academicYearId),
            inArray(sql<string>`lower(trim(${studentDraftRows.values}->>'admissionNumber'))`, numbers),
          ),
        );
      for (const v of views) {
        const n = ((v.row.values as DraftValues).admissionNumber ?? "").trim();
        if (!n || v.row.missingLine) continue;
        const owner = takenBy.get(n.toLowerCase());
        if (owner) {
          v.problems.push({
            kind: "number_taken",
            field: "admissionNumber",
            message: `Adm. no ${n} is ${owner}'s`,
            blocks: true,
          });
        } else if (inDrafts.filter((d) => d.n === n.toLowerCase()).length > 1) {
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
    const readOf = new Map(
      ready.flatMap((row) => {
        const { row: read } = readRow(row.values as DraftValues, row.unsure);
        return read ? [[row.id, { row, read }] as const] : [];
      }),
    );
    const mine = (ids: string[]) =>
      and(inArray(studentDraftRows.id, ids), eq(studentDraftRows.schoolId, schoolId));
    const done = await admissionService.admitMany(
      scope,
      actorUserId,
      { academicYearId: input.academicYearId, classId: input.classId },
      [...readOf.values()].map(({ row, read }) => admitItemOf(row.id, read, row.sectionId)),
      // A row leaves the draft in the save that admits it, so two people pressing
      // Save at once can't admit the same child twice.
      async (tx, ids) => {
        const rows = await tx.delete(studentDraftRows).where(mine(ids)).returning({ id: studentDraftRows.id });
        return new Set(rows.map((r) => r.id));
      },
    );
    for (const { key, student } of done.saved) {
      const { row, read } = readOf.get(key)!;
      if (read.guardian && knownPhones.has(read.guardian.phone)) out.siblings += 1;
      if (read.guardian) knownPhones.add(read.guardian.phone);
      out.saved.push({
        rowId: key,
        studentId: student.id,
        admissionNumber: student.admissionNumber,
        sectionId: row.sectionId,
        name: `${student.firstName} ${student.lastName}`,
      });
    }
    for (const { key, error } of done.failed) {
      const message = sayWhy(error);
      await db.update(studentDraftRows).set({ saveError: message }).where(mine([key]));
      out.failed.push({ rowId: key, message });
    }
    for (const key of done.gone) {
      out.failed.push({ rowId: key, message: "Somebody else saved or removed this row just now." });
    }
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

    // A student stops at the first thing that can't be saved, as before; what was
    // saved for them earlier stays, and everybody else goes on (ADR-125).
    const stopped = new Set<string>();
    const stop = (studentId: string, message: string) => {
      stopped.add(studentId);
      out.failed.push({ studentId, key: null, message });
    };
    const has = (v: DraftValues, k: DraftFieldKey) => Object.prototype.hasOwnProperty.call(v, k);
    const going = () => changes.filter((c) => !stopped.has(c.studentId));

    const patches: { studentId: string; patch: UpdateStudentInput }[] = [];
    for (const change of changes) {
      if (!enrollmentOf.has(change.studentId)) {
        stop(change.studentId, "Not in this section any more.");
        continue;
      }
      try {
        const patch = studentPatchOf(change.values as DraftValues);
        if (Object.keys(patch).length > 0) patches.push({ studentId: change.studentId, patch });
      } catch (error) {
        stop(change.studentId, sayWhy(error));
      }
    }
    await inHalves(
      patches,
      EDIT_GROUP,
      (group) => studentService.updateStudents(scope, group),
      (p, error) => stop(p.studentId, sayWhy(error)),
    );

    const rolls = going().filter((c) => has(c.values as DraftValues, "rollNumber"));
    if (rolls.length > 0) {
      try {
        const refused = await enrollmentService.setRollNumbers(
          scope,
          input.sectionId,
          rolls.map((c) => ({
            enrollmentId: enrollmentOf.get(c.studentId)!,
            rollNumber: ((c.values as DraftValues).rollNumber ?? "").trim() || null,
          })),
        );
        for (const c of rolls) {
          const message = refused.get(enrollmentOf.get(c.studentId)!);
          if (message) stop(c.studentId, message);
        }
      } catch (error) {
        for (const c of rolls) stop(c.studentId, sayWhy(error));
      }
    }

    await this.writeNewAdmissions(
      scope,
      input.academicYearId,
      going()
        .filter((c) => has(c.values as DraftValues, "isNewAdmission"))
        .map((c) => ({
          studentId: c.studentId,
          enrollmentId: enrollmentOf.get(c.studentId)!,
          raw: ((c.values as DraftValues).isNewAdmission ?? "").trim(),
        })),
      stop,
    );

    await this.writeGuardians(
      scope,
      actorUserId,
      going()
        .filter((c) => GUARDIAN_CELLS.some((k) => has(c.values as DraftValues, k)))
        .map((c) => ({ studentId: c.studentId, values: c.values as DraftValues })),
      stop,
    );
    out.updated = changes.length - stopped.size;
    const place = new Map(changes.map((c, i) => [c.studentId, i]));
    out.failed.sort((a, b) => place.get(a.studentId!)! - place.get(b.studentId!)!);

    const items: AdmitItem[] = [];
    for (const row of input.added ?? []) {
      const { row: read, problems } = readRow(row.values as DraftValues);
      if (read) {
        items.push(admitItemOf(row.key, read, input.sectionId));
        continue;
      }
      out.failed.push({
        studentId: null,
        key: row.key,
        message: problems.find((p) => p.blocks)?.message ?? "Can't save this row.",
      });
    }
    const done = await admissionService.admitMany(
      scope,
      actorUserId,
      { academicYearId: input.academicYearId, classId: section.classId },
      items,
    );
    for (const { key, student } of done.saved) {
      out.added.push({ key, studentId: student.id, admissionNumber: student.admissionNumber });
    }
    for (const { key, error } of done.failed) out.failed.push({ studentId: null, key, message: sayWhy(error) });
    return out;
  }

  /**
   * The sheet's New admission cells. Not billed yet: the answer is stored for when
   * they are. Billed already: it decides their fees, so it goes through the fee
   * page's own change, student by student.
   */
  private async writeNewAdmissions(
    scope: DataScope,
    academicYearId: string,
    rows: { studentId: string; enrollmentId: string; raw: string }[],
    stop: (studentId: string, message: string) => void,
  ) {
    if (rows.length === 0) return;
    const billed = await db
      .select({ id: studentFeeAssignments.id, studentId: studentFeeAssignments.studentId })
      .from(studentFeeAssignments)
      .where(
        and(
          eq(studentFeeAssignments.academicYearId, academicYearId),
          inArray(studentFeeAssignments.studentId, rows.map((r) => r.studentId)),
        ),
      );
    const billedOf = new Map(billed.map((b) => [b.studentId, b.id]));
    const plain = new Map<boolean | null, string[]>();
    for (const row of rows) {
      const isNew = row.raw ? readYesNo(row.raw) : null;
      if (row.raw && isNew === null) {
        stop(row.studentId, `New admission "${row.raw}": use Yes or No.`);
        continue;
      }
      const assignmentId = billedOf.get(row.studentId);
      if (!assignmentId) {
        plain.set(isNew, [...(plain.get(isNew) ?? []), row.enrollmentId]);
        continue;
      }
      if (isNew === null) {
        stop(row.studentId, "New admission: this student is billed already, so choose Yes or No.");
        continue;
      }
      try {
        await feesBillingService.setNewStudent(scope, assignmentId, isNew);
      } catch (error) {
        stop(row.studentId, sayWhy(error));
      }
    }
    for (const [isNewAdmission, ids] of plain) {
      await db.update(studentEnrollments).set({ isNewAdmission }).where(inArray(studentEnrollments.id, ids));
    }
  }

  /**
   * The sheet's guardian cells: corrects the primary guardian, or adds one.
   * Corrections that keep the phone, and guardians for children who never had
   * one, are saved in groups. A changed phone moves the family's sign-in, so it
   * goes through `updateGuardian`, a few families at a time.
   */
  private async writeGuardians(
    scope: DataScope,
    actorUserId: string,
    rows: { studentId: string; values: DraftValues }[],
    stop: (studentId: string, message: string) => void,
  ) {
    if (rows.length === 0) return;
    const ids = rows.map((r) => r.studentId);
    const [links, kids] = await Promise.all([
      db
        .select({
          relationId: studentGuardians.id,
          studentId: studentGuardians.studentId,
          guardianId: guardians.id,
          phone: guardians.phone,
          isPrimary: studentGuardians.isPrimary,
          endedOn: studentGuardians.endedOn,
        })
        .from(studentGuardians)
        .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
        .where(inArray(studentGuardians.studentId, ids)),
      db
        .select({ id: students.id, firstName: students.firstName, lastName: students.lastName, status: students.status })
        .from(students)
        .where(inArray(students.id, ids)),
    ]);
    const currentOf = new Map<string, (typeof links)[number]>();
    for (const l of links) {
      if (l.endedOn) continue;
      const had = currentOf.get(l.studentId);
      if (!had || (l.isPrimary && !had.isPrimary)) currentOf.set(l.studentId, l);
    }
    const everHad = new Set(links.map((l) => l.studentId));
    const kidOf = new Map(kids.map((k) => [k.id, k]));

    type Cells = ReturnType<typeof guardianCellsOf>;
    const same: { studentId: string; current: (typeof links)[number]; cells: Cells }[] = [];
    const first: { studentId: string; cells: Cells }[] = [];
    // A guardian whose phone changes for one child: all their children's edits go
    // the one-child way, in the sheet's order; different families side by side.
    const moving = new Set(
      rows.flatMap(({ studentId, values }) => {
        const current = currentOf.get(studentId);
        const phone = readPhone(values.phone ?? "");
        return current && phone && phone !== current.phone ? [current.guardianId] : [];
      }),
    );
    const alone = new Map<string, { studentId: string; cells: Cells }[]>();
    for (const row of rows) {
      try {
        const cells = guardianCellsOf(row.values);
        const current = currentOf.get(row.studentId);
        const one = { studentId: row.studentId, cells };
        if (current && !moving.has(current.guardianId)) {
          same.push({ ...one, current });
        } else if (!current && !everHad.has(row.studentId) && kidOf.get(row.studentId)?.status === "active") {
          newGuardianOf(cells);
          first.push(one);
        } else {
          const key = current?.guardianId ?? cells.phone ?? row.studentId;
          alone.set(key, [...(alone.get(key) ?? []), one]);
        }
      } catch (error) {
        stop(row.studentId, sayWhy(error));
      }
    }

    await inHalves(
      same,
      EDIT_GROUP,
      (group) =>
        guardianService.correctMany(
          group.map(({ current, cells }) => ({
            relationId: current.relationId,
            guardianId: current.guardianId,
            phone: current.phone,
            ...(cells.name ?? {}),
            ...(cells.whatsapp !== undefined ? { whatsappPhone: cells.whatsapp } : {}),
            ...(cells.relation ? { relation: cells.relation } : {}),
          })),
        ),
      (r, error) => stop(r.studentId, sayWhy(error)),
    );
    await inHalves(
      first,
      EDIT_GROUP,
      async (group) => {
        const logins = await db.transaction((tx) =>
          guardianService.addFirstGuardians(
            tx,
            scope,
            actorUserId,
            group.map((g) => ({ student: kidOf.get(g.studentId)!, guardian: newGuardianOf(g.cells) })),
          ),
        );
        await Promise.all(logins.map((id) => invalidateUserAuthCache(id)));
      },
      // Something is there already (an old sign-in link): the one-child way copes.
      (r) => alone.set(r.studentId, [r]),
    );

    const families = [...alone.values()];
    const worker = async () => {
      for (let family = families.shift(); family; family = families.shift()) {
        for (const { studentId, cells } of family) {
          try {
            const current = currentOf.get(studentId);
            if (current) {
              await guardianService.updateGuardian(scope, actorUserId, {
                studentId,
                guardianId: current.guardianId,
                ...(cells.name ?? {}),
                ...(cells.phone ? { phone: cells.phone } : {}),
                ...(cells.whatsapp !== undefined ? { whatsappPhone: cells.whatsapp } : {}),
                ...(cells.relation ? { relation: cells.relation } : {}),
              });
            } else {
              await guardianService.addGuardian(scope, actorUserId, { studentId, ...newGuardianOf(cells) });
            }
          } catch (error) {
            stop(studentId, sayWhy(error));
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(FAMILIES_AT_ONCE, families.length) }, worker));
  }
}

export const studentDraftService = new StudentDraftService();

