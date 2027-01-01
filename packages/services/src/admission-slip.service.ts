import {
  ADMISSION_SLIP_PRINT_LIMIT,
  type AdmissionSlipDocument,
  type AdmissionSlipDocumentInput,
  type AdmissionSlipList,
  type AdmissionSlipSummary,
} from "@repo/contracts";
import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  feeHeads,
  feeInstallments,
  feePayments,
  paymentAllocations,
  guardians,
  openingBalances,
  schools,
  sections,
  studentEnrollments,
  studentFeeAssignments,
  studentGuardians,
  studentPhotos,
  students,
} from "@repo/db/schema";
import { and, asc, desc, eq, gte, inArray, isNull, lte, min, ne, notInArray } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { periodOf, slipFitSummary, type SlipFeeItem } from "./admission-slip-documents/lines";
import { renderAdmissionSlips, type SlipJoin, type SlipSchool, type SlipStudent } from "./admission-slip-documents/render";
import { todayInIst } from "./enrollment-status";
import { familyAppQr, familyCodePrintService } from "./family-code-print.service";
import { fileNameOf } from "./fee-documents/html";
import { feeDocumentsService } from "./fee-documents.service";
import { feesBillingService } from "./fees-billing.service";
import { loadBreakups } from "./fee-breakup";
import { fromCents, toCents } from "./fees-maths";
import { idCardPrintService } from "./id-card-print.service";
import { normalizePhone } from "./phone";
import { refuse } from "./service-error";
import { storageService } from "./storage.service";

/**
 * ADMISSION SLIPS (ADR-083). The paper a parent takes home on admission day:
 * who was admitted, into which class, the admission number, the fees for the
 * session and how to get into the app. Printed one at a time from the admit
 * flow and the profile, or many at once from the Print screen.
 *
 * Office work: every call is addressed at the branch (strict cover on
 * `student:read`), and students are read by their own branch.
 *
 * THE FEE TABLE reads the whole session. Dues already raised print with what
 * was paid on them; the rest of the fee plan (`planFor`, the same plan billing
 * raises dues from) prints as owed in full. A due that staff cancelled stays
 * off the slip, because its period is taken. Unraised dues show the schedule's
 * price; a percentage concession reaches them only once they are raised.
 * Previous-session dues come first. Amounts only for staff with
 * `fee_report:read`; everyone else prints the slip without fees.
 */

const RELATION: Record<string, string> = {
  father: "Father",
  mother: "Mother",
  grandfather: "Grandfather",
  grandmother: "Grandmother",
  uncle: "Uncle",
  aunt: "Aunt",
  brother: "Brother",
  sister: "Sister",
  legal_guardian: "Guardian",
  other: "Guardian",
};

/** "b_positive" prints "B+", "ab_negative" prints "AB−". */
const bloodGroupLabel = (value: string) => value.replace(/_positive$/, "+").replace(/_negative$/, "−").toUpperCase();

const nameOf = (row: { firstName: string; middleName: string | null; lastName: string | null }) =>
  [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" ");

/** Eight students' fee plans at a time: each is a handful of queries. */
const BATCH = 8;

type Facts = {
  student: typeof students.$inferSelect;
  enrollment: {
    id: string;
    academicYearId: string;
    sessionName: string;
    className: string;
    classId: string;
    sectionName: string | null;
    rollNumber: string | null;
  } | null;
};

