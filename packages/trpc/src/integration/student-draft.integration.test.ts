import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * ADD MANY STUDENTS (ADR-084), against real Postgres:
 *
 *   - a draft row's problems: missing values, the chatbot's ?, the same child
 *     twice, an admission number already taken;
 *   - "different child" clears a duplicate;
 *   - save admits ready rows through the admit flow (kept old number, guardian
 *     with family sign-in, New admission) and leaves the rest in the draft;
 *   - a saved sheet reads them back and writes a correction.
 *
 * Every student made here is deactivated after: the authz suite counts school
 * A1's active register exactly. All of them carry an OLD- admission number, so
 * the sweep below also clears what a killed or disconnected run left behind.
 */
import { db } from "@repo/db";
import { schools, studentDraftRows, studentEnrollments, studentGuardians, students } from "@repo/db/schema";
import { studentDraftService, studentService } from "@repo/services";
import type { DataScope } from "@repo/authz";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, like } from "drizzle-orm";
import { buildWorld, type IntegrationWorld } from "./world";

const RUN = String(Date.now()).slice(-7);

/** Deactivates every active OLD- student in school A1, from this run or an earlier one. */
async function deactivateLeftovers(world: IntegrationWorld, scope: DataScope) {
  const left = await db
    .select({ id: students.id })
    .from(students)
    .where(and(eq(students.schoolId, world.schoolA1Id), eq(students.status, "active"), like(students.admissionNumber, "OLD-%")));
  for (const { id } of left) await studentService.deactivateStudent(scope, id, world.users.adminA);
}

