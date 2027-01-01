"use client";

import type { MadeFamilyCode } from "@repo/contracts";
import { CheckIcon, PrinterIcon, ReceiptIcon, UserPlusIcon, UserRoundIcon } from "lucide-react";
import Link from "@/components/link";
import { useMemo, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { WhatsAppButton, useParentContacts, useParentMessages } from "@/components/whatsapp";
import { SLIP_FEES, SLIP_PAPERS, useSlipFees, useSlipFirstMonth, useSlipPaper, type SlipPaper } from "@/features/print/desk/slip-paper";
import { useActiveContext } from "@/features/session/active-context";
import { formatIsoDate } from "@/lib/format";
import { compareMoney, formatMoney } from "@/lib/money";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { admissionCopy as t } from "./copy";

export type Admitted = {
  id: string;
  name: string;
  admissionNumber: string;
  admissionDate: string | null;
  placement: string | null;
  familyCount: number;
  photo: "none" | "saved" | "failed";
};

/**
 * DONE: what was saved, the admission slip (ADR-083) while the parent is still
 * at the desk, and the two ways on. When fees fall due today and nothing is paid,
 * the slip asks to collect first so it can carry the receipt.
 */
export function AdmissionDone({ admitted, onAnother }: { admitted: Admitted; onAnother: () => void }) {
  const { scopeArgs, has, activeSession } = useActiveContext();
  const { m, school } = useParentMessages();
  const contacts = useParentContacts(activeSession?.id ?? "", useMemo(() => [admitted.id], [admitted.id]), admitted.familyCount > 0);
  const parent = contacts.get(admitted.id);
  const summary = trpc.student.admissionSlip.summary.useQuery(
    { ...scopeArgs(), studentId: admitted.id },
    { staleTime: 0, refetchOnWindowFocus: true },
  );
  const document = trpc.student.admissionSlip.document.useMutation();
  const [printError, setPrintError] = useState(false);
  // The joining code on the slip: a second print, with the receipt say, keeps it.
  const [made, setMade] = useState<MadeFamilyCode[]>([]);
  const withCode = has("portal_access:activate");
  const [paper, setPaper] = useSlipPaper();
  const [slipFees, setSlipFees] = useSlipFees();
  const [firstMonth, setFirstMonth] = useSlipFirstMonth();

  const fees = summary.data?.fees ?? null;
  const collectFirst =
    has("fee_payment:create") &&
    fees !== null &&
    compareMoney(fees.dueNow, "0.00") > 0 &&
    fees.receiptsToday.length === 0;

  const print = async () => {
    setPrintError(false);
    // Opened inside the click, before any await, so no popup blocker stops it.
    const win = window.open("", "_blank");
    try {
      const withFees = fees?.hasPlan ? slipFees : "none";
      const doc = await document.mutateAsync({
        ...scopeArgs(),
        studentIds: [admitted.id],
        fees: withFees,
        firstMonth,
        layout: paper !== "a4" ? paper : fees && withFees !== "none" && !fees.fitsHalf[withFees === "admission_only" && firstMonth ? "admission_first_month" : withFees] ? "one" : "two",
        code: withCode ? "new" : "none",
        made,
      });
      if (doc.codes.length) setMade(doc.codes);
      if (!win) throw new Error("blocked");
      win.document.open();
      win.document.write(doc.html);
      win.document.close();
      win.document.title = doc.fileName;
      win.focus();
      setTimeout(() => win.print(), 300);
    } catch {
      win?.close();
      setPrintError(true);
    }
  };

  const facts = [
    t.done.number(admitted.admissionNumber),
    admitted.admissionDate ? formatIsoDate(admitted.admissionDate) : null,
    admitted.placement ? t.done.placed(admitted.placement) : t.done.notPlaced,
    admitted.familyCount > 0 ? t.done.family(admitted.familyCount) : t.done.noFamily,
    admitted.photo === "saved" ? t.done.photoSaved : null,
  ].filter(Boolean);

  return (
    <div className="mx-auto w-full max-w-[720px] text-sm">
      <div className="rounded-[14px] bg-card p-6 shadow-card">
        <div className="flex items-start gap-4">
          <div className="grid size-11 flex-none place-items-center rounded-full bg-primary-tint text-primary-strong">
            <CheckIcon aria-hidden className="size-5" />
          </div>
          <div className="min-w-0">
            <h1 className="m-0 font-heading text-[26px] leading-[1.15] font-semibold tracking-[-0.01em]">
              {t.done.title(admitted.name)}
            </h1>
            <ul className="mt-2 mb-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-muted-foreground tabular-nums">
              {facts.map((fact, i) => (
                <li key={i} className="flex items-center gap-3">
                  {i > 0 ? <span aria-hidden className="text-faint">·</span> : null}
                  {fact}
                </li>
              ))}
            </ul>
            {admitted.photo === "failed" ? (
              <p className="mt-2 mb-0 text-[13px] text-caution">{t.done.photoFailed}</p>
            ) : null}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3.5 rounded-xl bg-foreground px-4 py-3.5 text-background">
          <div className="grid size-10 flex-none place-items-center rounded-[10px] bg-white/12">
            {collectFirst ? <ReceiptIcon aria-hidden className="size-5" /> : <PrinterIcon aria-hidden className="size-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <b className="block font-semibold">
              {collectFirst && fees ? t.done.dueToday(formatMoney(fees.dueNow)) : t.done.slipTitle}
            </b>
            <span className="text-[12.5px] text-white/70">
              {printError ? t.done.printFailed : collectFirst ? t.done.dueTodayMeta : withCode && admitted.familyCount > 0 ? t.done.slipMetaCode : t.done.slipMeta}
            </span>
          </div>
          {fees?.hasPlan ? (
            <select
              aria-label={t.done.fees}
              // One list here: the first month is a tick on the Print page.
              value={slipFees === "admission_only" && firstMonth ? "first_month" : slipFees}
              onChange={(e) => {
                const next = e.target.value as typeof slipFees | "first_month";
                setSlipFees(next === "first_month" ? "admission_only" : next);
                if (next === "first_month" || next === "admission_only") setFirstMonth(next === "first_month");
              }}
              className="h-9 flex-none rounded-[10px] border border-white/25 bg-transparent px-2 text-[13px] text-white [&>option]:text-foreground"
            >
              {SLIP_FEES.flatMap((one) => (one === "admission_only" ? ([one, "first_month"] as const) : [one])).map((one) => (
                <option key={one} value={one}>
                  {t.done.feeChoices[one]}
                </option>
              ))}
            </select>
          ) : null}
          <select
            aria-label={t.done.paper}
            value={paper}
            onChange={(e) => setPaper(e.target.value as SlipPaper)}
            className="h-9 flex-none rounded-[10px] border border-white/25 bg-transparent px-2 text-[13px] text-white [&>option]:text-foreground"
          >
            {SLIP_PAPERS.map((one) => (
              <option key={one} value={one}>
                {t.done.papers[one]}
              </option>
            ))}
          </select>
          {collectFirst ? (
            <div className="flex flex-none items-center gap-3">
              <button
                type="button"
                onClick={() => void print()}
                disabled={document.isPending}
                className="text-[12.5px] font-semibold text-white/80 underline underline-offset-2 hover:text-white"
              >
                {document.isPending ? t.done.printing : t.done.printAnyway}
              </button>
              <Link
                href={`/fees/collect?student=${admitted.id}`}
                className={cn(buttonVariants({ variant: "outline" }), "border-transparent")}
              >
                <ReceiptIcon data-icon="inline-start" />
                {t.done.collect}
              </Link>
            </div>
          ) : (
            <Button
              variant="outline"
              className="border-transparent"
              onClick={() => void print()}
              disabled={document.isPending || !summary.data}
            >
              <PrinterIcon data-icon="inline-start" />
              {document.isPending ? t.done.printing : t.done.print}
            </Button>
          )}
        </div>

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <WhatsAppButton
            look="labelled"
            digits={parent?.whatsapp}
            name={parent?.name}
            text={m?.admission({ parent: parent?.name, child: admitted.name, school, admissionNumber: admitted.admissionNumber, className: admitted.placement })}
            className="mr-auto h-9 px-3.5 text-sm"
          />
          <Link href={`/students/${admitted.id}`} className={buttonVariants({ variant: "outline" })}>
            <UserRoundIcon data-icon="inline-start" />
            {t.done.profile}
          </Link>
          <Button onClick={onAnother} autoFocus>
            <UserPlusIcon data-icon="inline-start" />
            {t.done.another}
          </Button>
        </div>
      </div>
    </div>
  );
}
