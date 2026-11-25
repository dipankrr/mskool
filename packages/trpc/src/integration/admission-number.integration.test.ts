import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * CORRECTING AN ADMISSION NUMBER (2026-11-26), against real Postgres:
 *
 *   - a typed number can be corrected, and the change is audited with the old
 *     and new values;
 *   - a number another student holds is refused, and nothing changes;
 *   - the number it already has is refused as no change.
 *
 * Per-run fixtures (RUN-suffixed numbers) accumulate by design.
 */
import { db } from "@repo/db";
import { authzAuditLog } from "@repo/db/schema";
import { studentService } from "@repo/services";
import type { DataScope } from "@repo/authz";
import { and, eq } from "drizzle-orm";
import { buildWorld, type IntegrationWorld } from "./world";

const RUN = String(Date.now()).slice(-7);

describe("correcting an admission number", () => {
  let world: IntegrationWorld;
  let scope: DataScope;
  let typoId: string;
  let takenId: string;

  // The authz suite counts school A1's active register exactly: leave nothing active.
  afterAll(async () => {
    for (const id of [typoId, takenId]) {
      if (id) await studentService.deactivateStudent(scope, id, world.users.adminA);
    }
  });

  beforeAll(async () => {
    world = await buildWorld();
    scope = { organizationId: world.orgAId, schoolId: world.schoolA1Id, classId: null, sectionId: null };
    const make = (n: string) =>
      studentService.createStudent(scope, {
        admissionNumber: n,
        firstName: "Number",
        lastName: "Probe",
        dateOfBirth: "2015-05-05",
        gender: "male",
      });
    typoId = (await make(`ADM-${RUN}-TYPO`)).id;
    takenId = (await make(`ADM-${RUN}-TAKEN`)).id;
  });

  it("corrects the number and audits old and new", async () => {
    const fixed = await studentService.changeAdmissionNumber(scope, world.users.adminA, typoId, ` ADM-${RUN}-1 `);
    expect(fixed?.admissionNumber).toBe(`ADM-${RUN}-1`);
    const [audit] = await db
      .select()
      .from(authzAuditLog)
      .where(and(eq(authzAuditLog.action, "student_admission_number_changed"), eq(authzAuditLog.scopeId, typoId)));
    expect(audit?.details).toMatchObject({ from: `ADM-${RUN}-TYPO`, to: `ADM-${RUN}-1` });
    expect(audit?.actorUserId).toBe(world.users.adminA);
  });

  it("refuses a number another student holds", async () => {
    await expect(
      studentService.changeAdmissionNumber(scope, world.users.adminA, typoId, `ADM-${RUN}-TAKEN`),
    ).rejects.toThrow();
    expect((await studentService.getStudentById(scope, typoId))?.admissionNumber).toBe(`ADM-${RUN}-1`);
  });

  it("refuses the number it already has", async () => {
    await expect(
      studentService.changeAdmissionNumber(scope, world.users.adminA, typoId, `ADM-${RUN}-1`),
    ).rejects.toThrow(/already their admission number/);
  });
});
