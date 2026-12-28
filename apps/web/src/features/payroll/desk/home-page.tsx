"use client";

import { BookTextIcon } from "lucide-react";
import Link from "@/components/link";
import { useState } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { usePayrollScope, type PayrollHome, type PaySlip } from "./data";
import { DiffCard } from "./home-diff";
import { draftDiff } from "./home-logic";
import { NeedsCard, useNeeds } from "./home-needs";
import { NowCard, useSoon } from "./home-now";
import { YearGrid } from "./home-year";
import { SettlementDialog } from "./paper";
import { PayrollReady, type ReadyInfo } from "./ready";
import { SlipSheet } from "./slip-sheet";
import { Failed, PageHead, PageSkeleton, btn } from "./ui";

export function PayrollHomePage() {
  return <PayrollReady>{(info) => <HomeBody info={info} />}</PayrollReady>;
}

function HomeBody({ info }: { info: ReadyInfo }) {
  const { scope } = usePayrollScope();
  const [year, setYear] = useState<number>();
  const home = trpc.payroll.home.useQuery({ ...scope, year }, { placeholderData: (prev) => prev });
  if (home.error && !home.data) return <Failed onRetry={() => void home.refetch()} />;
  if (!home.data) return <PageSkeleton />;
  return (
    <div className="pb-12">
      <PageHead
        title={c.home.title}
        sub={c.home.sub}
        right={
          <Link href="/payroll/ledger" className={btn.sec}>
            <BookTextIcon />
            {c.home.ledger}
          </Link>
        }
      />
      <Overview data={home.data} info={info} stale={home.isPlaceholderData} onYear={setYear} />
    </div>
  );
}

/** What is left to pay, who needs you, what changed, and then everyone's whole year. */
function Overview({ data, info, stale, onYear }: { data: PayrollHome; info: ReadyInfo; stale: boolean; onYear: (year: number) => void }) {
  const soon = useSoon(info, !data.draft);
  const needs = useNeeds(data, soon, info.settings.way !== "full");
  const [slip, setSlip] = useState<PaySlip | null>(null);
  const [settling, setSettling] = useState<string | null>(null);
  const found = draftDiff(data);
  const diff = found?.rows.length ? found : null;
  return (
    <>
      <NowCard data={data} info={info} soon={soon} />
      <div className={cn("mb-4 grid gap-4", diff && needs.length > 0 && "xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]")}>
        <NeedsCard rows={needs} onSettle={setSettling} />
        {diff ? <DiffCard diff={diff} /> : null}
      </div>
      <div className={cn("transition-opacity", stale && "opacity-60")}>
        <YearGrid data={data} firstMonth={info.settings.firstMonth} onYear={onYear} onSlip={setSlip} />
      </div>
      {slip ? <SlipSheet staffId={slip.staffId} slipId={slip.id} known={{ slip, person: data.people.find((p) => p.staffId === slip.staffId) }} today={info.today} onClose={() => setSlip(null)} /> : null}
      {settling ? <SettlementDialog staffId={settling} today={info.today} onClose={() => setSettling(null)} /> : null}
    </>
  );
}