describe("add many students", () => {
  let world: IntegrationWorld;
  let scope: DataScope;
  const made: string[] = [];
  let takenId = "";
  const ids = { ok: randomUUID(), twinA: randomUUID(), twinB: randomUUID(), unsure: randomUUID(), noGender: randomUUID(), taken: randomUUID() };

  afterAll(async () => {
    await deactivateLeftovers(world, scope);
    await db.delete(studentDraftRows).where(eq(studentDraftRows.sectionId, world.section6bId));
    await db.delete(studentDraftRows).where(eq(studentDraftRows.sectionId, world.section6aId));
  });

  beforeAll(async () => {
    world = await buildWorld();
    scope = { organizationId: world.orgAId, schoolId: world.schoolA1Id, classId: null, sectionId: null };
    await deactivateLeftovers(world, scope);
    await db.delete(studentDraftRows).where(eq(studentDraftRows.sectionId, world.section6bId));
    takenId = (
      await studentService.createStudent(scope, {
        admissionNumber: `OLD-${RUN}-9`,
        firstName: "Taken",
        lastName: "Number",
        dateOfBirth: "2014-01-01",
        gender: "female",
      })
    ).id;
  });

  const target = () => ({ academicYearId: world.currentYearAId, classId: world.class6Id, sectionId: world.section6bId });
  const row = (id: string, position: number, values: Record<string, string>, unsure: string[] = []) => ({
    id,
    sectionId: world.section6bId,
    position,
    page: 1,
    line: position + 1,
    values,
    unsure,
  });

  it("reads each row's problems", async () => {
    const sheet = await studentDraftService.apply(scope, world.users.adminA, {
      ...target(),
      upserts: [
        row(ids.ok, 0, {
          name: `Aarav ${RUN} Sharma`,
          admissionNumber: `OLD-${RUN}-1`,
          dateOfBirth: "12/04/2015",
          gender: "M",
          guardianName: "Rakesh Sharma",
          relation: "Father",
          phone: "+91 98301-22345",
          isNewAdmission: "No",
          admissionDate: "01-04-2020",
        }),
        row(ids.twinA, 1, { name: `Twin ${RUN} Roy`, dateOfBirth: "2015-09-21", gender: "F" }),
        row(ids.twinB, 2, { name: `Twin ${RUN} Roy`, dateOfBirth: "21-09-2015", gender: "F" }),
        row(ids.unsure, 3, { name: `Meera ${RUN} Iyer`, dateOfBirth: "?-06-2016", gender: "F" }, ["dateOfBirth"]),
        row(ids.noGender, 4, { name: `Kabir ${RUN} Khan`, dateOfBirth: "2015-09-02" }),
        row(ids.taken, 5, { name: `Sohan ${RUN} Das`, dateOfBirth: "2016-08-09", gender: "M", admissionNumber: `OLD-${RUN}-9` }),
      ],
    });
    const by = new Map(sheet.rows.map((r) => [r.id, r]));
    expect(by.get(ids.ok)?.ready).toBe(true);
    expect(by.get(ids.twinA)?.problems.map((p) => p.kind)).toContain("duplicate_in_draft");
    expect(by.get(ids.unsure)?.problems.map((p) => p.kind)).toContain("unsure");
    expect(by.get(ids.noGender)?.problems.map((p) => p.message)).toContain("Gender missing");
    expect(by.get(ids.taken)?.problems.map((p) => p.kind)).toContain("number_taken");
  });

  it("clears a duplicate when the clerk says they're different children", async () => {
    const sheet = await studentDraftService.apply(scope, world.users.adminA, {
      ...target(),
      upserts: [
        { ...row(ids.twinA, 1, { name: `Twin ${RUN} Roy`, dateOfBirth: "2015-09-21", gender: "F" }), notSameAs: [ids.twinB] },
        { ...row(ids.twinB, 2, { name: `Twin ${RUN} Roy`, dateOfBirth: "21-09-2015", gender: "F" }), notSameAs: [ids.twinA] },
      ],
    });
    expect(sheet.rows.find((r) => r.id === ids.twinA)?.ready).toBe(true);
    expect(sheet.rows.find((r) => r.id === ids.twinB)?.ready).toBe(true);
  });

  it("saves ready rows through admit and keeps the rest", async () => {
    const out = await studentDraftService.save(scope, world.users.adminA, target());
    made.push(...out.saved.map((s) => s.studentId));
    expect(out.saved.map((s) => s.rowId).sort()).toEqual([ids.ok, ids.twinA, ids.twinB].sort());
    expect(out.failed).toEqual([]);

    const aarav = out.saved.find((s) => s.rowId === ids.ok)!;
    expect(aarav.admissionNumber).toBe(`OLD-${RUN}-1`);
    const [enrollment] = await db
      .select()
      .from(studentEnrollments)
      .where(eq(studentEnrollments.studentId, aarav.studentId));
    expect(enrollment?.sectionId).toBe(world.section6bId);
    expect(enrollment?.isNewAdmission).toBe(false);
    const family = await db
      .select()
      .from(studentGuardians)
      .where(and(eq(studentGuardians.studentId, aarav.studentId)));
    expect(family).toHaveLength(1);
    expect(family[0]?.canAccessPortal).toBe(true);

    const left = await studentDraftService.sheet(scope, target());
    expect(left.rows.map((r) => r.id).sort()).toEqual([ids.unsure, ids.noGender, ids.taken].sort());
  });

  it("flags a row as already saved", async () => {
    const again = randomUUID();
    const sheet = await studentDraftService.apply(scope, world.users.adminA, {
      ...target(),
      upserts: [row(again, 9, { name: `Aarav ${RUN} Sharma`, dateOfBirth: "2015-04-12", gender: "M" })],
    });
    const p = sheet.rows.find((r) => r.id === again)?.problems.find((x) => x.kind === "already_saved");
    expect(p?.studentId).toBe(made.find((id) => id));
  });

  it("reads saved students into a sheet and writes a correction", async () => {
    const saved = await studentDraftService.savedSheet(scope, world.currentYearAId, world.section6bId);
    const aarav = saved.rows.find((r) => r.values.admissionNumber === `OLD-${RUN}-1`)!;
    expect(aarav.values.phone).toBe("9830122345");
    expect(aarav.values.relation).toBe("Father");

    const out = await studentDraftService.updateSaved(scope, world.users.adminA, {
      academicYearId: world.currentYearAId,
      sectionId: world.section6bId,
      changes: [{ studentId: aarav.studentId, values: { name: `Aarav ${RUN} Kumar Sharma`, dateOfBirth: "13-04-2015" } }],
    });
    expect(out.failed).toEqual([]);
    const after = await studentService.getStudentById(scope, aarav.studentId);
    expect(after?.middleName).toBe(`${RUN} Kumar`);
    expect(after?.dateOfBirth).toBe("2015-04-13");
  });

  it("clears a match in another section's draft from either side", async () => {
    const inA = randomUUID();
    const inB = randomUUID();
    const kid = { name: `Other ${RUN} Draft`, dateOfBirth: "2015-03-03", gender: "M" };
    await studentDraftService.apply(scope, world.users.adminA, {
      academicYearId: world.currentYearAId,
      classId: world.class6Id,
      sectionId: world.section6aId,
      upserts: [{ id: inA, sectionId: world.section6aId, position: 0, values: kid }],
    });
    const sheet = await studentDraftService.apply(scope, world.users.adminA, {
      ...target(),
      upserts: [row(inB, 20, kid)],
    });
    const p = sheet.rows.find((r) => r.id === inB)?.problems.find((x) => x.kind === "in_other_draft");
    expect(p?.otherRowId).toBe(inA);

    // Said once, on this row only: both rows are clear.
    const after = await studentDraftService.apply(scope, world.users.adminA, {
      ...target(),
      upserts: [{ ...row(inB, 20, kid), notSameAs: [inA] }],
    });
    expect(after.rows.find((r) => r.id === inB)?.problems.map((x) => x.kind)).not.toContain("in_other_draft");
    const a = await studentDraftService.sheet(scope, {
      academicYearId: world.currentYearAId,
      classId: world.class6Id,
      sectionId: world.section6aId,
    });
    expect(a.rows.find((r) => r.id === inA)?.problems.map((x) => x.kind)).not.toContain("in_other_draft");
  });

  it("replacing page 10 leaves page 1 alone", async () => {
    const p1 = randomUUID();
    const p10 = randomUUID();
    await studentDraftService.apply(scope, world.users.adminA, {
      ...target(),
      upserts: [{ ...row(p1, 101, { name: `Page ${RUN} One`, dateOfBirth: "2015-01-01", gender: "F" }), page: 1, line: 1 }],
    });
    const sheet = await studentDraftService.apply(scope, world.users.adminA, {
      ...target(),
      upserts: [{ ...row(p10, 1001, { name: `Page ${RUN} Ten`, dateOfBirth: "2015-01-01", gender: "F" }), page: 10, line: 1 }],
      replacePages: [10],
    });
    expect(sheet.rows.find((r) => r.id === p1)?.values.name).toBe(`Page ${RUN} One`);
    expect(sheet.rows.some((r) => r.id === p10)).toBe(true);
  });

  it("a school that types its numbers asks for one before the row is ready", async () => {
    const id = randomUUID();
    await db.update(schools).set({ admissionNumberAuto: false }).where(eq(schools.id, world.schoolA1Id));
    try {
      const sheet = await studentDraftService.apply(scope, world.users.adminA, {
        ...target(),
        upserts: [row(id, 200, { name: `Hand ${RUN} Numbered`, dateOfBirth: "2015-01-01", gender: "F" })],
      });
      const mine = sheet.rows.find((r) => r.id === id)!;
      expect(sheet.autoNumbers).toBe(false);
      expect(mine.ready).toBe(false);
      expect(mine.problems.some((p) => p.field === "admissionNumber" && p.blocks)).toBe(true);
    } finally {
      await db.update(schools).set({ admissionNumberAuto: true }).where(eq(schools.id, world.schoolA1Id));
    }
  });

  it("our Excel template comes back recognised; another class's template is flagged", async () => {
    const t = await studentDraftService.template(scope, { academicYearId: world.currentYearAId, classId: world.class6Id });
    expect(t.fileName).toMatch(/.xlsx$/);
    const read = await studentDraftService.readFile(scope, {
      academicYearId: world.currentYearAId,
      classId: world.class6Id,
      fileName: t.fileName,
      base64: t.base64,
    });
    expect(read.ours).toBe(true);
    expect(read.otherTarget).toBe(false);
    expect(read.guesses).toContain("section");
    // The example row is skipped: an untouched template has no students.
    expect(read.rows).toHaveLength(0);

    const forSection = await studentDraftService.readFile(scope, {
      ...target(),
      fileName: t.fileName,
      base64: t.base64,
    });
    expect(forSection.otherTarget).toBe(true);
  });

  it("a template is refused for a class outside the school", async () => {
    await expect(
      studentDraftService.template(scope, { academicYearId: world.currentYearAId, classId: world.classB1Id }),
    ).rejects.toThrow();
  });

  it("saves several at once: auto numbers stay unique, siblings share one guardian", async () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      row(randomUUID(), 300 + i, {
        name: `${["Asha","Bilal","Chitra","Dev","Esha","Farhan","Gita","Harsh","Isha","Jai"][i]} ${RUN} ${["Rao","Mehta","Nair","Bose","Kapoor","Ali","Pillai","Joshi","Menon","Gill"][i]}`,
        dateOfBirth: `2015-02-${String(i + 1).padStart(2, "0")}`,
        gender: i % 2 ? "M" : "F",
        guardianName: i < 3 ? "Same Parent" : `Parent ${i}`,
        relation: "Mother",
        // The first three are one family.
        phone: `9${RUN}${i < 3 ? "00" : String(i).padStart(2, "0")}`,
      }),
    );
    await studentDraftService.apply(scope, world.users.adminA, { ...target(), upserts: rows });
    const out = await studentDraftService.save(scope, world.users.adminA, { ...target(), rowIds: rows.map((r) => r.id) });
    made.push(...out.saved.map((s) => s.studentId));
    expect(out.failed).toEqual([]);
    expect(out.saved.map((s) => s.rowId)).toEqual(rows.map((r) => r.id));
    expect(new Set(out.saved.map((s) => s.admissionNumber)).size).toBe(10);
    expect(out.siblings).toBe(2);
    const links = await db
      .select({ guardianId: studentGuardians.guardianId })
      .from(studentGuardians)
      .where(inArray(studentGuardians.studentId, out.saved.slice(0, 3).map((s) => s.studentId)));
    expect(new Set(links.map((l) => l.guardianId)).size).toBe(1);
  }, 180_000);
});
