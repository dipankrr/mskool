import {
  academicService,
  feesBillingService,
  feesCollectionService,
  feesDashboardService,
  organizationService,
} from "@repo/services";
import { feeDashboardListInputSchema, feeDashboardListOutputSchema, feeDeskOverviewSchema, homeFeesSchema } from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  feeHeads,
  feeInstallments,
  feePayments,
  openingBalances,
  sections,
  studentEnrollments,
  students,
  user,
} from "@repo/db/schema";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * THE PHONE'S FEES TAB: one month's list, class order, scrolling pages, and
 * last session's dues paid and left. The dues are written straight to the
 * tables, so every figure below is worked out by hand from `KIDS`.
 */
const RUN = `ft-${randomUUID().slice(0, 8)}`;
const TODAY = "2026-08-15";

type Scope = Parameters<typeof feesBillingService.generateThrough>[0];
const w = {} as { scope: Scope; other: Scope; yearId: string; lastYearId: string; headId: string; adminId: string };
const classId = {} as Record<"zed" | "alpha", string>;
const sectionId = {} as Record<"A" | "B" | "C", string>;
const idOf = {} as Record<string, string>;

type Due = { month: string; net: string; paid?: string; status?: "waived" | "cancelled"; quarter?: boolean; dueDate?: string };
interface Kid {
  key: string;
  name: string;
  cls: "zed" | "alpha";
  section: "A" | "B" | "C" | null;
  roll: string | null;
  left?: boolean;
  dues: Due[];
  opening?: string;
}
// Class order: zed (1) before alpha (2), though the names say otherwise.
// This is the order the class sort must give, written out by hand.
const KIDS: Kid[] = [
  { key: "r2", name: "Sam", cls: "zed", section: "A", roll: "2", dues: [{ month: "2026-04", net: "500.00" }, { month: "2026-08", net: "500.00" }] },
  { key: "r10", name: "Sam", cls: "zed", section: "A", roll: "10", dues: [{ month: "2026-04", net: "500.00", paid: "125.50" }], opening: "1000.00" },
  { key: "r010b", name: "Sam", cls: "zed", section: "A", roll: "0011", dues: [{ month: "2026-04", net: "500.00", paid: "500.00" }, { month: "2026-05", net: "500.00" }] },
  { key: "rA1", name: "Sam", cls: "zed", section: "A", roll: "A1", dues: [{ month: "2026-05", net: "500.00" }] },
  { key: "rNone", name: "Sam", cls: "zed", section: "A", roll: null, dues: [{ month: "2026-05", net: "500.00" }] },
  // A quarter belongs to its first month, and a due made late to the month it charges for.
  { key: "b1", name: "Asha", cls: "zed", section: "B", roll: "1", dues: [{ month: "2026-07", net: "900.00", quarter: true, dueDate: "2026-08-05" }] },
  { key: "b2", name: "Asha", cls: "zed", section: "B", roll: "2", dues: [{ month: "2026-04", net: "500.00", dueDate: "2026-08-12" }] },
  { key: "bare", name: "Bela", cls: "zed", section: null, roll: "1", dues: [{ month: "2026-04", net: "500.00", status: "waived" }, { month: "2026-08", net: "500.00" }] },
  { key: "a1", name: "Sam", cls: "alpha", section: "C", roll: "1", dues: [{ month: "2026-04", net: "700.00" }, { month: "2026-11", net: "700.00" }], opening: "300.00" },
  // Left owing only a month still to come: nothing is due now.
  { key: "left", name: "Gita", cls: "alpha", section: "C", roll: "3", left: true, dues: [{ month: "2026-11", net: "700.00" }] },
  { key: "a4", name: "Sam", cls: "alpha", section: "C", roll: "4", dues: [{ month: "2026-04", net: "700.00", status: "cancelled" }, { month: "2026-06", net: "700.00" }] },
];
const CLASS_ORDER = KIDS.map((kid) => kid.key);

const cents = (v: string | null | undefined) => Math.round(Number(v ?? 0) * 100);
const keyOf = (studentId: string) => Object.keys(idOf).find((key) => idOf[key] === studentId);
const tenant = () => ({ organizationId: w.scope.organizationId, schoolId: w.scope.schoolId! });
const base = () => ({ organizationId: w.scope.organizationId, academicYearId: w.yearId });

