import {
  academicService,
  enrollmentService,
  feesBillingService,
  feesCollectionService,
  feesDashboardService,
  feesService,
  organizationService,
  setupService,
  studentService,
  todayInIst,
} from "@repo/services";
import { db } from "@repo/db";
import {
  academicYears,
  feeHeads,
  feeInstallments,
  studentFeeAssignments,
  user,
} from "@repo/db/schema";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * A school that joins mskool part-way through a session (ADR-087): fee billing
 * starts at its first day on mskool, fees it already took before that day are
 * not billed again, and a class brought in late is not charged as new.
 */
const RUN = `fm-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();

type Scope = Parameters<typeof feesBillingService.generateThrough>[0];
const w = {} as {
  scope: Scope;
  orgId: string;
  schoolId: string;
  yearId: string;
  classId: string;
  structureId: string;
  tuitionId: string;
  annualId: string;
  admissionId: string;
  adminId: string;
  startYear: number;
  firstDay: string;
  early: { id: string; enrollmentId: string };
};

let counter = 0;
async function student(tag: string, enrollmentDate?: string, admissionDate?: string, isNewAdmission?: boolean) {
  counter += 1;
  const row = await studentService.createStudent(w.scope, {
    admissionNumber: `${RUN}-${tag}-${counter}`,
    firstName: tag,
    lastName: "MidYear",
    dateOfBirth: "2012-01-01",
    gender: "other",
    ...(admissionDate ? { admissionDate } : {}),
  } as Parameters<typeof studentService.createStudent>[1]);
  const enrollment = await enrollmentService.createEnrollment(w.scope, {
    studentId: row.id,
    academicYearId: w.yearId,
    classId: w.classId,
    ...(enrollmentDate ? { enrollmentDate } : {}),
    ...(isNewAdmission === undefined ? {} : { isNewAdmission }),
  } as Parameters<typeof enrollmentService.createEnrollment>[1]);
  return { id: row.id, enrollmentId: enrollment.id };
}

async function duesOf(studentId: string) {
  const [assignment] = await db
    .select({ id: studentFeeAssignments.id })
    .from(studentFeeAssignments)
    .where(eq(studentFeeAssignments.studentId, studentId));
  if (!assignment) throw new Error("not billed");
  await feesBillingService.generateInstallments(w.scope, assignment.id, db, { through: "all" });
  return db
    .select()
    .from(feeInstallments)
    .where(eq(feeInstallments.studentId, studentId))
    .orderBy(feeInstallments.dueDate, feeInstallments.periodKey);
}

beforeAll(async () => {
  const org = await organizationService.createOrganization({
    name: RUN,
    legalName: `${RUN} Trust`,
    slug: RUN,
  });
  const school = await organizationService.createSchool(org.id, {
    name: "Mid-year School",
    legalName: "Mid-year School",
    code: "MID",
    board: "cbse",
  });
  w.orgId = org.id;
  w.schoolId = school.id;
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Scope;

  const thisYear = Number(TODAY.slice(0, 4));
  w.startYear = Number(TODAY.slice(5, 7)) >= 4 ? thisYear : thisYear - 1;
  w.firstDay = `${w.startYear}-12-15`;
  const [year] = await db
    .insert(academicYears)
    .values({
      organizationId: org.id,
      schoolId: school.id,
      name: `${w.startYear}-${String(w.startYear + 1).slice(2)}`,
      startDate: `${w.startYear}-04-01`,
      endDate: `${w.startYear + 1}-03-31`,
      originalEndDate: `${w.startYear + 1}-03-31`,
      onMskoolFrom: w.firstDay,
      isCurrent: true,
      status: "active",
    })
    .returning();
  if (!year) throw new Error("year");
  w.yearId = year.id;

  const klass = await academicService.createClass(w.scope, { name: "Six", numericOrder: 6 });
  w.classId = klass.id;
  const [admin] = await db
    .insert(user)
    .values({
      id: `admin-${RUN}`,
      name: "Admin",
      email: `${RUN}@fees-mid-year.test`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returning();
  if (!admin) throw new Error("admin");
  w.adminId = admin.id;

  const head = async (name: string) => {
    const [row] = await db
      .insert(feeHeads)
      .values({ organizationId: org.id, schoolId: school.id, name })
      .returning();
    if (!row) throw new Error("head");
    return row.id;
  };
  w.tuitionId = await head("Tuition");
  w.annualId = await head("Annual");
  w.admissionId = await head("Admission");

  const structure = await feesService.createFeeStructure(
    w.scope,
    { academicYearId: w.yearId, classId: w.classId, name: "Six" },
    w.adminId,
  );
  w.structureId = structure.id;
  await feesService.createFeeStructureLine(w.scope, structure.id, {
    feeHeadId: w.tuitionId,
    frequency: "monthly",
    amount: "300.00",
  });
  await feesService.createFeeStructureLine(w.scope, structure.id, {
    feeHeadId: w.annualId,
    frequency: "once",
    amount: "2000.00",
  });
  await feesService.createFeeStructureLine(w.scope, structure.id, {
    feeHeadId: w.admissionId,
    frequency: "once",
    amount: "1000.00",
    whoPays: "new_students",
  });

  // Students already at the school on the first day are billed by Start billing.
  w.early = await student("Early", `${w.startYear}-04-01`);
}, 300_000);

describe("fees for a school that joins mid-session (ADR-087)", () => {
  it("session settings save and return the fee heads taken before mskool", async () => {
    const saved = await feesBillingService.setSessionSettings(w.scope, w.yearId, {
      dueDay: 10,
      takenBeforeMskool: [w.annualId, w.annualId],
    });
    expect(saved.takenBeforeMskool).toEqual([w.annualId]);
    expect(saved.dueDay).toBe(10);

    // Another field alone leaves the list as it was.
    const again = await feesBillingService.setSessionSettings(w.scope, w.yearId, { dueDay: 5 });
    expect(again.takenBeforeMskool).toEqual([w.annualId]);
    await feesBillingService.setSessionSettings(w.scope, w.yearId, { dueDay: 10 });

    await expect(
      feesBillingService.setSessionSettings(w.scope, w.yearId, {
        takenBeforeMskool: [randomUUID()],
      }),
    ).rejects.toThrow(/not all in this school/);
  });

  it("a student there from April is billed monthly from the first day, without fees taken before", async () => {
    await feesBillingService.startBilling(w.scope, w.structureId, w.adminId);
    const [assignment] = await db
      .select()
      .from(studentFeeAssignments)
      .where(eq(studentFeeAssignments.studentId, w.early.id));
    expect(assignment?.feeEffectiveFrom).toBe(w.firstDay);
    expect(assignment?.isNewStudent).toBe(false);

    const dues = await duesOf(w.early.id);
    const next = w.startYear + 1;
    expect(dues.filter((d) => d.feeHeadId === w.tuitionId).map((d) => d.periodKey)).toEqual([
      `${w.startYear}-12`,
      `${next}-01`,
      `${next}-02`,
      `${next}-03`,
    ]);
    // Annual was taken before mskool; admission is for new students only.
    expect(dues.some((d) => d.feeHeadId === w.annualId)).toBe(false);
    expect(dues.some((d) => d.feeHeadId === w.admissionId)).toBe(false);
  });

  it("a class brought in after Start billing, admitted before the first day, is not new", async () => {
    const late = await student("Late", `${w.startYear}-06-01`, `${w.startYear}-06-01`);
    const { assignment } = await feesBillingService.billEnrollment(
      w.scope,
      { enrollmentId: late.enrollmentId },
      w.adminId,
    );
    expect(assignment.isNewStudent).toBe(false);
    expect(assignment.feeEffectiveFrom).toBe(w.firstDay);

    const dues = await duesOf(late.id);
    expect(dues.some((d) => d.feeHeadId === w.admissionId)).toBe(false);
    expect(dues.some((d) => d.feeHeadId === w.annualId)).toBe(false);
    expect(dues.filter((d) => d.feeHeadId === w.tuitionId)[0]?.periodKey).toBe(
      `${w.startYear}-12`,
    );
  });

  it("a student who joins after the first day is new and pays fees taken before as usual", async () => {
    const joinedOn = `${w.startYear + 1}-01-05`;
    const fresh = await student("Fresh", joinedOn);
    const { assignment } = await feesBillingService.billEnrollment(
      w.scope,
      { enrollmentId: fresh.enrollmentId },
      w.adminId,
    );
    expect(assignment.isNewStudent).toBe(true);
    expect(assignment.feeEffectiveFrom).toBe(joinedOn);

    const dues = await duesOf(fresh.id);
    expect(dues.some((d) => d.feeHeadId === w.admissionId)).toBe(true);
    expect(dues.some((d) => d.feeHeadId === w.annualId)).toBe(true);
    expect(dues.filter((d) => d.feeHeadId === w.tuitionId)[0]?.periodKey).toBe(
      `${w.startYear + 1}-01`,
    );
  });

  it("an existing student typed in late with no dates is not billed again for fees already taken", async () => {
    const bill = async (st: { id: string; enrollmentId: string }) => {
      const { assignment } = await feesBillingService.billEnrollment(w.scope, { enrollmentId: st.enrollmentId }, w.adminId);
      return { assignment, dues: await duesOf(st.id) };
    };
    // Typed in after Start billing, no admission date, "not a new admission".
    await db.update(academicYears).set({ onMskoolFrom: `${w.startYear}-04-05` }).where(eq(academicYears.id, w.yearId));
    const blank = await student("Blank", undefined, undefined, false);
    const { assignment, dues } = await bill(blank);
    expect(assignment).toMatchObject({ isNewStudent: false, feeEffectiveFrom: `${w.startYear}-04-05` });
    expect(dues.some((d) => d.feeHeadId === w.annualId)).toBe(false);
    // The same record marked as a new admission pays it.
    const fresh = await bill(await student("BlankNew", undefined, undefined, true));
    expect(fresh.assignment.isNewStudent).toBe(true);
    expect(fresh.dues.some((d) => d.feeHeadId === w.annualId)).toBe(true);
    await db.update(academicYears).set({ onMskoolFrom: w.firstDay }).where(eq(academicYears.id, w.yearId));
  });

  it("a monthly fee ticked as taken skips only the month the first day falls in", async () => {
    await feesBillingService.setSessionSettings(w.scope, w.yearId, { takenBeforeMskool: [w.annualId, w.tuitionId] });
    const st = await student("Ticked", `${w.startYear}-04-01`, `${w.startYear}-04-01`);
    await feesBillingService.billEnrollment(w.scope, { enrollmentId: st.enrollmentId }, w.adminId);
    expect((await duesOf(st.id)).filter((d) => d.feeHeadId === w.tuitionId).map((d) => d.periodKey.slice(5))).toEqual(["01", "02", "03"]);
    await feesBillingService.setSessionSettings(w.scope, w.yearId, { takenBeforeMskool: [w.annualId] });
  });

  it("unticking a fee taken before says who it would charge, and that is what gets charged", async () => {
    const ask = (heads: string[]) => feesBillingService.previewTakenBefore(w.scope, w.yearId, heads);
    const owed = async () =>
      (
        await db
          .select({ id: feeInstallments.id, studentId: feeInstallments.studentId, amount: feeInstallments.amount })
          .from(feeInstallments)
          .where(eq(feeInstallments.academicYearId, w.yearId))
      ).map((d) => ({ ...d, paise: Math.round(Number(d.amount) * 100) }));
    const saved = (await feesBillingService.getSessionSettings(w.scope, w.yearId)).takenBeforeMskool;
    expect(saved.length).toBeGreaterThan(0);
    const addAll = () =>
      feesBillingService.generateThrough(w.scope, { academicYearId: w.yearId, through: `${w.startYear + 1}-03-31` });
    // Whatever earlier tests left unbilled is billed first, so only the untick adds dues below.
    await addAll();
    expect(await ask(saved)).toEqual({ studentCount: 0, amount: "0.00" });

    const would = await ask([]);
    expect(would.studentCount).toBeGreaterThan(0);
    const before = new Set((await owed()).map((d) => d.id));
    await feesBillingService.setSessionSettings(w.scope, w.yearId, { takenBeforeMskool: [] });
    await addAll();
    const added = (await owed()).filter((d) => !before.has(d.id));
    expect(new Set(added.map((d) => d.studentId)).size).toBe(would.studentCount);
    expect(added.reduce((sum, d) => sum + d.paise, 0)).toBe(Math.round(Number(would.amount) * 100));

    // Nothing left to charge, and later tests start from the same list.
    await feesBillingService.setSessionSettings(w.scope, w.yearId, { takenBeforeMskool: saved });
    expect((await ask([])).studentCount).toBe(0);
  });

  it("the first day can't move once anyone is billed", async () => {
    await expect(academicService.updateAcademicYear(w.scope, w.yearId, { onMskoolFrom: `${w.startYear}-09-01` })).rejects.toThrow(/already started/);
    const answers = { attendanceBefore: "import" as const };
    await expect(setupService.saveAnswers(w.scope, w.adminId, { answers, onMskoolFrom: `${w.startYear}-09-01` })).rejects.toThrow(/already started/);
    // The same day again is fine, and bringing in the days before doesn't move it.
    await setupService.saveAnswers(w.scope, w.adminId, { answers, onMskoolFrom: w.firstDay });
    const [year] = await db.select().from(academicYears).where(eq(academicYears.id, w.yearId));
    expect(year).toMatchObject({ onMskoolFrom: w.firstDay, attendanceFromStart: false });
    const status = await setupService.getStatus(w.scope);
    expect(status).toMatchObject({ live: true, answered: true, midYear: true });
  });

  it("a school counting from the session start: fees taken in the run-up aren't billed to students already in", async () => {
    await db.update(academicYears).set({ onMskoolFrom: null }).where(eq(academicYears.id, w.yearId));
    const before = await student("March", `${w.startYear}-04-01`);
    const after = await student("May", `${w.startYear}-05-02`);
    const onceOf = async (st: { id: string; enrollmentId: string }) => {
      await feesBillingService.billEnrollment(w.scope, { enrollmentId: st.enrollmentId }, w.adminId);
      return (await duesOf(st.id)).filter((d) => d.feeHeadId === w.annualId).length;
    };
    expect(await onceOf(before)).toBe(0);
    expect(await onceOf(after)).toBe(1);
  });

  it("old dues of a child who left before being billed stay in their class's total", async () => {
    const owed = async () => {
      const desk = await feesDashboardService.desk([w.scope], { organizationId: w.orgId, academicYearId: w.yearId }, true);
      return Number(desk?.byClass.find((c) => c.classId === w.classId)?.owed);
    };
    const before = await owed();
    const st = await student("Leaver", `${w.startYear}-04-01`);
    await feesBillingService.createOpeningBalance(w.scope, { studentId: st.id, academicYearId: w.yearId, amount: "750.00" }, w.adminId);
    await enrollmentService.leaveEnrollment(w.scope, w.adminId, st.enrollmentId, { to: "withdrawn", leftOn: `${w.startYear}-05-01` });
    expect(await owed()).toBe(before + 750);
  });

  it("a family that paid ahead on paper: a payment with the old date settles the month", async () => {
    const st = await student("Ahead", `${w.startYear}-04-01`);
    await feesBillingService.billEnrollment(w.scope, { enrollmentId: st.enrollmentId }, w.adminId);
    const march = (await duesOf(st.id)).at(-1)!;
    const p = await feesCollectionService.recordPayment(
      w.scope,
      {
        studentId: st.id,
        academicYearId: w.yearId,
        paymentDate: `${w.startYear}-04-10`,
        paymentMode: "cash",
        allocations: [{ installmentId: march.id, amount: march.netAmount }],
      } as Parameters<typeof feesCollectionService.recordPayment>[1],
      w.adminId,
    );
    expect(p).toMatchObject({ paymentDate: `${w.startYear}-04-10`, lateFeeAmount: "0.00" });
    expect((await duesOf(st.id)).at(-1)).toMatchObject({ id: march.id, paymentStatus: "paid" });
  });
});
