import {
  academicService,
  enrollmentService,
  feesBillingService,
  feesIntegrityService,
  feesOldService,
  feesService,
  organizationService,
  studentService,
  todayInIst,
} from "@repo/services";
import { emptyOldFeeRow } from "@repo/contracts/old-fees";
import { db } from "@repo/db";
import {
  academicYears,
  feeHeads,
  feeInstallments,
  feePayments,
  feeStructureSections,
  feeStructures,
  financialTransactions,
  studentEnrollments,
  studentFeeAssignments,
  studentOptionalFeeSubscriptions,
  user,
} from "@repo/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Billing a class together (ADR-123) must give exactly what billing its students one
 * by one gives. Each run makes the same random school twice, bills one each way and
 * compares every row. `BILL_CLASS_RUNS` and `BILL_CLASS_SEED` widen or replay.
 */
const RUNS = Number(process.env.BILL_CLASS_RUNS ?? 6);
const BASE = Number(process.env.BILL_CLASS_SEED ?? Date.now() % 1_000_000);
const RUN = `bc-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();
type Scope = Parameters<typeof feesBillingService.generateThrough>[0];

const plusDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const monthStart = (n: number) => {
  const [y, m] = TODAY.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
};

function dice(seed: number) {
  let x = (seed * 2654435761) >>> 0 || 1;
  const next = () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 2 ** 32;
  };
  return {
    int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)),
    chance: (p: number) => next() < p,
    pick: <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)] as T,
  };
}

interface Kid {
  isNew: boolean | null;
  admitted: string | null;
  enrolled: string;
  afterStart: boolean;
  before: boolean;
  bus: string | null;
  section: number;
}
interface Plan {
  startsMonth: number;
  joined: string | null;
  fromStart: boolean;
  dueDay: number;
  ahead: boolean;
  billedBefore: boolean;
  lines: { head: number; frequency: string; amount: string; whoPays: string }[][];
  kids: Kid[];
}

function planOf(seed: number, size?: number): Plan {
  const r = dice(seed);
  const startsMonth = -r.int(0, 8);
  const start = monthStart(startsMonth);
  const lines = () => [
    { head: 0, frequency: "monthly", amount: `${r.int(3, 30) * 100}.${r.pick(["00", "50", "33"])}`, whoPays: "everyone" },
    ...(r.chance(0.6) ? [{ head: 1, frequency: "once", amount: `${r.int(5, 60) * 100}.00`, whoPays: "everyone" }] : []),
    ...(r.chance(0.7) ? [{ head: 2, frequency: "once", amount: `${r.int(5, 60) * 100}.00`, whoPays: "new_students" }] : []),
    ...(r.chance(0.4) ? [{ head: 3, frequency: "quarterly", amount: `${r.int(5, 20) * 100}.00`, whoPays: "everyone" }] : []),
  ];
  const twoPlans = r.chance(0.4);
  return {
    startsMonth,
    joined: startsMonth < 0 && r.chance(0.5) ? plusDays(TODAY, -r.int(1, 27)) : null,
    fromStart: r.chance(0.5),
    dueDay: r.int(1, 28),
    ahead: r.chance(0.3),
    billedBefore: r.chance(0.3),
    lines: twoPlans ? [lines(), lines()] : [lines()],
    kids: Array.from({ length: size ?? r.int(2, 34) }, () => ({
      isNew: r.pick([true, false, null, null]),
      admitted: r.chance(0.5) ? [plusDays(start, r.int(-300, 40)), TODAY].sort()[0]! : null,
      enrolled: r.chance(0.7) ? start : plusDays(start, r.int(0, 60)),
      afterStart: r.chance(0.2),
      before: r.chance(0.25),
      bus: r.chance(0.3) ? `${r.int(2, 9) * 100}.00` : null,
      section: r.int(0, 1),
    })),
  };
}

let adminId = "";
let n = 0;

async function build(plan: Plan) {
  n += 1;
  const start = monthStart(plan.startsMonth);
  const end = plusDays(monthStart(plan.startsMonth + 12), -1);
  const name = `${RUN}-${n}`;
  const org = await organizationService.createOrganization({ name, legalName: name, slug: name });
  const school = await organizationService.createSchool(org.id, { name, legalName: name, code: `BC${n}`, board: "cbse" });
  const scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Scope;
  const own = { organizationId: org.id, schoolId: school.id };
  const [lastYear, year] = await db
    .insert(academicYears)
    .values([
      { ...own, name: "Before", startDate: monthStart(plan.startsMonth - 12), endDate: plusDays(start, -1), originalEndDate: plusDays(start, -1), isCurrent: false, status: "closed" as const },
      { ...own, name: "Now", startDate: start, endDate: end, originalEndDate: end, onMskoolFrom: plan.joined, isCurrent: true, status: "active" as const },
    ])
    .returning();
  const yearId = year!.id;
  const heads = await db
    .insert(feeHeads)
    .values(["Tuition", "Annual", "Admission", "Exam", "Bus"].map((h) => ({ ...own, name: h, category: h === "Bus" ? ("optional" as const) : ("regular" as const) })))
    .returning();
  const klass = await academicService.createClass(scope, { name: "One", numericOrder: 1 });
  const sections = [];
  for (const s of ["A", "B"]) sections.push(await academicService.createSection(scope, { academicYearId: yearId, classId: klass.id, name: s }));
  await feesBillingService.setSessionSettings(scope, yearId, { dueDay: plan.dueDay } as never);
  if (plan.joined) await feesOldService.setFrom(scope, { academicYearId: yearId, billFromStart: plan.fromStart }, adminId);

  const structureIds: string[] = [];
  for (const [i, lines] of plan.lines.entries()) {
    const made = await feesService.createFeeStructure(
      scope,
      { academicYearId: yearId, classId: klass.id, name: `Plan ${i}` },
      adminId,
    );
    structureIds.push(made.id);
    if (plan.lines.length > 1) await db.insert(feeStructureSections).values({ feeStructureId: made.id, sectionId: sections[i]!.id });
    for (const l of lines) {
      await feesService.createFeeStructureLine(scope, made.id, { feeHeadId: heads[l.head]!.id, frequency: l.frequency, amount: l.amount, whoPays: l.whoPays } as never);
    }
  }
  const startedAt = new Date(Date.now() - 3_600_000);

  const studentIds: string[] = [];
  for (const [i, kid] of plan.kids.entries()) {
    const s = await studentService.createStudent(scope, {
      admissionNumber: `${name}-${i}`,
      firstName: `Kid ${String(i).padStart(3, "0")}`,
      lastName: "K",
      dateOfBirth: "2014-01-01",
      gender: "other",
      ...(kid.admitted ? { admissionDate: kid.admitted } : {}),
    } as never);
    studentIds.push(s.id);
    if (kid.before) {
      await db.insert(studentEnrollments).values({ ...own, studentId: s.id, academicYearId: lastYear!.id, classId: klass.id, enrollmentDate: monthStart(plan.startsMonth - 12) });
    }
    await db.insert(studentEnrollments).values({
      ...own,
      studentId: s.id,
      academicYearId: yearId,
      classId: klass.id,
      sectionId: sections[kid.section]!.id,
      enrollmentDate: kid.enrolled,
      isNewAdmission: kid.isNew,
      createdAt: new Date(startedAt.getTime() + (kid.afterStart ? 60_000 : -60_000)),
    });
    if (kid.bus) {
      await db.insert(studentOptionalFeeSubscriptions).values({ ...own, studentId: s.id, academicYearId: yearId, feeHeadId: heads[4]!.id, monthlyAmount: kid.bus, annualAmount: String(Number(kid.bus) * 12), subscribedFrom: start });
    }
  }
  if (plan.billedBefore) {
    // Someone outside the class, billed last session: this isn't the school's first.
    const [old] = await db.insert(studentEnrollments).values({ ...own, studentId: (await studentService.createStudent(scope, { admissionNumber: `${name}-x`, firstName: "Gone", lastName: "K", dateOfBirth: "2012-01-01", gender: "other" } as never)).id, academicYearId: lastYear!.id, classId: klass.id, enrollmentDate: monthStart(plan.startsMonth - 12), enrollmentStatus: "graduated" }).returning();
    await db.insert(studentFeeAssignments).values({ ...own, studentId: old!.studentId, enrollmentId: old!.id, academicYearId: lastYear!.id, feeStructureId: structureIds[0]!, feeEffectiveFrom: monthStart(plan.startsMonth - 12) });
  }
  await db.update(feeStructures).set({ billingStartedAt: startedAt }).where(inArray(feeStructures.id, structureIds));
  if (plan.ahead) await feesBillingService.startDuesRun(scope, { academicYearId: yearId, classId: klass.id, upTo: "rest" } as never, adminId, { wait: true });

  const names = new Map<string, string>([...heads.map((h) => [h.id, h.name] as const), ...structureIds.map((id, i) => [id, `Plan ${i}`] as const), ...studentIds.map((id, i) => [id, `Kid ${i}`] as const)]);
  return {
    scope,
    schoolId: school.id,
    yearId,
    classId: klass.id,
    studentIds,
    at: { academicYearId: yearId, classId: klass.id },
    enrollments: () =>
      db.select().from(studentEnrollments).where(and(eq(studentEnrollments.academicYearId, yearId), inArray(studentEnrollments.studentId, studentIds))),
    /** Everything billing wrote, with names for ids, so two schools can be compared. */
    async written() {
      const [records, dues, ledger] = await Promise.all([
        db.select().from(studentFeeAssignments).where(and(eq(studentFeeAssignments.schoolId, school.id), eq(studentFeeAssignments.academicYearId, yearId))),
        db.select().from(feeInstallments).where(eq(feeInstallments.schoolId, school.id)),
        db.select().from(financialTransactions).where(eq(financialTransactions.schoolId, school.id)),
      ]);
      const SKIP = new Set(["id", "organizationId", "schoolId", "academicYearId", "enrollmentId", "studentFeeAssignmentId", "referenceId", "createdAt", "updatedAt", "termId"]);
      const plain = (row: object) =>
        JSON.stringify(Object.fromEntries(Object.entries(row).filter(([k]) => !SKIP.has(k)).map(([k, v]) => [k, typeof v === "string" ? (names.get(v) ?? v) : v])));
      return { records: records.map(plain).sort(), dues: dues.map(plain).sort(), ledger: ledger.map(plain).sort() };
    },
  };
}

beforeAll(async () => {
  const [admin] = await db
    .insert(user)
    .values({ id: `admin-${RUN}`, name: "Admin", email: `${RUN}@bill-class.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  adminId = admin!.id;
});
afterEach(() => vi.restoreAllMocks());