/** What the router does: the input is parsed, and the answer fits the contract. */
async function list(input: Partial<Parameters<typeof feeDashboardListInputSchema.parse>[0] & object> = {}, scope = w.scope) {
  const out = await feesDashboardService.list(
    [scope],
    feeDashboardListInputSchema.parse({ ...tenant(), ...base(), ...input }),
    true,
  );
  return out && feeDashboardListOutputSchema.parse(out);
}
async function must(input: Parameters<typeof list>[0] = {}) {
  const out = await list(input);
  if (!out) throw new Error("no session");
  return out;
}
async function desk() {
  const out = await feesDashboardService.desk([w.scope], base(), true);
  if (!out) throw new Error("no session");
  return feeDeskOverviewSchema.parse(out);
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T05:00:00.000Z`));

  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const school = async (code: string) => {
    const row = await organizationService.createSchool(org.id, { name: code, legalName: code, code, board: "cbse" });
    return { organizationId: org.id, schoolId: row.id, classId: null, sectionId: null } as Scope;
  };
  w.scope = await school("FTA");
  w.other = await school("FTB");
  const t = tenant();

  const [last, year] = await db
    .insert(academicYears)
    .values([
      { ...t, name: "2025-26", startDate: "2025-04-01", endDate: "2026-03-31", originalEndDate: "2026-03-31", status: "upcoming" },
      { ...t, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", originalEndDate: "2027-03-31", status: "upcoming" },
    ])
    .returning();
  if (!last || !year) throw new Error("years");
  w.yearId = year.id;
  w.lastYearId = last.id;
  await academicService.setCurrentAcademicYear(w.scope, year.id);

  classId.zed = (await academicService.createClass(w.scope, { name: "Zed", numericOrder: 1 })).id;
  classId.alpha = (await academicService.createClass(w.scope, { name: "Alpha", numericOrder: 2 })).id;
  for (const [name, cls] of [["A", "zed"], ["B", "zed"], ["C", "alpha"]] as const) {
    await academicService.createSection(w.scope, {
      academicYearId: year.id,
      classId: classId[cls],
      name,
    } as Parameters<typeof academicService.createSection>[1]);
    const [row] = await db
      .select({ id: sections.id })
      .from(sections)
      .where(and(eq(sections.classId, classId[cls]), eq(sections.name, name)));
    if (!row) throw new Error("section");
    sectionId[name] = row.id;
  }
  const [admin] = await db
    .insert(user)
    .values({ id: `admin-${RUN}`, name: "Admin", email: `${RUN}@fees-tab.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  const [head] = await db.insert(feeHeads).values({ ...t, name: "Tuition", category: "regular" }).returning();
  if (!admin || !head) throw new Error("admin or head");
  w.adminId = admin.id;
  w.headId = head.id;

  const rows = await db
    .insert(students)
    // Entered back to front, so no order comes out right by accident.
    .values([...KIDS].reverse().map((kid) => ({
      ...t,
      admissionNumber: `${RUN}-${kid.key}`,
      firstName: kid.name,
      lastName: "Tab",
      dateOfBirth: "2014-01-01",
      gender: "other" as const,
    })))
    .returning();
  for (const row of rows) idOf[(row.admissionNumber ?? "").slice(RUN.length + 1)] = row.id;

  await db.insert(studentEnrollments).values(
    KIDS.map((kid) => ({
      ...t,
      studentId: idOf[kid.key]!,
      academicYearId: year.id,
      classId: classId[kid.cls],
      sectionId: kid.section ? sectionId[kid.section] : null,
      rollNumber: kid.roll,
      enrollmentDate: "2026-04-01",
      enrollmentStatus: kid.left ? ("withdrawn" as const) : ("studying" as const),
      leftOn: kid.left ? "2026-08-01" : null,
    })),
  );
  await db.insert(feeInstallments).values(
    KIDS.flatMap((kid) =>
      kid.dues.map((due) => {
        const [y, m] = due.month.split("-").map(Number) as [number, number];
        const paid = due.paid ?? "0.00";
        return {
          ...t,
          studentId: idOf[kid.key]!,
          academicYearId: year.id,
          feeHeadId: head.id,
          periodKey: due.quarter ? `q:${due.month}` : `m:${due.month}`,
          periodYear: due.quarter ? null : y,
          periodMonth: due.quarter ? null : m,
          amount: due.net,
          netAmount: due.net,
          paidAmount: paid,
          dueDate: due.dueDate ?? `${due.month}-10`,
          paymentStatus: due.status ?? (paid === due.net ? ("paid" as const) : cents(paid) > 0 ? ("partial" as const) : ("unpaid" as const)),
          cancelReason: due.status === "cancelled" ? ("left" as const) : null,
        };
      }),
    ),
  );
  for (const kid of KIDS) {
    if (!kid.opening) continue;
    await feesBillingService.createOpeningBalance(
      w.scope,
      { studentId: idOf[kid.key]!, academicYearId: year.id, originAcademicYearId: last.id, amount: kid.opening },
      admin.id,
    );
  }
}, 300_000);

