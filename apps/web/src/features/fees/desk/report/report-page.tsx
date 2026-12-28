"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { DownloadIcon, PrinterIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { downloadBase64 } from "@/features/students/add-many/excel-dialog";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { useUrlState } from "../books/common";
import { feesCopy } from "../copy";
import { modeLabel, monthLong, monthShort, paise, printHtml, rupees, rupeesOf } from "../format";
import { Card, Seg, Skeleton, btn, td, th } from "../ui";

import { reportCopy as t } from "./copy";
import { ClassSheet, DaySheet } from "./sheets";

export type Report = inferRouterOutputs<AppRouter>["fees"]["dashboard"]["monthReport"];
export type ReportClass = Report["classes"][number];
export type ReportDay = Report["days"][number];

const OTHER = "#7C8798";
/** One colour a way of paying, the same in the list, the day chart and a day's receipts. */
const WAY: Record<string, string> = {
  cash: "#3BA672",
  upi: "#1D63C7",
  cheque: "#8B6FD1",
  neft_rtgs: "#E0A03A",
  card: "#D9679A",
  online_portal: "#35A7B8",
};
const ORDER = ["cash", "upi", "cheque", "neft_rtgs", "card", "online_portal", "dd"];
export const wayColor = (mode: string) => WAY[mode] ?? OTHER;
const byWay = <T extends { mode: string }>(ways: readonly T[]) => [...ways].sort((a, b) => ORDER.indexOf(a.mode) - ORDER.indexOf(b.mode));

const abs = (n: bigint) => (n < 0n ? -n : n);
/** "7 November" */
export const dayLong = (iso: string) => `${Number(iso.slice(8, 10))} ${monthLong(iso)}`;
export const dayTaken = (day: ReportDay) => day.ways.reduce((sum, w) => sum + paise(w.amount), 0n);
/** Whole percent, never 100 until all of it is paid, never 0 once something is. */
const percent = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * 100n) / whole) : 0);
const percentLabel = (part: bigint, whole: bigint) => (part > 0n && percent(part, whole) === 0 ? "<1%" : `${percent(part, whole)}%`);
const share = (part: bigint, whole: bigint) => (whole > 0n && part > 0n ? (Number(part) / Number(whole)) * 100 : 0);

/** Lakhs and thousands, short, under the month bars: ₹1.2L, ₹45k. */
function short(value: bigint): string {
  const sign = value < 0n ? "−" : "";
  const n = Number(abs(value) / 100n);
  if (n >= 100000) return `${sign}₹${(n / 100000).toFixed(1).replace(/\.0$/, "")}L`;
  return `${sign}₹${n >= 1000 ? `${Math.round(n / 1000)}k` : n}`;
}

/**
 * MONTHLY FEE REPORT (ADR-117): what came in during one month, how much of that
 * month's fees was paid, and what parents owed when it ended. Past months keep
 * their figures. Mockup: docs/design/web/prototype/monthly-fee-report.html.
 */