export class AdmissionSlipService {
  /** The branch's students by id, with the enrollment the slip names. Refuses an id from elsewhere. */
  private async facts(scope: DataScope, studentIds: string[]): Promise<Map<string, Facts>> {
    const schoolId = requireSchoolId(scope);
    const ids = [...new Set(studentIds)];
    const rows = await db
      .select()
      .from(students)
      .where(
        and(
          inArray(students.id, ids),
          eq(students.organizationId, scope.organizationId),
          eq(students.schoolId, schoolId),
        ),
      );
    if (rows.length !== ids.length) throw refuse("NOT_FOUND", "Student not found in this branch.");

    // The current session's enrollment; a student not in it (admitted for next
    // session, or left) prints their latest one.
    const enrollments = await db
      .select({
        id: studentEnrollments.id,
        studentId: studentEnrollments.studentId,
        academicYearId: studentEnrollments.academicYearId,
        sessionName: academicYears.name,
        isCurrent: academicYears.isCurrent,
        startDate: academicYears.startDate,
        className: classes.name,
        classId: studentEnrollments.classId,
        sectionName: sections.name,
        rollNumber: studentEnrollments.rollNumber,
      })
      .from(studentEnrollments)
      .innerJoin(academicYears, eq(academicYears.id, studentEnrollments.academicYearId))
      .innerJoin(classes, eq(classes.id, studentEnrollments.classId))
      .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
      .where(
        and(
          inArray(studentEnrollments.studentId, ids),
          eq(studentEnrollments.organizationId, scope.organizationId),
          eq(studentEnrollments.schoolId, schoolId),
        ),
      )
      .orderBy(desc(academicYears.isCurrent), desc(academicYears.startDate));
    const byStudent = new Map<string, Facts["enrollment"]>();
    for (const row of enrollments) {
      if (byStudent.has(row.studentId)) continue;
      byStudent.set(row.studentId, {
        id: row.id,
        academicYearId: row.academicYearId,
        sessionName: row.sessionName,
        className: row.className,
        classId: row.classId,
        sectionName: row.sectionName,
        rollNumber: row.rollNumber,
      });
    }
    return new Map(rows.map((student) => [student.id, { student, enrollment: byStudent.get(student.id) ?? null }]));
  }

