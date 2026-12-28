import { db } from "@repo/db";

import { env } from "./env";
import type { DbLike } from "./exam-shared";
import type { ResultTarget } from "./result-loader";
import { secondLook, type Disagreement } from "./result-second-look";
import type { ClassResultView } from "./results-v2.service";
import { refuse } from "./service-error";

/**
 * The last thing before a result is published: it is worked out a second time
 * (result-second-look.ts) and the two must agree. RESULTS_CHECK decides what a
 * difference does: "block" (the default) publishes nothing, "watch" only logs
 * it, "off" skips the second sum.
 *
 * If the check itself breaks, the publish goes on and the failure is logged: a
 * fault in the checker must not stop a school's results.
 */
export async function agreeOrRefuse(
  exec: DbLike,
  at: { schoolId: string; academicYearId: string; classId: string; target: ResultTarget },
  view: ClassResultView,
  mode: "block" | "watch" | "off" = env.RESULTS_CHECK,
): Promise<void> {
  if (mode === "off") return;
  let found: Disagreement[];
  try {
    // Its own savepoint, so a failed read here can't undo the publish.
    found = await (exec as typeof db).transaction((tx) => secondLook(tx, at, view));
  } catch (error) {
    console.error(`[results-check] could not run: school ${at.schoolId} class ${at.classId} ${view.result.id}`, error);
    return;
  }
  if (found.length === 0) return;
  for (const d of found.slice(0, 20)) {
    console.error(`[results-check] school ${at.schoolId} class ${at.classId} ${view.result.id} student ${d.studentId}: ${d.what} published ${d.published}, second sum ${d.second}`);
  }
  if (mode === "watch") return;
  const students = new Set(found.map((d) => d.studentId)).size;
  throw refuse("CONFLICT", `We work every result out twice, and the two didn't match for ${students} ${students === 1 ? "student" : "students"}. Nothing was published. Please tell mskool support.`);
}