export function ReportPage() {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const utils = trpc.useUtils();
  const { params, set } = useUrlState();
  const yearId = activeSession?.id ?? "";
  const asked = params.get("month");
  const month = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : undefined;
  const report = trpc.fees.dashboard.monthReport.useQuery(
    { ...scopeArgs(), academicYearId: yearId, ...(month ? { month } : {}) },
    { enabled: Boolean(yearId) && has("fee_report:read"), staleTime: 30 * 1000, placeholderData: (prev) => prev },
  );
  const [busy, setBusy] = useState<"print" | "excel" | null>(null);
  const [day, setDay] = useState<ReportDay | null>(null);
  const [cls, setCls] = useState<ReportClass | null>(null);
  const r = report.data;

  const make = async (kind: "print" | "excel") => {
    if (!r) return;
    setBusy(kind);
    const input = { ...scopeArgs(), data: { academicYearId: yearId, month: r.month } };
    try {
      if (kind === "print") {
        const doc = await utils.fees.document.monthReport.fetch(input);
        printHtml(doc.html, () => toast.error(feesCopy.common.popupBlocked));
      } else {
        const file = await utils.fees.document.monthReportFile.fetch(input);
        downloadBase64(file.fileName, file.base64);
      }
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  if (!r) {
    return report.isError ? (
      <Card className="mt-3 grid justify-items-start gap-3 p-6">
        <p>{feesCopy.common.loadFailed}</p>
        <button type="button" className={btn.sec} onClick={() => void report.refetch()}>
          {feesCopy.common.retry}
        </button>
      </Card>
    ) : (
      <Loading />
    );
  }

  const name = monthLong(r.month);
  const dates = r.running ? t.datesSoFar : t.dates;
  return (
    <div className="pb-10">
      <div className="mt-2.5 mb-[22px] flex flex-wrap items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title(name)}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{dates(dayLong(r.to), r.to.slice(0, 4))}</p>
        </div>
        <div className="ml-auto flex gap-2">
          <button type="button" className={btn.sec} disabled={busy !== null} onClick={() => void make("excel")}>
            <DownloadIcon aria-hidden />
            {t.excel}
          </button>
          <button type="button" className={btn.pri} disabled={busy !== null} onClick={() => void make("print")}>
            <PrinterIcon aria-hidden />
            {t.print}
          </button>
        </div>
      </div>

      <Months r={r} onPick={(key) => set({ month: key })} />

      <div className={cn("grid gap-4 transition-opacity", report.isPlaceholderData && "opacity-60")}>
        <div className="grid gap-4 lg:grid-cols-2 lg:[&>section:last-child]:col-span-2 xl:grid-cols-[minmax(0,4fr)_minmax(0,3.2fr)_minmax(0,5fr)] xl:[&>section:last-child]:col-span-1">
          <Received r={r} />
          <MonthFees r={r} />
          <Owed r={r} />
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] xl:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
          <Days key={r.month} r={r} onOpen={has("fee_payment:read") ? setDay : undefined} />
          <PaidFor r={r} />
        </div>
        <Classes r={r} onOpen={setCls} />
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <Changes key={r.month} r={r} />
          <Who r={r} />
        </div>
      </div>

      <DaySheet day={day} onClose={() => setDay(null)} />
      <ClassSheet cls={cls} month={r.month} onClose={() => setCls(null)} />
    </div>
  );
}

function Loading() {
  return (
    <div className="mt-2.5 grid gap-4 pb-10" aria-busy>
      <Skeleton className="h-9 w-80" />
      <Skeleton className="mt-2 h-[90px] rounded-[14px]" />
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-72 rounded-[14px]" />
        ))}
      </div>
      <Skeleton className="h-80 rounded-[14px]" />
    </div>
  );
}

