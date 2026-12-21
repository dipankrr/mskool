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

/** Which students the list is about (the status picker). `notPlaced` shows only while someone is unplaced. */
export const DESK_VIEWS = ["all", "left", "alumni", "notPlaced"] as const;
export type DeskView = (typeof DESK_VIEWS)[number];

export const ATTENDANCE_BELOW = [75, 85, 90] as const;
export type AttendanceBelow = (typeof ATTENDANCE_BELOW)[number];

/** "Admitted": this session (from its first day) or one earlier admission year. */
export type AdmittedFilter = { kind: "thisMonth" } | { kind: "thisSession" } | { kind: "year"; year: number };

export type DeskFilters = {
  gender?: "male" | "female";
  attendanceBelow?: AttendanceBelow;
  admitted?: AdmittedFilter;
  /** Owes anything now (needs fee_report:read). */
  hasDues?: true;
  /** Current students still missing something (the attention chips). */
  missing?: MissingFilter;
};

export const MISSING = ["noSection", "noGuardian", "noPhoto"] as const;
export type MissingFilter = (typeof MISSING)[number];

export const DESK_SORTS = ["class", "name", "newest"] as const;
export type DeskSort = (typeof DESK_SORTS)[number];

/** Columns the reader may show or hide (Columns menu, kept in localStorage). */
export const OPTIONAL_COLUMNS = [
  "guardian",
  "attendance",
  "dues",
  "dateOfBirth",
  "age",
  "gender",
  "admissionDate",
  "bloodGroup",
  "religion",
  "category",
  "motherTongue",
  "phone",
  "email",
  "address",
  "aadhaar",
  "medical",
] as const;
export type ColumnKey = (typeof OPTIONAL_COLUMNS)[number];
