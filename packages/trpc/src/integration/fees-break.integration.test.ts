import {
  academicService,
  enrollmentService,
  feesBillingService,
  feesCollectionService,
  feesCorrectionService,
  feesIntegrityService,
  feesOldService,
  feesSecondLookService,
  feesService,
  feesSessionService,
  organizationService,
  studentService,
  todayInIst,
} from "@repo/services";
import { emptyOldFeeRow } from "@repo/contracts/old-fees";
import { getRedis } from "@repo/authz";
import { createConcessionSchema, createOneOffChargeSchema, createOpeningBalanceSchema, recordPaymentSchema, recordRefundSchema } from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  feeHeads,
  feeInstallments,
  feePayments,
  feeRefunds,
  openingBalances,
  studentEnrollments,
  studentFeeAssignments,
  user,
} from "@repo/db/schema";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * BREAKING IT ON PURPOSE.
 *
 * Connections killed mid-save, everybody pressing everything on one student at
 * once, more savers than database connections, and ids from another school. A
 * refusal is a fine answer; money lost, counted twice or shown to the wrong
 * school is not, and neither is a raw database error for a normal race.
 */
const RUN = `fb-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();
const REPEAT = Number(process.env.FEES_RACE_REPEAT ?? 5);

type Scope = Parameters<typeof feesBillingService.generateThrough>[0];
const w = {} as {
  scope: Scope;
  orgId: string;
  schoolId: string;
  yearId: string;
  oldYearId: string;
  classId: string;
  adminId: string;
  tuitionId: string;
  labId: string;
  sessionStart: string;
  oldStart: string;
};

let counter = 0;
async function billed(tag: string) {
  counter += 1;
  const row = await studentService.createStudent(w.scope, {
    admissionNumber: `${RUN}-${tag}-${counter}`,
    firstName: tag,
    lastName: "Race",
    dateOfBirth: "2012-01-01",
    gender: "other",
  } as Parameters<typeof studentService.createStudent>[1]);
  const enrollment = await enrollmentService.createEnrollment(w.scope, {
    studentId: row.id,
    academicYearId: w.yearId,
    classId: w.classId,
    enrollmentDate: w.sessionStart,
    isNewAdmission: false,
  } as Parameters<typeof enrollmentService.createEnrollment>[1]);
  const { assignment } = await feesBillingService.billEnrollment(
    w.scope,
    { enrollmentId: enrollment.id },
    w.adminId,
  );
  return { id: row.id, assignmentId: assignment.id };
}

/** A student of the old (closing) session with one due of `amount`. */
async function oldStudent(tag: string, amount: string) {
  counter += 1;
  const row = await studentService.createStudent(w.scope, {
    admissionNumber: `${RUN}-${tag}-${counter}`,
    firstName: tag,
    lastName: "Old",
    dateOfBirth: "2012-01-01",
    gender: "other",
  } as Parameters<typeof studentService.createStudent>[1]);
  await enrollmentService.createEnrollment(w.scope, {
    studentId: row.id,
    academicYearId: w.oldYearId,
    classId: w.classId,
    enrollmentDate: w.oldStart,
    isNewAdmission: false,
  } as Parameters<typeof enrollmentService.createEnrollment>[1]);
  const [due] = await db
    .insert(feeInstallments)
    .values({
      organizationId: w.orgId,
      schoolId: w.schoolId,
      studentId: row.id,
      academicYearId: w.oldYearId,
      feeHeadId: w.tuitionId,
      periodKey: `one:${randomUUID()}`,
      description: "Old tuition",
      amount,
      netAmount: amount,
      dueDate: `${w.oldStart.slice(0, 4)}-12-10`,
      lateFeeExempt: true,
    })
    .returning();
  if (!due) throw new Error("due");
  return { id: row.id, due };
}

const duesOf = (studentId: string) =>
  db
    .select()
    .from(feeInstallments)
    .where(and(eq(feeInstallments.studentId, studentId), ne(feeInstallments.paymentStatus, "cancelled")))
    .orderBy(feeInstallments.dueDate, feeInstallments.periodKey);

function pay(
  studentId: string,
  allocations: { installmentId: string; amount: string }[],
  extra: Record<string, unknown> = {},
  yearId = w.yearId,
) {
  // The old session's money is dated inside it: its last March.
  const date = yearId === w.oldYearId ? `${w.sessionStart.slice(0, 4)}-03-20` : TODAY;
  return feesCollectionService.recordPayment(
    w.scope,
    {
      studentId,
      academicYearId: yearId,
      paymentDate: date,
      paymentMode: "cash",
      allocations,
      ...extra,
    } as Parameters<typeof feesCollectionService.recordPayment>[1],
    w.adminId,
  );
}

async function rulesHold(studentIds: string[], context: string) {
  const breaks = await feesIntegrityService.check({ schoolId: w.schoolId, studentIds });
  if (breaks.length > 0) {
    throw new Error(`Fee rules broken after ${context}:\n${breaks.map((b) => `  ${b.rule}: ${b.message}`).join("\n")}`);
  }
}

/** A refusal is a correct answer to a race. A crash or a raw database error is not. */
function onlyRefusals(results: PromiseSettledResult<unknown>[], context: string) {
  for (const r of results) {
    if (r.status === "rejected") {
      const code = (r.reason as { code?: string }).code;
      const message = r.reason instanceof Error ? r.reason.message : String(r.reason);
      if (!code || /^\d/.test(code)) throw new Error(`${context}: not a refusal (${code ?? "no code"}): ${(r.reason as { cause?: Error }).cause?.message ?? ""} ${message}`);
    }
  }
}

const cents = (v: string | null | undefined) => Math.round(Number(v ?? 0) * 100);

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const school = await organizationService.createSchool(org.id, {
    name: "Race School",
    legalName: "Race School",
    code: "RAC",
    board: "cbse",
  });
  w.orgId = org.id;
  w.schoolId = school.id;
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Scope;

  const thisYear = Number(TODAY.slice(0, 4));
  const startYear = Number(TODAY.slice(5, 7)) >= 4 ? thisYear : thisYear - 1;
  w.sessionStart = `${startYear}-04-01`;
  w.oldStart = `${startYear - 1}-04-01`;
  const [old] = await db
    .insert(academicYears)
    .values({
      organizationId: org.id,
      schoolId: school.id,
      name: `${startYear - 1}-${String(startYear).slice(2)}`,
      startDate: w.oldStart,
      endDate: `${startYear}-03-31`,
      originalEndDate: `${startYear}-03-31`,
      status: "closing",
    })
    .returning();
  const [year] = await db
    .insert(academicYears)
    .values({
      organizationId: org.id,
      schoolId: school.id,
      name: `${startYear}-${String(startYear + 1).slice(2)}`,
      startDate: w.sessionStart,
      endDate: `${startYear + 1}-03-31`,
      originalEndDate: `${startYear + 1}-03-31`,
      isCurrent: true,
      status: "active",
    })
    .returning();
  if (!year || !old) throw new Error("years");
  w.yearId = year.id;
  w.oldYearId = old.id;

  const klass = await academicService.createClass(w.scope, { name: "Six", numericOrder: 6 });
  w.classId = klass.id;
  const [admin] = await db
    .insert(user)
    .values({
      id: `admin-${RUN}`,
      name: "Admin",
      email: `${RUN}@fees-break.test`,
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
      .values({ organizationId: org.id, schoolId: school.id, name, category: "regular" })
      .returning();
    if (!row) throw new Error("head");
    return row.id;
  };
  w.tuitionId = await head("Tuition");
  w.labId = await head("Lab");

  await feesBillingService.setSessionSettings(w.scope, w.yearId, { dueDay: 10 });
  const structure = await feesService.createFeeStructure(
    w.scope,
    { academicYearId: w.yearId, classId: w.classId, name: "Six" },
    w.adminId,
  );
  await feesService.createFeeStructureLine(w.scope, structure.id, {
    feeHeadId: w.tuitionId,
    frequency: "monthly",
    amount: "300.00",
  });
  await feesService.createFeeStructureLine(w.scope, structure.id, {
    feeHeadId: w.labId,
    frequency: "quarterly",
    amount: "600.00",
  });
  await feesService.createLateFeeRule(
    w.scope,
    {
      gracePeriodDays: 0,
      calculationType: "flat",
      value: "50.00",
      applyPer: "month",
      effectiveFrom: w.sessionStart,
    } as Parameters<typeof feesService.createLateFeeRule>[1],
    w.adminId,
  );
  await feesBillingService.startBilling(w.scope, structure.id, w.adminId);
}, 300_000);


const isRefusal = (e: unknown) => e instanceof Error && e.name === "ServiceRefusal";
const settle = (jobs: (() => Promise<unknown>)[]) => Promise.allSettled(jobs.map((j) => j()));
const shuffle = <T,>(xs: T[]) => xs.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
const paymentsOf = (studentId: string) => db.select().from(feePayments).where(eq(feePayments.studentId, studentId));

describe("the database connection is cut at random moments", () => {
  it("every payment, bounce and refund happens exactly once, however often it is pressed again", async () => {
    const kids = await Promise.all(Array.from({ length: 12 }, () => billed("cut")));
    let cutting = true;
    let cuts = 0;
    const cutter = (async () => {
      const killer = (q: ReturnType<typeof sql>) => db.execute<{ hit: boolean }>(q).catch(() => []);
      while (cutting) {
        // Only connections in the middle of a transaction: the worst moment.
        const hit = await killer(sql`select pg_terminate_backend(pid) from pg_stat_activity
          where datname = current_database() and pid <> pg_backend_pid() and xact_start is not null
          order by random() limit 1`);
        cuts += hit.length;
        await new Promise((r) => setTimeout(r, 25));
      }
    })();

    /** What a person does: presses again until it is saved or the app says why not. */
    const until = async <T,>(press: () => Promise<T>): Promise<T | "refused"> => {
      for (let i = 0; i < 200; i += 1) {
        try {
          return await press();
        } catch (e) {
          if (isRefusal(e)) return "refused";
          await new Promise((r) => setTimeout(r, 10));
        }
      }
      throw new Error("never got through");
    };

    try {
      await Promise.all(
        kids.map(async (kid, i) => {
          const dues = (await until(() => duesOf(kid.id))) as Awaited<ReturnType<typeof duesOf>>;
          for (const [n, due] of dues.slice(0, 5).entries()) {
            const ref = `cut-${kid.id}-${n}`;
            const saved = await until(() => pay(kid.id, [{ installmentId: due.id, amount: due.netAmount }], { clientReference: ref, paymentMode: n === 1 ? "cheque" : "cash" }));
            if (saved === "refused") throw new Error(`payment ${n} of student ${i} refused`);
            if (n === 1) await until(() => feesCollectionService.bouncePayment(w.scope, { paymentId: saved.id, reason: "Bounced" }, w.adminId));
            if (n === 2)
              await until(() =>
                feesCollectionService.recordRefund(
                  w.scope,
                  { originalPaymentId: saved.id, refundAmount: "100.00", refundDate: TODAY, refundMode: "cash", reason: "Back", alreadyRefunded: "0.00" } as never,
                  w.adminId,
                ),
              );
          }
        }),
      );
    } finally {
      cutting = false;
      await cutter;
      // The pool finds out about a cut connection only when it next uses it.
      for (let i = 0; i < 3; i += 1) await Promise.allSettled(Array.from({ length: 60 }, () => db.execute(sql`select pg_sleep(0.02)`)));
    }
    console.log(`connections cut: ${cuts}`);
    expect(cuts).toBeGreaterThan(10);

    for (const kid of kids) {
      const paid = await paymentsOf(kid.id);
      expect(paid.length).toBe(5);
      expect(paid.filter((p) => p.paymentStatus === "bounced").length).toBe(1);
      const back = await db.select().from(feeRefunds).where(eq(feeRefunds.studentId, kid.id));
      expect(back.length).toBe(1);
    }
    await rulesHold(kids.map((k) => k.id), "connections cut");
  }, 240_000);
});

describe("everyone presses everything on one student at once", () => {
  it("ends with books that add up, and nobody sees a database error", async () => {
    for (let round = 0; round < REPEAT * 3; round += 1) {
      const kid = await billed("mob");
      const dues = await duesOf(kid.id);
      const [a, b, c, d] = dues as [(typeof dues)[0], (typeof dues)[0], (typeof dues)[0], (typeof dues)[0]];
      const first = await pay(kid.id, [{ installmentId: a.id, amount: a.netAmount }], { paymentMode: "cheque" });
      const concession = {
        concessionType: "management_discount", calculationType: "percentage", value: "50.00", reason: "Mob",
        validFrom: w.sessionStart, validTo: null, feeHeadId: null,
      } as never;
      const results = await settle(
        shuffle<() => Promise<unknown>>([
          () => pay(kid.id, [{ installmentId: b.id, amount: b.netAmount }]),
          () => pay(kid.id, [{ installmentId: b.id, amount: "100.00" }, { installmentId: c.id, amount: c.netAmount }]),
          () => feesCollectionService.waiveInstallment(w.scope, c.id, w.adminId),
          () => feesCollectionService.waiveInstallment(w.scope, d.id, w.adminId),
          () => feesCollectionService.undoWaiver(w.scope, d.id, "wrong one", w.adminId),
          () => feesCollectionService.bouncePayment(w.scope, { paymentId: first.id, reason: "No funds" }, w.adminId),
          () => feesCollectionService.clearPayment(w.scope, { paymentId: first.id, reason: "In bank" }, w.adminId),
          () => feesService.createConcession(w.scope, kid.assignmentId, concession, w.adminId),
          () => feesBillingService.generateThrough(w.scope, { academicYearId: w.yearId, through: `${Number(w.sessionStart.slice(0, 4)) + 1}-03-31`, classId: w.classId }),
          () => feesBillingService.cancelDue(w.scope, d.id),
          () => feesBillingService.setAssignmentStatus(w.scope, kid.assignmentId, "suspended"),
          () => feesBillingService.recomputeAssignmentConcessions(w.scope, kid.assignmentId),
        ]),
      );
      onlyRefusals(results, `mob round ${round}`);
      await rulesHold([kid.id], `mob round ${round}`);
    }
  }, 240_000);

  it("more savers than database connections: all of them get through", async () => {
    const kids = await Promise.all(Array.from({ length: 30 }, () => billed("flood")));
    const jobs: (() => Promise<unknown>)[] = [];
    for (const kid of kids) for (const due of (await duesOf(kid.id)).slice(0, 3)) jobs.push(() => pay(kid.id, [{ installmentId: due.id, amount: due.netAmount }]));
    const began = Date.now();
    const results = await settle(jobs);
    console.log(`${jobs.length} payments at once: ${Date.now() - began} ms`);
    expect(results.filter((r) => r.status === "rejected").map((r) => String((r as PromiseRejectedResult).reason))).toEqual([]);
    await rulesHold(kids.map((k) => k.id), "flood");
  }, 240_000);
});

describe("closing the session while people work in it", () => {
  it("waiving as it closes is saved or refused, never a database error", async () => {
    for (let round = 0; round < REPEAT * 2; round += 1) {
      const kids = await Promise.all(Array.from({ length: 6 }, (_, i) => oldStudent(`cl${i}`, "500.00")));
      const results = await settle([
        ...kids.slice(0, 4).map((k) => () => feesCollectionService.waiveInstallment(w.scope, k.due.id, w.adminId)),
        () => feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId, { leaveUnbilled: true }),
        ...kids.slice(4).map((k) => () => feesCollectionService.waiveInstallment(w.scope, k.due.id, w.adminId)),
      ]);
      const [year] = await db.select().from(academicYears).where(eq(academicYears.id, w.oldYearId));
      if (year?.status === "closed") await feesSessionService.reopenSession(w.scope, w.oldYearId, "again", w.adminId);
      onlyRefusals(results, `close round ${round}`);
      await rulesHold(kids.map((k) => k.id), `close round ${round}`);
    }
  }, 240_000);
});

describe("closing the session while its billing is being changed", () => {
  it("one waits for the other, and neither is killed", async () => {
    // The old session billed for real, with months the hourly job hasn't made.
    await db.update(academicYears).set({ status: "active" }).where(eq(academicYears.id, w.oldYearId));
    const plan = await feesService.createFeeStructure(w.scope, { academicYearId: w.oldYearId, classId: w.classId, name: "Old six" }, w.adminId);
    await feesService.createFeeStructureLine(w.scope, plan.id, { feeHeadId: w.tuitionId, frequency: "monthly", amount: "300.00" });
    const kids: { id: string; assignmentId: string }[] = [];
    for (let i = 0; i < 8; i += 1) {
      const kid = await studentService.createStudent(w.scope, { admissionNumber: `${RUN}-yc-${i}`, firstName: "Yc", lastName: "O", dateOfBirth: "2012-01-01", gender: "other" } as never);
      const e = await enrollmentService.createEnrollment(w.scope, { studentId: kid.id, academicYearId: w.oldYearId, classId: w.classId, enrollmentDate: w.oldStart, isNewAdmission: false } as never);
      const { assignment } = await feesBillingService.billEnrollment(w.scope, { enrollmentId: e.id }, w.adminId);
      kids.push({ id: kid.id, assignmentId: assignment.id });
    }
    await db.update(academicYears).set({ status: "closing" }).where(eq(academicYears.id, w.oldYearId));
    for (let round = 0; round < REPEAT * 3; round += 1) {
      const jobs = kids.map((k, i) => () =>
        i % 4 === 0
          ? feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, round % 2 ? "active" : "suspended")
          : i % 4 === 1
            ? feesService.createConcession(w.scope, k.assignmentId, { concessionType: "other", calculationType: "flat", value: `${round + 1}.00`, reason: "x", validFrom: w.oldStart, validTo: null, feeHeadId: w.tuitionId } as never, w.adminId)
            : i % 4 === 2
              ? feesBillingService.recomputeAssignmentConcessions(w.scope, k.assignmentId)
              : feesBillingService.generateThrough(w.scope, { academicYearId: w.oldYearId }),
      );
      const results = await settle(shuffle([...jobs, () => feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId, { leaveUnbilled: true })]));
      const [year] = await db.select().from(academicYears).where(eq(academicYears.id, w.oldYearId));
      if (year?.status === "closed") await feesSessionService.reopenSession(w.scope, w.oldYearId, "again", w.adminId);
      onlyRefusals(results, `billing change as it closes, round ${round}`);
      await rulesHold(kids.map((k) => k.id), `billing change as it closes, round ${round}`);
    }
  }, 240_000);
});

describe("an online payment", () => {
  const online = (studentId: string, order: string, amount: string) =>
    feesCollectionService.recordGatewayPayment({ organizationId: w.orgId, studentId, gatewayOrderId: order, amount, paymentDate: TODAY });

  it("books never say more came in than the bank sent", async () => {
    const kid = await billed("online");
    // Everything before this month is late, so the counter would add ₹50 a month.
    const sent = "300.00";
    await db.update(feeInstallments).set({ dueDate: `${w.sessionStart.slice(0, 4)}-05-10` }).where(eq(feeInstallments.id, (await duesOf(kid.id))[0]!.id));
    const got = await online(kid.id, `o-${kid.id}`, sent).catch((e: unknown) => {
      if (isRefusal(e)) return null;
      throw e;
    });
    if (got) expect(cents(got.amount) + cents(got.lateFeeAmount)).toBe(cents(sent));
    await rulesHold([kid.id], "online");
  });

  it("an order number already used by another student is not answered as saved", async () => {
    const [one, two] = [await billed("online"), await billed("online")];
    await db.update(feeInstallments).set({ lateFeeExempt: true }).where(inArray(feeInstallments.studentId, [one.id, two.id]));
    const order = `same-${one.id}`;
    const saved = await online(one.id, order, "300.00");
    expect((await online(one.id, order, "300.00")).id).toBe(saved.id);
    await expect(online(two.id, order, "300.00")).rejects.toMatchObject({ name: "ServiceRefusal" });
    await expect(online(one.id, order, "900.00")).rejects.toMatchObject({ name: "ServiceRefusal" });
  });

  it("dues from two sessions: saved whole, or refused aloud", async () => {
    const kid = await oldStudent("online", "200.00");
    await enrollmentService.createEnrollment(w.scope, {
      studentId: kid.id, academicYearId: w.yearId, classId: w.classId, enrollmentDate: w.sessionStart, isNewAdmission: false,
    } as never);
    await db.insert(feeInstallments).values({
      organizationId: w.orgId, schoolId: w.schoolId, studentId: kid.id, academicYearId: w.yearId, feeHeadId: w.tuitionId,
      periodKey: `one:${randomUUID()}`, description: "New", amount: "300.00", netAmount: "300.00", dueDate: TODAY, lateFeeExempt: true,
    });
    const got = await online(kid.id, `two-${kid.id}`, "400.00").catch((e: unknown) => {
      if (isRefusal(e)) return null;
      throw e;
    });
    if (!got) expect(await paymentsOf(kid.id)).toEqual([]);
    await rulesHold([kid.id], "two sessions online");
  });
});

describe("rows changed behind the app's back", () => {
  it("the checks notice every kind of damage", async () => {
    const kid = await billed("damage");
    const other = await billed("damage2");
    const dues = await duesOf(kid.id);
    const [a, b, c] = dues as [(typeof dues)[0], (typeof dues)[0], (typeof dues)[0]];
    const theirs = (await duesOf(other.id))[0]!;
    await feesBillingService.createOpeningBalance(w.scope, { studentId: kid.id, academicYearId: w.yearId, amount: "700.00", description: "Old" } as never, w.adminId);
    const [old] = await db.select().from(openingBalances).where(eq(openingBalances.studentId, kid.id));
    const p = await pay(kid.id, [{ installmentId: a.id, amount: a.netAmount }], {
      openingBalanceAllocations: [{ openingBalanceId: old!.id, amount: "200.00" }],
    });
    const rows = (await duesOf(kid.id)).filter((d) => d.paymentStatus === "unpaid" && d.periodKey <= TODAY.slice(0, 7) && d.feeHeadId === w.tuitionId);
    const past = rows[0] ?? c;
    const damage: Record<string, ReturnType<typeof sql>> = {
      "a paid fee marked unpaid": sql`update fee_installments set paid_amount = 0, payment_status = 'unpaid' where id = ${a.id}`,
      "an unpaid fee marked paid": sql`update fee_installments set paid_amount = net_amount, payment_status = 'paid' where id = ${b.id}`,
      "a fee made cheaper": sql`update fee_installments set amount = 1, net_amount = 1 where id = ${past.id}`,
      "a fee deleted": sql`delete from fee_installments where id = ${past.id}`,
      "a fee quietly cancelled": sql`update fee_installments set payment_status = 'cancelled', cancel_reason = 'left' where id = ${past.id}`,
      "a fee marked waived": sql`update fee_installments set payment_status = 'waived' where id = ${past.id}`,
      "a discount nobody gave": sql`update fee_installments set discount_amount = 50, net_amount = net_amount - 50 where id = ${past.id}`,
      "a concession nobody gave": sql`update fee_installments set concession_amount = 50, net_amount = net_amount - 50 where id = ${past.id}`,
      "a receipt made bigger": sql`update fee_payments set amount = amount + 100 where id = ${p.id}`,
      "a receipt made smaller": sql`update fee_payments set amount = amount - 100 where id = ${p.id}`,
      "a receipt marked bounced by hand": sql`update fee_payments set payment_status = 'bounced' where id = ${p.id}`,
      "a receipt's line removed": sql`delete from payment_allocations where payment_id = ${p.id}`,
      "a receipt moved to another student": sql`update fee_payments set student_id = ${other.id} where id = ${p.id}`,
      "a receipt's line moved to another student's fee": sql`update payment_allocations set installment_id = ${theirs.id} where payment_id = ${p.id}`,
      "a late fee added to a receipt": sql`update fee_payments set late_fee_amount = late_fee_amount + 50 where id = ${p.id}`,
      "previous dues lowered": sql`update opening_balances set amount = 300 where id = ${old!.id}`,
      "previous dues cancelled": sql`update opening_balances set status = 'cancelled' where id = ${old!.id}`,
      "previous dues marked paid": sql`update opening_balances set paid_amount = amount, status = 'paid' where id = ${old!.id}`,
      "previous dues marked unpaid": sql`update opening_balances set paid_amount = 0, status = 'unpaid' where id = ${old!.id}`,
      "a fee charged twice": sql`insert into fee_installments (organization_id, school_id, student_id, student_fee_assignment_id, academic_year_id, fee_head_id, period_key, description, amount, net_amount, due_date)
        select organization_id, school_id, student_id, student_fee_assignment_id, academic_year_id, fee_head_id, ${`q:${past.periodKey}`}, description, amount, net_amount, due_date from fee_installments where id = ${past.id}`,
      "money in the ledger with no receipt": sql`insert into financial_transactions (organization_id, school_id, student_id, academic_year_id, transaction_type, direction, amount, transaction_date)
        values (${w.orgId}, ${w.schoolId}, ${kid.id}, ${w.yearId}, 'fee_payment', 'credit', 500, ${TODAY})`,
    };
    const { balanceAmount: _made, ...asItWas } = past;
    void _made;
    const missed: string[] = [];
    const stoppedByDatabase: string[] = [];
    await rulesHold([kid.id, other.id], "before damage");
    for (const [name, harm] of Object.entries(damage)) {
      // Kept only long enough to look, then put back.
      let found = 0;
      try {
        await db.transaction(async (tx) => {
          await tx.execute(harm);
          found = (await feesIntegrityService.check({ schoolId: w.schoolId, studentIds: [kid.id, other.id] }, tx)).length;
          throw new Error("put back");
        });
      } catch (e) {
        if (!(e instanceof Error && e.message === "put back")) {
          stoppedByDatabase.push(`${name}: ${String((e as { cause?: Error }).cause?.message ?? e).slice(0, 110)}`);
          continue;
        }
      }
      if (found === 0) missed.push(name);
    }
    console.log("stopped by the database:\n  " + stoppedByDatabase.join("\n  "));
    console.log("not seen by the check on saving (left for the daily one):\n  " + missed.join("\n  "));

    // Those the first check can't see are the daily second calculation's job.
    const unseen: string[] = [];
    for (const name of missed) {
      await db.execute(damage[name]!);
      const found = await feesSecondLookService.check(w.schoolId, { studentIds: [kid.id], settleMs: 0 });
      if (found.length === 0) unseen.push(name);
      await db.insert(feeInstallments).values(asItWas).onConflictDoUpdate({ target: feeInstallments.id, set: asItWas });
      await db.execute(sql`delete from fee_installments where student_id = ${kid.id} and period_key like 'q:%' and fee_head_id = ${w.tuitionId}`);
    }
    expect(unseen).toEqual([]);
  }, 120_000);

  it("the ledger can't be changed or deleted from", async () => {
    for (const harm of [
      sql`update financial_transactions set amount = 1 where school_id = ${w.schoolId}`,
      sql`delete from financial_transactions where school_id = ${w.schoolId}`,
    ]) {
      await expect(db.transaction(async (tx) => {
        await tx.execute(harm);
        throw new Error("it was allowed");
      })).rejects.not.toThrow("it was allowed");
    }
  });
});

describe("a clerk of another school sends this school's ids", () => {
  it("reads nothing and changes nothing", async () => {
    const org = await organizationService.createOrganization({ name: `${RUN}-x`, legalName: `${RUN}-x`, slug: `${RUN}-x` });
    const theirs = await organizationService.createSchool(org.id, { name: "Other", legalName: "Other", code: "OTH", board: "cbse" });
    // And one from the same trust, another branch.
    const branch = await organizationService.createSchool(w.orgId, { name: "Branch", legalName: "Branch", code: "BRN", board: "cbse" });
    const kid = await billed("mine");
    const dues = await duesOf(kid.id);
    const [a, b] = dues as [(typeof dues)[0], (typeof dues)[0]];
    const p = await pay(kid.id, [{ installmentId: a.id, amount: a.netAmount }], { paymentMode: "cheque" });
    const cleared = await pay(kid.id, [{ installmentId: b.id, amount: b.netAmount }]);
    await feesBillingService.createOpeningBalance(w.scope, { studentId: kid.id, academicYearId: w.yearId, amount: "700.00", description: "Old" } as never, w.adminId);
    const [old] = await db.select().from(openingBalances).where(eq(openingBalances.studentId, kid.id));
    const [record] = await db.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.studentId, kid.id));
    const conc = await feesService.createConcession(w.scope, kid.assignmentId, {
      concessionType: "management_discount", calculationType: "percentage", value: "10.00", reason: "x", validFrom: w.sessionStart, validTo: null, feeHeadId: null,
    } as never, w.adminId);
    const plan = record!.feeStructureId;
    const lines = await feesService.listFeeStructureLines(w.scope, plan);
    const line = lines[0]!;
    const [rule] = await feesService.listActiveLateFeeRules([w.scope]);
    const [enrolled] = await db.select().from(studentEnrollments).where(eq(studentEnrollments.studentId, kid.id));

    const finger = async () => {
      const out: Record<string, string> = {};
      for (const t of ["fee_installments", "fee_payments", "payment_allocations", "opening_balances", "fee_concessions", "fee_structures", "fee_structure_lines", "fee_heads",
        "late_fee_rules", "student_fee_assignments", "financial_transactions", "fee_refunds", "fee_old_classes", "fee_old_rows", "fee_session_settings"]) {
        const [r] = await db.execute<{ h: string }>(sql`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h from ${sql.raw(t)} x where school_id = ${w.schoolId}`);
        out[t] = r!.h;
      }
      const [per] = await db.execute<{ h: string }>(sql`select md5(string_agg(x::text, '|' order by x::text)) as h from fee_line_periods x where fee_structure_line_id = ${line.id}`);
      return { ...out, periods: per!.h };
    };

    for (const [who, s] of [
      ["another trust", { organizationId: org.id, schoolId: theirs.id, classId: null, sectionId: null } as Scope],
      ["another branch", { organizationId: w.orgId, schoolId: branch.id, classId: null, sectionId: null } as Scope],
    ] as const) {
      const before = await finger();
      const year = { academicYearId: w.yearId };
      const at = { ...year, classId: w.classId };
      const calls: Record<string, () => Promise<unknown>> = {
        pay: () => feesCollectionService.recordPayment(s, { studentId: kid.id, ...year, paymentDate: TODAY, paymentMode: "cash", allocations: [{ installmentId: dues[3]!.id, amount: "10.00" }] } as never, w.adminId),
        quote: () => feesCollectionService.quotePayment(s, { studentId: kid.id, ...year, paymentDate: TODAY, allocations: [{ installmentId: dues[3]!.id, amount: "10.00" }] } as never),
        clear: () => feesCollectionService.clearPayment(s, { paymentId: p.id, reason: "x" }, w.adminId),
        bounce: () => feesCollectionService.bouncePayment(s, { paymentId: p.id, reason: "x" }, w.adminId),
        cancel: () => feesCollectionService.cancelPayment(s, { paymentId: p.id, reason: "x" }, w.adminId),
        reverse: () => feesCollectionService.reversePayment(s, { paymentId: cleared.id, reason: "x" }, w.adminId),
        refund: () => feesCollectionService.recordRefund(s, { originalPaymentId: cleared.id, refundAmount: "1.00", refundDate: TODAY, refundMode: "cash", reason: "x" } as never, w.adminId),
        waive: () => feesCollectionService.waiveInstallment(s, dues[3]!.id, w.adminId),
        undoWaive: () => feesCollectionService.undoWaiver(s, dues[3]!.id, "x x x", w.adminId),
        detail: () => feesCollectionService.getPaymentDetail(s, p.id),
        cell: () => feesCollectionService.getAssignmentForStudent(s, kid.id, w.yearId),
        cancelDue: () => feesBillingService.cancelDue(s, dues[3]!.id),
        restoreDue: () => feesBillingService.restoreDue(s, dues[3]!.id, "x x x", w.adminId),
        oneOff: () => feesBillingService.createOneOffCharge(s, { studentId: kid.id, ...year, description: "x", amount: "10.00", dueDate: TODAY } as never),
        opening: () => feesBillingService.createOpeningBalance(s, { studentId: kid.id, ...year, amount: "5.00", description: "x" } as never, w.adminId),
        cancelOpening: () => feesBillingService.cancelOpeningBalance(s, { id: old!.id, reason: "x" }, w.adminId),
        assign: () => feesBillingService.assignFeeStructure(s, { enrollmentId: enrolled!.id }, w.adminId),
        bill: () => feesBillingService.billEnrollment(s, { enrollmentId: enrolled!.id }, w.adminId),
        startBilling: () => feesBillingService.startBilling(s, plan, w.adminId),
        billClass: () => feesBillingService.billClass(s, at, w.adminId),
        status: () => feesBillingService.setAssignmentStatus(s, kid.assignmentId, "suspended"),
        isNew: () => feesBillingService.setNewStudent(s, kid.assignmentId, true),
        recompute: () => feesBillingService.recomputeAssignmentConcessions(s, kid.assignmentId),
        through: () => feesBillingService.generateThrough(s, { ...at, through: `${Number(w.sessionStart.slice(0, 4)) + 1}-03-31` }),
        generate: () => feesBillingService.generateInstallments(s, kid.assignmentId),
        settings: () => feesBillingService.setSessionSettings(s, w.yearId, { dueDay: 5 }),
        getSettings: () => feesBillingService.getSessionSettings(s, w.yearId),
        concession: () => feesService.createConcession(s, kid.assignmentId, { concessionType: "other", calculationType: "flat", value: "1.00", reason: "x", validFrom: w.sessionStart, validTo: null, feeHeadId: null } as never, w.adminId),
        voidConcession: () => feesService.voidConcession(s, conc.id, { reason: "x" } as never, w.adminId),
        listConcessions: () => feesService.listConcessions(s, kid.assignmentId),
        head: () => feesService.updateFeeHead(s, w.tuitionId, { name: "Hacked" } as never),
        offHead: () => feesService.deactivateFeeHead(s, w.tuitionId),
        plan: () => feesService.updateFeeStructure(s, plan, { name: "Hacked" } as never),
        offPlan: () => feesService.deactivateFeeStructure(s, plan),
        addLine: () => feesService.createFeeStructureLine(s, plan, { feeHeadId: w.tuitionId, frequency: "once", amount: "1.00" }),
        line: () => feesService.updateFeeStructureLine(s, line.id, { amount: "1.00" }),
        period: () => feesService.updateLinePeriod(s, line.periods[5]!.id, { amount: "1.00" }),
        sections: () => feesService.setStructureSections(s, plan, []),
        lateRule: () => feesService.createLateFeeRule(s, { feeStructureId: plan, gracePeriodDays: 0, calculationType: "flat", value: "50.00", applyPer: "month", effectiveFrom: w.sessionStart } as never, w.adminId),
        offRule: () => feesService.deactivateLateFeeRule(s, rule!.id),
        newPlan: () => feesService.createFeeStructure(s, { ...at, name: "Hacked" }, w.adminId),
        service: () => feesService.createSubscription(s, { studentId: kid.id, ...year, feeHeadId: w.labId, monthlyAmount: "1.00", annualAmount: "12.00", subscribedFrom: TODAY } as never, w.adminId),
        oldPrices: () => feesCorrectionService.oldPrices(s, plan),
        correct: () => feesCorrectionService.correctPrices(s, plan, { periods: [] } as never, w.adminId),
        close: () => feesSessionService.closeSession(s, w.oldYearId, w.adminId),
        reopen: () => feesSessionService.reopenSession(s, w.oldYearId, "again", w.adminId),
        oldSheet: () => feesOldService.sheet(s, at, true),
        oldBoard: () => feesOldService.board(s, w.yearId),
        oldSave: () => feesOldService.save(s, { ...at, rows: [{ studentId: kid.id, version: 0, row: { ...emptyOldFeeRow(), oldDue: 100 } }] }, w.adminId, true),
        oldFrom: () => feesOldService.setFrom(s, { ...year, billFromStart: true }, w.adminId),
        oldRegister: () => feesOldService.setRegister(s, { ...at, total: 5 }),
        oldStart: () => feesOldService.start(s, { ...at, skip: [] }, w.adminId),
        oldReopen: () => feesOldService.reopen(s, at, w.adminId),
        oldFinish: () => feesOldService.finish(s, at, w.adminId),
      };
      const answered: string[] = [];
      const crashed: string[] = [];
      for (const [name, call] of Object.entries(calls)) {
        try {
          const got = await call();
          if (got != null && !(Array.isArray(got) && got.length === 0)) answered.push(`${name}: ${JSON.stringify(got).slice(0, 160)}`);
        } catch (e) {
          if (!isRefusal(e)) crashed.push(`${name}: ${String(e).slice(0, 160)}`);
        }
      }
      console.log(`${who}\n answered:\n  ${answered.join("\n  ")}\n crashed:\n  ${crashed.join("\n  ")}`);
      expect(await finger(), who).toEqual(before);
    }
  }, 120_000);
});

describe("rubbish typed into the forms", () => {
  it("is refused with a reason or saved right, never a crash and never half saved", async () => {
    const kid = await billed("bad");
    const other = await billed("bad2");
    const [due, next] = await duesOf(kid.id);
    const [theirs] = await duesOf(other.id);
    const paid = await pay(kid.id, [{ installmentId: next!.id, amount: next!.netAmount }]);
    const dates = ["2026-02-31", "2026-13-01", "0000-00-00", "0001-01-01", "9999-12-31", "2026-00-10"];
    const amounts = ["0", "0.00", "00000001", "0.01", "99999999.99", "300.001", "-5", "1e3", "NaN", "٣٠٠", " 300", "300.", ""];
    const texts = ["'; drop table fee_payments; --", "😀".repeat(200), "\u202e\u200b", "   "];
    const base = { studentId: kid.id, academicYearId: w.yearId, paymentDate: TODAY, paymentMode: "cash" };
    const one = (amount: string) => [{ installmentId: due!.id, amount }];
    const payment = (x: object) => ({ schema: recordPaymentSchema, input: { ...base, allocations: one("1.00"), ...x }, run: (i: never) => feesCollectionService.recordPayment(w.scope, i, w.adminId) });
    const refund = (x: object) => ({ schema: recordRefundSchema, input: { originalPaymentId: paid.id, refundAmount: "1.00", refundDate: TODAY, refundMode: "cash", reason: "x", ...x }, run: (i: never) => feesCollectionService.recordRefund(w.scope, i, w.adminId) });
    const charge = (x: object) => ({ schema: createOneOffChargeSchema, input: { studentId: kid.id, academicYearId: w.yearId, description: "Dress", amount: "10.00", ...x }, run: (i: never) => feesBillingService.createOneOffCharge(w.scope, i) });
    const opening = (x: object) => ({ schema: createOpeningBalanceSchema, input: { studentId: kid.id, academicYearId: w.yearId, amount: "10.00", ...x }, run: (i: never) => feesBillingService.createOpeningBalance(w.scope, i, w.adminId) });
    const concession = (x: object) => ({ schema: createConcessionSchema, input: { concessionType: "other", calculationType: "flat", value: "1.00", reason: "x", validFrom: w.sessionStart, validTo: null, feeHeadId: w.tuitionId, ...x }, run: (i: never) => feesService.createConcession(w.scope, kid.assignmentId, i, w.adminId) });
    const tries = [
      ...amounts.flatMap((a) => [payment({ allocations: one(a) }), payment({ expectedTotal: a }), payment({ discounts: one(a), discountReason: "x" }), refund({ refundAmount: a }), refund({ alreadyRefunded: a }), charge({ amount: a }), opening({ amount: a }), concession({ value: a }), concession({ value: a, calculationType: "percentage" })]),
      ...dates.flatMap((d) => [payment({ paymentDate: d }), payment({ paymentMode: "cheque", transactionReference: "1", bankName: "SBI", chequeDate: d }), refund({ refundDate: d }), charge({ dueDate: d }), concession({ validFrom: d }), concession({ validTo: d })]),
      ...texts.flatMap((t) => [payment({ remarks: t }), payment({ clientReference: t }), payment({ transactionReference: t, paymentMode: "upi" }), refund({ reason: t }), charge({ description: t }), charge({ clientReference: t }), opening({ description: t }), concession({ reason: t })]),
      payment({ allocations: [] }),
      payment({ allocations: [...one("200.00"), ...one("200.00")] }),
      payment({ allocations: [...one("1.00"), { installmentId: theirs!.id, amount: "1.00" }] }),
      payment({ allocations: [{ installmentId: randomUUID(), amount: "1.00" }] }),
      payment({ openingBalanceAllocations: [{ openingBalanceId: randomUUID(), amount: "1.00" }] }),
      payment({ studentId: other.id }),
      payment({ academicYearId: w.oldYearId }),
      payment({ discounts: [{ installmentId: theirs!.id, amount: "1.00" }], discountReason: "x" }),
      payment({ discounts: one("300.00"), discountReason: "x" }),
      refund({ originalPaymentId: randomUUID() }),
      charge({ studentId: randomUUID() }),
      charge({ feeHeadId: randomUUID() }),
    ];
    const crashed: string[] = [];
    let saved = 0;
    let atTheDoor = 0;
    for (const t of tries) {
      const parsed = t.schema.safeParse(t.input);
      if (!parsed.success) {
        atTheDoor += 1;
        continue;
      }
      try {
        await t.run(parsed.data as never);
        saved += 1;
      } catch (e) {
        if (!isRefusal(e)) crashed.push(`${JSON.stringify(t.input).slice(0, 260)}\n    ${(e as { cause?: Error }).cause?.message ?? (e as Error).message}`);
      }
      await rulesHold([kid.id, other.id], JSON.stringify(t.input).slice(0, 300));
    }
    console.log(`rubbish: ${tries.length} tried, ${atTheDoor} stopped at the door, ${saved} saved`);
    expect(await feesSecondLookService.check(w.schoolId).then((x) => x.filter((b) => b.studentId === kid.id || b.studentId === other.id))).toEqual([]);
    expect(crashed).toEqual([]);
  }, 120_000);
});

describe("the hourly job", () => {
  it("six runs at once with Redis gone: nobody is billed twice", async () => {
    const kids = await Promise.all(Array.from({ length: 6 }, () => billed("cron")));
    const before = (await Promise.all(kids.map((k) => duesOf(k.id)))).map((d) => d.length);
    // Lose the latest months, as if the job had not run since: they must come back once.
    await db.execute(sql`delete from fee_installments where student_id in (${sql.join(kids.map((k) => sql`${k.id}::uuid`), sql`, `)}) and due_date >= (current_date - 70)`);
    const gone = () => Promise.reject(new Error("Redis is down"));
    const redis = getRedis();
    const spies = (["get", "set", "del"] as const).map((m) => vi.spyOn(redis, m).mockImplementation(gone as never));
    try {
      const runs = await Promise.all(Array.from({ length: 6 }, () => feesBillingService.runMonthlySweep({ schoolIds: [w.schoolId] })));
      expect(runs.map((r) => r.failed)).toEqual([0, 0, 0, 0, 0, 0]);
      const after = await Promise.all(kids.map((k) => duesOf(k.id)));
      expect(after.map((d) => d.length)).toEqual(before);
      // Money is taken as usual too.
      const due = after[0]![0]!;
      await pay(kids[0]!.id, [{ installmentId: due.id, amount: "100.00" }]);
      expect(cents((await duesOf(kids[0]!.id))[0]!.paidAmount)).toBe(10000);
    } finally {
      spies.forEach((x) => x.mockRestore());
    }
    await rulesHold(kids.map((k) => k.id), "six hourly jobs at once");
  }, 120_000);

  it("a daily check stopped halfway is done again, and one that finished isn't", async () => {
    const day = `fees-check:day:${TODAY}`;
    const redis = getRedis();
    const whole = vi.spyOn(feesIntegrityService, "checkAll").mockResolvedValue({ schools: 1, breaks: [] });
    try {
      await redis.del(day, `${day}:running`);
      // The server died in the middle: only the "running" mark is left, and it runs out.
      await redis.set(`${day}:running`, "1", "EX", 1);
      expect(await feesIntegrityService.checkAllDaily()).toBeNull();
      await redis.del(`${day}:running`);
      whole.mockRejectedValueOnce(new Error("database gone"));
      await expect(feesIntegrityService.checkAllDaily()).rejects.toThrow("database gone");
      expect(await feesIntegrityService.checkAllDaily()).not.toBeNull();
      expect(await feesIntegrityService.checkAllDaily()).toBeNull();
    } finally {
      whole.mockRestore();
      await redis.del(day, `${day}:running`);
    }
  });
});

describe("wrong money that every total agrees with", () => {
  const nameRules = (found: { rule: string }[]) => [...new Set(found.map((b) => b.rule))];

  it("a late fee above the rule, or inside the days allowed, is found by the daily check", async () => {
    const kid = await billed("late");
    const lateOn = `${w.sessionStart.slice(0, 4)}-05-10`;
    await db.update(feeInstallments).set({ dueDate: lateOn }).where(eq(feeInstallments.id, (await duesOf(kid.id))[0]!.id));
    const due = (await duesOf(kid.id)).find((d) => d.dueDate === lateOn)!;
    const paid = await pay(kid.id, [{ installmentId: due.id, amount: due.netAmount }]);
    expect(paid.lateFeeAmount).toBe("50.00");
    const look = () => feesSecondLookService.check(w.schoolId, { studentIds: [kid.id], settleMs: 0 });
    expect(await look()).toEqual([]);
    const say = async (fee: string) => {
      await db.execute(sql`update payment_allocations set late_fee_amount = ${fee} where payment_id = ${paid.id}`);
      await db.execute(sql`update fee_installments set late_fee_charged = ${fee} where id = ${due.id}`);
    };
    await say("50.01");
    expect(nameRules(await look())).toEqual(["R14"]);
    await say("50.00");
    // Paid on the due day itself: nothing was late.
    await db.execute(sql`update fee_payments set payment_date = ${due.dueDate} where id = ${paid.id}`);
    expect(nameRules(await look())).toEqual(["R14"]);
    await db.execute(sql`update fee_payments set payment_date = ${TODAY} where id = ${paid.id}`);
    expect(await look()).toEqual([]);
  });

  it("a refund above what was paid is refused by the check on saving", async () => {
    const kid = await billed("over");
    const due = (await duesOf(kid.id)).at(-1)!;
    const paid = await pay(kid.id, [{ installmentId: due.id, amount: "100.00" }]);
    await feesCollectionService.recordRefund(w.scope, { originalPaymentId: paid.id, refundAmount: "100.00", refundDate: TODAY, refundMode: "cash", reason: "x" }, w.adminId);
    await rulesHold([kid.id], "a whole refund");
    const [back] = await db.select().from(feeRefunds).where(eq(feeRefunds.originalPaymentId, paid.id));
    await db.execute(sql`update fee_refunds set refund_amount = 150 where id = ${back!.id}`);
    expect(nameRules(await feesIntegrityService.check({ schoolId: w.schoolId, studentIds: [kid.id] }))).toContain("R17");
    await db.execute(sql`update fee_refunds set refund_amount = 100 where id = ${back!.id}`);
  });

  it("a service stopped with part of a later month paid asks for no more, until it is started again", async () => {
    const kid = await billed("halfbus");
    const [head] = await db.insert(feeHeads).values({ organizationId: w.orgId, schoolId: w.schoolId, name: `Bus ${RUN}`, category: "optional" }).returning();
    const start = () =>
      feesService.createSubscription(w.scope, {
        studentId: kid.id, academicYearId: w.yearId, feeHeadId: head!.id, monthlyAmount: "400.00", annualAmount: "4800.00", subscribedFrom: TODAY,
      } as Parameters<typeof feesService.createSubscription>[1], w.adminId);
    const sub = await start();
    await feesBillingService.generateInstallments(w.scope, kid.assignmentId, db, { through: "all" });
    const later = (await duesOf(kid.id)).filter((d) => d.feeHeadId === head!.id && d.dueDate > TODAY);
    // The session's last month has nothing after it.
    if (later.length === 0) return;
    const month = async () => (await duesOf(kid.id)).find((d) => d.id === later[0]!.id)!;
    await pay(kid.id, [{ installmentId: later[0]!.id, amount: "150.00" }]);
    await feesService.cancelSubscription(w.scope, sub.id);
    expect(await month()).toMatchObject({ paymentStatus: "paid", netAmount: "150.00", balanceAmount: "0.00" });
    await rulesHold([kid.id], "stopped with a month part paid");
    await start();
    expect(await month()).toMatchObject({ paymentStatus: "partial", netAmount: "400.00", balanceAmount: "250.00" });
    await rulesHold([kid.id], "started again");
  });

  describe("a running service, edited", () => {
    const setUp = async (tag: string, from = w.sessionStart) => {
      const kid = await billed(tag);
      const [head] = await db.insert(feeHeads).values({ organizationId: w.orgId, schoolId: w.schoolId, name: `Van ${tag} ${RUN}`, category: "optional" }).returning();
      const sub = await feesService.createSubscription(w.scope, {
        studentId: kid.id, academicYearId: w.yearId, feeHeadId: head!.id, monthlyAmount: "400.00", subscribedFrom: from, serviceDetail: "Route 1",
      } as Parameters<typeof feesService.createSubscription>[1], w.adminId);
      const all = () => feesBillingService.generateInstallments(w.scope, kid.assignmentId, db, { through: "all" });
      // Cancelled ones too, which `duesOf` leaves out.
      const months = () => db.select().from(feeInstallments).where(and(eq(feeInstallments.studentId, kid.id), eq(feeInstallments.feeHeadId, head!.id))).orderBy(feeInstallments.periodKey);
      const edit = async (over: object) =>
        (await feesService.updateSubscription(w.scope, sub.id, { serviceDetail: "Route 1", monthlyAmount: "400.00", subscribedFrom: from, subscribedTo: null, changeFrom: TODAY.slice(0, 7), ...over }, w.adminId))!;
      const holds = async (when: string) => {
        await rulesHold([kid.id], when);
        expect((await feesSecondLookService.check(w.schoolId, { studentIds: [kid.id] })).map((b) => b.message), when).toEqual([]);
      };
      return { kid, sub, all, months, edit, holds };
    };

    it("the yearly amount is worked out, not asked for", async () => {
      const { sub, months, all } = await setUp("yearly");
      await all();
      expect(Number(sub.annualAmount)).toBe(400 * (await months()).length);
    });

    it("a new price holds from its month; earlier months and paid ones keep theirs", async () => {
      const { kid, all, months, edit, holds } = await setUp("price");
      await all();
      const before = await months();
      const at = Math.min(2, before.length - 2);
      const paid = before[at + 1]!;
      await pay(kid.id, [{ installmentId: paid.id, amount: "100.00" }]);
      const { stayed } = await edit({ monthlyAmount: "550.00", serviceDetail: "Route 9", changeFrom: before[at]!.periodKey });
      expect(stayed).toBe(1);
      const after = await months();
      expect(after.map((d) => d.amount)).toEqual(before.map((_, i) => (i < at || i === at + 1 ? "400.00" : "550.00")));
      expect(after[at]!.description).toContain("Route 9");
      expect(after[0]!.description).toContain("Route 1");
      await holds("a price changed");
      await edit({ monthlyAmount: "600.00", serviceDetail: "Route 9", changeFrom: before[at]!.periodKey });
      expect((await months()).at(-1)!.amount).toBe("600.00");
      await holds("changed again");
    });

    it("a month paid ahead at the old price and refunded is owed, not taken for a stopped service", async () => {
      const { kid, all, months, edit, holds } = await setUp("refund");
      await all();
      const ahead = (await months()).find((d) => d.dueDate > TODAY);
      if (!ahead) return;
      const receipt = await pay(kid.id, [{ installmentId: ahead.id, amount: "400.00" }]);
      await edit({ monthlyAmount: "500.00", changeFrom: ahead.periodKey });
      const { id } = receipt;
      await feesCollectionService.recordRefund(w.scope, { originalPaymentId: id, refundAmount: "400.00", refundMode: "cash", refundDate: TODAY, reason: "test", alreadyRefunded: "0.00" } as never, w.adminId);
      expect((await months()).find((d) => d.id === ahead.id)).toMatchObject({ paymentStatus: "unpaid", amount: "400.00" });
      await holds("a month refunded after the price changed");
    });

    it("an earlier end drops the months after it, a later one brings them back, and money on one is refused", async () => {
      const { kid, all, months, edit, holds } = await setUp("dates");
      await all();
      const list = await months();
      const last = list.at(-3)!;
      await edit({ subscribedTo: `${last.periodKey}-28` });
      expect((await months()).slice(-2).map((d) => [d.paymentStatus, d.cancelReason])).toEqual([["cancelled", "service_stopped"], ["cancelled", "service_stopped"]]);
      await holds("ended early");
      await edit({ monthlyAmount: "450.00", subscribedTo: null });
      expect((await months()).slice(-2).map((d) => [d.paymentStatus, d.amount])).toEqual([["unpaid", "450.00"], ["unpaid", "450.00"]]);
      await holds("running again");
      await pay(kid.id, [{ installmentId: list.at(-1)!.id, amount: "50.00" }]);
      await expect(edit({ subscribedTo: `${last.periodKey}-28` })).rejects.toThrow(/Refund it first/);
      expect((await months()).at(-2)!.paymentStatus).toBe("unpaid");
      await holds("refused");
    });

    it("a start moved back bills the months between; moved on, it drops them", async () => {
      const { all, months, edit, holds } = await setUp("start", TODAY);
      await all();
      const first = (await months()).length;
      await edit({ subscribedFrom: w.sessionStart });
      await all();
      const more = await months();
      expect(more.length).toBeGreaterThanOrEqual(first);
      expect(more[0]!.periodKey).toBe(w.sessionStart.slice(0, 7));
      await holds("started earlier");
      await edit({ subscribedFrom: TODAY });
      expect((await months()).filter((d) => d.periodKey < TODAY.slice(0, 7)).every((d) => d.paymentStatus === "cancelled")).toBe(true);
      await holds("started later");
    });

    it("another branch's staff can't, and a stopped one is refused", async () => {
      const { sub, edit } = await setUp("gone");
      const elsewhere = { ...w.scope, schoolId: randomUUID() } as typeof w.scope;
      expect(await feesService.updateSubscription(elsewhere, sub.id, { serviceDetail: null, monthlyAmount: "1.00", subscribedFrom: w.sessionStart, subscribedTo: null, changeFrom: TODAY.slice(0, 7) }, w.adminId)).toBeNull();
      await feesService.cancelSubscription(w.scope, sub.id);
      await expect(edit({ monthlyAmount: "9.00" })).rejects.toThrow(/has stopped/);
    });
  });

  it("a percentage covers a fee added to the plan later; one on a single fee, or rupees off, doesn't", async () => {
    const off = (kid: { assignmentId: string }, over: object) =>
      feesService.createConcession(w.scope, kid.assignmentId, {
        concessionType: "other", calculationType: "percentage", value: "10.00", validFrom: w.sessionStart, ...over,
      } as Parameters<typeof feesService.createConcession>[2], w.adminId);
    const [all, one, flat] = [await billed("alloff"), await billed("oneoff"), await billed("flatoff")];
    const given = await off(all, {});
    await off(one, { feeHeadId: w.tuitionId });
    await off(flat, { calculationType: "flat", value: "100.00" });
    const [plan] = await db.select({ id: studentFeeAssignments.feeStructureId }).from(studentFeeAssignments).where(eq(studentFeeAssignments.id, all.assignmentId));
    const [head] = await db.insert(feeHeads).values({ organizationId: w.orgId, schoolId: w.schoolId, name: `Computer ${RUN}`, category: "one_time" }).returning();
    await feesService.createFeeStructureLine(w.scope, plan!.id, { feeHeadId: head!.id, frequency: "once", amount: "500.00", whoPays: "everyone" } as Parameters<typeof feesService.createFeeStructureLine>[2]);
    const computer = async (kid: { id: string; assignmentId: string }) => {
      await feesBillingService.generateInstallments(w.scope, kid.assignmentId, db, { through: "all" });
      return (await duesOf(kid.id)).find((d) => d.feeHeadId === head!.id);
    };
    expect(await computer(all)).toMatchObject({ concessionAmount: "50.00", netAmount: "450.00" });
    expect(await computer(one)).toMatchObject({ concessionAmount: "0.00", netAmount: "500.00" });
    expect(await computer(flat)).toMatchObject({ concessionAmount: "0.00", netAmount: "500.00" });
    await rulesHold([all.id, one.id, flat.id], "a fee added after the concessions");
    // Withdrawn, it comes off the added fee too.
    await feesService.voidConcession(w.scope, given.id, "test", w.adminId);
    expect(await computer(all)).toMatchObject({ concessionAmount: "0.00", netAmount: "500.00" });
    await rulesHold([all.id], "withdrawn after");
  });
});
