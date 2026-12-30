import { feesBillingService, studentDraftService } from "@repo/services";
import { db } from "@repo/db";
import { students } from "@repo/db/schema";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { adminId, build, clean, makeAdmin, planOf } from "./student-twins";

/**
 * Admitting many students together (ADR-124) must give exactly what admitting them
 * one by one gives. Each run makes the same random school twice, admits one each way
 * and compares every table. `ADD_MANY_RUNS` and `ADD_MANY_SEED` widen or replay.
 */
const RUNS = Number(process.env.ADD_MANY_RUNS ?? 6);
const BASE = Number(process.env.ADD_MANY_SEED ?? Date.now() % 1_000_000);

beforeAll(makeAdmin);
afterEach(() => vi.restoreAllMocks());

describe("students added together", () => {
  it.each(Array.from({ length: RUNS }, (_, i) => BASE + i))("seed %i: the same rows as one by one", async (seed) => {
    const plan = planOf(seed);
    const [a, b] = [await build(plan), await build(plan)];
    const failedA = await a.oneByOne(a.items);
    const failedB = await b.together(b.items);
    expect(failedB).toEqual(failedA);
    const [wroteA, wroteB] = [await a.written(), await b.written()];
    expect(wroteB).toEqual(wroteA);
    expect(wroteB.students!.length).toBeGreaterThan(0);
  }, 180_000);

  it("60 students are three admission saves and three billing saves", async () => {
    const s = await build(clean(60));
    const saves = vi.spyOn(db, "transaction");
    expect(await s.together(s.items)).toEqual([]);
    expect(saves.mock.calls.length).toBe(6);
    expect((await s.written()).records!.length).toBe(60);
  }, 120_000);

  it("a blank number never takes one typed further down", async () => {
    const plan = clean(6);
    plan.rows[5]!.number = "ADM-0003";
    const s = await build(plan);
    expect(await s.together(s.items)).toEqual([]);
    const numbers = (await db.select({ n: students.admissionNumber }).from(students).where(eq(students.schoolId, s.schoolId))).map((x) => x.n).sort();
    expect(numbers).toEqual(["ADM-0001", "ADM-0002", "ADM-0003", "ADM-0004", "ADM-0005", "ADM-0006"]);
  }, 60_000);

  it("Save pressed three times at once admits everybody once", async () => {
    const s = await build(clean(12));
    const target = { academicYearId: s.at.academicYearId, classId: s.at.classId, sectionId: s.sections[0]! };
    const rows = s.items.map((item, i) => ({
      id: randomUUID(),
      sectionId: s.sections[0]!,
      position: i,
      values: { name: `Kid${"abcdefghijkl"[i]} Roy`, dateOfBirth: `${i + 1}-02-2015`, gender: "F", guardianName: "Amal Roy", relation: "Father", phone: item.guardian!.phone },
    }));
    await studentDraftService.apply(s.scope, adminId, { ...target, upserts: rows });
    const presses = await Promise.all([1, 2, 3].map(() => studentDraftService.save(s.scope, adminId, target)));
    expect(presses.flatMap((p) => p.saved).length).toBe(12);
    const wrote = await s.written();
    expect(wrote.students!.length).toBe(12);
    expect(wrote.records!.length).toBe(12);
    expect((await studentDraftService.sheet(s.scope, target)).rows).toEqual([]);
  }, 60_000);

  it("two people adding different children at once: no number given twice", async () => {
    const s = await build(clean(40));
    const failed = await Promise.all([s.together(s.items.slice(0, 20)), s.together(s.items.slice(20))]);
    expect(failed.flat()).toEqual([]);
    expect((await s.written()).students!.length).toBe(40);
  }, 60_000);

  it("billing trouble never undoes the admission", async () => {
    const s = await build(clean(5));
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(feesBillingService as unknown as { billTogether: () => Promise<never> }, "billTogether").mockRejectedValue(new Error("no"));
    vi.spyOn(feesBillingService, "billEnrollment").mockRejectedValue(new Error("no"));
    expect(await s.together(s.items)).toEqual([]);
    const wrote = await s.written();
    expect([wrote.students!.length, wrote.records!.length]).toEqual([5, 0]);
  }, 60_000);
});
