// Type-only: a type has no runtime, so nothing from these packages reaches the browser.
import type { Permission } from "@repo/authz";
import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";

type Status = inferRouterOutputs<AppRouter>["setup"]["status"];
/** `locked`: this person can see the step but has no right to do it. `attendance`: how the school said it brings old attendance in. */
export type SetupStepRow = Status["steps"][number] & { locked?: boolean; attendance?: string };
export type SetupStatus = Omit<Status, "steps"> & { steps: SetupStepRow[] };

/** Fees are the one area a principal runs the school without: the rest of setup comes with the right to open it. */
const NEEDS: Record<string, readonly Permission[]> = {
  "school.logo": ["school:update"],
  "before.oldDues": ["student_fee_assignment:create"],
  "before.feesTaken": ["fee_structure:update", "fee_structure:create"],
  "before.oldPayments": ["student_fee_assignment:create"],
  "fees.settings": ["fee_structure:update", "fee_structure:create"],
  "fees.heads": ["fee_head:create"],
  "fees.plans": ["fee_structure:create"],
  "fees.services": ["fee_structure:update", "fee_structure:create"],
  "fees.receipt": ["fee_structure:update", "fee_structure:create"],
  "fees.billing": ["student_fee_assignment:create"],
  "people.timetable": ["timetable:update"],
  "golive.whoMarks": ["attendance:update"],
};
/** Whole groups with a right of their own. Salaries are the org admin's until they give it to someone. */
const MODULE_NEEDS: Record<string, readonly Permission[]> = {
  staffAttendance: ["staff_attendance:manage"],
  payroll: ["payroll:manage"],
};

/** Marks what this person can't do, and offers the next thing they can. */
export function withRights(steps: Status["steps"], has: (p: Permission) => boolean): SetupStepRow[] {
  const marked: SetupStepRow[] = steps.map((s) => {
    const needs = NEEDS[s.key] ?? MODULE_NEEDS[s.module];
    return needs && !needs.some(has) ? { ...s, locked: true, state: s.state === "next" ? "todo" : s.state } : s;
  });
  if (marked.some((s) => s.state === "next")) return marked;
  const first = marked.findIndex((s) => s.state === "todo" && !s.locked && !s.later);
  return marked.map((s, i) => (i === first ? { ...s, state: "next" } : s));
}