afterAll(() => {
  vi.useRealTimers();
});

describe("the month filter", () => {
  it("lists the same money the month's column shows, for every month", async () => {
    const { byMonth } = await desk();
    expect(Object.fromEntries(byMonth.filter((m) => cents(m.owed) > 0).map((m) => [m.month, m.owed]))).toEqual({
      "2026-04": "2074.50",
      "2026-05": "1500.00",
      "2026-06": "700.00",
      "2026-07": "900.00",
      "2026-08": "1000.00",
      "2026-11": "1400.00",
    });
    for (const m of byMonth) {
      const out = await must({ month: m.month, pageSize: 100 });
      expect(out.totalDue, m.month).toBe(m.owed);
      expect(out.rows.reduce((sum, row) => sum + cents(row.monthDue), 0), m.month).toBe(cents(m.owed));
      expect(out.rows.every((row) => cents(row.monthDue) > 0)).toBe(true);
      expect(out.total).toBe(out.rows.length);
    }
  }, 120_000);

  it("counts only that month on the row, the total and highest first", async () => {
    const out = await must({ month: "2026-04", sort: "highest" });
    expect(out.rows.map((row) => [keyOf(row.studentId), row.monthDue])).toEqual([
      ["a1", "700.00"],
      ["b2", "500.00"],
      ["r2", "500.00"],
      ["r10", "374.50"],
    ]);
    // The row still carries everything owed by now.
    expect(out.rows.find((row) => keyOf(row.studentId) === "r10")?.dueNow).toBe("1374.50");
    // The tabs and the lateness bands are about the class, not the month.
    const plain = await must();
    expect(out.tabs).toEqual(plain.tabs);
    expect(out.aging).toEqual(plain.aging);
    expect(plain.rows.every((row) => row.monthDue === undefined)).toBe(true);
    expect((await must({ month: "2026-04", show: "all" })).total).toBe(4);
  }, 60_000);

  it("keeps a month still to come, and someone who left owing it", async () => {
    const out = await must({ month: "2026-11", sort: "class" });
    expect(out.rows.map((row) => [keyOf(row.studentId), row.monthDue, row.dueNow])).toEqual([
      ["a1", "700.00", "1000.00"],
      ["left", "700.00", "0.00"],
    ]);
    const all = await must({ show: "all", pageSize: 100 });
    expect(all.rows.map((row) => keyOf(row.studentId))).not.toContain("left");
  }, 60_000);

  it("works with class, section and search together", async () => {
    const keys = async (input: Parameters<typeof list>[0]) => {
      const out = await must({ sort: "class", ...input });
      return [out.rows.map((row) => keyOf(row.studentId)), out.totalDue];
    };
    expect(await keys({ month: "2026-04", classId: classId.zed })).toEqual([["r2", "r10", "b2"], "1374.50"]);
    expect(await keys({ month: "2026-04", classId: classId.zed, sectionId: sectionId.A })).toEqual([["r2", "r10"], "874.50"]);
    expect(await keys({ month: "2026-04", classId: classId.zed, search: "Asha" })).toEqual([["b2"], "500.00"]);
    expect(await keys({ month: "2026-05", classId: classId.zed, search: "Asha" })).toEqual([[], "0.00"]);
    expect(await keys({ month: "previous", classId: classId.alpha, search: `${RUN}-a1` })).toEqual([["a1"], "300.00"]);
  }, 60_000);
});

describe("scrolling pages", () => {
  it.each(["oldest", "highest", "name", "class"] as const)("%s never repeats or skips a student", async (sort) => {
    const whole = await must({ sort, show: "all", pageSize: 100 });
    expect(whole.nextCursor).toBeNull();
    expect(whole.total).toBe(KIDS.length - 1); // the one who left owes nothing yet
    const seen: string[] = [];
    let cursor: number | null | undefined;
    let pages = 0;
    do {
      // `page` is left wrong on purpose: the cursor wins.
      const out = await must({ sort, show: "all", pageSize: 3, cursor, ...(cursor ? { page: 1 } : {}) });
      expect(out.page).toBe(cursor ?? 1);
      seen.push(...out.rows.map((row) => row.studentId));
      cursor = out.nextCursor;
      pages += 1;
    } while (cursor !== null && pages < 20);
    expect(pages).toBe(Math.ceil(whole.total / 3));
    expect(seen).toEqual(whole.rows.map((row) => row.studentId));
    expect(new Set(seen).size).toBe(whole.total);
  }, 120_000);

  it("class order is class, section, then roll number as a number", async () => {
    const out = await must({ sort: "class", show: "all", pageSize: 100 });
    expect(out.rows.map((row) => keyOf(row.studentId))).toEqual(CLASS_ORDER.filter((key) => key !== "left"));
  }, 30_000);
});

