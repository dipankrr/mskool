"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import type { AppRouter } from "@repo/trpc";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { longDate, monthLong, monthLongYear, paise, printHtml, rupees, rupeesOf, shortDate } from "@/features/fees/desk/format";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { payrollCopy as c } from "./copy";
import { signed, type PayTarget } from "./logic";

export { longDate, monthLong, monthLongYear, paise, rupees, rupeesOf, shortDate };

type Out = inferRouterOutputs<AppRouter>["payroll"];
export type PayrollInfo = Out["info"];
export type PayrollHome = Out["home"];
export type PayMonth = Out["month"];
export type ChangedPay = PayMonth["changed"][number];
export type PayPerson = PayMonth["people"][number];
export type PaySlip = PayMonth["slips"][number];
/** A slip as every screen reads it. A draft has no id yet. */
export type SlipLike = Omit<PaySlip, "id"> & { id?: string };
export type PayDraft = NonNullable<PayMonth["draft"]>;
export type DraftPerson = PayDraft["people"][number];
export type PayLine = DraftPerson["lines"][number];
export type PayWay = PayMonth["way"];
export type Settlement = Out["settlement"];
export type SalaryPreview = Out["salaryPreview"];
export type PayWaiting = PayMonth["waiting"][number];
export type PayPayment = PayMonth["payments"][number];
export type PayDue = Out["dues"]["dues"][number];
export type SalaryRow = Out["salaries"]["current"][number];
export type PayPersonPage = Out["person"];
export type PayAdvance = Out["advances"]["advances"][number];
export type LedgerLine = Out["ledger"]["lines"]["lines"][number];
export type PayMode = inferRouterInputs<AppRouter>["payroll"]["recordPayments"]["mode"];

/** A signed amount as a slip line shows it: "₹2,400" or "−₹2,400". */
export const lineMoney = (amount: string) => rupeesOf(signed(amount));

/** The branch every payroll call names, and what this person may do in it. */
export function usePayrollScope() {
  const { organizationId, schoolId, schools, membership, has } = useActiveContext();
  const isOrgAdmin = membership.roleTypes.includes("org_admin") && membership.orgWidePermissions.includes("payroll:manage");
  return {
    scope: { organizationId, schoolId: schoolId ?? "" },
    isOrgAdmin,
    /** Nobody changes their own pay except the org admin, so anyone else's own row has no actions. */
    isLocked: (person: { isMe: boolean } | undefined) => Boolean(person?.isMe) && !isOrgAdmin,
    branch: schools.find((s) => s.id === schoolId)?.name ?? "",
    /** On screen: says which one when two branches share a name. `branch` is for paper. */
    branchLabel: branchTitle(schools, schoolId),
    enabled: Boolean(schoolId) && has("payroll:read"),
    can: { read: has("payroll:read"), manage: has("payroll:manage"), pay: has("payroll:pay") },
  };
}

/** Where payroll stands. Shared by every page and the sidebar counts. */
export function usePayrollInfo() {
  const { scope, enabled } = usePayrollScope();
  return trpc.payroll.info.useQuery(scope, { enabled, staleTime: 60_000 });
}

/** The number beside the month in the sidebar. It works out everybody's pay, so only the sidebar asks. */
export function usePayrollWaiting(wanted: boolean) {
  const { scope, enabled } = usePayrollScope();
  return trpc.payroll.waitingCount.useQuery(scope, { enabled: enabled && wanted, staleTime: 60_000 });
}

/** Every payroll figure can move with any payroll write, so they refresh together. */
export function useRefreshPayroll() {
  const utils = trpc.useUtils();
  return useCallback(() => utils.payroll.invalidate(), [utils]);
}

/**
 * One save: run it, refresh, say what happened, close. The page behind is up to
 * date before the dialog goes, so nobody just paid still reads "To pay". A
 * refusal keeps the dialog open with everything typed still there.
 */
export function useSave(onDone: () => void) {
  const refresh = useRefreshPayroll();
  const [pending, setPending] = useState(false);
  const save = async <T,>(work: () => Promise<T>, said: string | ((result: T) => string)) => {
    if (pending) return;
    setPending(true);
    try {
      const result = await work();
      await refresh();
      toast.success(typeof said === "string" ? said : said(result));
      onDone();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  };
  return { pending, save };
}

/** Salary slips or a ledger, opened in a print window. */
export function usePayrollPrint() {
  const { scope } = usePayrollScope();
  const utils = trpc.useUtils();
  const slips = trpc.payroll.print.slips.useMutation();
  const [busy, setBusy] = useState(false);
  const run = async (load: () => Promise<{ html: string }>) => {
    setBusy(true);
    try {
      printHtml((await load()).html, () => toast.error(c.popup));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    printSlips: (slipIds: string[]) => run(() => slips.mutateAsync({ ...scope, slipIds })),
    printSettlement: (staffId: string) => run(() => utils.payroll.print.settlement.fetch({ ...scope, staffId }, { staleTime: 0 })),
    printLedger: (staffId: string, year: number) => run(() => utils.payroll.print.ledger.fetch({ ...scope, staffId, year }, { staleTime: 0 })),
  };
}

export const byId = <T extends { staffId: string }>(rows: readonly T[]): Map<string, T> => new Map(rows.map((r) => [r.staffId, r]));

/** Unpaid and not on hold: what a payment may be recorded against. */
export const payable = (slip: Pick<PaySlip, "left" | "held">) => !slip.held && paise(slip.left) > 0n;

export const slipTarget = (slip: Pick<PaySlip, "id" | "staffId" | "month" | "left">, name: string): PayTarget => ({ kind: "month", id: slip.id, staffId: slip.staffId, name, month: slip.month, left: slip.left });
export const dueTarget = (due: PayDue, name: string): PayTarget => ({ kind: due.kind, id: due.id, staffId: due.staffId, name, month: due.month, left: due.left });

/** Under a name in a list: that they left, and which one they are when two share a name. Never the job. */
export const underName = (p: PayPerson, twin = false) => [p.leftOn ? c.left(shortDate(p.leftOn)) : null, twin ? p.employeeCode : null].filter(Boolean).join(" · ") || null;

/** People in this list whose name someone else in it has too. Paying the wrong one is real money. */
export function sameNames(people: Iterable<Pick<PayPerson, "staffId" | "name">>): ReadonlySet<string> {
  const byName = new Map<string, string[]>();
  for (const p of people) {
    const key = p.name.trim().toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), p.staffId]);
  }
  return new Set([...byName.values()].filter((ids) => ids.length > 1).flat());
}

/** Their job, or that they left, on a page about one person. */
export const jobLine = (p: PayPerson) => (p.leftOn ? c.left(shortDate(p.leftOn)) : (p.designation ?? p.employeeCode));

/** "+₹500" or "−₹500". The joiner keeps the sign and the amount on one line. */
export const plusMinus = (n: bigint) => (n === 0n ? c.nothing : n > 0n ? `+\u2060${rupeesOf(n)}` : `−\u2060${rupeesOf(-n)}`);