  /**
   * One student's session, due by due: raised dues as they stand, then what the
   * fee plan still has to raise. `hasPlan` is false when no fee structure is
   * assigned for that session.
   */
  private async feeItems(
    organizationId: string,
    studentId: string,
    enrollment: NonNullable<Facts["enrollment"]>,
  ): Promise<{ items: SlipFeeItem[]; hasPlan: boolean }> {
    const [assignment] = await db
      .select()
      .from(studentFeeAssignments)
      .where(
        and(
          eq(studentFeeAssignments.enrollmentId, enrollment.id),
          eq(studentFeeAssignments.organizationId, organizationId),
        ),
      );

    const [raised, opening, planned, breakups] = await Promise.all([
      db
        .select({
          id: feeInstallments.id,
          assignmentId: feeInstallments.studentFeeAssignmentId,
          feeHeadId: feeInstallments.feeHeadId,
          headName: feeHeads.name,
          admission: feeHeads.partOfAdmission,
          periodKey: feeInstallments.periodKey,
          description: feeInstallments.description,
          periodMonth: feeInstallments.periodMonth,
          periodYear: feeInstallments.periodYear,
          dueDate: feeInstallments.dueDate,
          amount: feeInstallments.amount,
          netAmount: feeInstallments.netAmount,
          paidAmount: feeInstallments.paidAmount,
          status: feeInstallments.paymentStatus,
        })
        .from(feeInstallments)
        .innerJoin(feeHeads, eq(feeHeads.id, feeInstallments.feeHeadId))
        .where(
          and(
            eq(feeInstallments.organizationId, organizationId),
            eq(feeInstallments.studentId, studentId),
            eq(feeInstallments.academicYearId, enrollment.academicYearId),
          ),
        ),
      db
        .select({
          description: openingBalances.description,
          originName: academicYears.name,
          amount: openingBalances.amount,
          paidAmount: openingBalances.paidAmount,
          status: openingBalances.status,
        })
        .from(openingBalances)
        .leftJoin(academicYears, eq(academicYears.id, openingBalances.originAcademicYearId))
        .where(
          and(
            eq(openingBalances.organizationId, organizationId),
            eq(openingBalances.studentId, studentId),
            eq(openingBalances.academicYearId, enrollment.academicYearId),
            ne(openingBalances.status, "cancelled"),
          ),
        )
        .orderBy(asc(openingBalances.createdAt)),
      assignment && assignment.status !== "cancelled"
        ? feesBillingService.planFor(db, assignment)
        : Promise.resolve([]),
      loadBreakups(db, organizationId, [assignment?.id ?? null]),
    ]);
    const onceIds = raised.filter((row) => row.periodKey === "once" && toCents(row.paidAmount) > 0n).map((row) => row.id);
    const paidOn =
      onceIds.length === 0
        ? []
        : await db
            .select({ id: paymentAllocations.installmentId, at: min(feePayments.createdAt) })
            .from(paymentAllocations)
            .innerJoin(feePayments, eq(feePayments.id, paymentAllocations.paymentId))
            .where(
              and(
                inArray(paymentAllocations.installmentId, onceIds),
                eq(paymentAllocations.organizationId, organizationId),
                notInArray(feePayments.paymentStatus, ["reversed", "cancelled", "bounced"]),
              ),
            )
            .groupBy(paymentAllocations.installmentId);
    const firstPaid = new Map(paidOn.map((row) => [row.id, row.at]));
    /** A one-time fee's printed breakup. `price` is before any discount. */
    const onceFacts = (due: { feeHeadId: string; periodKey: string; price: bigint; at: Date | null; admission: boolean }) => {
      if (due.periodKey !== "once") return { repeats: !due.periodKey.startsWith("one:") };
      const assignmentId = assignment?.id ?? null;
      const parts = breakups.parts({ assignmentId, feeHeadId: due.feeHeadId, amount: due.price, at: due.at });
      return {
        once: true,
        admission: due.admission,
        newOnly: breakups.newOnly(assignmentId, due.feeHeadId),
        parts: parts?.map((part) => ({ name: part.name, amount: toCents(part.amount) })) ?? null,
      };
    };

    const items: SlipFeeItem[] = [];
    for (const row of opening) {
      const amount = toCents(row.amount);
      const paid = toCents(row.paidAmount);
      items.push({
        headName: row.description?.trim() || (row.originName ? `Previous dues (${row.originName})` : "Previous dues"),
        period: null,
        periodMonth: null,
        periodYear: null,
        dueDate: null,
        amount,
        paid,
        balance: row.status === "waived" ? 0n : amount - paid,
        waived: row.status === "waived",
        previous: true,
      });
    }

    // Raised dues own their period, even cancelled ones: the plan must not put it back.
    const taken = new Set(raised.map((row) => `${row.feeHeadId}|${row.periodKey}`));
    for (const row of raised) {
      if (row.status === "cancelled") continue;
      const waived = row.status === "waived";
      const net = toCents(row.netAmount);
      const paid = toCents(row.paidAmount);
      items.push({
        headName: row.headName,
        period: periodOf(row.description, row.headName),
        periodMonth: row.periodMonth,
        periodYear: row.periodYear,
        dueDate: row.dueDate,
        amount: waived ? toCents(row.amount) : net,
        paid,
        balance: waived ? 0n : net - paid,
        waived,
        previous: false,
        discount: waived ? 0n : toCents(row.amount) - net,
        ...onceFacts({ feeHeadId: row.feeHeadId, periodKey: row.periodKey, price: toCents(row.amount), at: firstPaid.get(row.id) ?? null, admission: row.admission }),
      });
    }

    if (planned.length > 0) {
      const heads = await db
        .select({ id: feeHeads.id, name: feeHeads.name, admission: feeHeads.partOfAdmission })
        .from(feeHeads)
        .where(
          and(
            inArray(feeHeads.id, [...new Set(planned.map((due) => due.feeHeadId))]),
            eq(feeHeads.organizationId, organizationId),
          ),
        );
      const headOf = new Map(heads.map((row) => [row.id, row]));
      for (const due of planned) {
        if (taken.has(`${due.feeHeadId}|${due.periodKey}`)) continue;
        const name = headOf.get(due.feeHeadId)?.name ?? "Fee";
        items.push({
          headName: name,
          period: periodOf(due.description, name),
          periodMonth: due.periodMonth,
          periodYear: due.periodYear,
          dueDate: due.dueDate,
          amount: due.amountCents,
          paid: 0n,
          balance: due.amountCents,
          waived: false,
          previous: false,
          ...onceFacts({ feeHeadId: due.feeHeadId, periodKey: due.periodKey, price: due.amountCents, at: null, admission: headOf.get(due.feeHeadId)?.admission ?? false }),
        });
      }
    }
    return { items, hasPlan: Boolean(assignment) };
  }

  /** Receipt numbers dated today, oldest first. Reversed or cancelled ones don't count. */
  private async receiptsToday(organizationId: string, studentIds: string[], today: string) {
    const out = new Map<string, string[]>();
    if (studentIds.length === 0) return out;
    const rows = await db
      .select({ studentId: feePayments.studentId, receiptNumber: feePayments.receiptNumber })
      .from(feePayments)
      .where(
        and(
          eq(feePayments.organizationId, organizationId),
          inArray(feePayments.studentId, studentIds),
          eq(feePayments.paymentDate, today),
          notInArray(feePayments.paymentStatus, ["reversed", "cancelled", "bounced"]),
        ),
      )
      .orderBy(asc(feePayments.createdAt));
    for (const row of rows) out.set(row.studentId, [...(out.get(row.studentId) ?? []), row.receiptNumber]);
    return out;
  }

