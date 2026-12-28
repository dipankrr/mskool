import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

type Dashboard = inferRouterOutputs<AppRouter>["fees"]["dashboard"];

export type FeesOverview = Dashboard["overview"];
export type FeesDesk = Dashboard["desk"];
/** One student in the dashboard list: what they owe, and their months in the year view. */
/** One month's fee report, and the students of a class who had not paid it. */
export type FeeMonthReport = Dashboard["monthReport"];
export type FeeMonthStudent = Dashboard["monthReportClass"]["students"][number];
export type DashboardRowData = Dashboard["list"]["rows"][number];
export type FeesCheck = inferRouterOutputs<AppRouter>["fees"]["check"]["list"];
