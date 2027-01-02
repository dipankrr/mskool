import { platformOverviewSchema, platformSchoolDetailSchema, platformSetupSchema } from "@repo/contracts";
import { platformService } from "@repo/services";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { platformProcedure, router } from "../trpc";

/**
 * The platform owner's dashboard (ADR-135). Read-only, `platformProcedure` on
 * every route, and no `.meta({ openapi })`: it isn't part of the public API.
 */
const oneSchool = z.object({ schoolId: z.uuid() });
const found = <T>(value: T | null): T => {
  if (value === null) throw new TRPCError({ code: "NOT_FOUND", message: "That school isn't on mskool, or it has been closed." });
  return value;
};

export const platformRouter = router({
  overview: platformProcedure.output(platformOverviewSchema).query(() => platformService.overview()),
  // Asked a school at a time, so the page shows its figures before the slower part.
  setup: platformProcedure.input(oneSchool).output(platformSetupSchema).query(async ({ input }) => found(await platformService.setup(input.schoolId))),
  school: platformProcedure.input(oneSchool).output(platformSchoolDetailSchema).query(async ({ input }) => found(await platformService.school(input.schoolId))),
});
