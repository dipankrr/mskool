import { beforeAll, describe, expect, it } from "vitest";

/**
 * RETIRING CLASSES AND SECTIONS (2026-11-26), against real Postgres:
 *
 *   - a section with a child studying in it cannot be retired; once the
 *     child has left it can;
 *   - a class with a section this session cannot be retired;
 *   - a retired name is free again (partial unique indexes, 0070);
 *   - bringing one back is refused while its name is taken, and works once
 *     the name is free.
 *
 * FIXTURE ISOLATION: its own per-run class at a spare position, in the authz
 * world's school A1 and running session.
 */
import { academicService, enrollmentService, studentService } from "@repo/services";
import type { DataScope } from "@repo/authz";
import { buildWorld, type IntegrationWorld } from "./world";

const RUN = String(Date.now()).slice(-6);

describe("retiring classes and sections", () => {
  let world: IntegrationWorld;
  let scope: DataScope;
  let classId: string;
  let sectionId: string;
  let enrollmentId: string;

  beforeAll(async () => {
    world = await buildWorld();
    scope = { organizationId: world.orgAId, schoolId: world.schoolA1Id, classId: null, sectionId: null };
    // A spare negative position keeps clear of real classes and other runs.
    const position = -10 + (Number(RUN) % 7);
    for (const old of await academicService.listClasses([scope])) {
      if (old.numericOrder === position && old.name.startsWith("Retire ")) {
        // A crashed earlier run: clear it out of the way.
        for (const s of await academicService.listSections([scope], world.currentYearAId, false, old.id)) {
          await academicService.deactivateSection(scope, s.id).catch(() => undefined);
        }
        await academicService.deactivateClass(scope, old.id).catch(() => undefined);
      }
    }
    classId = (await academicService.createClass(scope, { name: `Retire ${RUN}`, numericOrder: position })).id;
    sectionId = (
      await academicService.createSection(scope, {
        name: "R",
        academicYearId: world.currentYearAId,
        classId,
      })
    ).id;
    const child = await studentService.createStudent(scope, {
      admissionNumber: `RET-${RUN}`,
      firstName: "Retire",
      lastName: "Probe",
      dateOfBirth: "2016-01-01",
      gender: "male",
    });
    enrollmentId = (
      await enrollmentService.createEnrollment(scope, {
        studentId: child.id,
        academicYearId: world.currentYearAId,
        classId,
        sectionId,
      })
    ).id;
  });

  it("refuses to retire a section or class with a child in it", async () => {
    await expect(academicService.deactivateSection(scope, sectionId)).rejects.toThrow(/1 child still study/);
    await expect(academicService.deactivateClass(scope, classId)).rejects.toThrow(/1 child still study/);
  });

  it("retires them once the child has left, and the names are free", async () => {
    await enrollmentService.leaveEnrollment(scope, world.users.adminA, enrollmentId, { to: "withdrawn" });
    await expect(academicService.deactivateClass(scope, classId)).rejects.toThrow(/still has sections/);
    expect((await academicService.deactivateSection(scope, sectionId))?.status).toBe("inactive");
    expect((await academicService.deactivateClass(scope, classId))?.isActive).toBe(false);

    const retired = await academicService.listRetiredClasses([scope]);
    expect(retired.map((c) => c.id)).toContain(classId);

    // The same name and position can be used again.
    const again = await academicService.createClass(scope, {
      name: `Retire ${RUN}`,
      numericOrder: retired.find((c) => c.id === classId)!.numericOrder,
    });
    expect(again.isActive).toBe(true);

    // Bringing the old one back now clashes with the new one.
    await expect(academicService.reactivateClass(scope, classId)).rejects.toThrow();

    await academicService.deactivateClass(scope, again.id);
    expect((await academicService.reactivateClass(scope, classId))?.isActive).toBe(true);
    expect((await academicService.reactivateSection(scope, sectionId))?.status).toBe("active");

    // Leave nothing active behind for other suites.
    await academicService.deactivateSection(scope, sectionId);
    await academicService.deactivateClass(scope, classId);
  });
});
