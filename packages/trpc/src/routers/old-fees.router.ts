import {
  oldFeeBoardInput,
  oldFeeBoardSchema,
  oldFeeClassInput,
  oldFeeFromInput,
  oldFeeRegisterInput,
  oldFeeSaveInput,
  oldFeeSaveOutput,
  oldFeeSheetSchema,
  oldFeeStartInput,
  oldFeeStartOutput,
} from "@repo/contracts";
import { can, loadScopeNode, type Permission } from "@repo/authz";
import { feesOldService } from "@repo/services";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { router, staffProcedure } from "../trpc";

/**
 * FEES ALREADY PAID (ADR-113). Filling the sheet and billing the class are what
 * Start billing needs; making the payments real also needs the right to take
 * money, and letting fees off the right to give concessions.
 */
const holds = async (
  ctx: { authCache: Parameters<typeof can>[0]; organizationId: string },
  schoolId: string,
  permission: Permission,
): Promise<boolean> => {
  const node = await loadScopeNode(schoolId, ctx.organizationId);
  return Boolean(node && can(ctx.authCache, permission, { organizationId: ctx.organizationId, nodeId: schoolId, node }));
};

const atSchool = { schoolId: z.uuid() };
const ok = z.object({ ok: z.boolean() });

export const oldFeesRouter = router({
  board: staffProcedure("student_fee_assignment:create")
    .input(oldFeeBoardInput.extend(atSchool))
    .output(oldFeeBoardSchema)
    .query(({ ctx, input }) => feesOldService.board(ctx.scope, input.academicYearId)),

  sheet: staffProcedure("student_fee_assignment:create")
    .input(oldFeeClassInput.extend(atSchool))
    .output(oldFeeSheetSchema)
    .query(async ({ ctx, input }) => feesOldService.sheet(ctx.scope, input, await holds(ctx, input.schoolId, "fee_waiver:create"))),

  save: staffProcedure("student_fee_assignment:create")
    .input(oldFeeSaveInput.extend(atSchool))
    .output(oldFeeSaveOutput)
    .mutation(async ({ ctx, input }) =>
      feesOldService.save(ctx.scope, input, ctx.userId, await holds(ctx, input.schoolId, "fee_waiver:create")),
    ),

  setFrom: staffProcedure("student_fee_assignment:create")
    .input(oldFeeFromInput.extend(atSchool))
    .output(ok.extend({ students: z.number() }))
    .mutation(({ ctx, input }) => feesOldService.setFrom(ctx.scope, input, ctx.userId)),

  setRegister: staffProcedure("student_fee_assignment:create")
    .input(oldFeeRegisterInput.extend(atSchool))
    .output(ok)
    .mutation(({ ctx, input }) => feesOldService.setRegister(ctx.scope, input)),

  /** Start billing, and saving more old payments after it. Called again until `left` is 0. */
  start: staffProcedure("student_fee_assignment:create")
    .input(oldFeeStartInput.extend(atSchool))
    .output(oldFeeStartOutput)
    .mutation(async ({ ctx, input }) => {
      if (!(await holds(ctx, input.schoolId, "fee_payment:create"))) {
        throw new TRPCError({ code: "FORBIDDEN", message: "You need the right to take payments to do this." });
      }
      return feesOldService.start(ctx.scope, input, ctx.userId);
    }),

  finish: staffProcedure("student_fee_assignment:create")
    .input(oldFeeClassInput.extend(atSchool))
    .output(ok)
    .mutation(({ ctx, input }) => feesOldService.finish(ctx.scope, input, ctx.userId)),

  reopen: staffProcedure("student_fee_assignment:create")
    .input(oldFeeClassInput.extend(atSchool))
    .output(ok)
    .mutation(({ ctx, input }) => feesOldService.reopen(ctx.scope, input, ctx.userId)),
});
