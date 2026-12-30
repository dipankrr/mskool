import { enrollmentService, guardianService, studentDraftService, studentService } from "@repo/services";
import { db } from "@repo/db";
import { guardians, studentEnrollments, studentFeeAssignments, studentGuardians, students } from "@repo/db/schema";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { adminId, build, clean, dice, makeAdmin, planOf } from "./student-twins";

/**
 * Correcting a section's saved students together (ADR-125) must leave what correcting
 * them one by one leaves. The same random school twice, the same random edits; one is
 * written through the single-student services, one through the sheet's save.
 * `EDIT_MANY_RUNS` and `EDIT_MANY_SEED` widen or replay.
 */
const RUNS = Number(process.env.EDIT_MANY_RUNS ?? 6);
const BASE = Number(process.env.EDIT_MANY_SEED ?? Date.now() % 1_000_000);
type School = Awaited<ReturnType<typeof build>>;
type Cells = Record<string, string>;

/** The access a request for one section arrives with: the API narrows it to what was asked for. */
const forSection = (s: School) => ({ ...s.scope, classId: s.at.classId, sectionId: s.sections[0]! });

const inSection = (s: School, section: number) =>
  db
    .select({ studentId: students.id, enrollmentId: studentEnrollments.id, roll: studentEnrollments.rollNumber })
    .from(studentEnrollments)
    .innerJoin(students, eq(students.id, studentEnrollments.studentId))
    .where(eq(studentEnrollments.sectionId, s.sections[section]!))
    .orderBy(asc(students.firstName));

/** Edits for the first section, by place. Roll numbers here never depend on the order they are saved in. */
function editsOf(seed: number, count: number, phone: (i: number) => string) {
  const r = dice(seed + 7);
  const lots = r.pick([0.2, 0.5, 0.9]);
  const cells: Cells[] = [];
  for (let i = 0; i < count; i += 1) {
    const v: Cells = {};
    if (r.chance(lots)) v.name = `New ${i} ${r.pick(["Roy", "Kumar Das", ""])}`.trim();
    if (r.chance(lots)) v.dateOfBirth = r.pick(["13-04-2015", "2014-09-01", "not a date"]);
    if (r.chance(lots)) v.address = r.pick(["12 Lake Road", ""]);
    if (r.chance(lots)) v.bloodGroup = r.pick(["B+", "", "zz"]);
    if (r.chance(lots)) v.emergencyContactPhone = r.pick(["9830011111", "12"]);
    if (r.chance(lots)) v.rollNumber = r.pick([String(900 + i), "", String(900 + i)]);
    if (r.chance(lots)) v.guardianName = r.pick(["Sunita P", "Anil Kumar Sen", "Mita"]);
    if (r.chance(lots)) v.relation = r.pick(["Mother", "Father", "Neighbour"]);
    if (r.chance(lots)) v.whatsappPhone = r.pick([phone(577), "", "55"]);
    if (r.chance(lots * 0.6)) v.phone = r.pick([phone(r.int(1, 12)), phone(600 + i), "77"]);
    cells.push(v);
  }
  return cells;
}

