import type { inferRouterOutputs } from "@trpc/server";
// Type-only, like lib/trpc/types.ts: nothing server-side reaches the bundle.
import type { AppRouter } from "@repo/trpc";

type Outputs = inferRouterOutputs<AppRouter>;

export type RosterRow = Outputs["student"]["roster"]["rows"][number];
export type RosterSummary = Outputs["student"]["rosterSummary"];
export type FeeSummary = Outputs["fees"]["dashboard"]["student"];
export type LatestResult = NonNullable<Outputs["exam"]["resultsV2"]["studentLatest"]>;
export type StatusHistoryRow = Outputs["attendance"]["statusHistory"][number];
export type AttendanceSummaryRow = Outputs["attendance"]["summary"][number];
export type StudentRecord = Outputs["student"]["byId"];

/** The tabs over the list. `notPlaced` shows only while someone is unplaced. */
export const DESK_VIEWS = ["all", "dues", "nophoto", "new", "left", "notPlaced"] as const;
export type DeskView = (typeof DESK_VIEWS)[number];

export const ATTENDANCE_BELOW = [75, 85, 90] as const;
export type AttendanceBelow = (typeof ATTENDANCE_BELOW)[number];

/** "Admitted": this session (from its first day) or one earlier admission year. */
export type AdmittedFilter = { kind: "thisSession" } | { kind: "year"; year: number };

export type DeskFilters = {
  gender?: "male" | "female";
  attendanceBelow?: AttendanceBelow;
  admitted?: AdmittedFilter;
};

export type ColumnKey = "guardian" | "attendance" | "dues";
