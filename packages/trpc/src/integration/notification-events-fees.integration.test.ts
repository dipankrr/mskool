import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * FEE NOTIFICATION HOOKS beyond "received", against real Postgres: each save
 * writes its event in its own transaction, with the right key, and only when
 * it should.
 *
 *   - a bounced cheque, a reversed receipt and a refund each tell the family
 *     once, opening the payment; a pending cheque cancelled (or a reversal
 *     refused on it) says nothing;
 *   - a one-off charge tells the family, unless it was paid on the spot (the
 *     receipt is the news then);
 *   - a concession and a waived due each tell the family once.
 *
 * The fan-out is called on this suite's own events only (never `tick()`:
 * other suites' rows share the database). Its own org per run, like the
 * other fee suites; nothing is deleted.
 */

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  feeHeads,
  feeInstallments,
  notificationEvents,
  notifications,
  sections,
  studentEnrollments,
  studentPortalAccess,
  students,
  user,
} from "@repo/db/schema";
import {
  academicService,
  feesBillingService,
  feesCollectionService,
  feesService,
  notificationService,
  organizationService,
  todayInIst,
} from "@repo/services";
import { and, asc, eq, like } from "drizzle-orm";

const RUN = `nf-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();

const w = {} as {
  scope: DataScope;
  yearId: string;
  lastYearId: string;
  classId: string;
  sectionId: string;
  headId: string;
  adminId: string;
  familyId: string;
  asha: string;
  ravi: string;
  assignmentOf: Record<string, string>;
  balanceOf: Record<string, string>;
};

const eventsOf = (kind: string, where: { studentId?: string; sourceId?: string; dedupeKey?: string }) =>
  db
    .select()
    .from(notificationEvents)
    .where(
      and(
        eq(notificationEvents.organizationId, w.scope.organizationId),
        eq(notificationEvents.kind, kind),
        where.studentId ? eq(notificationEvents.studentId, where.studentId) : undefined,
        where.sourceId ? eq(notificationEvents.sourceId, where.sourceId) : undefined,
        where.dedupeKey ? eq(notificationEvents.dedupeKey, where.dedupeKey) : undefined,
      ),
    );

/** Every fee event this suite made for one source, whatever its kind. */
const feeEventsFor = (sourceId: string) =>
  db
    .select()
    .from(notificationEvents)
    .where(
      and(
        eq(notificationEvents.organizationId, w.scope.organizationId),
        eq(notificationEvents.sourceId, sourceId),
        like(notificationEvents.kind, "fees.%"),
      ),
    );

/** What one tick would do for this one event, and nothing else. */
async function fanOut(eventId: string): Promise<number> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(notificationEvents).where(eq(notificationEvents.id, eventId));
    const made = await notificationService.fanOut(tx, row!);
    await tx
      .update(notificationEvents)
      .set({ status: made > 0 ? "done" : "cancelled", processedAt: new Date() })
      .where(eq(notificationEvents.id, eventId));
    return made;
  });
}

/** The family inbox rows (one per child, read by every family login of it) of one kind. */
const inboxOf = (kind: string, studentId: string) =>
  db
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.organizationId, w.scope.organizationId),
        eq(notifications.audience, "family"),
        eq(notifications.kind, kind),
        eq(notifications.studentId, studentId),
      ),
    );

/**
 * One event of the kind for the source: right child, right key, and the
 * fan-out puts it in the family inbox. `link` is where the row opens.
 */
async function expectOneDelivered(kind: string, studentId: string, sourceId: string, dedupeKey: string, link: string) {
  const rows = await eventsOf(kind, { dedupeKey });
  expect(rows).toHaveLength(1);
  expect(rows[0]!.studentId).toBe(studentId);
  expect(rows[0]!.sourceId).toBe(sourceId);
  expect(await fanOut(rows[0]!.id)).toBe(1);
  const inbox = await inboxOf(kind, studentId);
  expect(inbox.map((n) => n.link)).toContain(link);
  return rows[0]!;
}

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "NF1", board: "cbse" });
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  const t = { organizationId: org.id, schoolId: school.id };

  const start = `${Number(TODAY.slice(0, 4)) - 1}-04-01`;
  const end = `${Number(TODAY.slice(0, 4)) + 1}-03-31`;
  const [last, year] = await db
    .insert(academicYears)
    .values([
      { ...t, name: "Last", startDate: "2020-04-01", endDate: "2021-03-31", originalEndDate: "2021-03-31", status: "upcoming" },
      { ...t, name: "Now", startDate: start, endDate: end, originalEndDate: end, status: "upcoming" },
    ])
    .returning();
  w.yearId = year!.id;
  w.lastYearId = last!.id;
  await academicService.setCurrentAcademicYear(w.scope, year!.id);

  w.classId = (await academicService.createClass(w.scope, { name: "NF 6", numericOrder: 6 })).id;
  await academicService.createSection(w.scope, {
    academicYearId: year!.id,
    classId: w.classId,
    name: "A",
  } as Parameters<typeof academicService.createSection>[1]);
  const [section] = await db.select({ id: sections.id }).from(sections).where(eq(sections.classId, w.classId));
  w.sectionId = section!.id;

  const person = async (role: string) => {
    const [u] = await db
      .insert(user)
      .values({ id: `${role}-${RUN}`, name: role, email: `${role}-${RUN}@notify.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
      .returning();
    return u!.id;
  };
  w.adminId = await person("admin");
  w.familyId = await person("family");

  const [head] = await db.insert(feeHeads).values({ ...t, name: "Tuition", category: "regular" }).returning();
  w.headId = head!.id;
  const structure = await feesService.createFeeStructure(
    w.scope,
    { academicYearId: year!.id, classId: w.classId, name: "NF fees" },
    w.adminId,
  );
  await feesService.createFeeStructureLine(w.scope, structure.id, {
    feeHeadId: w.headId,
    frequency: "monthly",
    amount: "1000.00",
  } as Parameters<typeof feesService.createFeeStructureLine>[2]);

  const kids = await db
    .insert(students)
    .values(
      ["Asha", "Ravi"].map((firstName) => ({
        ...t,
        admissionNumber: `${RUN}-${firstName}`,
        firstName,
        lastName: "Notify",
        dateOfBirth: "2014-01-01",
        gender: "other" as const,
      })),
    )
    .returning();
  w.asha = kids.find((k) => k.firstName === "Asha")!.id;
  w.ravi = kids.find((k) => k.firstName === "Ravi")!.id;
  const enrollments = await db
    .insert(studentEnrollments)
    .values(
      kids.map((k, i) => ({
        ...t,
        studentId: k.id,
        academicYearId: year!.id,
        classId: w.classId,
        sectionId: w.sectionId,
        rollNumber: String(i + 1),
        enrollmentDate: start,
        enrollmentStatus: "studying" as const,
      })),
    )
    .returning();
  await db.insert(studentPortalAccess).values(kids.map((k) => ({ userId: w.familyId, studentId: k.id, isActive: true })));

  w.assignmentOf = {};
  w.balanceOf = {};
  for (const e of enrollments) {
    const { assignment } = await feesBillingService.billEnrollment(w.scope, { enrollmentId: e.id }, w.adminId);
    w.assignmentOf[e.studentId] = assignment.id;
    const ob = await feesBillingService.createOpeningBalance(
      w.scope,
      { studentId: e.studentId, academicYearId: year!.id, originAcademicYearId: last!.id, amount: "5000.00" },
      w.adminId,
    );
    w.balanceOf[e.studentId] = (ob as { id: string }).id;
  }
}, 180_000);