/** The sheet's save as it was: every student through the single services, in order. */
async function oneByOne(s: School, changes: { studentId: string; enrollmentId: string; values: Cells }[]) {
  const { readDate, readBloodGroup, readPhone, readRelation, splitName } = await import("@repo/contracts/student-draft");
  const failed: string[] = [];
  for (const [i, c] of changes.entries()) {
    const v = c.values;
    try {
      const patch: Record<string, string | null> = {};
      if (v.name !== undefined) {
        const n = splitName(v.name);
        if (!n.firstName || !n.lastName) throw new Error("Write a first and a last name.");
        Object.assign(patch, { firstName: n.firstName, middleName: n.middleName, lastName: n.lastName });
      }
      if (v.dateOfBirth !== undefined) {
        if (!readDate(v.dateOfBirth)) throw new Error(`Birth date "${v.dateOfBirth}" isn't a date.`);
        patch.dateOfBirth = readDate(v.dateOfBirth);
      }
      if (v.bloodGroup !== undefined) {
        if (v.bloodGroup && !readBloodGroup(v.bloodGroup)) throw new Error(`Blood group "${v.bloodGroup}" isn't one we know.`);
        patch.bloodGroup = v.bloodGroup ? readBloodGroup(v.bloodGroup) : null;
      }
      if (v.emergencyContactPhone !== undefined) {
        if (!readPhone(v.emergencyContactPhone)) throw new Error("Emergency phone isn't 10 digits.");
        patch.emergencyContactPhone = readPhone(v.emergencyContactPhone);
      }
      if (v.address !== undefined) patch.addressLine1 = v.address || null;
      if (Object.keys(patch).length) await studentService.updateStudent(s.scope, c.studentId, patch as never);
      if (v.rollNumber !== undefined) await enrollmentService.updateEnrollment(s.scope, c.enrollmentId, { rollNumber: v.rollNumber || null });
      if (["guardianName", "phone", "whatsappPhone", "relation"].some((k) => v[k] !== undefined)) {
        const [current] = await db
          .select({ guardianId: guardians.id })
          .from(studentGuardians)
          .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
          .where(and(eq(studentGuardians.studentId, c.studentId), isNull(studentGuardians.endedOn)))
          .orderBy(desc(studentGuardians.isPrimary))
          .limit(1);
        const phone = v.phone ? readPhone(v.phone) : null;
        if (v.phone && !phone) throw new Error("Phone isn't 10 digits.");
        const whatsapp = v.whatsappPhone ? readPhone(v.whatsappPhone) : null;
        if (v.whatsappPhone && !whatsapp) throw new Error("WhatsApp isn't 10 digits.");
        const relation = v.relation ? readRelation(v.relation) : null;
        if (v.relation && !relation) throw new Error("Relation isn't one we know.");
        const n = v.guardianName ? splitName(v.guardianName) : null;
        const name = n && { firstName: n.middleName ? `${n.firstName} ${n.middleName}` : n.firstName, lastName: n.lastName };
        if (current) {
          await guardianService.updateGuardian(s.scope, adminId, {
            studentId: c.studentId,
            guardianId: current.guardianId,
            ...(name ?? {}),
            ...(phone ? { phone } : {}),
            ...(v.whatsappPhone !== undefined ? { whatsappPhone: whatsapp } : {}),
            ...(relation ? { relation } : {}),
          });
        } else {
          if (!name || !phone) throw new Error("A new guardian needs a name and a phone.");
          await guardianService.addGuardian(s.scope, adminId, { studentId: c.studentId, ...name, relation: relation ?? "father", phone, whatsappPhone: whatsapp, isPrimary: true, isEmergencyContact: true, canAccessPortal: true });
        }
      }
    } catch (error) {
      failed.push(`${i}: ${(error as Error).message}`);
    }
  }
  return failed;
}

beforeAll(makeAdmin);

