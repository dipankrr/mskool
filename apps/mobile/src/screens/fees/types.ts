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
/** One page of Payments, and one day's money by way of paying. */
export type FeePaymentListRow = Dashboard["receipts"]["rows"][number];
export type FeePaymentDay = Dashboard["receipts"]["byDay"][number];
/** One entry of the money book, and one day's entries of one type. */
export type FeeLedgerEntry = Dashboard["ledger"]["rows"][number];
export type FeeLedgerDay = Dashboard["ledger"]["dayTypes"][number];
export type FeeSetupDesk = Dashboard["setupDesk"];
