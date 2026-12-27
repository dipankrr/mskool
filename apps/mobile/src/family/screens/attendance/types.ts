import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

type Out = inferRouterOutputs<AppRouter>["portalAttendance"];

export type SessionAttendance = Out["session"];
export type Ranking = Out["ranking"];
export type Counts = NonNullable<SessionAttendance["year"]>;
export type Period = "month" | "term" | "year";