const simple = (size: number): Plan => ({
  ...planOf(1, size),
  joined: null,
  ahead: false,
  billedBefore: false,
  lines: [[{ head: 0, frequency: "monthly", amount: "500.00", whoPays: "everyone" }]],
});

describe("a class billed together", () => {
  it.each(Array.from({ length: RUNS }, (_, i) => BASE + i))(
    "seed %i: the same rows as one by one",
    async (seed) => {
      const plan = planOf(seed);
      const [one, all] = [await build(plan), await build(plan)];
      const enrolled = new Map((await one.enrollments()).map((e) => [e.studentId, e.id]));
      for (const id of one.studentIds) await feesBillingService.billEnrollment(one.scope, { enrollmentId: enrolled.get(id)! }, adminId);
      const out = await feesBillingService.billClass(all.scope, all.at, adminId);
      expect(out.refused).toEqual([]);
      expect(out.billed.map((b) => b.studentId)).toEqual(all.studentIds);
      const [a, b] = [await one.written(), await all.written()];
      expect(b.records).toHaveLength(plan.kids.length);
      expect(b).toEqual(a);
      const made = await db.select({ of: feeInstallments.studentFeeAssignmentId }).from(feeInstallments).where(eq(feeInstallments.schoolId, all.schoolId));
      for (const s of out.billed) expect(made.filter((d) => d.of === s.assignmentId)).toHaveLength(s.installmentsCreated);
      expect(await feesIntegrityService.check({ schoolId: all.schoolId })).toEqual([]);
    },
    180_000,
  );

  it("60 students take three saves, not sixty", async () => {
    const s = await build(simple(60));
    const checks = vi.spyOn(feesIntegrityService, "check");
    const out = await feesBillingService.billClass(s.scope, s.at, adminId);
    expect(out.billedCount).toBe(60);
    expect(checks).toHaveBeenCalledTimes(3);
  }, 180_000);

  it("one student who just left stops nobody else, and says why", async () => {
    const s = await build(simple(30));
    const gone = (await s.enrollments()).find((e) => e.studentId === s.studentIds[7])!;
    // Marked left after the list was read and before the save.
    type Inside = { toBill: (...a: never[]) => Promise<{ id: string; enrollmentStatus: string }[]> };
    const inside = feesBillingService as unknown as Inside;
    const real = inside.toBill.bind(feesBillingService);
    vi.spyOn(inside, "toBill").mockImplementation(async (...a) =>
      (await real(...a)).map((e) => (e.id === gone.id ? { ...e, enrollmentStatus: "withdrawn" } : e)),
    );
    const out = await feesBillingService.billClass(s.scope, s.at, adminId);
    expect(out.billedCount).toBe(29);
    expect(out.refused).toEqual([expect.objectContaining({ studentId: gone.studentId, reason: "This student cannot be billed. Not enrolled: withdrawn." })]);
    expect((await s.written()).records).toHaveLength(29);
  }, 180_000);

  it("pressed by two people at once: everybody billed once", async () => {
    const s = await build(simple(40));
    const outs = await Promise.all([1, 2, 3].map(() => feesBillingService.billClass(s.scope, s.at, adminId)));
    const billed = outs.flatMap((o) => o.billed.map((b) => b.studentId));
    expect(billed.sort()).toEqual([...s.studentIds].sort());
    for (const o of outs) {
      expect(o.refused).toEqual([]);
      expect(o.billedCount + o.skippedCount).toBe(40);
    }
    const { records, dues } = await s.written();
    expect(records).toHaveLength(40);
    expect(new Set(dues).size).toBe(dues.length);
  }, 180_000);

  it("out of time, it stops between saves and the next press carries on", async () => {
    const s = await build(simple(30));
    const none = await feesBillingService.billFromSheet(s.scope, s.at, adminId, { skip: [], until: Date.now() - 1 });
    expect(none).toMatchObject({ more: true, billedCount: 0 });
    expect((await s.written()).records).toHaveLength(0);
    // Time runs out during the first save.
    const real = feesIntegrityService.check.bind(feesIntegrityService);
    const until = Date.now() + 60_000;
    vi.spyOn(feesIntegrityService, "check").mockImplementation(async (...a) => {
      const out = await real(...a);
      vi.spyOn(Date, "now").mockReturnValue(until + 1);
      return out;
    });
    const some = await feesBillingService.billFromSheet(s.scope, s.at, adminId, { skip: [], until });
    vi.restoreAllMocks();
    expect(some).toMatchObject({ more: true, billedCount: 25 });
    const rest = await feesBillingService.billFromSheet(s.scope, s.at, adminId, { skip: [], until: Date.now() + 60_000 });
    expect(rest).toMatchObject({ billedCount: 5, skippedCount: 25 });
    expect(rest.more).toBeUndefined();
  }, 180_000);

  it("a closed session bills nobody", async () => {
    const s = await build(simple(3));
    await db.update(academicYears).set({ status: "closing" }).where(eq(academicYears.id, s.yearId));
    const out = await feesBillingService.billClass(s.scope, s.at, adminId);
    expect(out.billedCount).toBe(0);
    expect(out.refused.map((r) => r.reason)).toEqual(Array(3).fill(expect.stringMatching(/session is closing/)));
    expect((await s.written()).records).toHaveLength(0);
  }, 180_000);

  it("students with old payments waiting get them, in the middle of a class without", async () => {
    const plan = simple(30);
    const s = await build({ ...plan, startsMonth: -3, kids: plan.kids.map((k) => ({ ...k, isNew: false, admitted: null, enrolled: monthStart(-3), afterStart: false, bus: null })) });
    // Not started yet: the sheet is open.
    await db.update(feeStructures).set({ billingStartedAt: null }).where(eq(feeStructures.schoolId, s.schoolId));
    const sheet = await feesOldService.sheet(s.scope, s.at, true);
    const paid = [s.studentIds[4]!, s.studentIds[5]!, s.studentIds[27]!];
    const looked = s.studentIds[10]!;
    const rows = [
      ...paid.map((studentId) => {
        const mine = sheet.students.find((x) => x.studentId === studentId)!;
        const due = mine.facts.dues.find((d) => d.month)!;
        return { studentId, version: mine.version, row: { ...emptyOldFeeRow(), receipts: [{ id: "r1", date: plusDays(monthStart(-3), 3), mode: "cash" as const, items: { [due.key]: 50_000 } }] } };
      }),
      { studentId: looked, version: sheet.students.find((x) => x.studentId === looked)!.version, row: { ...emptyOldFeeRow(), nothingPaid: true } },
    ];
    expect((await feesOldService.save(s.scope, { ...s.at, rows }, adminId, true)).saved).toHaveLength(4);
    const out = await feesOldService.start(s.scope, { ...s.at, skip: [] }, adminId);
    expect(out).toEqual({ done: 30, left: 0, failed: [] });
    const payments = await db.select().from(feePayments).where(eq(feePayments.schoolId, s.schoolId));
    expect(payments.map((p) => p.studentId).sort()).toEqual([...paid].sort());
    expect(await feesIntegrityService.check({ schoolId: s.schoolId })).toEqual([]);
  }, 180_000);
});
