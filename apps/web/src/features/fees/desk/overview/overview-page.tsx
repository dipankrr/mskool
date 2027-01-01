"use client";

import { AlertTriangleIcon, ChevronDownIcon, ChevronRightIcon, ClockIcon, ListChecksIcon, PlusIcon, PrinterIcon, SettingsIcon } from "lucide-react";
import type { ThermalPaper } from "@repo/contracts";
import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { intlLocale } from "@/lib/i18n";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { isMoney } from "../check/check-page";
import { checkCopy } from "../check/copy";
import { feesCopy } from "../copy";
import { initials, localMonthLabel, modeLabel, monthLong, monthSpan, paise, printHtml, rupees, rupeesOf, shortDate } from "../format";
import { Card, CardHead, Mode, Skeleton, Tag, btn, td, th } from "../ui";

const t = feesCopy.overview;

const WEEKDAY = new Intl.DateTimeFormat(intlLocale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const TIME = new Intl.DateTimeFormat(intlLocale, { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

function pct(part: bigint, whole: bigint): number {
  return whole > 0n ? Number((part * 100n) / whole) : 0;
}

/** A share for people to read: "<1%" rather than a misleading 0%. */
function pctLabel(part: bigint, whole: bigint): string {
  const p = pct(part, whole);
  return p === 0 && part > 0n ? "<1%" : `${p}%`;
}

/** Lakhs and thousands, short, for chart labels: ₹1.2L, ₹45k. */
function short(paiseValue: bigint): string {
  const rupeesValue = Number(paiseValue / 100n);
  if (rupeesValue >= 100000) return `₹${(rupeesValue / 100000).toFixed(1).replace(/\.0$/, "")}L`;
  if (rupeesValue >= 1000) return `₹${Math.round(rupeesValue / 1000)}k`;
  return `₹${rupeesValue}`;
}

/**
 * FEES OVERVIEW — the head of the office's first look: what needs a hand,
 * the day and the month so far, what's owed and how old, today's counter,
 * and which classes owe most. Mockup: docs/design/web/prototype/fees-desk.html#overview.
 */
export function OverviewPage() {
  const router = useRouter();
  const { scopeArgs, activeSession, has } = useActiveContext();
  const utils = trpc.useUtils();
  const yearId = activeSession?.id ?? "";
  const args = { ...scopeArgs(), academicYearId: yearId };
  const enabled = Boolean(yearId) && has("fee_report:read");
  const overview = trpc.fees.dashboard.overview.useQuery(args, { enabled, staleTime: 30 * 1000 });
  const desk = trpc.fees.dashboard.desk.useQuery(args, { enabled, staleTime: 30 * 1000 });
  const check = trpc.fees.check.list.useQuery(args, { enabled: enabled && has("fee_structure:read"), staleTime: 30 * 1000 });
  const [printing, setPrinting] = useState<string | null>(null);
  const today = todayIso();

  // C opens the counter.
  const canCollect = has("fee_payment:create");
  useEffect(() => {
    if (!canCollect) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest("input, textarea, [contenteditable]");
      if (!typing && !e.ctrlKey && !e.metaKey && (e.key === "c" || e.key === "C")) router.push("/fees/collect");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, canCollect]);

  const print = async (which: "defaulters" | "dayBook" | "cheques", paper?: ThermalPaper) => {
    setPrinting(which);
    try {
      const doc =
        which === "defaulters"
          ? await utils.fees.document.defaulters.fetch({ ...scopeArgs(), data: { academicYearId: yearId } })
          : which === "dayBook"
            ? await utils.fees.document.dayBook.fetch({ ...scopeArgs(), data: { academicYearId: yearId, date: today, paper } })
            : await utils.fees.document.chequeList.fetch({ ...scopeArgs(), academicYearId: yearId });
      printHtml(doc.html, () => toast.error(feesCopy.common.popupBlocked));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPrinting(null);
    }
  };

  const o = overview.data;
  const d = desk.data;
  const loading = !o || !d;

  return (
    <div className="pb-10">
      <div className="mt-2.5 mb-[22px] flex flex-wrap items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">
            {activeSession?.name} · {WEEKDAY.format(new Date(`${today}T00:00:00Z`))}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className={btn.sec} disabled={printing !== null} />}>
              <PrinterIcon aria-hidden />
              {t.printLists}
              <ChevronDownIcon className="text-faint" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void print("defaulters")}>{t.lists.defaulters}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void print("dayBook")}>{t.lists.dayBook}</DropdownMenuItem>
              {(["thermal_58", "thermal_80"] as const).map((paper) => (
                <DropdownMenuItem key={paper} onClick={() => void print("dayBook", paper)}>
                  {t.lists.dayRoll(paper === "thermal_58" ? 58 : 80)}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onClick={() => void print("cheques")}>{t.lists.cheques}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {has("fee_payment:create") ? (
            <Link href="/fees/collect" className={btn.pri}>
              <PlusIcon aria-hidden />
              {t.collect}
              <kbd className="ml-1 rounded bg-white/20 px-1.5 text-[11px]">C</kbd>
            </Link>
          ) : null}
        </div>
      </div>

      {o && d ? <Needs o={o} d={d} check={check.data} /> : null}

      <Card className="mb-4">
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 [&>div+div]:border-l max-xl:[&>div:nth-child(3)]:border-l-0">
          <Stat label={t.today.title}>
            {loading ? (
              <StatSkeleton />
            ) : (
              <>
                <div className="mt-1.5 font-heading text-[30px] leading-[1.05] font-medium tracking-[-0.01em] tabular-nums">{rupees(o.collectedToday)}</div>
                <div className="mt-1 text-[12.5px] text-muted-foreground">
                  {t.today.sub(o.receiptsToday, d.lastReceiptAt ? TIME.format(new Date(d.lastReceiptAt)) : null)}
                </div>
                <div className="mt-3 flex h-11 items-end gap-1" title={t.today.chart}>
                  {(() => {
                    const max = d.daily.reduce((m, x) => (paise(x.amount) > m ? paise(x.amount) : m), 0n);
                    return d.daily.map((day, i) => {
                      const v = paise(day.amount);
                      const h = max > 0n ? Math.max(Number((v * 100n) / max), v > 0n ? 6 : 4) : 4;
                      return (
                        <i
                          key={day.date}
                          title={`${shortDate(day.date)}: ${rupees(day.amount)}`}
                          className={cn("block flex-1 rounded-t-[3px] rounded-b-[1px]", i === d.daily.length - 1 ? "bg-area-fees" : v > 0n ? "bg-[#C9DAF5]" : "bg-neutral-tint")}
                          style={{ height: `${h}%` }}
                        />
                      );
                    });
                  })()}
                </div>
              </>
            )}
          </Stat>
          <Stat label={o ? t.month.title(monthLong(o.month)) : " "}>
            {loading ? (
              <StatSkeleton />
            ) : (
              (() => {
                const billed = paise(o.billedThisMonth);
                const got = paise(o.collectedThisMonth);
                const p = pct(got, billed);
                const lm = d.lastMonth;
                return (
                  <>
                    <div className="mt-1.5 font-heading text-[30px] leading-[1.05] font-medium tracking-[-0.01em] tabular-nums">{rupees(o.collectedThisMonth)}</div>
                    <div className="mt-1 text-[12.5px] text-muted-foreground">{billed <= 0n ? t.month.nothingBilled : got > billed ? t.month.over(rupees(o.billedThisMonth)) : t.month.of(rupees(o.billedThisMonth), pctLabel(got, billed))}</div>
                    <div className="mt-[22px] h-2 overflow-hidden rounded-full bg-neutral-tint">
                      <i className="block h-full rounded-full bg-area-fees" style={{ width: `${Math.min(p, 100)}%` }} />
                    </div>
                    {lm && paise(lm.billed) > 0n ? (
                      <div className="mt-2 text-[12.5px] text-muted-foreground">{t.month.lastMonth(localMonthLabel(lm.label), pctLabel(paise(lm.collectedBySameDay), paise(lm.billed)))}</div>
                    ) : null}
                  </>
                );
              })()
            )}
          </Stat>
          <Stat label={t.due.title}>
            {loading ? (
              <StatSkeleton />
            ) : (
              (() => {
                const all = paise(o.allTimeDue);
                const month = paise(o.dueThisMonth);
                const overdue = all - month;
                return (
                  <>
                    <div className={cn("mt-1.5 font-heading text-[30px] leading-[1.05] font-medium tracking-[-0.01em] tabular-nums", all > 0n && "text-danger")}>{rupees(o.allTimeDue)}</div>
                    <div className="mt-1 text-[12.5px] text-muted-foreground">{t.due.owe(o.studentsWithDue, o.studentsBilled)}</div>
                    <div className="mt-[22px] flex flex-wrap gap-1.5">
                      {overdue > 0n ? <Tag tone="cri">{t.due.overdue(rupeesOf(overdue))}</Tag> : null}
                      {month > 0n ? <Tag tone="cau">{t.due.thisMonth(rupeesOf(month))}</Tag> : null}
                    </div>
                  </>
                );
              })()
            )}
          </Stat>
          <Stat label={t.later.title}>
            {loading ? (
              <StatSkeleton />
            ) : (
              (() => {
                // Only months already billed: a school billing monthly has none, one billing the
                // whole session at once has them all, and nothing more to be made.
                const upcoming = d.byMonth.filter((m) => m.month > o.month && m.made).map((m) => m.month);
                const [y, m] = o.month.split("-").map(Number) as [number, number];
                const opens = `${(activeSession?.startDate ?? "").slice(0, 7)}-01`;
                // Set up before the session: its own first month comes next.
                const next = today < opens ? opens : m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
                const lastMonth = activeSession?.endDate?.slice(0, 7) ?? "";
                const toCome = o.month < lastMonth && upcoming.length === 0;
                return (
                  <>
                    <div className="mt-1.5 font-heading text-[30px] leading-[1.05] font-medium tracking-[-0.01em] tabular-nums">{rupees(o.laterThisSession)}</div>
                    <div className="mt-1 text-[12.5px] text-muted-foreground">{upcoming.length ? t.later.months(monthSpan(upcoming)) : toCome ? (paise(o.laterThisSession) > 0n ? t.later.some : t.later.notYet) : t.later.none}</div>
                    {toCome ? (
                      <div className="mt-[22px] text-[12.5px] text-muted-foreground">
                        {t.later.next(shortDate(next), d.generationMode === "monthly_auto" ? t.later.auto : t.later.manual)}
                      </div>
                    ) : null}
                  </>
                );
              })()
            )}
          </Stat>
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHead
            title={t.owed.title}
            meta={t.owed.meta}
            right={
              <div className="flex gap-3.5 text-[12.5px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <i className="size-2 rounded-[3px] bg-[#3BA672]" aria-hidden />
                  {t.owed.paid}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="size-2 rounded-[3px] bg-[#E0574B]" aria-hidden />
                  {t.owed.owed}
                </span>
              </div>
            }
          />
          {!d || !o ? (
            <div className="p-5">
              <Skeleton className="h-[150px] w-full" />
            </div>
          ) : (
            <MonthBars d={d} current={o.month} />
          )}
          {o && d ? (
            <div className="mt-3.5 grid grid-cols-2 border-t">
              <Link href="/fees/dues?late=one" className="block rounded-bl-[14px] px-[18px] py-3 hover:bg-sunk">
                <div className="text-[12.5px] text-muted-foreground">{t.owed.overdue}</div>
                <div className="mt-0.5 font-heading text-xl font-medium text-danger tabular-nums">
                  {rupeesOf(paise(o.allTimeDue) - paise(o.dueThisMonth))}
                </div>
                <div className="text-xs text-muted-foreground">{t.owed.overdueSub(monthLong(o.month))}</div>
              </Link>
              <Link href="/fees/dues?late=four_plus" className="block rounded-br-[14px] border-l px-[18px] py-3 hover:bg-sunk">
                <div className="text-[12.5px] text-muted-foreground">{t.owed.previous}</div>
                <div className="mt-0.5 font-heading text-xl font-medium tabular-nums">{rupees(d.previous.amount)}</div>
                <div className="text-xs text-muted-foreground">{t.owed.previousSub(d.previous.fromSession, d.previous.students)}</div>
              </Link>
            </div>
          ) : null}
        </Card>

        <TodayCounter today={d?.today} className="xl:col-span-5" />

        <Card className="overflow-hidden xl:col-span-12">
          <CardHead
            title={t.classes.title}
            meta={t.classes.meta}
            right={
              <Link href="/fees/dues" className={cn(btn.link, "text-[13px]")}>
                {t.classes.open}
              </Link>
            }
            className="pb-3"
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-separate border-spacing-0 text-[13.5px]">
              <thead>
                <tr>
                  <th className={th}>{t.classes.cols.class}</th>
                  <th className={cn(th, "text-right")}>{t.classes.cols.students}</th>
                  <th className={cn(th, "text-right")}>{t.classes.cols.owe}</th>
                  <th className={cn(th, "text-right")}>{t.classes.cols.owed}</th>
                  <th className={th}>{t.classes.cols.collected}</th>
                  <th className={cn(th, "text-right")}>{t.classes.cols.oldest}</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody>
                {(d?.byClass ?? []).map((c) => {
                  const p = pct(paise(c.paid), paise(c.billed));
                  return (
                    <tr key={c.classId} className="hover:[&>td]:bg-sunk">
                      <td className={cn(td, "font-semibold")}>{c.className}</td>
                      <td className={cn(td, "text-right tabular-nums")}>
                        {c.students}
                        {c.left > 0 ? <div className="text-xs text-faint">{t.classes.left(c.left)}</div> : null}
                      </td>
                      <td className={cn(td, "text-right tabular-nums")}>{c.owe}</td>
                      <td className={cn(td, "text-right font-semibold tabular-nums", paise(c.owed) > 0n ? "text-danger" : "text-faint")}>{rupees(c.owed)}</td>
                      <td className={td}>
                        {paise(c.billed) > 0n ? (
                          <div className="flex items-center gap-2.5">
                            <div className="h-1.5 w-40 overflow-hidden rounded-full bg-neutral-tint">
                              <i className="block h-full rounded-full bg-area-fees" style={{ width: `${p}%` }} />
                            </div>
                            <b className="text-[12.5px] font-semibold tabular-nums">{pctLabel(paise(c.paid), paise(c.billed))}</b>
                          </div>
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>
                      <td className={cn(td, "text-right text-muted-foreground")}>{c.oldest ? shortDate(c.oldest) : "—"}</td>
                      <td className={cn(td, "text-right")}>
                        <Link href={`/fees/dues?class=${c.classId}`} className={btn.ghostSm}>
                          {t.classes.go}
                          <ChevronRightIcon aria-hidden />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}

type Overview = inferRouterOutputs<AppRouter>["fees"]["dashboard"]["overview"];
type Desk = inferRouterOutputs<AppRouter>["fees"]["dashboard"]["desk"];
type Check = inferRouterOutputs<AppRouter>["fees"]["check"]["list"];

function Needs({ o, d, check }: { o: Overview; d: Desk; check: Check | undefined }) {
  const n = t.needs;
  const items: { href: string; icon: ReactNode; tone: string; title: string; sub: string }[] = [];
  if (o.pending.count > 0) {
    items.push({
      href: "/fees/receipts?status=pending",
      icon: <ClockIcon />,
      tone: "bg-caution-tint text-caution",
      title: n.cheques(o.pending.count),
      sub: n.chequesSub(rupees(o.pending.amount), d.pendingOldest ? shortDate(d.pendingOldest) : null),
    });
  }
  // The Fees check covers these and more, with the reason for each. Without it
  // (no right to see plans, or still loading) the two plain counts stand in.
  if (check && check.groups.length > 0) {
    items.push({
      href: "/fees/check",
      icon: <ListChecksIcon />,
      tone: check.groups.some((g) => isMoney(g.kind)) ? "bg-danger-tint text-danger" : "bg-caution-tint text-caution",
      title: checkCopy.overview(check.groups.length),
      sub: check.groups.map((g) => checkCopy.kinds[g.kind].title(g.kind === "dues_missing" ? (g.items[0]?.count ?? 0) : g.count)).join(" · "),
    });
  }
  if (!check && o.studentsNotBilled > 0) {
    items.push({ href: "/fees/dues?show=not_billed", icon: <AlertTriangleIcon />, tone: "bg-danger-tint text-danger", title: n.notBilled(o.studentsNotBilled), sub: n.notBilledSub });
  }
  if (!check && d.classesWithoutPlan.length) {
    const names = d.classesWithoutPlan.map((c) => c.name);
    items.push({ href: "/fees/setup", icon: <SettingsIcon />, tone: "bg-area-fees-tint text-area-fees", title: n.noPlan(names), sub: n.noPlanSub(names) });
  }
  if (o.paused && o.paused.missingDues > 0) {
    items.push({ href: "/fees/setup?step=dues", icon: <ClockIcon />, tone: "bg-caution-tint text-caution", title: n.paused(o.paused.missingDues), sub: n.pausedSub });
  }
  if (items.length === 0) return null;
  return (
    <div className="mb-4 flex flex-wrap gap-2.5">
      {items.slice(0, 3).map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className="flex min-w-[260px] flex-1 items-center gap-3 rounded-xl bg-card px-3.5 py-3 shadow-[0_0_0_1px_var(--border)] hover:shadow-[0_0_0_1px_var(--line-strong),0_2px_6px_rgb(16_24_40/0.06)]"
        >
          <span className={cn("grid size-[34px] flex-none place-items-center rounded-[10px] [&_svg]:size-[18px]", item.tone)}>{item.icon}</span>
          <span className="min-w-0">
            <b className="block text-[13.5px] font-semibold">{item.title}</b>
            <span className="block truncate text-[12.5px] text-muted-foreground">{item.sub}</span>
          </span>
          <ChevronRightIcon className="ml-auto size-4 text-faint" aria-hidden />
        </Link>
      ))}
    </div>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="px-[18px] py-4">
      <div className="text-[12.5px] font-medium text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

function StatSkeleton() {
  return (
    <div className="mt-2 grid gap-2">
      <Skeleton className="h-8 w-32" />
      <Skeleton className="h-3 w-40" />
      <Skeleton className="mt-4 h-8 w-full" />
    </div>
  );
}

function MonthBars({ d, current }: { d: Desk; current: string }) {
  const prev = paise(d.previous.amount);
  const cols = d.byMonth;
  const max = cols.reduce((m, c) => (paise(c.billed) > m ? paise(c.billed) : m), prev);
  const height = (v: bigint) => (max > 0n ? Math.max(Number((v * 100n) / max), v > 0n ? 4 : 0) : 0);
  return (
    <div className="flex h-[170px] items-end gap-2.5 px-[18px] pt-[18px]">
      {prev > 0n ? (
        <Bar label={t.owed.old} top={short(prev)} title={`${t.owed.previous}: ${rupeesOf(prev)}`}>
          <div className="flex w-full flex-col justify-end overflow-hidden rounded-md" style={{ height: `${height(prev)}%` }}>
            <i className="block h-full bg-[#E0574B]" />
          </div>
        </Bar>
      ) : null}
      {cols.map((c) => {
        const billed = paise(c.billed);
        const owed = paise(c.owed);
        const paid = paise(c.paid);
        const future = c.month > current;
        return (
          <Bar
            key={c.month}
            label={c.label}
            now={c.month === current}
            top={!future && owed > 0n && owed * 5n > max ? short(owed) : ""}
            title={`${monthLong(c.month)}: ${rupees(c.billed)} billed, ${rupees(c.paid)} paid, ${rupees(c.owed)} owed`}
          >
            {future && !c.made ? (
              <div className="w-full rounded-md bg-[repeating-linear-gradient(135deg,var(--neutral-tint)_0_5px,#E4E7EC_5px_10px)]" style={{ height: "40%" }} />
            ) : (
              <div className="flex min-h-1 w-full flex-col justify-end overflow-hidden rounded-md" style={{ height: `${height(billed)}%` }}>
                <i className={cn("block", future ? "bg-[repeating-linear-gradient(135deg,var(--neutral-tint)_0_5px,#E4E7EC_5px_10px)]" : "bg-[#E0574B]")} style={{ height: `${billed > 0n ? Number((owed * 100n) / billed) : 0}%` }} />
                <i className="block bg-[#3BA672]" style={{ height: `${billed > 0n ? Number((paid * 100n) / billed) : 0}%` }} />
              </div>
            )}
          </Bar>
        );
      })}
    </div>
  );
}

function Bar({ label, top, now, title, children }: { label: string; top: string; now?: boolean; title: string; children: ReactNode }) {
  return (
    <div className="flex h-full flex-1 flex-col items-center justify-end gap-1.5" title={title}>
      <em className="text-[11px] font-semibold text-muted-foreground not-italic">{top}</em>
      {children}
      <span className={cn("text-[11.5px] font-medium text-faint", now && "font-semibold text-foreground")}>{label}</span>
    </div>
  );
}



/** Today at the counter: money by mode and the latest receipts. Overview and Collect share it. */
export function TodayCounter({ today, className }: { today: Desk["today"] | undefined; className?: string }) {
  return (
    <Card className={className}>
      <CardHead
        title={t.counter.title}
        right={
          <Link href="/fees/receipts" className={cn(btn.link, "text-[13px]")}>
            {t.counter.all}
          </Link>
        }
      />
      {today ? (
        <>
          {today.byMode.length ? (
            <div className="flex flex-wrap gap-1.5 px-[18px] pt-3 pb-4">
              {today.byMode.map((m) => (
                <span key={m.mode} className="inline-flex items-center gap-1.5 rounded-lg bg-sunk px-[9px] py-1 text-[12.5px] text-muted-foreground">
                  {modeLabel(m.mode)} <b className="font-semibold text-foreground tabular-nums">{rupees(m.amount)}</b>
                </span>
              ))}
            </div>
          ) : (
            <p className="px-[18px] pt-3 pb-5 text-[13px] text-faint">{t.counter.none}</p>
          )}
          <div className="px-2 pb-2">
            {today.recent.map((r) => (
              <Link key={r.id} href={`/fees/students/${r.studentId}`} className="flex items-center gap-2.5 rounded-[10px] px-2.5 py-[9px] hover:bg-sunk">
                <span className="grid size-[34px] flex-none place-items-center rounded-full bg-area-students-tint text-[12px] font-semibold text-area-students">{initials(r.studentName)}</span>
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-semibold">{r.studentName}</div>
                  <div className="truncate text-[12.5px] text-muted-foreground">
                    {[r.receiptNumber, [r.className, r.sectionName].filter(Boolean).join(" "), [r.coversPrevious ? feesCopy.student.payments.lastSession : null, monthSpan(r.coverMonths) || null].filter(Boolean).join(", ") || t.counter.oneOff].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="ml-auto text-right">
                  <b className="text-[13.5px] font-semibold tabular-nums">{rupees(r.amount)}</b>
                  <div>
                    <Mode className={r.status === "pending" ? "bg-caution-tint text-caution" : undefined}>
                      {modeLabel(r.mode)}
                      {r.status === "pending" ? ` · ${t.counter.pending}` : ""}
                    </Mode>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </>
      ) : (
        <div className="p-5">
          <Skeleton className="h-40 w-full" />
        </div>
      )}
    </Card>
  );
}
