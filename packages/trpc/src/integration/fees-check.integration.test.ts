import { randomUUID } from "node:crypto";
import { db } from "@repo/db";
import { academicYears, feeHeads, studentEnrollments, studentFeeAssignments, students, user } from "@repo/db/schema";
import {
  academicService,
  enrollmentService,
  feesBillingService,
  feesCheckService,
  feesService,
  organizationService,
  studentService,
  termService,
} from "@repo/services";
import type { FeeCheckKind } from "@repo/contracts";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Fees check: every quiet problem shows once, with who and why, and a healthy
 * school shows none. One school, one session, each test in its own class.
 */
type Scope = Parameters<typeof feesService.createFeeStructure>[0];
const RUN = `fc-${randomUUID().slice(0, 8)}`;
const w = {} as { scope: Scope; orgId: string; schoolId: string; yearId: string; adminId: string; tuitionId: string };
const as = <T>(value: unknown) => value as T;
const on = (date: string) => vi.setSystemTime(new Date(`${date}T00:30:00.000Z`));

let n = 0;
const klass = async (name: string) => {
  n += 1;
  return (await academicService.createClass(w.scope, { name, numericOrder: n })).id;
};
const section = async (classId: string, name: string) =>
  (await academicService.createSection(w.scope, as({ academicYearId: w.yearId, classId, name }))).id;
const head = async (name: string) => {
  const [row] = await db
    .insert(feeHeads)
    .values({ organizationId: w.orgId, schoolId: w.schoolId, name: `${name} ${(n += 1)}`, category: "regular" })
    .returning();
  if (!row) throw new Error("head");
  return row.id;
};
const plan = async (classId: string, name: string, start = true) => {
  const row = await feesService.createFeeStructure(w.scope, { academicYearId: w.yearId, classId, name }, w.adminId);
  await feesService.createFeeStructureLine(w.scope, row.id, { feeHeadId: w.tuitionId, frequency: "monthly", amount: "1000.00" });
  if (start) await feesBillingService.startBilling(w.scope, row.id, w.adminId);
  return row.id;
};
const child = async (firstName: string) => {
  n += 1;
  return studentService.createStudent(
    w.scope,
    as({ admissionNumber: `${RUN}-${n}`, firstName, lastName: "Check", dateOfBirth: "2014-01-01", gender: "other" }),
  );
};
const enrol = async (firstName: string, classId: string, sectionId: string | null = null) => {
  const student = await child(firstName);
  const enrollment = await enrollmentService.createEnrollment(
    w.scope,
    as({ studentId: student.id, academicYearId: w.yearId, classId, sectionId, enrollmentDate: "2026-04-01", isNewAdmission: false }),
  );
  return { id: student.id, enrollmentId: enrollment.id };
};
const bill = async (k: { enrollmentId: string }) =>
  (await feesBillingService.billEnrollment(w.scope, { enrollmentId: k.enrollmentId }, w.adminId)).assignment.id;