/** Every month of the session as a small bar of what came in; also how you change month. */
function Months({ r, onPick }: { r: Report; onPick: (month: string) => void }) {
  const most = r.months.reduce((a, m) => (paise(m.received) > a ? paise(m.received) : a), 1n);
  return (
    <Card className="mb-4 overflow-x-auto p-2">
      <div role="group" aria-label={t.pickMonth} className="grid gap-0.5 xl:gap-1" style={{ gridTemplateColumns: `repeat(${r.months.length}, minmax(50px, 1fr))` }}>
        {r.months.map(({ month, received }) => {
          const on = month === r.month;
          return (
            <button
              key={month}
              type="button"
              disabled={received === null}
              aria-current={on ? "true" : undefined}
              aria-label={received === null ? t.notStarted(monthLong(month)) : t.monthLabel(monthLong(month), rupeesOf(paise(received)))}
              onClick={() => onPick(month)}
              className={cn(
                "flex h-[90px] flex-col justify-end rounded-[10px] px-1.5 pb-2 text-left xl:px-2.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25",
                on ? "shadow-[inset_0_0_0_1.5px_var(--foreground)]" : "enabled:hover:bg-sunk",
              )}
            >
              <span
                aria-hidden
                className={cn("mb-1.5 rounded-[3px]", received === null ? "bg-neutral-tint" : on ? "bg-area-fees" : "bg-[#BFD3F2]")}
                style={{ height: Math.max(3, share(paise(received), most) * 0.38) }}
              />
              <span className={cn("text-[12.5px] leading-tight font-semibold", received === null ? "text-faint" : on ? "text-foreground" : "text-ink-2")}>
                <span className="block truncate">{monthShort(month)}</span>
                <span className="block h-4 text-[11.5px] font-medium whitespace-nowrap text-muted-foreground tabular-nums">{received === null ? null : short(paise(received))}</span>
              </span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

function Panel({ title, sub, children, className }: { title: string; sub?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={cn("px-5 py-[18px]", className)}>
      <h2 className="text-sm font-semibold">{title}</h2>
      {sub ? <p className="mt-[3px] text-[13px] text-muted-foreground">{sub}</p> : null}
      {children}
    </Card>
  );
}

function Line({ color, label, value, tone }: { color?: string; label: ReactNode; value: string; tone?: "danger" }) {
  return (
    <div className="flex items-center gap-[9px] border-t py-[9px] text-[13.5px]">
      <span aria-hidden className="size-[9px] shrink-0 rounded-[3px]" style={{ background: color }} />
      {label}
      <b className={cn("ml-auto font-semibold whitespace-nowrap tabular-nums", tone === "danger" && "text-danger")}>{value}</b>
    </div>
  );
}

/** More or less than some other day; the figures themselves are never repeated. */
function against(now: bigint, then: bigint, than: string): string {
  if (now === then) return t.same(than);
  return (now > then ? t.more : t.less)(rupeesOf(abs(now - then)), than);
}

function Received({ r }: { r: Report }) {
  const { net, back, ways, waiting, before } = r.received;
  return (
    <Panel title={t.received}>
      <div className="mt-3 mb-2 font-heading text-[42px] leading-none font-medium tracking-[-0.02em] tabular-nums">{rupeesOf(paise(net))}</div>
      <p className="text-[13px] text-muted-foreground">
        {before ? against(paise(net), paise(before.net), r.running ? t.byDay(dayLong(before.to)) : t.thanMonth(monthLong(before.month))) : t.firstMonth}
      </p>
      <div className="mt-4">
        {byWay(ways).map((w) => (
          <Line key={w.mode} color={wayColor(w.mode)} label={modeLabel(w.mode)} value={rupees(w.amount)} />
        ))}
        {paise(back) > 0n ? <Line label={t.back} value={rupeesOf(-paise(back))} tone="danger" /> : null}
      </div>
      {waiting.count ? <p className="mt-0 border-t pt-2.5 text-[12.5px] text-caution">{t.waiting(rupees(waiting.amount))}</p> : null}
    </Panel>
  );
}

const R = 54;
const ROUND = 2 * Math.PI * R;

function MonthFees({ r }: { r: Report }) {
  const name = monthLong(r.month);
  const billed = paise(r.fees.billed);
  const left = paise(r.fees.left);
  const paid = billed - left;
  const part = share(paid, billed) / 100;
  const gap = paid > 0n && left > 0n ? 5 : 0;
  return (
    <Panel title={t.monthFees(name)}>
      {billed === 0n ? (
        <p className="mt-3 text-[13.5px] text-muted-foreground">{t.noFees(name)}</p>
      ) : (
        <>
          <div className="relative mx-auto mt-4 size-[132px]">
            <svg viewBox="0 0 132 132" className="size-full" aria-hidden>
              <g fill="none" strokeWidth="17" transform="rotate(-90 66 66)">
                {left > 0n ? (
                  <circle cx="66" cy="66" r={R} stroke="#E39A91" strokeDasharray={`${Math.max(1, ROUND * (1 - part) - gap)} ${ROUND}`} strokeDashoffset={-(ROUND * part + gap / 2)} />
                ) : null}
                {paid > 0n ? (
                  <circle cx="66" cy="66" r={R} stroke="#3BA672" strokeDasharray={`${Math.max(1, ROUND * part - gap)} ${ROUND}`} strokeDashoffset={-gap / 2} />
                ) : null}
              </g>
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-[12.5px] leading-tight text-muted-foreground">
              <b className="font-heading text-[29px] leading-none font-medium text-foreground tabular-nums">{percentLabel(paid, billed)}</b>
              {t.paidShare}
            </div>
          </div>
          <div className="mt-4">
            <Line color="#3BA672" label={t.paid} value={rupeesOf(paid)} />
            <Line color="#E39A91" label={t.notPaid} value={rupeesOf(left)} />
          </div>
          {r.fees.unpaid ? <p className="border-t pt-2.5 text-[12.5px] text-muted-foreground">{t.stillToPay(r.fees.unpaid, r.fees.students)}</p> : null}
        </>
      )}
    </Panel>
  );
}

function Sum({ label, sub, value }: { label: string; sub?: string | null; value: string }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-3.5 border-t border-line-strong py-2 text-sm">
      <span>
        {label}
        {sub ? <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{sub}</span> : null}
      </span>
      <b className="text-[15px] font-semibold whitespace-nowrap tabular-nums">{value}</b>
    </div>
  );
}

/** A plain sum down to what was owed at the end. */
function Owed({ r }: { r: Report }) {
  const name = monthLong(r.month);
  const { open, again, paid, paidBefore, close } = r.owed;
  const p = paise(paid);
  return (
    <Panel title={t.owe} sub={against(paise(close), paise(open), t.onFirst(name))}>
      <div className="mt-3.5">
        <Sum label={t.oweOn(`1 ${name}`)} value={rupees(open)} />
        <Sum label={t.feesAdded(name)} sub={paise(r.fees.discounts) > 0n ? t.afterDiscounts(rupees(r.fees.discounts)) : null} value={`+${rupees(r.fees.billed)}`} />
        {paise(again) > 0n ? <Sum label={t.again} value={`+${rupees(again)}`} /> : null}
        {p < 0n ? (
          <Sum label={t.givenBack} value={`+${rupeesOf(-p)}`} />
        ) : (
          <Sum label={t.parentsPaid} sub={paise(paidBefore) > 0n ? t.paidBefore(rupees(paidBefore), name) : null} value={p === 0n ? "₹0" : rupeesOf(-p)} />
        )}
        <div className="flex min-h-14 items-center justify-between gap-3.5 border-t-[1.5px] border-foreground pt-3.5 pb-2 text-sm font-semibold">
          <span>{r.running ? t.oweToday : t.oweOn(dayLong(r.to))}</span>
          <b className="text-2xl font-semibold whitespace-nowrap tabular-nums">{rupees(close)}</b>
        </div>
      </div>
    </Panel>
  );
}

function Days({ r, onOpen }: { r: Report; onOpen?: (day: ReportDay) => void }) {
  const best = r.days.reduce<ReportDay | null>((a, d) => (!a || dayTaken(d) > dayTaken(a) ? d : a), null);
  const [over, setOver] = useState<string | null>(null);
  const shown = r.days.find((d) => d.date === over) ?? best;
  const most = best ? dayTaken(best) : 1n;
  const last = new Date(Date.UTC(Number(r.month.slice(0, 4)), Number(r.month.slice(5, 7)), 0)).getUTCDate();
  const byDate = new Map(r.days.map((d) => [d.date, d]));
  return (
    <Card className="flex flex-col px-5 py-[18px]">
      <div className="flex min-h-10 items-start gap-3">
        <div className="shrink-0">
          <h2 className="text-sm font-semibold">{t.days}</h2>
          {best && onOpen ? <p className="mt-[3px] text-[13px] text-muted-foreground">{t.daysHint}</p> : null}
        </div>
        {shown ? (
          <div className="ml-auto text-right text-[13px] leading-[1.4] text-muted-foreground">
            <b className="font-semibold text-foreground">
              {dayLong(shown.date)}: {rupeesOf(dayTaken(shown))}
            </b>{" "}
            {t.from(shown.receipts)}
            <br />
            {byWay(shown.ways)
              .map((w) => `${modeLabel(w.mode)} ${rupees(w.amount)}`)
              .join(" · ")}
          </div>
        ) : null}
      </div>
      {best ? (
        <div className="mt-[18px] flex min-h-[220px] flex-1 items-stretch gap-1">
          {Array.from({ length: last }, (_, i) => {
            const date = `${r.month}-${String(i + 1).padStart(2, "0")}`;
            const day = byDate.get(date);
            // Too narrow for every number: one a week, and not one touching the day in view.
            const nearShown = shown ? Math.abs(Number(shown.date.slice(8)) - i - 1) === 1 : false;
            return (
              <button
                key={date}
                type="button"
                disabled={!day}
                aria-label={t.dayLabel(dayLong(date), rupeesOf(day ? dayTaken(day) : 0n))}
                onMouseEnter={() => day && setOver(date)}
                onFocus={() => day && setOver(date)}
                onClick={() => day && onOpen?.(day)}
                className={cn(
                  "flex min-w-0 flex-1 flex-col rounded-[5px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25",
                  !onOpen && "cursor-default",
                  shown?.date === date && "bg-neutral-tint",
                )}
              >
                <span className="flex flex-1 flex-col-reverse gap-px">
                  {byWay(day?.ways ?? []).map((w, k, all) => (
                    <span
                      key={w.mode}
                      className={cn("block min-h-px", k === all.length - 1 && "rounded-t-[4px]")}
                      style={{ height: `${share(paise(w.amount), most) * 0.97}%`, background: wayColor(w.mode) }}
                    />
                  ))}
                </span>
                <span className={cn("pt-[5px] text-center text-[11px] leading-[14px] font-medium text-faint tabular-nums", shown?.date === date ? "font-semibold text-foreground" : (i % 7 !== 0 || nearShown) && "max-xl:invisible")}>{i + 1}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="mt-3 text-[13.5px] text-muted-foreground">{t.noDays(monthLong(r.month))}</p>
      )}
    </Card>
  );
}

function PaidFor({ r }: { r: Report }) {
  const [by, setBy] = useState<"month" | "fee">("month");
  const f = r.paidFor;
  const lines = (
    by === "month"
      ? [
          [t.monthFees(monthLong(r.month)), f.thisMonth],
          [t.older, f.older],
          [t.lastSession, f.lastSession],
          [t.ahead, f.ahead],
          [t.lateFees, f.lateFees],
        ]
      : [...f.heads.map((h) => [h.name, h.amount]), [t.lastSession, f.lastSession], [t.lateFees, f.lateFees]]
  )
    .map(([label, amount]) => ({ label: label!, amount: paise(amount) }))
    .filter((l) => l.amount > 0n);
  const most = lines.reduce((a, l) => (l.amount > a ? l.amount : a), 1n);
  const back = paise(r.received.back);
  return (
    <Panel title={t.paidFor}>
      {lines.length ? (
        <>
          <div className="mt-3.5 mb-1.5 [&>div]:flex [&_button]:h-7 [&_button]:flex-1 [&_button]:whitespace-nowrap">
            <Seg
              label={t.paidFor}
              value={by}
              onChange={setBy}
              options={[
                { value: "month", label: t.byMonth },
                { value: "fee", label: t.byFee },
              ]}
            />
          </div>
          {lines.map((l) => (
            <div key={l.label} className="border-t py-[11px] text-[13.5px] first-of-type:border-t-0">
              <div className="flex justify-between gap-3">
                <span className="truncate">{l.label}</span>
                <b className="font-semibold whitespace-nowrap tabular-nums">{rupeesOf(l.amount)}</b>
              </div>
              <span aria-hidden className="mt-[7px] block h-1.5 min-w-[3px] rounded-full bg-area-fees" style={{ width: `${share(l.amount, most)}%` }} />
            </div>
          ))}
          {back > 0n ? (
            <div className="flex justify-between gap-3 border-t pt-[11px] text-[13.5px]">
              {t.back}
              <b className="font-semibold whitespace-nowrap text-danger tabular-nums">{rupeesOf(-back)}</b>
            </div>
          ) : null}
        </>
      ) : (
        <p className="mt-3 text-[13.5px] text-muted-foreground">{t.noDays(monthLong(r.month))}</p>
      )}
    </Panel>
  );
}

type SortKey = "class" | "fees" | "paid" | "share" | "left" | "unpaid" | "owed";

function Classes({ r, onOpen }: { r: Report; onOpen: (cls: ReportClass) => void }) {
  const [sort, setSort] = useState<{ key: SortKey; up: boolean }>({ key: "class", up: true });
  const rows = r.classes.map((c, at) => {
    const fees = paise(c.fees);
    const left = paise(c.left);
    return { c, at, fees, left, paid: fees - left, share: fees > 0n ? Number(fees - left) / Number(fees) : -1, unpaid: c.unpaid, owed: paise(c.owed) };
  });
  const of = (x: (typeof rows)[number]) => (sort.key === "class" ? x.at : x[sort.key]);
  rows.sort((a, b) => {
    const [x, y] = [of(a), of(b)];
    return (x < y ? -1 : x > y ? 1 : 0) * (sort.up ? 1 : -1) || a.at - b.at;
  });
  const total = (key: "fees" | "paid" | "left" | "owed") => rows.reduce((sum, x) => sum + x[key], 0n);
  const heads: { key: SortKey; label: string; right?: boolean }[] = [
    { key: "class", label: t.cols.class },
    { key: "fees", label: t.monthFees(monthLong(r.month)), right: true },
    { key: "paid", label: t.paid, right: true },
    { key: "share", label: t.cols.share },
    { key: "left", label: t.notPaid, right: true },
    { key: "unpaid", label: t.cols.unpaid, right: true },
    { key: "owed", label: t.cols.owed, right: true },
  ];
  const cell = cn(td, "px-5");
  const money = (value: bigint) => (value === 0n ? <span className="text-faint">₹0</span> : rupeesOf(value));
  const bar = (paid: bigint, fees: bigint) =>
    fees > 0n ? (
      <span className="flex items-center gap-2.5">
        <span aria-hidden className="h-1.5 w-[130px] overflow-hidden rounded-full bg-neutral-tint max-xl:w-20">
          <span className="block h-full rounded-full" style={{ width: `${share(paid, fees)}%`, background: !r.running && percent(paid, fees) < 75 ? "#E0A03A" : "#3BA672" }} />
        </span>
        <b className="min-w-[42px] font-semibold tabular-nums">{percentLabel(paid, fees)}</b>
      </span>
    ) : null;
  return (
    <Card className="overflow-hidden">
      <div className="px-5 pt-[18px] pb-1.5">
        <h2 className="text-sm font-semibold">{t.classes}</h2>
        <p className="mt-[3px] text-[13px] text-muted-foreground">{rows.length ? t.classesHint : t.noClasses}</p>
      </div>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[13.5px] tabular-nums">
            <thead>
              <tr>
                {heads.map((h) => (
                  <th key={h.key} aria-sort={sort.key === h.key ? (sort.up ? "ascending" : "descending") : undefined} className={cn(th, "px-5", h.right && "text-right")}>
                    <button
                      type="button"
                      className={cn("font-semibold hover:text-foreground", sort.key === h.key && "text-foreground")}
                      onClick={() => setSort((s) => ({ key: h.key, up: h.key === "class" ? true : s.key === h.key ? !s.up : false }))}
                    >
                      {h.label}
                      {sort.key === h.key && h.key !== "class" ? (sort.up ? " ↑" : " ↓") : null}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => {
                const open = x.c.classId ? () => onOpen(x.c) : undefined;
                return (
                  <tr key={x.c.classId ?? "none"} onClick={open} className={cn(open && "cursor-pointer hover:bg-sunk")}>
                    <td className={cn(cell, "font-semibold")}>
                      {open ? (
                        <button type="button" className="font-semibold outline-none focus-visible:underline" onClick={(e) => (e.stopPropagation(), open())}>
                          {x.c.className}
                        </button>
                      ) : (
                        t.noClass
                      )}
                    </td>
                    <td className={cn(cell, "text-right")}>{money(x.fees)}</td>
                    <td className={cn(cell, "text-right")}>{money(x.paid)}</td>
                    <td className={cell}>{bar(x.paid, x.fees)}</td>
                    <td className={cn(cell, "text-right")}>{money(x.left)}</td>
                    <td className={cn(cell, "text-right")}>
                      {x.unpaid} <span className="text-faint">{t.of(x.c.students)}</span>
                    </td>
                    <td className={cn(cell, "text-right")}>{money(x.owed)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="[&_td]:border-t [&_td]:border-b-0 [&_td]:border-line-strong [&_td]:font-semibold">
                <td className={cell}>{t.school}</td>
                <td className={cn(cell, "text-right")}>{rupeesOf(total("fees"))}</td>
                <td className={cn(cell, "text-right")}>{rupeesOf(total("paid"))}</td>
                <td className={cell}>{bar(total("paid"), total("fees"))}</td>
                <td className={cn(cell, "text-right")}>{rupeesOf(total("left"))}</td>
                <td className={cn(cell, "text-right")}>
                  {rows.reduce((sum, x) => sum + x.unpaid, 0)} <span className="font-normal text-faint">{t.of(rows.reduce((sum, x) => sum + x.c.students, 0))}</span>
                </td>
                <td className={cn(cell, "text-right")}>{rupeesOf(total("owed"))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : null}
    </Card>
  );
}

const FEW = 6;

function Changes({ r }: { r: Report }) {
  const [all, setAll] = useState(false);
  const list = all ? r.corrections : r.corrections.slice(0, FEW);
  const letOff = [
    [t.letOffLate, r.letOff.lateFees],
    [t.letOffFees, r.letOff.fees],
    [t.letOffDiscounts, r.letOff.discounts],
  ].filter(([, amount]) => paise(amount) !== 0n);
  const row = "border-t py-3 text-[13.5px] first:border-t-0";
  return (
    <Panel title={t.changes}>
      <div className="mt-1.5">
        {!list.length && !letOff.length ? <p className="py-2 text-[13.5px] text-muted-foreground">{t.noChanges(monthLong(r.month))}</p> : null}
        {list.map((c, i) => (
          <div key={`${c.paymentId}-${c.kind}-${i}`} className={cn(row, "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5")}>
            <span className="truncate">
              <b className="font-semibold">{c.studentName}</b>
              {c.className ? `, ${[c.className, c.sectionName].filter(Boolean).join(" ")}` : null}
            </span>
            <span className={cn("text-right font-semibold tabular-nums", !c.counted && "font-normal text-muted-foreground")}>
              {c.counted ? rupeesOf(-paise(c.amount)) : `${rupees(c.amount)} ${t.notCounted}`}
            </span>
            <span className="text-[12.5px] text-muted-foreground">
              {t.kind[c.kind]}: {c.reason || t.noReason}
            </span>
            <span className="text-right text-[12.5px] text-muted-foreground">
              {[c.by, `${Number(c.date.slice(8, 10))} ${monthShort(c.date)}`].filter(Boolean).join(", ")}
            </span>
          </div>
        ))}
        {r.corrections.length > list.length ? (
          <div className={row}>
            <button type="button" className={btn.link} onClick={() => setAll(true)}>
              {t.showAll(r.corrections.length)}
            </button>
          </div>
        ) : null}
        {letOff.map(([label, amount]) => (
          <div key={label} className={cn(row, "flex justify-between gap-4")}>
            {label}
            <b className="font-semibold tabular-nums">{rupeesOf(paise(amount))}</b>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function Who({ r }: { r: Report }) {
  const cell = cn(td, "last:pr-0 text-right");
  const head = cn(th, "last:pr-0 text-right");
  return (
    <Panel title={t.who}>
      {r.who.length ? (
        <table className="mt-1 w-full text-[13.5px] tabular-nums [&_tbody_tr:last-child_td]:border-b-0">
          <thead>
            <tr>
              <th className={cn(th, "pl-0")}>{t.whoCols.name}</th>
              <th className={head}>{t.whoCols.receipts}</th>
              <th className={head}>{t.whoCols.cash}</th>
              <th className={head}>{t.whoCols.other}</th>
            </tr>
          </thead>
          <tbody>
            {r.who.map((w, i) => (
              <tr key={i}>
                <td className={cn(td, "pl-0 font-semibold whitespace-normal")}>{w.name ?? t.unknown}</td>
                <td className={cell}>{w.receipts}</td>
                <td className={cell}>{rupees(w.cash)}</td>
                <td className={cell}>{rupees(w.other)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mt-3 text-[13.5px] text-muted-foreground">{t.noWho}</p>
      )}
    </Panel>
  );
}