  async summary(scope: DataScope, studentId: string, canSeeFees: boolean): Promise<AdmissionSlipSummary> {
    const facts = (await this.facts(scope, [studentId])).get(studentId)!;
    const { student, enrollment } = facts;
    const [photo] = await db
      .select({ objectId: studentPhotos.objectId })
      .from(studentPhotos)
      .where(eq(studentPhotos.studentId, studentId));

    let fees: AdmissionSlipSummary["fees"] = null;
    if (canSeeFees) {
      const today = todayInIst();
      const { items, hasPlan } = enrollment
        ? await this.feeItems(scope.organizationId, studentId, enrollment)
        : { items: [], hasPlan: false };
      const sum = (pick: (item: SlipFeeItem) => bigint) => items.reduce((acc, item) => acc + pick(item), 0n);
      const dueNow = items.reduce(
        (acc, item) => (item.previous || (item.dueDate !== null && item.dueDate <= today) ? acc + item.balance : acc),
        0n,
      );
      const receipts = await this.receiptsToday(scope.organizationId, [studentId], today);
      fees = {
        hasPlan,
        total: fromCents(sum((item) => item.amount)),
        paid: fromCents(sum((item) => item.paid)),
        balance: fromCents(sum((item) => item.balance)),
        dueNow: fromCents(dueNow),
        receiptsToday: receipts.get(studentId) ?? [],
        ...slipFitSummary(items, today),
      };
    }

    return {
      studentId,
      name: nameOf(student),
      admissionNumber: student.admissionNumber,
      admissionDate: student.admissionDate,
      className: enrollment?.className ?? null,
      sectionName: enrollment?.sectionName ?? null,
      hasPhoto: Boolean(photo),
      fees,
    };
  }

  /** Everyone admitted between two days, newest first; optionally one class this session. */
  async list(
    scope: DataScope,
    input: { from: string; to: string; classId?: string },
    canSeeFees: boolean,
  ): Promise<AdmissionSlipList> {
    if (input.from > input.to) throw refuse("BAD_REQUEST", "The first day must come before the last.");
    const schoolId = requireSchoolId(scope);
    const rows = await db
      .select({ id: students.id })
      .from(students)
      .where(
        and(
          eq(students.organizationId, scope.organizationId),
          eq(students.schoolId, schoolId),
          eq(students.status, "active"),
          gte(students.admissionDate, input.from),
          lte(students.admissionDate, input.to),
        ),
      )
      .orderBy(desc(students.admissionDate), desc(students.createdAt))
      .limit(ADMISSION_SLIP_PRINT_LIMIT + 1);
    const truncated = rows.length > ADMISSION_SLIP_PRINT_LIMIT;
    const ids = rows.slice(0, ADMISSION_SLIP_PRINT_LIMIT).map((row) => row.id);
    if (ids.length === 0) return { students: [], canSeeFees, truncated: false };

    const facts = await this.facts(scope, ids);
    const picked = ids
      .map((id) => facts.get(id)!)
      .filter((row) => !input.classId || row.enrollment?.classId === input.classId);

    const photos = await db
      .select({ studentId: studentPhotos.studentId, objectId: studentPhotos.objectId })
      .from(studentPhotos)
      .where(inArray(studentPhotos.studentId, picked.map((row) => row.student.id)));
    const photoOf = new Map(photos.map((row) => [row.studentId, row.objectId]));
    const refs = await storageService.imageRefs(scope.organizationId, [...photoOf.values()]);

    const balances = new Map<string, string>();
    if (canSeeFees) {
      for (let start = 0; start < picked.length; start += BATCH) {
        await Promise.all(
          picked.slice(start, start + BATCH).map(async ({ student, enrollment }) => {
            const { items } = enrollment
              ? await this.feeItems(scope.organizationId, student.id, enrollment)
              : { items: [] };
            balances.set(student.id, fromCents(items.reduce((acc, item) => acc + item.balance, 0n)));
          }),
        );
      }
    }

    return {
      students: picked.map(({ student, enrollment }) => {
        const objectId = photoOf.get(student.id);
        return {
          studentId: student.id,
          name: nameOf(student),
          admissionNumber: student.admissionNumber,
          admissionDate: student.admissionDate!,
          className: enrollment?.className ?? null,
          sectionName: enrollment?.sectionName ?? null,
          rollNumber: enrollment?.rollNumber ?? null,
          photo: objectId ? (refs.get(objectId) ?? null) : null,
          balance: canSeeFees ? (balances.get(student.id) ?? "0.00") : null,
        };
      }),
      canSeeFees,
      truncated,
    };
  }

