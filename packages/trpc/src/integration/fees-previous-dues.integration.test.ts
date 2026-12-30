import { feesBillingService, organizationService } from "@repo/services";
import { db } from "@repo/db";
import { academicYears, financialTransactions, openingBalances, students, user } from "@repo/db/schema";
import { asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Previous dues for a whole class list in one request (ADR-127). It must leave what
 * entering them one student at a time leaves, and name who couldn't be saved.
 */
const RUN = `pd-${randomUUID().slice(0, 8)}`;
const adminId = `admin-${RUN}`;
let n = 0;

beforeAll(async () => {
  await db.insert(user).values({ id: adminId, name: "Admin", email: `${adminId}@example.test`, emailVerified: true });
});

async function school(kids: number, billing = feesBillingService) {
  n += 1;
  const name = `${RUN}-${n}`;
  const org = await organizationService.createOrganization({ name, legalName: name, slug: name });
  const made = await organizationService.createSchool(org.id, { name, legalName: name, code: `PD${n}`, board: "cbse" });
  const own = { organizationId: org.id, schoolId: made.id };
  const scope = { ...own, classId: null, sectionId: null };
  const [year] = await db
    .insert(academicYears)
    .values({ ...own, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", originalEndDate: "2027-03-31", isCurrent: true, status: "active" as const })
    .returning();
  const rows = await db
    .insert(students)
    .values(Array.from({ length: kids }, (_, i) => ({ ...own, admissionNumber: `${name}-${String(i).padStart(3, "0")}`, firstName: `K${i}`, lastName: "D", dateOfBirth: "2014-01-01", gender: "female" as const })))
    .returning({ id: students.id });
  const ids = rows.map((r) => r.id);
  const one = (studentId: string, amount: string) => billing.createOpeningBalance(scope, { studentId, academicYearId: year!.id, amount }, adminId);
  return {
    scope,
    yearId: year!.id,
    ids,
    one,
    many: (list: { studentId: string; amount: string }[]) => feesBillingService.createOpeningBalances(scope, { academicYearId: year!.id, rows: list }, adminId),
    /** Everything written, with the student's place in the list for the id. */
    async written() {
      const at = (id: string | null) => ids.indexOf(id ?? "");
      const [dues, ledger] = await Promise.all([
        db.select().from(openingBalances).where(eq(openingBalances.schoolId, made.id)).orderBy(asc(openingBalances.createdAt)),
        db.select().from(financialTransactions).where(eq(financialTransactions.schoolId, made.id)),
      ]);
      const placeOf = new Map(dues.map((d) => [d.id, at(d.studentId)]));
      return {
        dues: dues
          .map((d) => ({ kid: at(d.studentId), amount: d.amount, paid: d.paidAmount, status: d.status, why: d.description, origin: d.originAcademicYearId, by: d.createdBy }))
          .sort((a, b) => a.kid - b.kid),
        ledger: ledger
          .map((t) => ({ kid: at(t.studentId), due: placeOf.get(t.referenceId!) ?? null, type: t.transactionType, direction: t.direction, amount: t.amount, table: t.referenceTable, why: t.description, on: t.transactionDate, by: t.createdBy }))
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      };
    },
  };
}

describe("previous dues for a class list", () => {
  it("saves everybody it can and names the rest with the reason", async () => {
    const s = await school(60);
    const elsewhere = await school(1);
    await s.one(s.ids[7]!, "10.00");
    const cancelled = await s.one(s.ids[9]!, "20.00");
    await feesBillingService.cancelOpeningBalance(s.scope, { id: cancelled.id, reason: "Typed wrong" }, adminId);
    const rows = [...s.ids, elsewhere.ids[0]!].map((studentId, i) => ({ studentId, amount: `${100 + i}.50` }));
    const out = await s.many(rows);
    expect(out.saved).toEqual(s.ids.filter((_, i) => i !== 7));
    expect(out.failed).toEqual([
      { studentId: s.ids[7], message: "This student already has previous dues recorded. Cancel that entry to correct it." },
      { studentId: elsewhere.ids[0], message: "Student not found in this school." },
    ]);
    const { dues, ledger } = await s.written();
    expect(dues.map((d) => d.amount)).toEqual(s.ids.map((_, i) => (i === 7 ? "10.00" : `${100 + i}.50`)));
    // One row for each entry, and the cancelled one's own two.
    expect(ledger).toHaveLength(62);
    expect((await elsewhere.written()).dues).toEqual([]);
  });

  it("Save pressed three times at once records each student once", async () => {
    const s = await school(40);
    const rows = s.ids.map((studentId) => ({ studentId, amount: "500.00" }));
    const out = await Promise.all([s.many(rows), s.many(rows), s.many(rows)]);
    expect(out.flatMap((o) => o.saved).sort()).toEqual([...s.ids].sort());
    const { dues, ledger } = await s.written();
    expect([dues.length, ledger.length]).toEqual([40, 40]);
  });

  it("a student named twice is saved once", async () => {
    const s = await school(3);
    const out = await s.many([s.ids[0]!, s.ids[1]!, s.ids[0]!, s.ids[2]!].map((studentId, i) => ({ studentId, amount: `${i + 1}.00` })));
    expect([out.saved.length, out.failed.length]).toEqual([3, 1]);
    expect((await s.written()).dues.map((d) => d.amount)).toEqual(["1.00", "2.00", "4.00"]);
  });

  it("a closed session takes none", async () => {
    const s = await school(2);
    await db.update(academicYears).set({ status: "closed" }).where(eq(academicYears.id, s.yearId));
    const out = await s.many(s.ids.map((studentId) => ({ studentId, amount: "5.00" })));
    expect([out.saved.length, out.failed.length]).toEqual([0, 2]);
    expect((await s.written()).dues).toEqual([]);
  });
});
