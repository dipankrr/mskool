"use client";

import { CheckIcon } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { roleLabel } from "@/features/staff/desk/roles-meta";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { longDate, monthLong, monthLongYear, usePayrollScope, useSave } from "./data";
import { dueDate, shiftMonth } from "./logic";
import { PayrollReady, type ReadyInfo } from "./ready";
import { Card, Face, PageHead, Skeleton, Tag, btn, inputClass } from "./ui";

const t = c.settings;

export function PaySettingsPage() {
  return <PayrollReady>{(info) => <SettingsBody info={info} />}</PayrollReady>;
}

function Row({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-8 gap-y-3 border-b px-[18px] py-5 last:border-b-0 lg:grid-cols-[230px_1fr]">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="mt-1 text-[12.5px] text-muted-foreground">{sub}</p>
      </div>
      <div>{children}</div>
    </section>
  );
}

function SettingsBody({ info }: { info: ReadyInfo }) {
  const { scope, branch, can } = usePayrollScope();
  const { has } = useActiveContext();
  const access = trpc.payroll.access.useQuery(scope);
  const update = trpc.payroll.updateSettings.useMutation();
  const { pending, save } = useSave(() => undefined);
  const { firstMonth, dueDay } = info.settings;
  const [day, setDay] = useState(dueDay);
  const thisMonth = info.today.slice(0, 7);

  return (
    <div className="pb-12">
      <PageHead title={t.title} sub={branch || t.sub} />
      <Card>
        <Row title={t.how} sub={t.howSub}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex gap-3 rounded-xl bg-primary-tint/60 px-4 py-3.5 shadow-[inset_0_0_0_1.5px_var(--primary)]">
              <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-primary text-white">
                <CheckIcon className="size-3" strokeWidth={3} aria-hidden />
              </span>
              <span>
                <b className="block text-[13.5px] font-semibold">{t.track}</b>
                <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{t.trackSub}</span>
              </span>
            </div>
            <div className="rounded-xl px-4 py-3.5 text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
              <span className="flex items-center gap-2">
                <b className="text-[13.5px] font-semibold">{t.full}</b>
                <Tag tone="neu">{t.soon}</Tag>
              </span>
              <span className="mt-0.5 block text-[12.5px]">{t.fullSub}</span>
            </div>
          </div>
        </Row>

        <Row title={t.day} sub={t.daySub}>
          <div className="flex flex-wrap items-center gap-3">
            <select className={cn(inputClass, "w-20")} aria-label={t.dayLabel} value={day} disabled={!can.manage} onChange={(e) => setDay(Number(e.target.value))}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <span className="text-[13.5px]">{t.dayOf}</span>
            {day !== dueDay ? (
              <button type="button" className={btn.pri} disabled={pending} onClick={() => void save(() => update.mutateAsync({ ...scope, dueDay: day }), t.saved)}>
                {c.save}
              </button>
            ) : null}
          </div>
          <p className="mt-2 text-[12.5px] text-muted-foreground">
            {t.dayExample(monthLong(info.nextMonth.month), longDate(dueDate(info.nextMonth.month, day)))} {info.latestMonth ? t.dayNote : null}
          </p>
        </Row>

        <Row title={t.first} sub={t.firstSub}>
          {info.latestMonth || !can.manage ? (
            <p className="text-[13.5px]">{t.firstLocked(monthLongYear(firstMonth))}</p>
          ) : (
            <select className={cn(inputClass, "w-56")} aria-label={t.first} value={firstMonth} disabled={pending} onChange={(e) => void save(() => update.mutateAsync({ ...scope, firstMonth: e.target.value }), t.saved)}>
              {[...new Set([firstMonth, shiftMonth(thisMonth, -1), thisMonth, shiftMonth(thisMonth, 1)])].sort().map((m) => (
                <option key={m} value={m}>
                  {monthLongYear(m)}
                </option>
              ))}
            </select>
          )}
        </Row>

        <Row title={t.cuts} sub={t.cutsSub}>
          <p className="max-w-[68ch] text-[13.5px] text-ink-2">{t.cutsBody}</p>
        </Row>

        <Row title={t.who} sub={t.whoSub}>
          {access.data ? (
            <ul>
              {access.data.map((a) => (
                <li key={`${a.name}|${a.role}`} className="flex items-center gap-3 border-b py-2.5 first:pt-0">
                  <Face name={a.name} seed={a.name} size={30} />
                  <span className="w-52 min-w-0">
                    <b className="block truncate text-[13.5px] font-semibold">{a.name}</b>
                    <span className="block truncate text-xs text-muted-foreground">{roleLabel(a.role)}</span>
                  </span>
                  <span className="text-[13px] text-muted-foreground">
                    {a.role === "org_admin" ? t.everything : (["read", "manage", "pay"] as const).filter((k) => a[k]).map((k) => t.can[k]).join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Skeleton className="h-20 w-full" />
          )}
          <p className="mt-3 text-[12.5px] text-muted-foreground">
            {t.whoNote}{" "}
            {has("role_permission:read") ? (
              <Link href="/roles" className={btn.link}>
                {t.whoLink}
              </Link>
            ) : null}
          </p>
        </Row>
      </Card>
    </div>
  );
}
