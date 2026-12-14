import { can, loadScopeNode, type Permission } from "@repo/authz";
import { organizationService } from "@repo/services";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

/**
 * Copying reads a SECOND branch, which the builder (it checks the addressed
 * one) knows nothing about: check the caller's right there too.
 */
type Caller = { authCache: Parameters<typeof can>[0]; organizationId: string };

export async function mayAt(ctx: Caller, schoolId: string, permission: Permission): Promise<boolean> {
  const { organizationId } = ctx;
  const node = await loadScopeNode(schoolId, organizationId);
  return Boolean(node && node.type === "school" && can(ctx.authCache, permission, { organizationId, nodeId: schoolId, node }));
}

export async function requireAt(ctx: Caller, schoolId: string, permissions: Permission[]) {
  for (const p of permissions) {
    if (!(await mayAt(ctx, schoolId, p))) {
      throw new TRPCError({ code: "FORBIDDEN", message: "You can't copy from that branch." });
    }
  }
}

/** The caller's other branches where they hold this right. */
export async function otherBranches(ctx: Caller, schoolId: string, permission: Permission): Promise<string[]> {
  const ids = (await organizationService.schoolIds(ctx.organizationId)).filter((id) => id !== schoolId);
  const allowed = await Promise.all(ids.map((id) => mayAt(ctx, id, permission)));
  return ids.filter((_, i) => allowed[i]);
}

export const branchListSchema = z.array(z.object({ id: z.uuid(), name: z.string() }));
export const fromBranchInput = z.object({ fromSchoolId: z.uuid() });
