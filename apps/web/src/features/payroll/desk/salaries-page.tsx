"use client";

import { ChevronRightIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { byId, longDate, paise, rupees, rupeesOf, sameNames, usePayrollScope, type PayPerson } from "./data";
import { SalaryDialog } from "./dialogs";
import { sum } from "./logic";
import { PayrollReady, type ReadyInfo } from "./ready";
import { Card, Failed, PageHead, PersonCell, SearchBox, Seg, TableSkeleton, Tag, Tick, btn, orDash, rowOpens, td, th } from "./ui";

const t = c.salaries;

export function SalariesPage() {
  return <PayrollReady>{(info) => <SalariesBody info={info} />}</PayrollReady>;
}

function SalariesBody({ info }: { info: ReadyInfo }) {
  const { scope, can, isLocked } = usePayrollScope();
  const router = useRouter();
  const page = trpc.payroll.salaries.useQuery(scope);
  const [query, setQuery] = useState("");
  const [showLeft, setShowLeft] = useState(false);
  const [only, setOnly] = useState<"all" | "notSet">("all");
  const [setting, setSetting] = useState<PayPerson | null>(null);
  if (page.error && !page.data) return <Failed onRetry={() => void page.refetch()} />;

  const data = page.data;
  const current = byId(data?.current ?? []);
  const upcoming = byId(data?.upcoming ?? []);
  const working = (data?.people ?? []).filter((p) => !p.leftOn);
  const missing = working.filter((p) => !current.has(p.staffId) && !upcoming.has(p.staffId));
  const paidHere = working.map((p) => current.get(p.staffId)).filter((s) => s && s.payKind !== "none");
  const total = rupeesOf(sum(paidHere.filter((s) => s!.payKind === "monthly").map((s) => s!.amount)));
  const set = working.length - missing.length;
  const sub = paidHere.some((s) => s!.payKind === "daily") ? t.subDaily(set, working.length, total) : t.sub(set, working.length, total);
  const q = query.trim().toLowerCase();
  const listed = showLeft ? (data?.people ?? []) : working;
  const isMissing = new Set(missing.map((p) => p.staffId));
  const twins = sameNames(listed);
  // People with no salary come first: they are the ones waiting for somebody.
  const shown = (only === "notSet" ? missing : [...missing, ...listed.filter((p) => !isMissing.has(p.staffId))]).filter((p) => p.name.toLowerCase().includes(q));
  // A deduction nobody has gets no column, and without deductions the usual pay is just the salary.
  const paid = listed.flatMap((p) => current.get(p.staffId) ?? []).filter((s) => s.payKind !== "none");
  const has = { pf: paid.some((s) => paise(s.pf) > 0n), tax: paid.some((s) => paise(s.professionalTax) > 0n), other: paid.some((s) => sum([s.esi, s.tds]) > 0n) };
  const usual = has.pf || has.tax || has.other;
  const cuts = Number(has.pf) + Number(has.tax) + Number(has.other) + Number(usual);
  const cols = 5 + cuts;
  const left = (data?.people.length ?? 0) - working.length;

  return (
    <div className="pb-12">
      <PageHead title={t.title} sub={data ? sub : " "} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {missing.length || only === "notSet" ? (
          <Seg
            value={only}
            label={t.cols.salary}
            onChange={setOnly}
            options={[
              { value: "all", label: t.filters.all },
              { value: "notSet", label: `${t.filters.notSet} ${missing.length}` },
            ]}
          />
        ) : null}
        <SearchBox value={query} onChange={setQuery} placeholder={t.search} className="w-72" />
        {left ? (
          <button type="button" role="checkbox" aria-checked={showLeft} onClick={() => setShowLeft((x) => !x)} className="ml-auto flex items-center gap-2 text-[13px]">
            <Tick on={showLeft} />
            {t.showLeft}
          </button>
        ) : null}
      </div>
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-[13.5px]" style={{ minWidth: 660 + cuts * 90 }}>
            <thead>
              <tr>
                <th className={cn(th, "pl-[18px]")}>{t.cols.person}</th>
                <th className={th}>{t.cols.group}</th>
                <th className={cn(th, "text-right")}>{t.cols.salary}</th>
                <th className={th}>{t.cols.since}</th>
                {has.pf ? <th className={cn(th, "text-right")}>{t.cols.pf}</th> : null}
                {has.tax ? <th className={cn(th, "text-right")}>{t.cols.tax}</th> : null}
                {has.other ? <th className={cn(th, "text-right")}>{t.cols.other}</th> : null}
                {usual ? <th className={cn(th, "text-right")}>{t.cols.usual}</th> : null}
                <th className={cn(th, "w-32")} />
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <TableSkeleton cols={cols} />
              ) : shown.length === 0 ? (
                <tr>
                  <td colSpan={cols} className="px-4 py-12 text-center text-muted-foreground">
                    {data.people.length ? t.empty : t.noStaff}
                  </td>
                </tr>
              ) : (
                shown.map((p) => {
                  const s = current.get(p.staffId);
                  const soon = upcoming.get(p.staffId);
                  const other = s ? sum([s.esi, s.tds]) : 0n;
                  const cut = s ? sum([s.pf, s.esi, s.professionalTax, s.tds]) : 0n;
                  const opens = rowOpens(() => router.push(`/payroll/salaries/${p.staffId}`));
                  return (
                    <tr key={p.staffId} {...opens} className={cn("group", opens.className)}>
                      <td className={cn(td, "pl-[18px]")}>
                        <PersonCell person={p} twin={twins.has(p.staffId)} />
                      </td>
                      <td className={td}>
                        <Tag tone="neu" className={p.teaching ? "bg-area-staff-tint text-area-staff" : "bg-area-students-tint text-area-students"}>
                          {p.teaching ? t.teaching : t.office}
                        </Tag>
                      </td>
                      <td className={cn(td, "text-right")}>
                        {!s ? (
                          soon ? null : <Tag tone="cri">{t.notSet}</Tag>
                        ) : s.payKind === "none" ? (
                          <span className="text-muted-foreground">{t.notPaid}</span>
                        ) : (
                          <>
                            <b className="font-semibold tabular-nums">{rupees(s.amount)}</b>
                            {s.payKind === "daily" ? <span className="text-muted-foreground"> {t.aDay}</span> : null}
                          </>
                        )}
                        {soon ? <span className="block text-xs text-area-classes">{t.upcoming(rupees(soon.amount), longDate(soon.effectiveFrom))}</span> : null}
                      </td>
                      <td className={cn(td, "text-muted-foreground")}>{s ? longDate(s.effectiveFrom) : null}</td>
                      {s && s.payKind !== "none" ? (
                        <>
                          {has.pf ? <td className={cn(td, "text-right tabular-nums")}>{orDash(s.pf)}</td> : null}
                          {has.tax ? <td className={cn(td, "text-right tabular-nums")}>{orDash(s.professionalTax)}</td> : null}
                          {has.other ? <td className={cn(td, "text-right tabular-nums")}>{other > 0n ? rupeesOf(other) : c.nothing}</td> : null}
                          {usual ? <td className={cn(td, "text-right font-semibold tabular-nums")}>{s.payKind === "monthly" ? rupeesOf(paise(s.amount) - cut) : c.nothing}</td> : null}
                        </>
                      ) : cuts ? (
                        <td className={td} colSpan={cuts} />
                      ) : null}
                      <td className={cn(td, "pr-3.5 text-right")}>
                        {!s && !soon && can.manage && !isLocked(p) && !p.leftOn ? (
                          <button type="button" className={cn(btn.pri, "h-[30px] rounded-lg px-2.5 text-[12.5px]")} aria-label={`${t.set}: ${p.name}`} onClick={() => setSetting(p)}>
                            {t.set}
                          </button>
                        ) : (
                          <ChevronRightIcon className="ml-auto size-4 text-faint group-hover:text-foreground" aria-hidden />
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {shown.length ? <p className="mt-3 text-[12.5px] text-muted-foreground">{can.manage ? t.foot : t.footRead}</p> : null}
      {setting ? <SalaryDialog person={setting} current={null} latestMonth={info.latestMonth} today={info.today} onClose={() => setSetting(null)} /> : null}
    </div>
  );
}
