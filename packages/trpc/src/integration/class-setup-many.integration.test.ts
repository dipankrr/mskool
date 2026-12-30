import { academicService, assignmentService, organizationService } from "@repo/services";
import { db } from "@repo/db";
import {
  academicYears,
  classSubjectMappings,
  classes,
  roleAssignments,
  scopeNodes,
  sectionTeacherAssignments,
  sections,
  staff,
  subjects,
  subjectTypes,
  schools,
  user,
} from "@repo/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

import { notSaved } from "../errors";

/**
 * Class setup saved many at once (ADR-128). Each random school is built twice, saved
 * one by one in the first and together in the second, and must come out the same.
 */
const RUN = `cs-${randomUUID().slice(0, 8)}`;
const adminId = `admin-${RUN}`;
const SCHOOLS = Number(process.env.SCHOOLS ?? 20);
let n = 0;
const int = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const chance = (p: number) => Math.random() < p;


beforeAll(async () => {
  await db.insert(user).values({ id: adminId, name: "Admin", email: `${adminId}@example.test`, emailVerified: true });
});

async function school(plan: { classes: number; subjects: number; teachers: number; retiredClass?: number; retiredSubject?: number; gone?: number; retiredSection?: number }) {
  n += 1;
  const name = `${RUN}-${n}`;
  const org = await organizationService.createOrganization({ name, legalName: name, slug: name });
  const made = await organizationService.createSchool(org.id, { name, legalName: name, code: `CS${n}`, board: "cbse" });
  const own = { organizationId: org.id, schoolId: made.id };
  await db.update(schools).set({ classTeachersEnabled: true }).where(eq(schools.id, made.id));
  const scope = { ...own, classId: null, sectionId: null };
  const [year] = await db
    .insert(academicYears)
    .values({ ...own, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", originalEndDate: "2027-03-31", isCurrent: true, status: "active" as const })
    .returning();
  const [type] = await db.insert(subjectTypes).values({ ...own, name: "Main" }).returning();
  const classIds: string[] = [];
  const sectionIds: string[] = [];
  for (let i = 0; i < plan.classes; i++) {
    const cls = await academicService.createClass(scope, { name: `Class ${i + 1}`, numericOrder: i + 1 });
    classIds.push(cls.id);
    sectionIds.push((await academicService.createSection(scope, { academicYearId: year!.id, classId: cls.id, name: "A" })).id);
  }
  const subjectIds = (await db.insert(subjects).values(Array.from({ length: plan.subjects }, (_, i) => ({ ...own, name: `Subject ${i}` }))).returning()).map((s) => s.id);
  const users = Array.from({ length: plan.teachers }, (_, i) => `${name}-t${i}`);
  await db.insert(user).values(users.map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
  const staffIds = (
    await db
      .insert(staff)
      .values(users.map((userId, i) => ({ ...own, firstName: `T${i}`, lastName: "S", employeeCode: `E${i}`, userId: i % 3 === 2 ? null : userId, teachesClasses: true, status: i === plan.gone ? ("resigned" as const) : ("active" as const) })))
      .returning()
  ).map((s) => s.id);
  if (plan.retiredClass !== undefined) await db.update(classes).set({ isActive: false }).where(eq(classes.id, classIds[plan.retiredClass]!));
  if (plan.retiredSubject !== undefined) await db.update(subjects).set({ isActive: false }).where(eq(subjects.id, subjectIds[plan.retiredSubject]!));
  if (plan.retiredSection !== undefined) await db.update(sections).set({ status: "inactive" as never }).where(eq(sections.id, sectionIds[plan.retiredSection]!));
  const at = (list: string[], id: string | null) => (id === null ? null : list.indexOf(id));
  return {
    scope,
    yearId: year!.id,
    typeId: type!.id,
    classIds,
    sectionIds,
    subjectIds,
    staffIds,
    /** Everything written, with places in the lists for ids. */
    async written() {
      const [maps, seats, grants, nodes] = await Promise.all([
        db.select().from(classSubjectMappings).where(eq(classSubjectMappings.schoolId, made.id)),
        db.select().from(sectionTeacherAssignments).where(eq(sectionTeacherAssignments.schoolId, made.id)),
        db.select().from(roleAssignments).where(and(inArray(roleAssignments.userId, users), isNull(roleAssignments.revokedAt))),
        db.select().from(scopeNodes).where(eq(scopeNodes.schoolId, made.id)),
      ]);
      return {
        maps: maps.map((m) => [at(classIds, m.classId), at(subjectIds, m.subjectId), m.sequenceNumber, m.isElective, m.subjectTypeId === type!.id].join()).sort(),
        seats: seats.map((x) => [at(sectionIds, x.sectionId), x.role, at(subjectIds, x.subjectId), at(staffIds, x.staffId), x.effectiveTo, x.createdBy].join()).sort(),
        grants: grants.map((g) => [users.indexOf(g.userId), g.roleType, g.scopeType, at(sectionIds, g.scopeId), g.expiresAt].join()).sort(),
        nodes: nodes.length,
      };
    },
  };
}

describe("subjects onto classes, and seats to teachers", () => {
  it("saved together is what one by one leaves", { timeout: 300_000 }, async () => {
    let refused = 0;
    let kept = 0;
    for (let k = 0; k < SCHOOLS; k++) {
      const plan = {
        classes: int(2, 6),
        subjects: int(2, 6),
        teachers: int(2, 5),
        ...(chance(0.3) ? { retiredSubject: 0 } : {}),
        ...(chance(0.3) ? { retiredClass: 1 } : {}),
        ...(chance(0.3) ? { gone: 1 } : {}),
        ...(chance(0.3) ? { retiredSection: 0 } : {}),
      };
      const maps = Array.from({ length: int(2, 24) }, (_, i) => ({ c: chance(0.03) ? -1 : int(0, plan.classes - 1), s: int(0, plan.subjects - 1), e: chance(0.2), n: i }));
      const seats = Array.from({ length: int(1, 14) }, () => ({ c: int(0, plan.classes - 1), s: chance(0.15) ? null : int(0, plan.subjects - 1), t: int(0, plan.teachers - 1) }));
      const [a, b] = [await school(plan), await school(plan)];
      const seatOf = (s: typeof a, x: (typeof seats)[number]) => ({
        sectionId: s.sectionIds[x.c]!,
        staffId: s.staffIds[x.t]!,
        role: x.s === null ? ("class_teacher" as const) : ("subject_teacher" as const),
        subjectId: x.s === null ? null : s.subjectIds[x.s]!,
      });
      const away = randomUUID();
      const mapOf = (s: typeof a, m: (typeof maps)[number]) => ({ academicYearId: s.yearId, classId: s.classIds[m.c] ?? away, subjectId: s.subjectIds[m.s]!, subjectTypeId: s.typeId, isElective: m.e, sequenceNumber: m.n });
      const alone = async <T,>(list: T[], save: (x: T) => Promise<unknown>) => {
        const failed: { index: number; error: unknown }[] = [];
        for (const [index, x] of list.entries()) await save(x).catch((e) => failed.push({ index, error: e }));
        return notSaved(failed).failed;
      };
      const one = [
        await alone(maps, (m) => assignmentService.createClassSubjectMapping(a.scope, mapOf(a, m))),
        await alone(seats, (x) => assignmentService.createSectionTeacherAssignment(a.scope, { ...seatOf(a, x), academicYearId: a.yearId } as never, adminId)),
      ];
      const many = [
        notSaved(await assignmentService.createClassSubjectMappings(b.scope, maps.map((m) => mapOf(b, m)))).failed,
        notSaved(await assignmentService.createSectionTeacherAssignments(b.scope, { academicYearId: b.yearId, seats: seats.map((x) => seatOf(b, x)) }, adminId)).failed,
      ];
      expect(many, `school ${k}`).toEqual(one);
      expect(await b.written(), `school ${k}`).toEqual(await a.written());
      refused += one.flat().length;
      kept += maps.length + seats.length - one.flat().length;
    }
    // Both kinds were tried.
    expect(Math.min(refused, kept)).toBeGreaterThan(SCHOOLS);
  });

  it("puts a class's subjects in order, and refuses a list that has moved on", async () => {
    const s = await school({ classes: 2, subjects: 5, teachers: 1 });
    await assignmentService.createClassSubjectMappings(
      s.scope,
      s.classIds.flatMap((classId) => s.subjectIds.map((subjectId) => ({ academicYearId: s.yearId, classId, subjectId, subjectTypeId: s.typeId, isElective: false, sequenceNumber: 0 }))),
    );
    const at = { academicYearId: s.yearId, classId: s.classIds[0]! };
    const rows = await assignmentService.listClassSubjectMappings([s.scope], s.yearId, s.classIds[0]!);
    const order = [3, 0, 4, 1, 2].map((i) => rows[i]!.id);
    expect(await assignmentService.orderClassSubjects(s.scope, { ...at, mappingIds: order })).toHaveLength(5);
    // One swap touches two rows only.
    const swapped = [order[1]!, order[0]!, ...order.slice(2)];
    expect(await assignmentService.orderClassSubjects(s.scope, { ...at, mappingIds: swapped })).toHaveLength(2);
    const now = await db.select().from(classSubjectMappings).where(eq(classSubjectMappings.classId, s.classIds[0]!)).orderBy(classSubjectMappings.sequenceNumber);
    expect(now.map((r) => r.id)).toEqual(swapped);
    await expect(assignmentService.orderClassSubjects(s.scope, { ...at, mappingIds: swapped.slice(1) })).rejects.toThrow("changed after you opened them");
    await expect(assignmentService.orderClassSubjects(s.scope, { ...at, mappingIds: [swapped[0]!, swapped[0]!, ...swapped.slice(2)] })).rejects.toThrow("changed after you opened them");
    const other = await db.select().from(classSubjectMappings).where(eq(classSubjectMappings.classId, s.classIds[1]!));
    expect(other.every((r) => r.sequenceNumber === 0)).toBe(true);
  });
});

describe("classes and sections", () => {
  it("makes every class it can, each with its place in the permission tree", async () => {
    const s = await school({ classes: 2, subjects: 1, teachers: 1 });
    const list = Array.from({ length: 12 }, (_, i) => ({ name: `Class ${i + 1}`, numericOrder: i + 1 }));
    const failed = await academicService.createClasses(s.scope, list);
    expect(failed.map((f) => f.index)).toEqual([0, 1]);
    const made = await db.select().from(classes).where(eq(classes.schoolId, s.scope.schoolId));
    expect(made).toHaveLength(12);
    const nodes = await db.select().from(scopeNodes).where(inArray(scopeNodes.id, made.map((c) => c.id)));
    expect(nodes.filter((x) => x.type === "class" && x.schoolId === s.scope.schoolId)).toHaveLength(12);
  });

  it("adds several sections, or none when one name is taken", async () => {
    const s = await school({ classes: 2, subjects: 1, teachers: 1 });
    const of = (names: string[], classId = s.classIds[0]!) => names.map((name) => ({ name, classId, academicYearId: s.yearId, maxStudents: 40 }));
    const made = await academicService.createSections(s.scope, of(["B", "C", "D"]));
    expect(made.map((x) => [x.name, x.maxStudents])).toEqual([["B", 40], ["C", 40], ["D", 40]]);
    const nodes = await db.select().from(scopeNodes).where(inArray(scopeNodes.id, made.map((x) => x.id)));
    expect(nodes.map((x) => [x.type, x.classId])).toEqual(made.map(() => ["section", s.classIds[0]]));
    await expect(academicService.createSections(s.scope, of(["E", "B"]))).rejects.toThrow();
    await expect(academicService.createSections(s.scope, [...of(["E"]), ...of(["B"], s.classIds[1]!)])).rejects.toThrow("one class at a time");
    expect(await db.select().from(sections).where(eq(sections.classId, s.classIds[0]!))).toHaveLength(4);
  });
});