describe("saved students corrected together", () => {
  it.each(Array.from({ length: RUNS }, (_, i) => BASE + i))("seed %i: the same rows as one by one", async (seed) => {
    const plan = { ...planOf(seed), billing: false, format: true };
    const [a, b] = [await build(plan), await build(plan)];
    await a.together(a.items);
    await b.together(b.items);
    const [ka, kb] = [await inSection(a, 0), await inSection(b, 0)];
    const cells = (s: School) => editsOf(seed, ka.length, s.phone);
    const failedA = await oneByOne(a, ka.map((k, i) => ({ ...k, values: cells(a)[i]! })));
    const changes = kb.map((k, i) => ({ studentId: k.studentId, values: cells(b)[i]! }));
    const out = await studentDraftService.updateSaved(forSection(b), adminId, { academicYearId: b.at.academicYearId, sectionId: b.sections[0]!, changes });
    const place = new Map(kb.map((k, i) => [k.studentId, i]));
    expect(out.failed.map((f) => `${place.get(f.studentId!)}: ${f.message}`)).toEqual(failedA);
    expect(out.updated).toBe(kb.length - failedA.length);
    // A new sign-in is named after whichever sibling reached it first: no order is promised.
    const wrote = async (s: School) => {
      const all = await s.written();
      return { ...all, logins: all.logins!.map((l) => l.replace(/"name":"[^"]*"/, "")).sort() };
    };
    expect(await wrote(b)).toEqual(await wrote(a));
  }, 180_000);

  const save = async (s: School, rolls: Record<number, string>) => {
    const kids = await inSection(s, 0);
    const out = await studentDraftService.updateSaved(forSection(s), adminId, {
      academicYearId: s.at.academicYearId,
      sectionId: s.sections[0]!,
      changes: Object.entries(rolls).map(([i, rollNumber]) => ({ studentId: kids[Number(i)]!.studentId, values: { rollNumber } })),
    });
    return { failed: out.failed.map((f) => f.message), rolls: (await inSection(s, 0)).map((k) => k.roll) };
  };

  it("roll numbers can swap, and a class can move along by one", async () => {
    const s = await build({ ...clean(5), billing: false });
    await s.together(s.items);
    expect(await save(s, { 0: "2", 1: "1" })).toEqual({ failed: [], rolls: ["2", "1", "3", "4", "5"] });
    expect(await save(s, { 0: "3", 1: "2", 2: "4", 3: "5", 4: "6" })).toEqual({ failed: [], rolls: ["3", "2", "4", "5", "6"] });
  }, 60_000);

  it("a number somebody keeps is refused, and so is whoever wanted the refused child's old one", async () => {
    const s = await build({ ...clean(5), billing: false });
    await s.together(s.items);
    const out = await save(s, { 0: "5", 1: "1", 2: "9", 3: "9" });
    expect(out.rolls).toEqual(["1", "2", "9", "4", "5"]);
    expect(out.failed).toHaveLength(3);
    expect(out.failed[0]).toMatch(/Roll number 5 is already used by/);
  }, 60_000);

  it("a changed admission number is refused out loud, and the others still save", async () => {
    const s = await build({ ...clean(3), billing: false });
    await s.together(s.items);
    const kids = await inSection(s, 0);
    const out = await studentDraftService.updateSaved(forSection(s), adminId, {
      academicYearId: s.at.academicYearId,
      sectionId: s.sections[0]!,
      changes: [
        { studentId: kids[0]!.studentId, values: { admissionNumber: "NEW-1", rollNumber: "71" } },
        { studentId: kids[1]!.studentId, values: { rollNumber: "72" } },
      ],
    });
    expect(out.updated).toBe(1);
    expect(out.failed).toEqual([{ studentId: kids[0]!.studentId, key: null, message: "Admission number can't be changed here. Open the student to change it." }]);
    expect((await inSection(s, 0)).map((k) => k.roll)).toEqual([kids[0]!.roll, "72", kids[2]!.roll]);
  }, 60_000);

  it("New admission is stored, and a billed student's fees follow it", async () => {
    for (const billing of [false, true]) {
      const s = await build({ ...clean(3), billing });
      await s.together(s.items);
      const kids = await inSection(s, 0);
      const out = await studentDraftService.updateSaved(forSection(s), adminId, {
        academicYearId: s.at.academicYearId,
        sectionId: s.sections[0]!,
        changes: kids.slice(0, 2).map((k) => ({ studentId: k.studentId, values: { isNewAdmission: "No" } })),
      });
      expect(out.failed).toEqual([]);
      const sheet = await studentDraftService.savedSheet(s.scope, s.at.academicYearId, s.sections[0]!);
      expect(sheet.rows.map((r) => r.values.isNewAdmission).sort()).toEqual(["No", "No", "Yes"]);
      const records = await db.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.schoolId, s.schoolId));
      expect(records.map((r) => r.isNewStudent).sort()).toEqual(billing ? [false, false, true] : []);
    }
  }, 60_000);
});
