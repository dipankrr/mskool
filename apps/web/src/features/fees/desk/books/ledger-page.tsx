"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { DownloadIcon, SearchIcon } from "lucide-react";
import Link from "@/components/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { downloadText, paise, rupees, rupeesOf, shortDate, toCsv } from "../format";
import { Card, Skeleton, Tabs, btn, td, th } from "../ui";
import { Pager, RangePicker, booksCopy, rangeDates, rangeOf, useUrlState } from "./common";

type Page = inferRouterOutputs<AppRouter>["fees"]["dashboard"]["ledger"];
type Row = Page["rows"][number];
type Kind = "all" | "cash" | "adjust";

const t = booksCopy.ledger;
const PAGE_SIZE = 50;

/**
 * The note worth reading. "Fee payment RCP-…" only repeats the receipt column;
 * what follows a colon ("…: Paid twice") is the reason someone typed.
 */
function noteOf(description: string | null, receipt: string | null): string | null {
  if (!description) return null;
  const colon = description.indexOf(": ");
  if (colon >= 0) return description.slice(colon + 2).trim() || null;
  return receipt && description.includes(receipt) ? null : description;
}

/**
 * Old dues add to what is owed and cancelling them takes it off again;
 * concessions and waivers take from it and withdrawing them adds it back. Either
 * way, the ledger writes a credit when more is owed and a debit when less is.
 */
function owedSign(direction: string): string {
  return direction === "credit" ? "+" : "−";
}