const pay = (studentId: string, mode: "cash" | "cheque") =>
  feesCollectionService.recordPayment(
    w.scope,
    {
      studentId,
      academicYearId: w.yearId,
      paymentDate: TODAY,
      paymentMode: mode,
      allocations: [],
      openingBalanceAllocations: [{ openingBalanceId: w.balanceOf[studentId]!, amount: "100.00" }],
      ...(mode === "cheque" ? { transactionReference: "000123", bankName: "Test Bank", chequeDate: TODAY } : {}),
    } as unknown as Parameters<typeof feesCollectionService.recordPayment>[1],
    w.adminId,
  );
const transition = (paymentId: string) =>
  ({ paymentId, reason: "Test" }) as Parameters<typeof feesCollectionService.bouncePayment>[1];

describe("payments going back", () => {
  it("a bounced cheque tells the family once, opening the payment", async () => {
    const p = await pay(w.asha, "cheque");
    expect(p.paymentStatus).toBe("pending");
    await feesCollectionService.bouncePayment(w.scope, transition(p.id), w.adminId);
    await expectOneDelivered("fees.bounced", w.asha, p.id, `fees.bounced:${p.id}`, `/family/payment/${p.id}`);
    expect(await eventsOf("fees.refunded", { sourceId: p.id })).toHaveLength(0);
  }, 120_000);

  it("a reversed cleared receipt tells the family once, as a reversal", async () => {
    const p = await pay(w.asha, "cash");
    await feesCollectionService.reversePayment(w.scope, transition(p.id), w.adminId);
    const ev = await expectOneDelivered("fees.refunded", w.asha, p.id, `fees.reversed:${p.id}`, `/family/payment/${p.id}`);
    expect(ev.params).toEqual({ mode: "reversed" });
  }, 120_000);

  it("a pending cheque cancelled, or a refused reversal on it, says nothing", async () => {
    const p = await pay(w.ravi, "cheque");
    await expect(feesCollectionService.reversePayment(w.scope, transition(p.id), w.adminId)).rejects.toThrow();
    await feesCollectionService.cancelPayment(w.scope, transition(p.id), w.adminId);
    expect(await feeEventsFor(p.id)).toHaveLength(0);
  }, 120_000);

  it("a refund tells the family once per refund, opening the original receipt", async () => {
    const p = await pay(w.ravi, "cash");
    const refund = await feesCollectionService.recordRefund(
      w.scope,
      {
        originalPaymentId: p.id,
        refundAmount: "40.00",
        refundDate: TODAY,
        refundMode: "cash",
        reason: "Overpaid",
      } as Parameters<typeof feesCollectionService.recordRefund>[1],
      w.adminId,
    );
    const ev = await expectOneDelivered("fees.refunded", w.ravi, p.id, `fees.refunded:${refund.id}`, `/family/payment/${p.id}`);
    expect(ev.params).toEqual({ mode: "refund" });

    // A second part refund is its own news.
    const second = await feesCollectionService.recordRefund(
      w.scope,
      {
        originalPaymentId: p.id,
        refundAmount: "10.00",
        refundDate: TODAY,
        refundMode: "cash",
        reason: "Overpaid again",
      } as Parameters<typeof feesCollectionService.recordRefund>[1],
      w.adminId,
    );
    expect(await eventsOf("fees.refunded", { sourceId: p.id })).toHaveLength(2);
    expect(await eventsOf("fees.refunded", { dedupeKey: `fees.refunded:${second.id}` })).toHaveLength(1);
  }, 120_000);
});