  async document(
    scope: DataScope,
    input: AdmissionSlipDocumentInput,
    canSeeFees: boolean,
    /** Who prints, and whether they may send families a code. */
    actor: { userId: string; canIssueCodes: boolean },
  ): Promise<AdmissionSlipDocument> {
    const code = input.code ?? "none";
    if (code !== "none" && !actor.canIssueCodes) {
      throw refuse("BAD_REQUEST", "Printing a joining code needs access to family logins.");
    }
    if (input.fees !== "none" && !canSeeFees) {
      throw refuse("BAD_REQUEST", "Printing fees on the slip needs access to fee reports.");
    }
    const today = todayInIst();
    const ids = [...new Set(input.studentIds)];
    const facts = await this.facts(scope, ids);

    const [school, family, photos, receipts, appQrSvg] = await Promise.all([
      this.school(scope),
      this.family(scope.organizationId, ids),
      db
        .select({ studentId: studentPhotos.studentId, objectId: studentPhotos.objectId })
        .from(studentPhotos)
        .where(inArray(studentPhotos.studentId, ids)),
      input.fees === "none" ? Promise.resolve(new Map<string, string[]>()) : this.receiptsToday(scope.organizationId, ids, today),
      familyAppQr(),
    ]);
    const photoOf = new Map(photos.map((row) => [row.studentId, row.objectId]));

    const slips = new Map<string, SlipStudent>();
    for (let start = 0; start < ids.length; start += BATCH) {
      await Promise.all(
        ids.slice(start, start + BATCH).map(async (id) => {
          const { student, enrollment } = facts.get(id)!;
          const objectId = photoOf.get(id);
          const members = family.get(id) ?? [];
          const { items } =
            input.fees !== "none" && enrollment
              ? await this.feeItems(scope.organizationId, id, enrollment)
              : { items: [] };
          slips.set(id, {
            studentId: id,
            name: nameOf(student),
            admissionNumber: student.admissionNumber,
            admissionDate: student.admissionDate,
            dateOfBirth: student.dateOfBirth,
            gender: student.gender,
            bloodGroup: student.bloodGroup ? bloodGroupLabel(student.bloodGroup) : null,
            className: enrollment?.className ?? null,
            sectionName: enrollment?.sectionName ?? null,
            rollNumber: enrollment?.rollNumber ?? null,
            sessionName: enrollment?.sessionName ?? null,
            address:
              [student.addressLine1, student.addressLine2, student.city, student.pincode].filter(Boolean).join(", ") || null,
            photoDataUri: objectId ? await idCardPrintService.dataUri(scope.organizationId, objectId, "photo") : null,
            family: members.map(({ relation, name, phone, occupation }) => ({ relation, name, phone, occupation })),
            signInPhone: members.find((member) => member.portal)?.phone ?? members[0]?.phone ?? null,
            join: null,
            items,
            receiptsToday: receipts.get(id) ?? [],
          });
        }),
      );
    }

    const ordered = ids.map((id) => slips.get(id)!);
    // Last of the reads: a failure above must not cost a family its working code.
    const made = code === "none" ? new Map<string, string>() : await this.joinCodes(scope, actor.userId, ordered, code, input.made);
    const rendered = renderAdmissionSlips({
      school,
      students: ordered,
      layout: input.layout,
      fees: input.fees,
      firstMonth: input.firstMonth,
      today,
      appQrSvg,
    });
    const first = ordered[0]!;
    return {
      html: rendered.html,
      width: rendered.width,
      height: rendered.height,
      fileName:
        ordered.length === 1
          ? fileNameOf("Admission slip", first.admissionNumber)
          : fileNameOf("Admission slips", `${ordered.length} students`),
      slips: rendered.slips,
      sheets: rendered.sheets,
      fullPage: rendered.fullPage,
      codes: [...made].map(([phone, value]) => ({ phone, code: value })),
      codesOut: new Set(ordered.flatMap((slip) => (slip.join?.kind === "out" ? [slip.signInPhone] : []))).size,
    };
  }

