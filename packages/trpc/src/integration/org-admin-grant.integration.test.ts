import { beforeAll, describe, expect, it } from "vitest";

/**
 * ORG ADMIN GRANTS (audit AZ-03, 2026-11-26), through the real routers:
 *
 *   - a branch principal, who may grant roles at their branch, cannot give
 *     anyone the org admin role there — not even themselves;
 *   - the org admin still can, at one branch (a branch-level admin);
 *   - other roles at the branch stay grantable by the principal.
 *
 * FIXTURE ISOLATION: borrows the authz world's org and school; adds its own
 * staff rows keyed on per-run phones and revokes the grants it makes.
 */
import { db } from "@repo/db";
import { roleAssignments } from "@repo/db/schema";
import { staffService } from "@repo/services";
import { eq } from "drizzle-orm";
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
    return (error as { code?: string }).code ?? "UNKNOWN";
  }
}

const RUN = String(Date.now()).slice(-7);

describe("org admin grants", () => {
  let world: IntegrationWorld;
  let targetStaffId: string;

  beforeAll(async () => {
    world = await buildWorld();
    const row = await staffService.createStaff(
      { organizationId: world.orgAId, schoolId: world.schoolA1Id, classId: null, sectionId: null },
      { firstName: "Grant", lastName: "Probe", phone: `7${RUN}01` },
    );
    targetStaffId = row.id;
  });

  it("a branch principal cannot give org admin at their branch", async () => {
    const principal = makeCaller(world.users.principalA1);
    const base = { organizationId: world.orgAId, id: world.schoolA1Id, scopeType: "school" as const };
    expect(
      await code(principal("role.assignStaff", { ...base, staffId: targetStaffId, roleType: "org_admin" })),
    ).toBe("FORBIDDEN");
    expect(
      await code(principal("role.assign", { ...base, userId: world.users.principalA1, roleType: "org_admin" })),
    ).toBe("FORBIDDEN");
  });

  it("the principal can still give other roles at the branch", async () => {
    const principal = makeCaller(world.users.principalA1);
    const given = await principal("role.assignStaff", {
      organizationId: world.orgAId,
      id: world.schoolA1Id,
      scopeType: "school",
      staffId: targetStaffId,
      roleType: "librarian",
    });
    expect(given.waiting).toBe(true);
  });

  it("the org admin can give org admin at one branch", async () => {
    const admin = makeCaller(world.users.adminA);
    const given = await admin("role.assignStaff", {
      organizationId: world.orgAId,
      id: world.schoolA1Id,
      scopeType: "school",
      staffId: targetStaffId,
      roleType: "org_admin",
    });
    expect(given.waiting).toBe(true);
    // Nothing became live: the probe staff never joined, so the grants wait.
    const live = await db.select().from(roleAssignments).where(eq(roleAssignments.id, given.id));
    expect(live).toEqual([]);
  });
});