describe("dues added or lowered", () => {
  it("a one-off charge tells the family with its label and date, no amount", async () => {
    const { due } = await feesCollectionService.addOneOffCharge(
      w.scope,
      { studentId: w.asha, academicYearId: w.yearId, description: "School dress", amount: "750.00", dueDate: TODAY },
      w.adminId,
    );
    const ev = await expectOneDelivered("fees.charge_added", w.asha, due!.id, `fees.charge_added:${due!.id}`, "/family/fees");
    expect(ev.params).toEqual({ label: "School dress", dueDate: TODAY });
    const [row] = await inboxOf("fees.charge_added", w.asha);
    expect(row!.body).not.toContain("750");
  }, 120_000);

  it("a one-off charge paid on the spot leaves no charge_added, only the receipt", async () => {
    const { due, payment } = await feesCollectionService.addOneOffCharge(
      w.scope,
      {
        studentId: w.ravi,
        academicYearId: w.yearId,
        description: "Notebook",
        amount: "120.00",
        paid: { paymentMode: "cash" },
      } as Parameters<typeof feesCollectionService.addOneOffCharge>[1],
      w.adminId,
    );
    expect(await eventsOf("fees.charge_added", { sourceId: due!.id })).toHaveLength(0);
    expect(await eventsOf("fees.received", { sourceId: payment!.id })).toHaveLength(1);
  }, 120_000);

  it("a concession tells the family once", async () => {
    const concession = await feesService.createConcession(
      w.scope,
      w.assignmentOf[w.asha]!,
      {
        concessionType: "other",
        calculationType: "flat",
        value: "300.00",
        feeHeadId: w.headId,
        validFrom: `${Number(TODAY.slice(0, 4)) - 1}-04-01`,
      } as Parameters<typeof feesService.createConcession>[2],
      w.adminId,
    );
    await expectOneDelivered("fees.concession", w.asha, concession.id, `fees.concession:${concession.id}`, "/family/fees");
  }, 120_000);

  it("a waived due tells the family once", async () => {
    const [due] = await db
      .select()
      .from(feeInstallments)
      .where(
        and(
          eq(feeInstallments.studentId, w.ravi),
          eq(feeInstallments.feeHeadId, w.headId),
          eq(feeInstallments.paymentStatus, "unpaid"),
        ),
      )
      .orderBy(asc(feeInstallments.dueDate))
      .limit(1);
    expect(due).toBeDefined();
    await feesCollectionService.waiveInstallment(w.scope, due!.id, w.adminId);
    await expectOneDelivered("fees.concession", w.ravi, due!.id, `fees.waived:${due!.id}`, "/family/fees");
  }, 120_000);
});