  /**
   * Puts each family's joining code on its slips (ADR-100), for the parent the
   * slip tells to sign in. Brothers and sisters admitted together share a
   * login, so they share the code. Returns the codes by phone.
   */
  private async joinCodes(
    scope: DataScope,
    actorUserId: string,
    slips: SlipStudent[],
    mode: "new" | "replace",
    again: AdmissionSlipDocumentInput["made"],
  ): Promise<Map<string, string>> {
    const { families } = await familyCodePrintService.families(scope, { studentIds: slips.map((slip) => slip.studentId) });
    const phoneOf = (slip: SlipStudent) => (slip.signInPhone ? normalizePhone(slip.signInPhone) : null);
    // A family is only this slip's when its login still covers this child: a revoked child stays out.
    const familyOf = (slip: SlipStudent) =>
      families.find((row) => row.phone === phoneOf(slip) && row.children.some((child) => child.studentId === slip.studentId));
    const wanted = [...new Set(slips.flatMap((slip) => familyOf(slip) ?? []))];
    const codes = await familyCodePrintService.issue(scope, actorUserId, wanted, { replaceOpen: mode === "replace", made: again });
    for (const slip of slips) {
      const family = familyOf(slip);
      if (!family) continue;
      const issued = codes.get(family.phone);
      const join: SlipJoin = issued
        ? { kind: family.hasPassword ? "add" : "code", code: issued.code, until: issued.until }
        : family.state === "joined"
          ? { kind: "joined" }
          : { kind: "out" };
      slip.join = join;
    }
    return new Map([...codes].map(([phone, row]) => [phone, row.code]));
  }

  /** The school as it prints on the slip: the fee documents' logo and the branch's own address. */
  private async school(scope: DataScope): Promise<SlipSchool> {
    const schoolId = requireSchoolId(scope);
    const [row] = await db
      .select()
      .from(schools)
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    if (!row) throw refuse("NOT_FOUND", "School not found.");
    const settings = await feeDocumentsService.getPrintSettings(scope);
    const logo = settings.logoObjectId ? await storageService.getBytes(scope.organizationId, settings.logoObjectId) : null;
    return {
      name: row.legalName || row.name,
      addressLine: [row.addressLine1, row.city, row.pincode].filter(Boolean).join(", "),
      contactLine: [row.phone, row.email].filter(Boolean).join(" · "),
      logoDataUri: logo ? `data:${logo.contentType};base64,${Buffer.from(logo.data).toString("base64")}` : null,
    };
  }

  /** Current guardians, the primary one first. */
  private async family(organizationId: string, studentIds: string[]) {
    const out = new Map<
      string,
      { relation: string; name: string; phone: string | null; occupation: string | null; portal: boolean }[]
    >();
    if (studentIds.length === 0) return out;
    const rows = await db
      .select({
        studentId: studentGuardians.studentId,
        relation: studentGuardians.relation,
        isPrimary: studentGuardians.isPrimary,
        canAccessPortal: studentGuardians.canAccessPortal,
        firstName: guardians.firstName,
        lastName: guardians.lastName,
        phone: guardians.phone,
        occupation: guardians.occupation,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .where(
        and(
          inArray(studentGuardians.studentId, studentIds),
          isNull(studentGuardians.endedOn),
          eq(guardians.organizationId, organizationId),
        ),
      )
      .orderBy(desc(studentGuardians.isPrimary), asc(studentGuardians.createdAt));
    for (const row of rows) {
      out.set(row.studentId, [
        ...(out.get(row.studentId) ?? []),
        {
          relation: RELATION[row.relation] ?? "Guardian",
          name: [row.firstName, row.lastName].filter(Boolean).join(" "),
          phone: row.phone || null,
          occupation: row.occupation || null,
          portal: row.canAccessPortal,
        },
      ]);
    }
    return out;
  }
}

export const admissionSlipService = new AdmissionSlipService();
