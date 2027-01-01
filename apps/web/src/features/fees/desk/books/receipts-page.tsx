"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { ChevronDownIcon, DownloadIcon, MoreHorizontalIcon, PlusIcon, PrinterIcon, SearchIcon } from "lucide-react";
import Link from "@/components/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WhatsAppButton, useParentContacts, useParentMessages } from "@/components/whatsapp";
import { Text } from "@/features/students/profile/fields";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { feesCopy } from "../copy";
import { downloadText, longDate, modeLabel, monthSpan, paise, printHtml, rupees, shortDate, toCsv } from "../format";
import { Shell } from "../student/dialogs";
import { Card, Skeleton, Tabs, Tag, btn, td, th } from "../ui";
import { Pager, RangePicker, booksCopy, rangeDates, rangeOf, useUrlState } from "./common";

type Page = inferRouterOutputs<AppRouter>["fees"]["dashboard"]["receipts"];
type Row = Page["rows"][number];
type Status = "all" | "pending" | "cleared" | "undone";
type Action = "clear" | "bounce" | "reverse" | "cancel";

const t = booksCopy.receipts;
const PAGE_SIZE = 25;
const MODES = ["cash", "upi", "cheque", "neft_rtgs", "card", "dd", "online_portal"] as const;

/** RECEIPTS — every payment in the session, filtered on the server, with what each can still become. */
export function ReceiptsPage() {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const utils = trpc.useUtils();
  const { params, set } = useUrlState();
  const yearId = activeSession?.id ?? "";
  const status = (["pending", "cleared", "undone"].includes(params.get("status") ?? "") ? params.get("status") : "all") as Status;
  const mode = params.get("mode");
  const range = rangeOf(params.get("range"));
  const from = params.get("from");
  const to = params.get("to");
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);
  const [q, setQ] = useState(params.get("q") ?? "");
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
    status,
    ...(mode ? { mode: mode as (typeof MODES)[number] } : {}),
    ...(params.get("q") ? { search: params.get("q")! } : {}),
    page,
    pageSize: PAGE_SIZE,
  };
  const list = trpc.fees.dashboard.receipts.useQuery(input, { enabled: Boolean(yearId) && has("fee_payment:read"), placeholderData: (prev) => prev, staleTime: 30 * 1000 });
  const data = list.data;
  const { m, school } = useParentMessages();
  const parents = useParentContacts(yearId, useMemo(() => (data?.rows ?? []).map((r) => r.studentId), [data]));
  const [dialog, setDialog] = useState<{ action: Action; row: Row } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const can = { approve: has("fee_payment:approve"), refund: has("fee_refund:create"), collect: has("fee_payment:create") };

  const print = async (key: string, run: () => Promise<{ html: string }>) => {
    setBusy(key);
    try {
      const doc = await run();
      printHtml(doc.html, () => toast.error(feesCopy.common.popupBlocked));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };
  const dayBookDate = range === "today" ? todayIso() : range === "custom" && from && from === to ? from : todayIso();

  const exportCsv = async () => {
    setBusy("export");
    try {
      let all: Row[] = [];
      for (let p = 1; ; p++) {
        const chunk = await utils.fees.dashboard.receipts.fetch({ ...input, page: p, pageSize: 100 });
        all = all.concat(chunk.rows);
        if (p * 100 >= chunk.total) break;
      }
      const lines = all.map((r) => [
        r.paymentDate,
        r.receiptNumber,
        r.admissionNumber,
        r.studentName,
        r.className ?? "",
        r.sectionName ?? "",
        [r.coversPrevious ? t.lastSession : null, monthSpan(r.coverMonths) || null].filter(Boolean).join(", "),
        modeLabel(r.mode),
        r.reference ?? "",
        r.bankName ?? "",
        r.amount,
        r.lateFeeAmount,
        r.discountAmount,
        r.totalAmount,
        r.refundedAmount,
        t.status[r.status] ?? r.status,
        r.collectedByName ?? "",
      ]);
      downloadText(t.csv.file(activeSession?.name ?? "session"), toCsv(t.csv.head, lines));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const cell = "px-[18px] py-4";
  const big = "mt-1.5 font-heading text-[26px] leading-[1.05] font-medium tracking-[-0.01em] tabular-nums";

  return (
    <div className="pb-10">
      <div className="mt-2.5 mb-[22px] flex flex-wrap items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{data ? t.lede(activeSession?.name ?? "", data.tabs.all) : (activeSession?.name ?? "")}</p>
        </div>
        <div className="ml-auto flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className={btn.sec} disabled={busy !== null} />}>
              <PrinterIcon aria-hidden />
              {t.printMenu}
              <ChevronDownIcon className="text-faint" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => void print("day", () => utils.fees.document.dayBook.fetch({ ...scopeArgs(), data: { academicYearId: yearId, date: dayBookDate } }))}
              >
                {t.dayBook(longDate(dayBookDate))}
              </DropdownMenuItem>
              {(["thermal_58", "thermal_80"] as const).map((paper) => (
                <DropdownMenuItem
                  key={paper}
                  onClick={() => void print("day", () => utils.fees.document.dayBook.fetch({ ...scopeArgs(), data: { academicYearId: yearId, date: dayBookDate, paper } }))}
                >
                  {t.dayRoll(paper === "thermal_58" ? 58 : 80)}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onClick={() => void print("cheques", () => utils.fees.document.chequeList.fetch({ ...scopeArgs(), academicYearId: yearId }))}>
                {t.cheques}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button type="button" className={btn.sec} disabled={busy !== null || !data?.total} onClick={() => void exportCsv()}>
            <DownloadIcon aria-hidden />
            {booksCopy.export}
          </button>
          {can.collect ? (
            <Link href="/fees/collect" className={btn.pri}>
              <PlusIcon aria-hidden />
              {t.collect}
            </Link>
          ) : null}
        </div>
      </div>

      <Card className="mb-4">
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 [&>div+div]:border-l max-xl:[&>div:nth-child(3)]:border-l-0">
          <div className={cell}>
            <div className="text-[12.5px] font-medium text-muted-foreground">{t.stats.taken}</div>
            {data ? (
              <>
                <div className={big}>{rupees(data.taken)}</div>
                <div className="mt-1 text-[12.5px] text-muted-foreground">{t.stats.takenSub(data.tabs.pending + data.tabs.cleared)}</div>
              </>
            ) : (
              <Skeleton className="mt-2 h-8 w-32" />
            )}
          </div>
          <button type="button" className={cn(cell, "text-left hover:bg-sunk")} onClick={() => set({ status: "pending" })}>
            <div className="text-[12.5px] font-medium text-muted-foreground">{t.stats.waiting}</div>
            {data ? (
              <>
                <div className={cn(big, paise(data.pendingAmount) > 0n && "text-caution")}>{rupees(data.pendingAmount)}</div>
                <div className="mt-1 text-[12.5px] text-muted-foreground">{t.stats.waitingSub(data.tabs.pending)}</div>
              </>
            ) : (
              <Skeleton className="mt-2 h-8 w-32" />
            )}
          </button>
          <div className={cell}>
            <div className="text-[12.5px] font-medium text-muted-foreground">{t.stats.refunded}</div>
            {data ? (
              <>
                <div className={big}>{rupees(data.refunded)}</div>
                <div className="mt-1 text-[12.5px] text-muted-foreground">{t.stats.refundedSub}</div>
              </>
            ) : (
              <Skeleton className="mt-2 h-8 w-32" />
            )}
          </div>
          <div className={cell}>
            <div className="text-[12.5px] font-medium text-muted-foreground">{t.stats.byMode}</div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {(data?.byMode ?? []).map((m) => (
                <button
                  key={m.mode}
                  type="button"
                  onClick={() => set({ mode: mode === m.mode ? null : m.mode })}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg bg-sunk px-[9px] py-1 text-[12.5px] text-muted-foreground hover:bg-neutral-tint",
                    mode === m.mode && "bg-foreground text-white hover:bg-foreground",
                  )}
                >
                  {modeLabel(m.mode)} <b className={cn("font-semibold text-foreground tabular-nums", mode === m.mode && "text-white")}>{rupees(m.amount)}</b>
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <Tabs
          value={status}
          onChange={(v) => set({ status: v === "all" ? null : v })}
          tabs={(["all", "pending", "cleared", "undone"] as const).map((v) => ({ value: v, label: t.tabs[v], count: data?.tabs[v] }))}
        />
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <label className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={booksCopy.search}
              className="h-[30px] w-64 rounded-lg border border-line-strong bg-card pr-2 pl-8 text-[12.5px] outline-none focus:border-primary"
            />
          </label>
          <select
            aria-label={t.cols.mode}
            value={mode ?? ""}
            onChange={(e) => set({ mode: e.target.value || null })}
            className="h-[30px] rounded-lg border border-line-strong bg-card px-2 text-[12.5px] outline-none focus:border-primary"
          >
            <option value="">{t.allModes}</option>
            {MODES.map((m) => (
              <option key={m} value={m}>
                {modeLabel(m)}
              </option>
            ))}
          </select>
          <div className="ml-auto">
            <RangePicker range={range} from={from} to={to} onChange={(next) => set(next)} />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-separate border-spacing-0 text-[13.5px]">
            <thead>
              <tr>
                <th className={cn(th, "pl-4")}>{t.cols.date}</th>
                <th className={th}>{t.cols.receipt}</th>
                <th className={th}>{t.cols.student}</th>
                <th className={th}>{t.cols.for}</th>
                <th className={th}>{t.cols.mode}</th>
                <th className={cn(th, "text-right")}>{t.cols.amount}</th>
                <th className={th}>{t.cols.status}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {!data ? (
                Array.from({ length: 6 }, (_, i) => (
                  <tr key={i}>
                    <td className={td} colSpan={8}>
                      <Skeleton className="h-5 w-full" />
                    </td>
                  </tr>
                ))
              ) : data.rows.length === 0 ? (
                <tr>
                  <td className={cn(td, "py-12 text-center text-muted-foreground")} colSpan={8}>
                    {data.tabs.all === 0 && !params.toString() ? t.emptyAll : t.empty}
                  </td>
                </tr>
              ) : (
                data.rows.map((r) => {
                  const refundable = paise(r.totalAmount) - paise(r.refundedAmount) > 0n;
                  const actions = {
                    clear: can.approve && r.status === "pending",
                    bounce: can.approve && r.mode === "cheque" && (r.status === "pending" || r.status === "cleared"),
                    reverse: can.approve && r.mode !== "cheque" && r.mode !== "cash" && r.status === "cleared",
                    cancel: can.approve && r.status === "pending",
                    refund: can.refund && r.status === "cleared" && refundable,
                  };
                  const undone = ["bounced", "reversed", "cancelled"].includes(r.status);
                  const notes = [
                    paise(r.lateFeeAmount) > 0n ? t.late(rupees(r.lateFeeAmount)) : null,
                    paise(r.discountAmount) > 0n ? t.discount(rupees(r.discountAmount)) : null,
                    paise(r.refundedAmount) > 0n ? t.refunded(rupees(r.refundedAmount)) : null,
                  ].filter(Boolean);
                  return (
                    <tr key={r.id} className="group hover:[&>td]:bg-sunk">
                      <td className={cn(td, "pl-4 text-muted-foreground")}>{shortDate(r.paymentDate)}</td>
                      <td className={td}>
                        <span className={cn("font-semibold", undone && "text-faint line-through")}>{r.receiptNumber}</span>
                        {r.collectedByName ? <div className="text-xs text-faint">{t.by(r.collectedByName)}</div> : null}
                      </td>
                      <td className={td}>
                        <Link href={`/fees/students/${r.studentId}`} className="font-semibold hover:underline">
                          {r.studentName}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {[[r.className, r.sectionName].filter(Boolean).join(" "), r.admissionNumber].filter(Boolean).join(" · ")}
                        </div>
                      </td>
                      <td className={cn(td, "text-muted-foreground")}>
                        {[r.coversPrevious ? t.lastSession : null, monthSpan(r.coverMonths) || null].filter(Boolean).join(", ") || t.oneOff}
                      </td>
                      <td className={td}>
                        {modeLabel(r.mode)}
                        {r.reference ? <div className="max-w-[160px] truncate text-xs text-muted-foreground">{[r.reference, r.bankName].filter(Boolean).join(" · ")}</div> : null}
                      </td>
                      <td className={cn(td, "text-right tabular-nums")}>
                        <b className={cn("font-semibold", undone && "text-faint line-through")}>{rupees(r.totalAmount)}</b>
                        {notes.length ? <div className="text-xs text-muted-foreground">{notes.join(" · ")}</div> : null}
                      </td>
                      <td className={td}>
                        <Tag tone={r.status === "cleared" ? "pos" : r.status === "pending" ? "cau" : "cri"}>{t.status[r.status] ?? r.status}</Tag>
                        {r.statusReason && undone ? <div className="mt-0.5 max-w-[160px] truncate text-xs text-muted-foreground">{r.statusReason}</div> : null}
                      </td>
                      <td className={cn(td, "pr-3 text-right")}>
                        <div className="flex justify-end gap-1">
                          {/* No receipt goes out for money that did not come. */}
                          {undone ? null : (
                            <WhatsAppButton
                              digits={parents.get(r.studentId)?.whatsapp}
                              name={parents.get(r.studentId)?.name}
                              text={m?.receipt({ parent: parents.get(r.studentId)?.name, child: r.studentName, school, amount: r.totalAmount, receipt: r.receiptNumber, date: r.paymentDate })}
                            />
                          )}
                          <button
                            type="button"
                            className={btn.iconSm}
                            aria-label={t.reprint}
                            title={t.reprint}
                            disabled={busy !== null}
                            onClick={() => void print(r.id, () => utils.fees.document.receipt.fetch({ ...scopeArgs(), id: r.id }))}
                          >
                            <PrinterIcon aria-hidden />
                          </button>
                          <DropdownMenu>
                            <DropdownMenuTrigger render={<button type="button" className={btn.iconSm} aria-label={booksCopy.receipts.more} />}>
                              <MoreHorizontalIcon aria-hidden />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem render={<Link href={`/fees/students/${r.studentId}`} />}>{t.openFees}</DropdownMenuItem>
                              {actions.clear ? <DropdownMenuItem onClick={() => setDialog({ action: "clear", row: r })}>{feesCopy.student.payments.clear}</DropdownMenuItem> : null}
                              {actions.refund ? (
                                <DropdownMenuItem render={<Link href={`/fees/students/${r.studentId}?tab=pays`} />}>{t.refund}</DropdownMenuItem>
                              ) : null}
                              {actions.bounce || actions.reverse || actions.cancel ? <DropdownMenuSeparator /> : null}
                              {actions.bounce ? (
                                <DropdownMenuItem variant="destructive" onClick={() => setDialog({ action: "bounce", row: r })}>
                                  {feesCopy.student.payments.bounce}
                                </DropdownMenuItem>
                              ) : null}
                              {actions.reverse ? (
                                <DropdownMenuItem variant="destructive" onClick={() => setDialog({ action: "reverse", row: r })}>
                                  {feesCopy.student.payments.reverse}
                                </DropdownMenuItem>
                              ) : null}
                              {actions.cancel ? (
                                <DropdownMenuItem variant="destructive" onClick={() => setDialog({ action: "cancel", row: r })}>
                                  {feesCopy.student.payments.cancelPay}
                                </DropdownMenuItem>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={(p) => set({ page: String(p) }, true)} />
      </Card>

      {dialog ? <TransitionDialog action={dialog.action} row={dialog.row} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

function TransitionDialog({ action, row, onClose }: { action: Action; row: Row; onClose: () => void }) {
  const { scopeArgs } = useActiveContext();
  const utils = trpc.useUtils();
  const words = feesCopy.dialogs.payment[action];
  const opts = { onError: (error: unknown) => toast.error(errorMessage(error)) };
  const mutations = {
    clear: trpc.fees.payment.clear.useMutation(opts),
    bounce: trpc.fees.payment.bounce.useMutation(opts),
    reverse: trpc.fees.payment.reverse.useMutation(opts),
    cancel: trpc.fees.payment.cancel.useMutation(opts),
  };
  const mutation = mutations[action];
  const [reason, setReason] = useState("");

  const submit = async () => {
    await mutation.mutateAsync({ ...scopeArgs(), id: row.id, reason: reason.trim() });
    await Promise.all([
      utils.fees.dashboard.receipts.invalidate(),
      utils.fees.dashboard.ledger.invalidate(),
      utils.fees.dashboard.overview.invalidate(),
      utils.fees.dashboard.desk.invalidate(),
      utils.fees.dashboard.list.invalidate(),
      utils.fees.dashboard.student.invalidate(),
    ]);
    toast.success(words.done);
    onClose();
  };

  return (
    <Shell
      title={words.title}
      body={words.body(row.receiptNumber)}
      confirm={words.confirm}
      danger={action !== "clear"}
      pending={mutation.isPending}
      disabled={!reason.trim()}
      onClose={onClose}
      onSubmit={() => void submit().catch(() => undefined)}
    >
      <Text id="receipt-reason" label={feesCopy.common.reasonLabel} value={reason} onChange={setReason} maxLength={255} hint={feesCopy.common.reasonHint} />
    </Shell>
  );
}
