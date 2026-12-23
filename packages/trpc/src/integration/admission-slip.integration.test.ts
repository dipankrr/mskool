import {
  academicService,
  admissionSlipService,
  enrollmentService,
  feesBillingService,
  feesCollectionService,
  feesService,
  organizationService,
  studentService,
} from "@repo/services";
import { db } from "@repo/db";
import { academicYears, feeHeads, feeInstallments, user } from "@repo/db/schema";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Admission slips against a real database (ADR-083): the fee table reads the
 * whole session (raised dues and the plan not raised yet), today's receipt
 * prints, fees need fee reports, and a branch never prints another's student.
 *
 * Dates follow the real clock: the session is built around today, so billing
 * raises this month and the plan holds the months after it.
 */
const RUN = `as-${randomUUID().slice(0, 8)}`;

/** A printer who may not send codes. */
const NOBODY = { userId: "nobody", canIssueCodes: false };

type Scope = Parameters<typeof admissionSlipService.summary>[0];
const w = {} as { scope: Scope; otherScope: Scope; yearId: string; classId: string; adminId: string; today: string };

const iso = (date: Date) => date.toISOString().slice(0, 10);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

async function schoolIn(name: string) {
  const org = await organizationService.createOrganization({
    name: `${RUN} ${name}`,
    legalName: `${RUN} ${name} Trust`,
    slug: `${RUN}-${name.toLowerCase()}`,
  });
  const school = await organizationService.createSchool(org.id, {
    name: `${name} School`,
    legalName: `${name} Public School`,
    code: name.slice(0, 3).toUpperCase(),
    board: "cbse",
  });
  return { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Scope;
}

async function admitted(tag: string) {
  const row = await studentService.createStudent(w.scope, {
    admissionNumber: `${RUN}-${tag}`,
    admissionDate: w.today,
    firstName: tag,
    lastName: "Slip",
    dateOfBirth: "2018-03-14",
    gender: "female",
  } as Parameters<typeof studentService.createStudent>[1]);
  const enrollment = await enrollmentService.createEnrollment(w.scope, {
    studentId: row.id,
    academicYearId: w.yearId,
    classId: w.classId,
    enrollmentDate: w.today,
  } as Parameters<typeof enrollmentService.createEnrollment>[1]);
  await feesBillingService.billEnrollment(w.scope, { enrollmentId: enrollment.id }, w.adminId);
  const dues = await db.select().from(feeInstallments).where(eq(feeInstallments.studentId, row.id));
  return { id: row.id, dues };
}

beforeAll(async () => {
  const scope = await schoolIn("Slip");
  const otherScope = await schoolIn("Elsewhere");
  // Kolkata's date, as the services use.
  const today = iso(new Date(Date.now() + 330 * 60_000));
  const [y, m] = today.split("-").map(Number) as [number, number];
  // Today's month is the sixth of twelve, so the plan always runs on after it.
  const start = new Date(Date.UTC(y, m - 1 - 5, 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 12, 0));
  const [year] = await db
    .insert(academicYears)
    .values({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId as string,
      name: `${RUN}`.slice(0, 20),
      startDate: iso(start),
      endDate: iso(end),
      originalEndDate: iso(end),
      status: "active",
      isCurrent: true,
    })
    .returning();
  if (!year) throw new Error("year");
  const klass = await academicService.createClass(scope, { name: "Three", numericOrder: 3 });
  const [admin] = await db
    .insert(user)
    .values({
      id: `admin-${RUN}`,
      name: "Admin",
      email: `${RUN}@slip-itg.test`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returning();
  if (!admin) throw new Error("admin");
  const [tuition] = await db
    .insert(feeHeads)
    .values({ organizationId: scope.organizationId, schoolId: scope.schoolId as string, name: "Tuition", category: "regular" })
    .returning();
  if (!tuition) throw new Error("head");
  const structure = await feesService.createFeeStructure(
    scope,
    { academicYearId: year.id, classId: klass.id, name: "Three fees" },
    admin.id,
  );
  await feesService.createFeeStructureLine(scope, structure.id, {
    feeHeadId: tuition.id,
    frequency: "monthly",
    amount: "1500.00",
  });
  Object.assign(w, { scope, otherScope, yearId: year.id, classId: klass.id, adminId: admin.id, today });
}, 180_000);

describe("admission slip", () => {
  it("reads the rest of the session: raised dues and the months still in the plan", async () => {
    const s = await admitted("PLAN");
    expect(s.dues.length).toBeGreaterThan(0);

    const summary = await admissionSlipService.summary(w.scope, s.id, true);
    expect(summary.admissionDate).toBe(w.today);
    expect(summary.className).toBe("Three");
    const fees = summary.fees!;
    expect(fees.hasPlan).toBe(true);
    // Admitted today, in the sixth month of twelve: this month and the six after it, at 1,500. Billing raised only this one.
    expect(fees.total).toBe("10500.00");
    expect(fees.paid).toBe("0.00");
    expect(fees.balance).toBe("10500.00");
    // More months in the plan than billing has raised.
    expect(fees.lines.instalments).toBe(7);
    expect(fees.lines.instalments).toBeGreaterThan(s.dues.length);
    expect(fees.fitsHalf.admission).toBe(true);
    expect(fees.receiptsToday).toEqual([]);
  }, 120_000);

  it("prints today's receipt, the paid months and the rest grouped", async () => {
    const s = await admitted("PAID");
    const payment = await feesCollectionService.recordPayment(
      w.scope,
      {
        studentId: s.id,
        academicYearId: w.yearId,
        paymentDate: w.today,
        paymentMode: "cash",
        allocations: s.dues.map((due) => ({ installmentId: due.id, amount: due.netAmount })),
      } as Parameters<typeof feesCollectionService.recordPayment>[1],
      w.adminId,
    );

    const summary = await admissionSlipService.summary(w.scope, s.id, true);
    expect(summary.fees!.receiptsToday).toEqual([payment.receiptNumber]);
    expect(summary.fees!.dueNow).toBe("0.00");
    expect(summary.fees!.paid).toBe(`${s.dues.length * 1500}.00`);

    const doc = await admissionSlipService.document(
      w.scope,
      { studentIds: [s.id], layout: "two", fees: "admission" },
      true,
      NOBODY,
    );
    expect(doc.slips).toBe(1);
    expect(doc.sheets).toBe(1);
    expect(doc.fileName).toContain(`${RUN}-PAID`);
    expect(doc.html).toContain(`${RUN}-PAID`);
    expect(doc.html).toContain(`Receipt ${payment.receiptNumber}`);
    expect(doc.html).toContain("₹10,500");
    expect(doc.html).toContain("OFFICE COPY");
    expect(doc.html).toContain('class="app"');
    // The months after this one print as one line: "Tuition, Jan to Mar".
    const m = Number(w.today.split("-")[1]);
    const next = MONTHS[m % 12]!;
    expect(doc.html).toContain(`Tuition, ${next} to `);
  }, 120_000);

  it("prints without fees for staff who can't see fee amounts, and refuses the fee choices", async () => {
    const s = await admitted("NOFEES");
    const summary = await admissionSlipService.summary(w.scope, s.id, false);
    expect(summary.fees).toBeNull();
    await expect(
      admissionSlipService.document(w.scope, { studentIds: [s.id], layout: "two", fees: "admission" }, false, NOBODY),
    ).rejects.toThrow("fee reports");
    const doc = await admissionSlipService.document(w.scope, { studentIds: [s.id], layout: "one", fees: "none" }, false, NOBODY);
    expect(doc.html).not.toContain('class="ft"');
  }, 120_000);

  it("lists everyone admitted between two days, with what is left", async () => {
    const s = await admitted("LIST");
    const list = await admissionSlipService.list(w.scope, { from: w.today, to: w.today }, true);
    const row = list.students.find((student) => student.studentId === s.id);
    expect(row?.balance).toBe("10500.00");
    expect(list.canSeeFees).toBe(true);

    const blind = await admissionSlipService.list(w.scope, { from: w.today, to: w.today, classId: w.classId }, false);
    expect(blind.students.find((student) => student.studentId === s.id)?.balance).toBeNull();

    const before = await admissionSlipService.list(w.scope, { from: "2000-01-01", to: "2000-01-31" }, true);
    expect(before.students).toEqual([]);
    await expect(admissionSlipService.list(w.scope, { from: w.today, to: "2000-01-01" }, true)).rejects.toThrow();
  }, 120_000);

  it("never prints another branch's student", async () => {
    const s = await admitted("FOREIGN");
    await expect(admissionSlipService.summary(w.otherScope, s.id, true)).rejects.toThrow("not found");
    await expect(
      admissionSlipService.document(w.otherScope, { studentIds: [s.id], layout: "two", fees: "none" }, false, NOBODY),
    ).rejects.toThrow("not found");
    expect((await admissionSlipService.list(w.otherScope, { from: w.today, to: w.today }, true)).students).toEqual([]);
  }, 120_000);
});
