import {
  planAdmitCards,
  type AdmitCardDocument,
  type AdmitCardDocumentInput,
  type AdmitCardList,
  type AdmitFeeVisibility,
  type AdmitPaper,
  type AdmitStudentDues,
} from "@repo/contracts";
import { scopeWhere, type DataScope, type ScopeColumns } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  examSubjectSchedules,
  exams,
  feeHeads,
  feeInstallments,
  guardians,
  openingBalances,
  schools,
  sections,
  studentEnrollments,
  studentGuardians,
  studentPhotos,
  students,
  subjects,
  terms,
} from "@repo/db/schema";
import { and, asc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import QRCode from "qrcode";
import { requireSchoolId } from "./academic.service";
import { renderAdmitCards, type AdmitCardStudent } from "./admit-card-documents/render";
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import { env } from "./env";
import { dueLabel, fileNameOf } from "./fee-documents/html";
import { upiLink } from "./fee-documents/notices";
import { feeDocumentsService } from "./fee-documents.service";
import { fromCents, toCents } from "./fees-maths";
import { idCardPrintService } from "./id-card-print.service";
import { refuse } from "./service-error";
import { storageService } from "./storage.service";

/**
 * ADMIT CARDS (ADR-077). One exam, one class, one section or all of them.
 *
 * The scope is the node the caller addressed (class or section), so a class
 * teacher reads their own section and nothing wider. Dues are worked out on
 * every read, as of a day the caller picks: open dues falling due by that day,
 * plus open previous-session dues. Nothing is stored or released by hand.
 *
 * How much of the fee picture shows depends on the caller: amounts with
 * `fee_report:read`, a yes/no with `fee_payment:read`, nothing otherwise.
 * Notices and the amount-on-card line need amounts.
 */

const ENROLLMENT_SCOPE: ScopeColumns = {
  organizationId: studentEnrollments.organizationId,
  schoolId: studentEnrollments.schoolId,
  classId: studentEnrollments.classId,
  sectionId: studentEnrollments.sectionId,
};

/** One class is a few hundred students at most; this only guards an unbounded read. */
const MAX_STUDENTS = 600;

const OPEN_DUE = sql`${feeInstallments.paymentStatus} IN ('unpaid', 'partial')`;
const BALANCE = sql`(${feeInstallments.netAmount} - ${feeInstallments.paidAmount})`;
const OPENING_OPEN = sql`${openingBalances.status} IN ('unpaid', 'partial')`;
const OPENING_BALANCE = sql`(${openingBalances.amount} - ${openingBalances.paidAmount})`;

type ListTarget = { examId: string; duesAsOf?: string };

/** "12" before "9" is wrong for roll numbers; numbers first, then the rest by text. */
const rollOrder = (a: string | null, b: string | null) => {
  const na = Number(a);
  const nb = Number(b);
  if (a && b && Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  if (!a) return b ? 1 : 0;
  if (!b) return -1;
  return a.localeCompare(b, undefined, { numeric: true });
};

export class AdmitCardService {
  /** The exam in this branch, or a refusal. */
  private async exam(scope: DataScope, examId: string) {
    const schoolId = requireSchoolId(scope);
    const [row] = await db
      .select({
        id: exams.id,
        name: exams.name,
        academicYearId: exams.academicYearId,
        termName: terms.name,
        sessionName: academicYears.name,
      })
      .from(exams)
      .leftJoin(terms, eq(terms.id, exams.termId))
      .innerJoin(academicYears, eq(academicYears.id, exams.academicYearId))
      .where(
        and(
          eq(exams.id, examId),
          eq(exams.schoolId, schoolId),
          eq(exams.organizationId, scope.organizationId),
        ),
      );
    if (!row) throw refuse("NOT_FOUND", "Exam not found.");
    return row;
  }

  private requireClass(scope: DataScope): string {
    if (!scope.classId) throw refuse("BAD_REQUEST", "Choose a class.");
    return scope.classId;
  }

  /** The class's papers; a section-only paper belongs to that section. */
  private async papers(examId: string, classId: string, sectionId: string | null): Promise<AdmitPaper[]> {
    const rows = await db
      .select({
        subjectName: subjects.name,
        sectionId: examSubjectSchedules.sectionId,
        examDate: examSubjectSchedules.examDate,
        startTime: examSubjectSchedules.startTime,
        durationMinutes: examSubjectSchedules.durationMinutes,
        venue: examSubjectSchedules.venue,
      })
      .from(examSubjectSchedules)
      .innerJoin(subjects, eq(subjects.id, examSubjectSchedules.subjectId))
      .where(
        and(
          eq(examSubjectSchedules.examId, examId),
          eq(examSubjectSchedules.classId, classId),
          eq(examSubjectSchedules.isTermGrade, false),
          sectionId
            ? or(isNull(examSubjectSchedules.sectionId), eq(examSubjectSchedules.sectionId, sectionId))
            : undefined,
        ),
      )
      .orderBy(asc(examSubjectSchedules.examDate), asc(examSubjectSchedules.startTime), asc(subjects.name));
    return rows.map((row) => ({ ...row, startTime: row.startTime.slice(0, 5) }));
  }

  private async roster(scope: DataScope, academicYearId: string, classId: string) {
    const rows = await db
      .select({
        studentId: students.id,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        admissionNumber: students.admissionNumber,
        rollNumber: studentEnrollments.rollNumber,
        sectionId: studentEnrollments.sectionId,
        sectionName: sections.name,
        photoObjectId: studentPhotos.objectId,
      })
      .from(studentEnrollments)
      .innerJoin(students, eq(students.id, studentEnrollments.studentId))
      .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
      .leftJoin(studentPhotos, eq(studentPhotos.studentId, students.id))
      .where(
        and(
          eq(studentEnrollments.academicYearId, academicYearId),
          eq(studentEnrollments.classId, classId),
          scope.sectionId ? eq(studentEnrollments.sectionId, scope.sectionId) : undefined,
          eq(students.status, "active"),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          scopeWhere(scope, ENROLLMENT_SCOPE),
        ),
      )
      .limit(MAX_STUDENTS + 1);
    if (rows.length > MAX_STUDENTS) {
      throw refuse("BAD_REQUEST", "This class is too large to print at once. Choose one section.");
    }
    return rows
      .map((row) => ({
        ...row,
        name: [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" "),
      }))
      .sort(
        (a, b) =>
          (a.sectionName ?? "").localeCompare(b.sectionName ?? "", undefined, { numeric: true }) ||
          rollOrder(a.rollNumber, b.rollNumber) ||
          a.name.localeCompare(b.name),
      );
  }

  /** What each student owes as of `asOf`: open dues falling due by then, plus open previous dues. */
  private async duesOf(
    organizationId: string,
    academicYearId: string,
    studentIds: string[],
    asOf: string,
  ): Promise<Map<string, { due: bigint; previous: bigint }>> {
    const out = new Map<string, { due: bigint; previous: bigint }>();
    if (studentIds.length === 0) return out;
    const [installments, opening] = await Promise.all([
      db
        .select({
          studentId: feeInstallments.studentId,
          amount: sql<string>`coalesce(sum(${BALANCE}), 0)::numeric(12,2)::text`,
        })
        .from(feeInstallments)
        .where(
          and(
            eq(feeInstallments.organizationId, organizationId),
            eq(feeInstallments.academicYearId, academicYearId),
            inArray(feeInstallments.studentId, studentIds),
            OPEN_DUE,
            lte(feeInstallments.dueDate, asOf),
          ),
        )
        .groupBy(feeInstallments.studentId),
      db
        .select({
          studentId: openingBalances.studentId,
          amount: sql<string>`coalesce(sum(${OPENING_BALANCE}), 0)::numeric(12,2)::text`,
        })
        .from(openingBalances)
        .where(
          and(
            eq(openingBalances.organizationId, organizationId),
            eq(openingBalances.academicYearId, academicYearId),
            inArray(openingBalances.studentId, studentIds),
            OPENING_OPEN,
          ),
        )
        .groupBy(openingBalances.studentId),
    ]);
    for (const row of installments) {
      out.set(row.studentId, { due: toCents(row.amount), previous: 0n });
    }
    for (const row of opening) {
      const current = out.get(row.studentId) ?? { due: 0n, previous: 0n };
      const previous = toCents(row.amount);
      out.set(row.studentId, { due: current.due + previous, previous });
    }
    return out;
  }

  /** One student's open dues by line, as of `asOf`. Previous-session dues first. */
  private async lines(
    organizationId: string,
    academicYearId: string,
    studentIds: string[],
    asOf: string,
  ): Promise<Map<string, { label: string; dueDate: string | null; amount: string }[]>> {
    const out = new Map<string, { label: string; dueDate: string | null; amount: string }[]>();
    if (studentIds.length === 0) return out;
    const [opening, dues] = await Promise.all([
      db
        .select({
          studentId: openingBalances.studentId,
          description: openingBalances.description,
          originName: academicYears.name,
          amount: sql<string>`${OPENING_BALANCE}::numeric(12,2)::text`,
        })
        .from(openingBalances)
        .leftJoin(academicYears, eq(academicYears.id, openingBalances.originAcademicYearId))
        .where(
          and(
            eq(openingBalances.organizationId, organizationId),
            eq(openingBalances.academicYearId, academicYearId),
            inArray(openingBalances.studentId, studentIds),
            OPENING_OPEN,
          ),
        ),
      db
        .select({
          studentId: feeInstallments.studentId,
          description: feeInstallments.description,
          feeHeadName: feeHeads.name,
          dueDate: feeInstallments.dueDate,
          amount: sql<string>`${BALANCE}::numeric(12,2)::text`,
        })
        .from(feeInstallments)
        .innerJoin(feeHeads, eq(feeHeads.id, feeInstallments.feeHeadId))
        .where(
          and(
            eq(feeInstallments.organizationId, organizationId),
            eq(feeInstallments.academicYearId, academicYearId),
            inArray(feeInstallments.studentId, studentIds),
            OPEN_DUE,
            lte(feeInstallments.dueDate, asOf),
          ),
        )
        .orderBy(asc(feeInstallments.dueDate), asc(feeHeads.name)),
    ]);
    const push = (id: string, line: { label: string; dueDate: string | null; amount: string }) => {
      if (toCents(line.amount) <= 0n) return;
      const list = out.get(id) ?? [];
      list.push(line);
      out.set(id, list);
    };
    for (const row of opening) {
      push(row.studentId, {
        label:
          row.description?.trim() ||
          (row.originName ? `Previous dues (${row.originName})` : "Previous dues"),
        dueDate: null,
        amount: row.amount,
      });
    }
    for (const row of dues) {
      push(row.studentId, { label: dueLabel(row), dueDate: row.dueDate, amount: row.amount });
    }
    return out;
  }

  async list(
    scope: DataScope,
    input: ListTarget,
    fees: AdmitFeeVisibility,
  ): Promise<AdmitCardList> {
    const classId = this.requireClass(scope);
    const exam = await this.exam(scope, input.examId);
    const [klass] = await db
      .select({ name: classes.name })
      .from(classes)
      .where(and(eq(classes.id, classId), eq(classes.organizationId, scope.organizationId)));
    if (!klass) throw refuse("NOT_FOUND", "Class not found.");

    const papers = await this.papers(exam.id, classId, scope.sectionId);
    const today = todayInIst();
    const firstDate = papers[0]?.examDate ?? null;
    const lastDate = papers[papers.length - 1]?.examDate ?? null;
    const defaultDuesAsOf = firstDate ?? today;
    const duesAsOf = input.duesAsOf ?? defaultDuesAsOf;

    const roster = await this.roster(scope, exam.academicYearId, classId);
    const dues =
      fees === "none"
        ? new Map<string, { due: bigint; previous: bigint }>()
        : await this.duesOf(
            scope.organizationId,
            exam.academicYearId,
            roster.map((row) => row.studentId),
            duesAsOf,
          );
    const photos = await storageService.imageRefs(
      scope.organizationId,
      roster.map((row) => row.photoObjectId),
    );

    let total = 0n;
    let withDues = 0;
    const rows = roster.map((row) => {
      const owed = dues.get(row.studentId);
      const has = owed !== undefined && owed.due > 0n;
      if (has) {
        withDues += 1;
        total += owed.due;
      }
      return {
        studentId: row.studentId,
        name: row.name,
        admissionNumber: row.admissionNumber,
        rollNumber: row.rollNumber,
        sectionId: row.sectionId,
        sectionName: row.sectionName,
        photo: row.photoObjectId ? (photos.get(row.photoObjectId) ?? null) : null,
        due: fees === "amounts" && has ? fromCents(owed.due) : null,
        hasDues: fees === "none" ? null : has,
        previousDues: fees === "amounts" ? has && owed.previous > 0n : null,
      };
    });

    return {
      exam: { id: exam.id, name: exam.name, termName: exam.termName },
      className: klass.name,
      papers,
      firstDate,
      lastDate,
      duesAsOf,
      defaultDuesAsOf,
      today,
      fees,
      students: rows,
      withDues: fees === "none" ? null : withDues,
      duesTotal: fees === "amounts" ? fromCents(total) : null,
    };
  }

  /** The lines behind one row's amount. The caller holds fee_report:read on that student. */
  async studentDues(
    scope: DataScope,
    input: { id: string; academicYearId: string; duesAsOf: string },
  ): Promise<AdmitStudentDues> {
    const lines =
      (await this.lines(scope.organizationId, input.academicYearId, [input.id], input.duesAsOf)).get(
        input.id,
      ) ?? [];
    const total = lines.reduce((sum, line) => sum + toCents(line.amount), 0n);
    return { lines, total: fromCents(total) };
  }

  async document(
    scope: DataScope,
    input: AdmitCardDocumentInput,
    fees: AdmitFeeVisibility,
  ): Promise<AdmitCardDocument> {
    const needsAmounts =
      (input.who !== "clear" && (input.dues === "card_notice" || input.dues === "amount" || input.dues === "notice")) ||
      (input.who === "clear" && input.alsoNotices);
    if (needsAmounts && fees !== "amounts") {
      throw refuse("BAD_REQUEST", "Printing due notices or amounts needs access to fee reports.");
    }
    if (input.who === "selected" && !input.studentIds?.length) {
      throw refuse("BAD_REQUEST", "Tick the students to print first.");
    }

    const list = await this.list(scope, { examId: input.examId, duesAsOf: input.duesAsOf }, fees);
    const plan = planAdmitCards({
      students: list.students,
      who: input.who,
      dues: input.dues,
      alsoNotices: input.alsoNotices,
      layout: input.layout,
      selected: input.studentIds,
    });
    if (plan.pieces.length === 0) {
      throw refuse("BAD_REQUEST", "Nothing to print with these choices.");
    }

    const exam = await this.exam(scope, input.examId);
    const ids = [...new Set(plan.pieces.map((piece) => piece.studentId))];
    const noticeIds = [
      ...new Set(
        plan.pieces.filter((p) => p.kind === "card_notice" || p.kind === "notice").map((p) => p.studentId),
      ),
    ];

    const [identity, settings, parents, lines] = await Promise.all([
      this.school(scope, exam.sessionName),
      noticeIds.length ? feeDocumentsService.getPrintSettings(scope) : Promise.resolve(null),
      this.parents(scope.organizationId, ids),
      this.lines(scope.organizationId, exam.academicYearId, noticeIds, input.duesAsOf),
    ]);

    const payee = settings?.upiPayeeName?.trim() || identity.name;
    const upiId = settings?.upiMode === "upi_id" ? settings.upiId : null;
    const upiImage =
      settings?.upiMode === "image" && settings.upiImageObjectId
        ? await storageService.getBytes(scope.organizationId, settings.upiImageObjectId)
        : null;

    const byId = new Map(list.students.map((row) => [row.studentId, row]));
    const students = new Map<string, AdmitCardStudent>();
    const all = ids.map((id) => byId.get(id)).filter((row) => row !== undefined);
    for (let start = 0; start < all.length; start += 8) {
      await Promise.all(
        all.slice(start, start + 8).map(async (row) => {
          const due = row.due;
          students.set(row.studentId, {
            studentId: row.studentId,
            name: row.name,
            admissionNumber: row.admissionNumber,
            rollNumber: row.rollNumber,
            className: list.className,
            sectionName: row.sectionName,
            parentName: parents.get(row.studentId) ?? null,
            photoDataUri: row.photo ? await idCardPrintService.dataUri(scope.organizationId, row.photo.id, "photo") : null,
            qrSvg: await studentQr(row.studentId),
            papers: list.papers.filter((paper) => paper.sectionId === null || paper.sectionId === row.sectionId),
            due,
            dueLines: (lines.get(row.studentId) ?? []).map(({ label, amount }) => ({ label, amount })),
            upiSvg:
              upiId && due && noticeIds.includes(row.studentId)
                ? await QRCode.toString(
                    upiLink({ upiId, payeeName: payee, amount: due, note: row.admissionNumber }),
                    { type: "svg", margin: 0, errorCorrectionLevel: "M" },
                  )
                : null,
          });
        }),
      );
    }

    const { html, width, height } = renderAdmitCards({
      school: identity,
      exam: { name: exam.name, termName: exam.termName },
      pieces: plan.pieces,
      students,
      layout: input.layout,
      timetable: input.timetable,
      duesAsOf: input.duesAsOf,
      today: list.today,
      upiImageDataUri: upiImage
        ? `data:${upiImage.contentType};base64,${Buffer.from(upiImage.data).toString("base64")}`
        : null,
      upiPayee: upiId || upiImage ? payee : null,
    });

    const sectionLabel =
      scope.sectionId && list.students[0]?.sectionName ? `${list.className}-${list.students[0].sectionName}` : list.className;
    return {
      html,
      width,
      height,
      fileName: fileNameOf("Admit cards", exam.name, sectionLabel),
      cards: plan.cards,
      notices: plan.notices,
      sheets: plan.sheets,
    };
  }

  /** The school as it prints on the card. */
  private async school(scope: DataScope, sessionName: string) {
    const schoolId = requireSchoolId(scope);
    const [row] = await db
      .select()
      .from(schools)
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    if (!row) throw refuse("NOT_FOUND", "School not found.");
    const settings = await feeDocumentsService.getPrintSettings(scope);
    const logo = settings.logoObjectId
      ? await storageService.getBytes(scope.organizationId, settings.logoObjectId)
      : null;
    return {
      name: row.legalName || row.name,
      addressLine: [row.addressLine1, row.city].filter(Boolean).join(", "),
      logoDataUri: logo ? `data:${logo.contentType};base64,${Buffer.from(logo.data).toString("base64")}` : null,
      sessionName,
    };
  }

  /** Each student's primary guardian, by name. */
  private async parents(organizationId: string, studentIds: string[]): Promise<Map<string, string>> {
    if (studentIds.length === 0) return new Map();
    const rows = await db
      .select({
        studentId: studentGuardians.studentId,
        firstName: guardians.firstName,
        lastName: guardians.lastName,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .where(
        and(
          inArray(studentGuardians.studentId, studentIds),
          eq(studentGuardians.isPrimary, true),
          isNull(studentGuardians.endedOn),
          eq(guardians.organizationId, organizationId),
        ),
      );
    return new Map(rows.map((row) => [row.studentId, [row.firstName, row.lastName].filter(Boolean).join(" ")]));
  }
}

/** Same link as the ID card's QR: the student's page on the staff web app. */
async function studentQr(studentId: string): Promise<string | null> {
  if (!env.WEB_APP_URL) return null;
  const base = env.WEB_APP_URL.replace(/\/+$/, "");
  return QRCode.toString(`${base}/students/${studentId}`, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
}

export const admitCardService = new AdmitCardService();
