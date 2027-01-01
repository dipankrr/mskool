import type { AppRouter } from "@repo/trpc";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { useState } from "react";

import { useActiveContext } from "../../hooks/use-active-context";
import { useMe } from "../../hooks/use-me";
import { usePermissions } from "../../hooks/use-permissions";
import { errorMessage } from "../../lib/errors";
import { printDocument, shareDocument } from "../../lib/fee-print";
import type { PrintableDocument } from "../../lib/fee-print";
import { trpc } from "../../lib/trpc";
import { dayShort } from "../staff-days/data";
import { monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { ZERO, noteLine, paise } from "./logic";
import type { PayTarget } from "./logic";

type Out = inferRouterOutputs<AppRouter>["payroll"];
export type PayrollInfo = Out["info"];
export type PayrollHome = Out["home"];
export type PayMonth = Out["month"];
export type PayPerson = PayMonth["people"][number];
export type ChangedPay = PayMonth["changed"][number];
export type PaySlip = PayMonth["slips"][number];
/** A slip, or a draft of one: the draft has no id until the month is final. */
export type SlipLike = Omit<PaySlip, "id"> & { id?: string };
export type SlipDetail = NonNullable<SlipLike["detail"]>;
export type PayDraft = NonNullable<PayMonth["draft"]>;
export type DraftPerson = PayDraft["people"][number];
export type PayWay = PayMonth["way"];
export type PayWaiting = PayMonth["waiting"][number];
export type PayPayment = PayMonth["payments"][number];
export type PayDue = Out["dues"]["dues"][number];
export type SalaryRow = Out["salaries"]["current"][number];
export type SalaryPreview = Out["salaryPreview"];
export type PersonPage = Out["person"];
export type PayAdvance = Out["advances"]["advances"][number];
export type LedgerLine = Out["ledger"]["lines"]["lines"][number];
export type MySalary = NonNullable<Out["my"]["slips"]>;
export type PayMode = inferRouterInputs<AppRouter>["payroll"]["recordPayments"]["mode"];

/** The branch every payroll call names, and what this person may do in it. */
export function usePayScope() {
  const { organizationId, schoolId } = useActiveContext();
  const { has } = usePermissions();
  const { me } = useMe();
  const membership = me?.memberships.find((m) => m.organization.id === organizationId);
  const isOrgAdmin = Boolean(membership?.roleTypes.includes("org_admin") && membership.orgWidePermissions?.includes("payroll:manage"));
  return {
    scope: { organizationId: organizationId ?? "", schoolId: schoolId ?? "" },
    here: Boolean(organizationId && schoolId),
    isOrgAdmin,
    /** Nobody changes their own pay except the org admin, so anyone else's own row has no actions. */
    isLocked: (person: { isMe: boolean } | undefined) => Boolean(person?.isMe) && !isOrgAdmin,
    can: { read: has("payroll:read"), manage: has("payroll:manage"), pay: has("payroll:pay") },
  };
}

export function usePayInfo() {
  const { scope, here, can } = usePayScope();
  return trpc.payroll.info.useQuery(scope, { enabled: here && can.read, staleTime: 60_000 });
}

/** Salary slips or a ledger, printed or shared as a PDF made on the phone. */
export function useDocument() {
  const [busy, setBusy] = useState<"print" | "share" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (how: "print" | "share", load: () => Promise<PrintableDocument>, title: string) => {
    if (busy) return;
    setBusy(how);
    setError(null);
    try {
      const doc = await load();
      await (how === "print" ? printDocument(doc) : shareDocument(doc, title));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };
  return { busy, error, run };
}

export const groupOf = (p: Pick<PayPerson, "teaching">) => (p.teaching ? ("teaching" as const) : ("office" as const));
/** Under a name in a list: that they left, and which one they are when two share a name. Never the job. */
export const underName = (p: PayPerson, twin = false) => [p.leftOn ? c.left(dayShort(p.leftOn)) : null, twin ? p.employeeCode : null].filter(Boolean).join(" · ") || null;

/** People in this list whose name someone else in it has too. Paying the wrong one is real money. */
export function sameNames(people: Iterable<Pick<PayPerson, "staffId" | "name">>): ReadonlySet<string> {
  const byName = new Map<string, string[]>();
  for (const p of people) {
    const key = p.name.trim().toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), p.staffId]);
  }
  return new Set([...byName.values()].filter((ids) => ids.length > 1).flat());
}

/** For a page about one person. */
export const jobLine = (p: PayPerson) => (p.leftOn ? c.left(dayShort(p.leftOn)) : (p.designation ?? p.employeeCode));
export const byId = <T extends { staffId: string }>(rows: readonly T[]): Map<string, T> => new Map(rows.map((r) => [r.staffId, r]));

/** Unpaid and not on hold: what a payment may be recorded against. */
export const payable = (slip: Pick<PaySlip, "left" | "held">) => !slip.held && paise(slip.left) > ZERO;
export const slipTarget = (slip: Pick<PaySlip, "id" | "staffId" | "month" | "left">, name: string): PayTarget => ({ kind: "month", id: slip.id, staffId: slip.staffId, name, month: slip.month, left: slip.left });
export const dueTarget = (due: PayDue, name: string): PayTarget => ({ kind: due.kind, id: due.id, staffId: due.staffId, name, month: due.month, left: due.left });

/** "Paid 1 Dec, bank" for the newest payment that still counts. */
export function paidLine(payments: readonly PayPayment[], slipId: string): string | null {
  const last = payments.filter((p) => p.slipId === slipId && !p.cancelled).sort((a, b) => b.paidOn.localeCompare(a.paidOn))[0];
  return last ? `Paid ${dayShort(last.paidOn)}, ${c.modeShort[last.mode].toLowerCase()}` : null;
}

/** Why someone's pay isn't the usual this month, in a few words. */
export function slipNote(slip: SlipLike, person: PayPerson | undefined, usual?: { net: string | null; raisedOn: string | null }): string | null {
  const inMonth = (d: string | null | undefined) => d?.slice(0, 7) === slip.month;
  return noteLine([
    inMonth(person?.leftOn) ? c.left(dayShort(person!.leftOn!)) : inMonth(person?.joinedOn) ? c.joined(dayShort(person!.joinedOn!)) : null,
    inMonth(usual?.raisedOn) ? c.raised(dayShort(usual!.raisedOn!)) : null,
    slip.payKind === "daily" ? c.days(slip.days) : null,
    paise(slip.advance) > ZERO ? c.advanceBack : null,
    slip.changeReason,
  ]);
}

export const monthAndYear = (month: string) => `${monthOnly(month)} ${month.slice(0, 4)}`;
export const yearName = (year: number) => `${year}-${String(year + 1).slice(2)}`;