describe("last session's dues and today's receipts", () => {
  it("shows what was paid and what is left, and agrees with the list", async () => {
    expect((await desk()).previous).toEqual({ amount: "1300.00", paid: "0.00", students: 2, fromSession: "2025-26" });

    const open = await db.select().from(openingBalances).where(eq(openingBalances.academicYearId, w.yearId));
    const balanceOf = (key: string) => open.find((row) => row.studentId === idOf[key])!.id;
    const pay = (key: string, amount: string) =>
      feesCollectionService.recordPayment(
        w.scope,
        {
          studentId: idOf[key]!,
          academicYearId: w.yearId,
          paymentDate: TODAY,
          paymentMode: "cash",
          allocations: [],
          openingBalanceAllocations: [{ openingBalanceId: balanceOf(key), amount }],
        } as unknown as Parameters<typeof feesCollectionService.recordPayment>[1],
        w.adminId,
      );
    const part = await pay("r10", "400.25");
    expect((await desk()).previous).toEqual({ amount: "899.75", paid: "400.25", students: 2, fromSession: "2025-26" });
    const listed = await must({ month: "previous", sort: "highest" });
    expect(listed.rows.map((row) => [keyOf(row.studentId), row.monthDue])).toEqual([["r10", "599.75"], ["a1", "300.00"]]);
    expect(listed.totalDue).toBe("899.75");

    // Cleared whole: off the list, but what it paid still counts.
    await pay("a1", "300.00");
    const after = await desk();
    expect(after.previous).toEqual({ amount: "599.75", paid: "700.25", students: 1, fromSession: "2025-26" });
    expect((await must({ month: "previous" })).totalDue).toBe("599.75");

    // A waived entry is neither owed nor counted as paid.
    await db.update(openingBalances).set({ status: "waived" }).where(eq(openingBalances.id, balanceOf("r10")));
    expect((await desk()).previous).toEqual({ amount: "0.00", paid: "300.00", students: 0, fromSession: null });
    expect((await must({ month: "previous" })).total).toBe(0);

    const [stored] = await db.select().from(feePayments).where(eq(feePayments.id, part.id));
    expect(after.today.recent).toHaveLength(2);
    expect(after.today.recent.find((row) => row.id === part.id)?.at.getTime()).toBe(stored?.createdAt.getTime());
    expect(after.today.recent.every((row) => row.coversPrevious)).toBe(true);
  }, 180_000);
});

describe("the web Home's fees (ADR-106)", () => {
  it("this month by class and section, due dates, and days that add up to the month", async () => {
    const out = homeFeesSchema.parse(await feesDashboardService.home([w.scope], base(), true));
    expect([out.month, out.previousMonth]).toEqual(["2026-08", "2026-07"]);
    // August is Sam's 500 in A and Bela's 500 in no section. July's quarter and April's late due are older.
    expect(out.classes).toEqual([{ classId: classId.zed, thisMonth: "1000.00" }]);
    expect(out.sections).toEqual([{ sectionId: sectionId.A, billed: "500.00", paid: "0.00" }]);
    expect(out.dueDates.find((d) => d.date === "2026-04-10")).toEqual({ date: "2026-04-10", amount: "2200.00", students: 4 });
    expect(out.dueDates.find((d) => d.date === "2026-08-12")).toEqual({ date: "2026-08-12", amount: "500.00", students: 1 });
    expect(out.daily).toEqual([{ date: TODAY, amount: "700.25" }]);
    const overview = await feesDashboardService.overview([w.scope], base(), true);
    expect(overview?.collectedThisMonth).toBe("700.25");
    // Never more than the class owes.
    const owed = (await desk()).byClass.find((c) => c.classId === classId.zed)!.owed;
    expect(cents(owed)).toBeGreaterThanOrEqual(cents(out.classes[0]!.thisMonth));
    expect(await feesDashboardService.home([w.other], base(), true)).toBeNull();
  }, 60_000);
});

describe("who can see it", () => {
  it("another school gets nothing, and a class gets only itself", async () => {
    expect(await list({ month: "2026-04" }, w.other)).toBeNull();
    expect(await feesDashboardService.desk([w.other], base(), true)).toBeNull();
    expect(await feesDashboardService.overview([w.other], base(), true)).toBeNull();

    const own = await list({ month: "2026-04", sort: "class" }, { ...w.scope, classId: classId.alpha } as Scope);
    expect(own?.rows.map((row) => keyOf(row.studentId))).toEqual(["a1"]);
    expect(own?.totalDue).toBe("700.00");
  }, 60_000);
});
