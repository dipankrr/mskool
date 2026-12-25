"use client";

import { HandCoinsIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { monthShort } from "@/features/fees/desk/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { byId, longDate, monthLong, paise, rupees, rupeesOf, sameNames, shortDate, usePayrollScope, type PayAdvance, type PayPerson } from "./data";
import { CashBackDialog, CloseAdvanceDialog, EditAdvanceDialog, GiveAdvanceDialog } from "./dialogs";
import { sum } from "./logic";
import { PayrollReady, type ReadyInfo } from "./ready";
import { Card, Failed, PageHead, PersonCell, RowMenu, Seg, TableSkeleton, Tag, btn, td, th } from "./ui";

const t = c.advances;
type Open = { kind: "give" } | { kind: "edit" | "cash" | "close"; advance: PayAdvance };

export function AdvancesPage() {
  return <PayrollReady>{(info) => <AdvancesBody info={info} />}</PayrollReady>;
}

/** "Sep ₹3,000, Oct ₹3,000, 1 Dec ₹500 cash" */
function backLine(a: PayAdvance): string {
  return a.returns.map((r) => (r.month ? `${monthShort(r.month)} ${rupees(r.amount)}` : `${shortDate(r.returnedOn)} ${rupees(r.amount)} ${t.cash}`)).join(", ");
}

function AdvancesBody({ info }: { info: ReadyInfo }) {
  const { scope, can, isLocked } = usePayrollScope();
  const page = trpc.payroll.advances.useQuery(scope);
  const [view, setView] = useState<"open" | "all">("open");
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  if (page.error && !page.data) return <Failed onRetry={() => void page.refetch()} />;

  const data = page.data;
  const people = byId(data?.people ?? []);
  const all = data?.advances ?? [];
  const owing = all.filter((a) => paise(a.owed) > 0n);
  const shown = view === "open" ? owing : all;
  const total = sum(all.map((a) => a.owed));
  const nextMonth = data?.nextMonth ?? info.nextMonth.month;
  const twins = sameNames([...new Set(all.map((a) => a.staffId))].flatMap((id): PayPerson | never[] => people.get(id) ?? []));
  const name = (a: PayAdvance) => people.get(a.staffId)?.name ?? "";

  return (
    <div className="pb-12">
      <PageHead
        title={t.title}
        sub={data ? (total > 0n ? t.sub(rupeesOf(total)) : shown.length ? t.subNone : undefined) : " "}
        right={
          can.manage && data ? (
            <button type="button" className={btn.pri} onClick={() => setOpen({ kind: "give" })}>
              <PlusIcon />
              {t.give}
            </button>
          ) : null
        }
      />
      {all.length > owing.length ? (
        <div className="mb-3">
          <Seg
            value={view}
            label={t.title}
            onChange={setView}
            options={[
              { value: "open", label: t.open },
              { value: "all", label: t.all },
            ]}
          />
        </div>
      ) : null}
      {data && shown.length === 0 ? (
        <Card className="px-6 py-14 text-center">
          <HandCoinsIcon className="mx-auto size-8 text-area-staff" strokeWidth={1.6} aria-hidden />
          <b className="mt-3 block text-[15px] font-semibold">{all.length ? t.subNone : t.emptyTitle}</b>
          <p className="mx-auto mt-1 max-w-[52ch] text-[13.5px] text-muted-foreground">{t.emptySub}</p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-separate border-spacing-0 text-[13.5px]">
              <thead>
                <tr>
                  <th className={cn(th, "pl-[18px]")}>{t.cols.person}</th>
                  <th className={th}>{t.cols.given}</th>
                  <th className={th}>{t.cols.back}</th>
                  <th className={cn(th, "text-right")}>{t.cols.next}</th>
                  <th className={cn(th, "text-right")}>{t.cols.owed}</th>
                  <th className={cn(th, "w-12")} />
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <TableSkeleton cols={6} rows={4} />
                ) : (
                  shown.map((a) => {
                    const person = people.get(a.staffId);
                    const back = sum(a.returns.map((r) => r.amount));
                    const left = paise(a.owed);
                    const share = Number((back * 100n) / paise(a.amount));
                    const line = backLine(a);
                    return (
                      <tr key={a.id}>
                        <td className={cn(td, "pl-[18px]")}>{person ? <PersonCell person={person} twin={twins.has(person.staffId)} /> : null}</td>
                        <td className={td}>
                          {a.beforeMskool ? t.before : longDate(a.givenOn)}
                          {a.reason ? <span className="block max-w-[200px] truncate text-xs text-muted-foreground">{a.reason}</span> : null}
                        </td>
                        <td className={td}>
                          <span className="flex items-center gap-2.5">
                            <span className="h-1.5 w-[110px] overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
                              <i className="block h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
                            </span>
                            <span className="tabular-nums">{t.backOf(rupeesOf(back), rupees(a.amount))}</span>
                          </span>
                          <span className="block max-w-[240px] truncate text-xs text-muted-foreground" title={line}>
                            {line || t.none}
                          </span>
                        </td>
                        <td className={cn(td, "text-right")}>
                          {left === 0n ? null : person?.leftOn ? (
                            <span className="text-faint">{c.nothing}</span>
                          ) : (
                            <>
                              <span className="tabular-nums">{rupeesOf(left < paise(a.monthly) ? left : paise(a.monthly))}</span>
                              <span className="block text-xs text-muted-foreground">{t.monthPay(monthLong(a.takeBackFrom > nextMonth ? a.takeBackFrom : nextMonth))}</span>
                            </>
                          )}
                        </td>
                        <td className={cn(td, "text-right")}>
                          {left > 0n ? (
                            <b className="font-semibold tabular-nums">{rupees(a.owed)}</b>
                          ) : a.closedReason !== null ? (
                            <span title={a.closedReason}>
                              <Tag tone="neu">{t.closed}</Tag>
                            </span>
                          ) : (
                            <Tag tone="pos">{t.allBack}</Tag>
                          )}
                        </td>
                        <td className={cn(td, "pr-3 text-right")}>
                          {can.manage && left > 0n && !isLocked(person) ? (
                            <RowMenu
                              items={[
                                { label: t.menu.edit, onClick: () => setOpen({ kind: "edit", advance: a }) },
                                { label: t.menu.cash, onClick: () => setOpen({ kind: "cash", advance: a }) },
                                "sep",
                                { label: t.menu.close, onClick: () => setOpen({ kind: "close", advance: a }), danger: true },
                              ]}
                            />
                          ) : null}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <p className="mt-3 text-[12.5px] text-muted-foreground">
        <b className="font-semibold text-ink-2">{t.noteTitle}</b> {t.note}
      </p>

      {open?.kind === "give" ? <GiveAdvanceDialog people={(data?.people ?? []).filter((p) => !p.leftOn && !isLocked(p))} nextMonth={nextMonth} today={info.today} onClose={close} /> : null}
      {open?.kind === "edit" ? <EditAdvanceDialog advance={open.advance} name={name(open.advance)} nextMonth={nextMonth} onClose={close} /> : null}
      {open?.kind === "cash" ? <CashBackDialog advance={open.advance} name={name(open.advance)} today={info.today} onClose={close} /> : null}
      {open?.kind === "close" ? <CloseAdvanceDialog advance={open.advance} name={name(open.advance)} onClose={close} /> : null}
    </div>
  );
}
