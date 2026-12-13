"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { toast } from "sonner";

import { NoAccess } from "@/features/academics/desk/ui";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { payrollCopy as c } from "./copy";
import { monthLong, usePayrollInfo, usePayrollScope, useRefreshPayroll, type PayrollInfo } from "./data";
import { PayrollSetup } from "./setup-page";
import { Failed, PageSkeleton } from "./ui";

export type ReadyInfo = PayrollInfo & { settings: NonNullable<PayrollInfo["settings"]>; nextMonth: NonNullable<PayrollInfo["nextMonth"]> };

/**
 * Every payroll page stands behind this: no permission, not set up yet, still
 * loading, or ready with the facts the page starts from. A month whose day has
 * come but that the nightly job hasn't added yet is added here, once.
 */
export function PayrollReady({ children }: { children: (info: ReadyInfo) => ReactNode }) {
  const { scope, can } = usePayrollScope();
  const info = usePayrollInfo();
  const refresh = useRefreshPayroll();
  const catchUp = trpc.payroll.addDueMonths.useMutation();
  const tried = useRef("");
  const behind = info.data?.overdueMonths.join(",") ?? "";

  useEffect(() => {
    if (!behind || tried.current === `${scope.schoolId}|${behind}`) return;
    tried.current = `${scope.schoolId}|${behind}`;
    catchUp
      .mutateAsync(scope)
      .then(({ months }) => {
        if (months.length) toast.success(c.caughtUp(months.map(monthLong).join(", ")));
        return refresh();
      })
      .catch((error) => toast.error(errorMessage(error)));
  }, [behind, scope, catchUp, refresh]);

  if (!can.read) return <NoAccess />;
  if (info.error) return <Failed onRetry={() => void info.refetch()} />;
  const data = info.data;
  if (!data) return <PageSkeleton />;
  if (!data.settings || !data.nextMonth) return <PayrollSetup today={data.today} />;
  return children({ ...data, settings: data.settings, nextMonth: data.nextMonth });
}