const recordOf = async (studentId: string) => {
  const [row] = await db.select({ id: studentFeeAssignments.id }).from(studentFeeAssignments).where(eq(studentFeeAssignments.studentId, studentId));
  if (!row) throw new Error("not billed");
  return row.id;
};
const groups = async () => (await feesCheckService.list(w.scope, w.yearId)).groups;
const of = async (kind: FeeCheckKind) => (await groups()).find((g) => g.kind === kind)?.items ?? [];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  on("2026-04-01");
  const org = await organizationService.createOrganization({ name: RUN, legalName: RUN, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "FCK", board: "cbse" });
  w.orgId = org.id;
  w.schoolId = school.id;
  w.scope = as({ organizationId: org.id, schoolId: school.id, classId: null, sectionId: null });
  const [year] = await db
    .insert(academicYears)
    .values({
      organizationId: org.id, schoolId: school.id, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31",
      originalEndDate: "2027-03-31", isCurrent: true, status: "active",
    })
    .returning();
  const [admin] = await db
    .insert(user)
    .values({ id: `u-${RUN}`, name: "A", email: `${RUN}@check.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  if (!year || !admin) throw new Error("setup");
  w.yearId = year.id;
  w.adminId = admin.id;
  w.tuitionId = await head("Tuition");
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
});

describe("Fees check", () => {
  it("a school with everything in place shows only the missing phone numbers", async () => {
    const c = await klass("Good");
    await plan(c, "Good");
    const k = await enrol("Good", c);
    await bill(k);
    expect((await groups()).map((g) => g.kind)).toEqual(["no_phone"]);
    expect((await of("no_phone")).map((i) => i.id)).toEqual([k.id]);
  });

  it("says why each unbilled student is unbilled", async () => {
    const bare = await klass("Bare");
    await enrol("Bare", bare);
    const waiting = await klass("Waiting");
    const waitingPlan = await plan(waiting, "Waiting", false);
    await enrol("Waiting", waiting);
    const two = await klass("Two");
    await plan(two, "Science", false);
    await plan(two, "Commerce", false);
    const unclear = await enrol("Unclear", two);
    const ready = await klass("Ready");
    await plan(ready, "Ready");
    const missed = await enrol("Missed", ready);
    const loose = await child("Loose");

    expect(await of("class_no_plan")).toMatchObject([{ id: bare, name: "Bare", count: 1 }]);
    expect(await of("not_started")).toMatchObject([{ id: waitingPlan, count: 1 }]);
    expect(await of("plan_unclear")).toMatchObject([{ studentId: unclear.id, details: ["Science", "Commerce"] }]);
    expect(await of("not_billed")).toMatchObject([{ studentId: missed.id, details: ["Ready"] }]);
    expect(await of("no_class")).toMatchObject([{ studentId: loose.id }]);

    await bill(missed);
    await db.update(students).set({ status: "inactive" }).where(eq(students.id, loose.id));
    expect(await of("not_billed")).toEqual([]);
    expect(await of("no_class")).toEqual([]);
  });

  it("a section change onto another plan, and a cancelled record, show up", async () => {
    const c = await klass("Split");
    const [a, b] = [await section(c, "A"), await section(c, "B")];
    const [pa, pb] = [await plan(c, "Plan A", false), await plan(c, "Plan B", false)];
    await feesService.setStructureSections(w.scope, pa, [a]);
    await feesService.setStructureSections(w.scope, pb, [b]);
    const mover = await enrol("Mover", c, a);
    const stopped = await enrol("Stopped", c, a);
    await feesBillingService.startBilling(w.scope, pa, w.adminId);
    await feesBillingService.startBilling(w.scope, pb, w.adminId);
    expect(await of("wrong_plan")).toEqual([]);

    await enrollmentService.moveEnrollment(w.scope, mover.enrollmentId, { classId: c, sectionId: b }, w.adminId);
    await feesBillingService.setAssignmentStatus(w.scope, await recordOf(stopped.id), "cancelled");
    expect(await of("wrong_plan")).toMatchObject([{ studentId: mover.id, place: "Split B", details: ["Plan A", "Plan B"] }]);
    expect(await of("record_cancelled")).toMatchObject([{ studentId: stopped.id }]);
  });

  it("a month or term nobody is charged for shows, until the school says it is intended", async () => {
    const c = await klass("Gaps");
    const p = await plan(c, "Gaps");
    const [line] = await feesService.listFeeStructureLines(w.scope, p);
    if (!line) throw new Error("line");
    const keys = line.periods.map((x) => x.periodKey);
    await feesService.updateFeeStructureLine(w.scope, line.id, { periodKeys: keys.filter((k) => k !== "2026-06") });
    const mine = async () => (await of("periods_missing")).filter((i) => i.structureId === p);
    const [gap] = await mine();
    expect(gap).toMatchObject({ id: line.id, details: ["June 2026"] });
    if (!gap) throw new Error("gap");

    const mark = { kind: "periods_missing" as const, id: gap.id, fingerprint: gap.fingerprint };
    await feesCheckService.intend(w.scope, w.yearId, mark, w.adminId);
    expect(await mine()).toEqual([]);
    expect((await feesCheckService.list(w.scope, w.yearId)).intended).toMatchObject([{ kind: "periods_missing", id: line.id }]);

    // One more month goes missing: what they agreed to no longer covers it.
    const may = line.periods.find((x) => x.periodKey === "2026-05");
    await feesService.updateLinePeriod(w.scope, may?.id ?? "", { amount: "0.00" });
    expect(await mine()).toMatchObject([{ details: ["May 2026", "June 2026"] }]);
    // The old mark can't be pressed again from a stale screen, nor for a made-up row.
    await expect(feesCheckService.intend(w.scope, w.yearId, mark, w.adminId)).rejects.toThrow(/changed since/);
    await expect(
      feesCheckService.intend(w.scope, w.yearId, { ...mark, id: randomUUID() }, w.adminId),
    ).rejects.toThrow(/changed since/);
    await feesService.updateLinePeriod(w.scope, may?.id ?? "", { amount: "1000.00" });
    expect(await mine()).toEqual([]);
    await feesCheckService.undo(w.scope, w.yearId, { kind: "periods_missing", id: line.id });
    expect(await mine()).toHaveLength(1);
  });

  it("a term added later, and a retired fee type still charging, show up", async () => {
    const term = (name: string, sequenceNumber: number, startDate: string, endDate: string) =>
      termService.createTerm(w.scope, as({ academicYearId: w.yearId, name, sequenceNumber, startDate, endDate }));
    await term("Term 1", 1, "2026-04-01", "2026-09-30");
    const c = await klass("Terms");
    const p = await plan(c, "Terms");
    const exam = await head("Exam");
    const line = await feesService.createFeeStructureLine(w.scope, p, { feeHeadId: exam, frequency: "term_wise", amount: "500.00" });
    const mine = async () => (await of("periods_missing")).filter((i) => i.id === line.id);
    expect(await mine()).toEqual([]);
    await term("Term 2", 2, "2026-10-01", "2027-03-31");
    expect(await mine()).toMatchObject([{ details: ["Term 2"] }]);
    await feesService.deactivateFeeHead(w.scope, exam);
    expect((await of("retired_type")).map((i) => i.id)).toEqual([line.id]);
  });

  it("the same child twice shows once, with both admission numbers", async () => {
    const c = await klass("Twins");
    await plan(c, "Twins");
    for (let i = 0; i < 2; i++) await bill(await enrol("Rima", c));
    const [row, ...rest] = await of("same_child");
    expect(rest).toEqual([]);
    expect(row?.details).toHaveLength(2);
  });

  it("dues the nightly job missed show the next day, but not months a student was away", async () => {
    await feesBillingService.runMonthlySweep({ schoolIds: [w.schoolId] });
    expect(await of("dues_missing")).toEqual([]);
    on("2026-05-01");
    expect(await of("dues_missing")).toEqual([]);
    on("2026-05-03");
    expect((await of("dues_missing"))[0]?.count).toBeGreaterThan(0);
    await feesBillingService.runMonthlySweep({ schoolIds: [w.schoolId] });
    expect(await of("dues_missing")).toEqual([]);

    const c = await klass("Away");
    await plan(c, "Away");
    const k = await enrol("Away", c);
    const record = await bill(k);
    await feesBillingService.setAssignmentStatus(w.scope, record, "suspended");
    on("2026-07-10");
    await feesBillingService.setAssignmentStatus(w.scope, record, "active");
    await feesBillingService.runMonthlySweep({ schoolIds: [w.schoolId] });
    expect(await of("dues_missing")).toEqual([]);

    // Billed by hand from a plan nobody started: the fee the school took before mskool isn't missing.
    const annual = await head("Annual");
    const early = await klass("Early");
    const p = await plan(early, "Early", false);
    await feesService.createFeeStructureLine(w.scope, p, { feeHeadId: annual, frequency: "once", amount: "3000.00" });
    await feesBillingService.setSessionSettings(w.scope, w.yearId, as({ takenBeforeMskool: [annual] }));
    const e = await enrol("Early", early);
    await db.update(studentEnrollments).set({ enrollmentDate: "2026-07-10", isNewAdmission: null, createdAt: new Date() }).where(eq(studentEnrollments.id, e.enrollmentId));
    await bill(e);
    expect(await of("dues_missing")).toEqual([]);
  }, 60_000);

  it("a session that is ending shows nothing", async () => {
    await db.update(academicYears).set({ status: "closing" }).where(eq(academicYears.id, w.yearId));
    expect(await feesCheckService.list(w.scope, w.yearId)).toEqual({ groups: [], intended: [] });
    await db.update(academicYears).set({ status: "active" }).where(eq(academicYears.id, w.yearId));
  });
});
