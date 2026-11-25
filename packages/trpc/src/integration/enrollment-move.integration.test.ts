import { beforeAll, describe, expect, it } from "vitest";

/**
 * MOVING A CHILD WITHIN THE SESSION (2026-11-26), against real Postgres:
 *
 *   - another section of the same class: allowed, roll number cleared;
 *   - a corrected class, on a clean record: allowed, into a section of the
 *     new class or with no section yet;
 *   - a section of a different class, or a child who has left: refused;
 *   - a principal cannot move a child into another branch's section.
 *
 * FIXTURE ISOLATION: its own per-run class with two sections and its own
 * child, in the authz world's school A1 and running session.
 */
import { db } from "@repo/db";
import { academicService, enrollmentService, studentService } from "@repo/services";
import type { DataScope } from "@repo/authz";
import { appRouter } from "../router";
import { buildWorld, type IntegrationWorld } from "./world";

type Call = (path: string, input: unknown) => Promise<any>;

function makeCaller(userId: string): Call {
  const inner = (appRouter as unknown as {
    createCaller: (ctx: unknown) => Record<string, unknown>;
  }).createCaller({ db, session: { user: { id: userId } }, req: { headers: {} }, res: {} });
  return (path, input) => {
    const fn = path.split(".").reduce<any>((acc, key) => acc?.[key], inner);
    return fn(input);
  };
}

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    const e = error as { code?: string };
    return e.code ?? "UNKNOWN";
  }
}

const RUN = String(Date.now()).slice(-6);

describe("moving a child within the session", () => {
  let world: IntegrationWorld;
  let scope: DataScope;
  let classX: string;
  let classY: string;
  let xA: string;
  let xB: string;
  let yA: string;
  let enrollmentId: string;

  beforeAll(async () => {
    world = await buildWorld();
    scope = { organizationId: world.orgAId, schoolId: world.schoolA1Id, classId: null, sectionId: null };
    const taken = new Set((await academicService.listClasses([scope])).map((c) => c.numericOrder));
    const free = [...Array(31).keys()].map((n) => n - 10).filter((n) => !taken.has(n));
    classX = (await academicService.createClass(scope, { name: `Move X ${RUN}`, numericOrder: free[0]! })).id;
    classY = (await academicService.createClass(scope, { name: `Move Y ${RUN}`, numericOrder: free[1]! })).id;
    const section = (classId: string, name: string) =>
      academicService.createSection(scope, { name, classId, academicYearId: world.currentYearAId });
    xA = (await section(classX, "A")).id;
    xB = (await section(classX, "B")).id;
    yA = (await section(classY, "A")).id;
    const child = await studentService.createStudent(scope, {
      admissionNumber: `MOV-${RUN}`,
      firstName: "Move",
      lastName: "Probe",
      dateOfBirth: "2016-03-03",
      gender: "female",
    });
    enrollmentId = (
      await enrollmentService.createEnrollment(scope, {
        studentId: child.id,
        academicYearId: world.currentYearAId,
        classId: classX,
        sectionId: xA,
        rollNumber: "7",
      })
    ).id;
  });

  it("moves to another section of the same class and clears the roll", async () => {
    const moved = await enrollmentService.moveEnrollment(scope, enrollmentId, { classId: classX, sectionId: xB });
    expect(moved.sectionId).toBe(xB);
    expect(moved.rollNumber).toBeNull();
    expect(moved.enrollmentStatus).toBe("studying");
  });

  it("refuses a section of a different class", async () => {
    await expect(
      enrollmentService.moveEnrollment(scope, enrollmentId, { classId: classX, sectionId: yA }),
    ).rejects.toThrow(/different class/);
  });

  it("corrects the class on a clean record, with or without a section", async () => {
    const noSection = await enrollmentService.moveEnrollment(scope, enrollmentId, { classId: classY, sectionId: null });
    expect([noSection.classId, noSection.sectionId, noSection.enrollmentStatus]).toEqual([classY, null, "admitted"]);
    const placed = await enrollmentService.moveEnrollment(scope, enrollmentId, {
      classId: classY,
      sectionId: yA,
      rollNumber: "3",
    });
    expect([placed.sectionId, placed.rollNumber, placed.enrollmentStatus]).toEqual([yA, "3", "studying"]);
  });

  it("a principal cannot move a child into another branch's section", async () => {
    const principal = makeCaller(world.users.principalA1);
    expect(
      await code(
        principal("enrollment.move", {
          organizationId: world.orgAId,
          id: enrollmentId,
          toClassId: world.classA2Id,
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  it("refuses a child who has left", async () => {
    await enrollmentService.leaveEnrollment(scope, world.users.adminA, enrollmentId, { to: "withdrawn" });
    await expect(
      enrollmentService.moveEnrollment(scope, enrollmentId, { classId: classX, sectionId: xA }),
    ).rejects.toThrow(/Only a student who is studying/);

    // Leave nothing active behind for other suites.
    for (const id of [xA, xB, yA]) await academicService.deactivateSection(scope, id);
    await academicService.deactivateClass(scope, classX);
    await academicService.deactivateClass(scope, classY);
  });
});