/** LEDGER — the money book: what came in, what went out, and what changed what's owed. */
export function LedgerPage() {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const utils = trpc.useUtils();
  const { params, set } = useUrlState();
  const yearId = activeSession?.id ?? "";
  const kind = (["cash", "adjust"].includes(params.get("kind") ?? "") ? params.get("kind") : "all") as Kind;
  const range = rangeOf(params.get("range"));
  const from = params.get("from");
  const to = params.get("to");
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);
  const [q, setQ] = useState(params.get("q") ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => {
      if ((params.get("q") ?? "") !== q.trim()) set({ q: q.trim() || null });
    }, 250);
    return () => clearTimeout(id);
  }, [q, params, set]);

  const input = {
    ...scopeArgs(),
    academicYearId: yearId,
    ...rangeDates(range, from, to),
    kind,
    ...(params.get("q") ? { search: params.get("q")! } : {}),
    page,
    pageSize: PAGE_SIZE,
  };
  const list = trpc.fees.dashboard.ledger.useQuery(input, { enabled: Boolean(yearId) && has("fee_report:read"), placeholderData: (prev) => prev, staleTime: 30 * 1000 });
  const data = list.data;

  const exportCsv = async () => {
    setBusy(true);
    try {
      let all: Row[] = [];
      for (let p = 1; ; p++) {
        const chunk = await utils.fees.dashboard.ledger.fetch({ ...input, page: p, pageSize: 200 });
        all = all.concat(chunk.rows);
        if (p * 200 >= chunk.total) break;
      }
      const lines = all.map((r) => [
        r.date,
        t.types[r.type] ?? r.type,
        r.feeHeadName ?? "",
        r.studentName ?? t.school,
        [r.className, r.sectionName].filter(Boolean).join(" "),
        r.receiptNumber ?? "",
        r.cashEffect === "in" ? r.amount : "",
        r.cashEffect === "out" ? r.amount : "",
        r.cashEffect === "none" ? `${owedSign(r.direction)}${r.amount}` : "",
        r.description ?? "",
      ]);
      downloadText(t.csv.file(activeSession?.name ?? "session"), toCsv(t.csv.head, lines));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const inP = data ? paise(data.moneyIn) : 0n;
  const outP = data ? paise(data.moneyOut) : 0n;
  const adjustRows = (data?.adjustments ?? []).reduce((n, a) => n + a.rows, 0);
  const max = (data?.byDay ?? []).reduce((m, d) => (paise(d.moneyIn) > m ? paise(d.moneyIn) : m), 0n);
  const cell = "px-[18px] py-4";
  const big = "mt-1.5 font-heading text-[26px] leading-[1.05] font-medium tracking-[-0.01em] tabular-nums";

  return (
    <div className="pb-10">
      <div className="mt-2.5 mb-[22px] flex flex-wrap items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{t.lede(activeSession?.name ?? "")}</p>
        </div>
        <div className="ml-auto flex gap-2">
          <RangePicker range={range} from={from} to={to} onChange={(next) => set(next)} />
          <button type="button" className={btn.sec} disabled={busy || !data?.total} onClick={() => void exportCsv()}>
            <DownloadIcon aria-hidden />
            {booksCopy.export}
          </button>
        </div>
      </div>

      <Card className="mb-4">
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 [&>div+div]:border-l max-xl:[&>div:nth-child(3)]:border-l-0">
          <div className={cell}>
            <div className="text-[12.5px] font-medium text-muted-foreground">{t.stats.in}</div>
            {data ? <div className={cn(big, "text-primary-strong")}>{rupees(data.moneyIn)}</div> : <Skeleton className="mt-2 h-8 w-32" />}
            <div className="mt-3 flex h-9 items-end gap-px" title={t.chart}>
              {(data?.byDay ?? []).slice(-45).map((d) => {
                const v = paise(d.moneyIn);
                return (
                  <i
                    key={d.date}
                    title={`${shortDate(d.date)}: ${rupees(d.moneyIn)}`}
                    className="block flex-1 rounded-t-[2px] bg-primary/70"
                    style={{ height: `${max > 0n ? Math.max(Number((v * 100n) / max), v > 0n ? 6 : 2) : 2}%` }}
                  />
                );
              })}
            </div>
          </div>
          <div className={cell}>
            <div className="text-[12.5px] font-medium text-muted-foreground">{t.stats.out}</div>
            {data ? <div className={cn(big, outP > 0n && "text-danger")}>{rupees(data.moneyOut)}</div> : <Skeleton className="mt-2 h-8 w-32" />}
          </div>
          <div className={cell}>
            <div className="text-[12.5px] font-medium text-muted-foreground">{t.stats.net}</div>
            {data ? <div className={big}>{rupeesOf(inP - outP)}</div> : <Skeleton className="mt-2 h-8 w-32" />}
          </div>
          <button type="button" className={cn(cell, "text-left hover:bg-sunk")} onClick={() => set({ kind: "adjust" })}>
            <div className="text-[12.5px] font-medium text-muted-foreground">{t.stats.adjust}</div>
            <div className="mt-2 grid gap-1 text-[12.5px]">
              {(data?.adjustments ?? []).map((a) => (
                <div key={`${a.type}-${a.direction}`} className="flex justify-between gap-3">
                  <span className="text-muted-foreground">{t.types[a.type] ?? a.type}</span>
                  <b className="font-semibold tabular-nums">
                    {owedSign(a.direction)}
                    {rupees(a.amount)}
                  </b>
                </div>
              ))}
            </div>
            {data ? <div className="mt-1.5 text-xs text-faint">{t.stats.adjustSub(adjustRows)}</div> : null}
          </button>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <Tabs
          value={kind}
          onChange={(v) => set({ kind: v === "all" ? null : v })}
          tabs={(["all", "cash", "adjust"] as const).map((v) => ({ value: v, label: t.kinds[v] }))}
          right={
            <label className="relative">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={booksCopy.search}
                className="h-[30px] w-64 rounded-lg border border-line-strong bg-card pr-2 pl-8 text-[12.5px] outline-none focus:border-primary"
              />
            </label>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-separate border-spacing-0 text-[13.5px]">
            <thead>
              <tr>
                <th className={cn(th, "pl-4")}>{t.cols.date}</th>
                <th className={th}>{t.cols.what}</th>
                <th className={th}>{t.cols.student}</th>
                <th className={th}>{t.cols.receipt}</th>
                <th className={cn(th, "text-right")}>{t.cols.in}</th>
                <th className={cn(th, "text-right")}>{t.cols.out}</th>
                <th className={cn(th, "pr-4 text-right")}>{t.cols.owed}</th>
              </tr>
            </thead>
            <tbody>
              {!data ? (
                Array.from({ length: 8 }, (_, i) => (
                  <tr key={i}>
                    <td className={td} colSpan={7}>
                      <Skeleton className="h-5 w-full" />
                    </td>
                  </tr>
                ))
              ) : data.rows.length === 0 ? (
                <tr>
                  <td className={cn(td, "py-12 text-center text-muted-foreground")} colSpan={7}>
                    {t.empty}
                  </td>
                </tr>
              ) : (
                data.rows.map((r) => (
                  <tr key={r.id} className="hover:[&>td]:bg-sunk">
                    <td className={cn(td, "pl-4 text-muted-foreground")}>{shortDate(r.date)}</td>
                    <td className={td}>
                      <b className="font-semibold">{t.types[r.type] ?? r.type}</b>
                      {r.feeHeadName || noteOf(r.description, r.receiptNumber) ? (
                        <div className="max-w-[280px] truncate text-xs text-muted-foreground">{[r.feeHeadName, noteOf(r.description, r.receiptNumber)].filter(Boolean).join(" · ")}</div>
                      ) : null}
                    </td>
                    <td className={td}>
                      {r.studentId ? (
                        <>
                          <Link href={`/fees/students/${r.studentId}`} className="font-semibold hover:underline">
                            {r.studentName}
                          </Link>
                          <div className="text-xs text-muted-foreground">{[r.className, r.sectionName].filter(Boolean).join(" ")}</div>
                        </>
                      ) : (
                        <span className="text-muted-foreground">{t.school}</span>
                      )}
                    </td>
                    <td className={cn(td, "text-muted-foreground")}>{r.receiptNumber ?? "—"}</td>
                    <td className={cn(td, "text-right font-semibold text-primary-strong tabular-nums")}>{r.cashEffect === "in" ? rupees(r.amount) : ""}</td>
                    <td className={cn(td, "text-right font-semibold text-danger tabular-nums")}>{r.cashEffect === "out" ? rupees(r.amount) : ""}</td>
                    <td className={cn(td, "pr-4 text-right text-muted-foreground tabular-nums")}>
                      {r.cashEffect === "none" ? `${owedSign(r.direction)}${rupees(r.amount)}` : ""}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={(p) => set({ page: String(p) }, true)} />
      </Card>
    </div>
  );
}
