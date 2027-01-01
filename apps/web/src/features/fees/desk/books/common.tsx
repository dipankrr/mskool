"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

import { todayIso } from "@/lib/format";
import { pickCopy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { Seg, btn } from "../ui";

import { booksCopyBn } from "./common.bn";

/** Words for Receipts and Ledger: the two "books" of the Fees desk. */
export const booksCopyEn = {
  range: {
    label: "When",
    today: "Today",
    week: "7 days",
    month: "This month",
    session: "Session",
    custom: "Dates",
    from: "From",
    to: "To",
  },
  showing: (a: number, b: number, n: number) => `${a}–${b} of ${n}`,
  prev: "Previous",
  next: "Next",
  search: "Name, adm. no. or receipt no.",
  export: "Export",
  print: "Print",

  receipts: {
    title: "Receipts",
    lede: (session: string, n: number) => `${session} · ${n} ${n === 1 ? "receipt" : "receipts"}`,
    collect: "Collect fee",
    printMenu: "Print",
    dayBook: (date: string) => `Day book for ${date}`,
    dayRoll: (mm: number) => `Day's totals only, ${mm}mm roll`,
    cheques: "Cheques waiting to clear",
    stats: {
      taken: "Taken",
      takenSub: (n: number) => `${n} ${n === 1 ? "receipt" : "receipts"} · before refunds`,
      waiting: "Waiting to clear",
      waitingSub: (n: number) => (n === 0 ? "Nothing waiting" : n === 1 ? "1 cheque or transfer" : `${n} cheques or transfers`),
      refunded: "Refunded",
      refundedSub: "from these receipts",
      byMode: "By mode",
    },
    tabs: { all: "All", pending: "Waiting to clear", cleared: "Cleared", undone: "Bounced or undone" },
    allModes: "All modes",
    cols: { date: "Date", receipt: "Receipt", student: "Student", for: "For", mode: "Mode", amount: "Amount", status: "Status" },
    status: { cleared: "Cleared", pending: "Waiting", bounced: "Bounced", reversed: "Reversed", cancelled: "Cancelled" } as Record<string, string>,
    late: (a: string) => `incl. ${a} late fee`,
    discount: (a: string) => `${a} off`,
    refunded: (a: string) => `${a} refunded`,
    lastSession: "Last session",
    oneOff: "Other charges",
    by: (name: string) => `by ${name}`,
    reprint: "Print receipt",
    openFees: "Open fee page",
    refund: "Refund…",
    more: "More",
    empty: "No receipts match.",
    emptyAll: "No receipts in this session yet.",
    csv: {
      file: (s: string) => `receipts-${s}.csv`,
      head: ["Date", "Receipt", "Adm. no.", "Student", "Class", "Section", "Months", "Mode", "Reference", "Bank", "Fees", "Late fee", "Discount", "Total", "Refunded", "Status", "Collected by"],
    },
  },

  ledger: {
    title: "Ledger",
    lede: (session: string) => `${session} · every rupee in and out, and every change to what's owed`,
    stats: {
      in: "Money in",
      out: "Money out",
      net: "Net",
      adjust: "Changes to what's owed",
      adjustSub: (n: number) => `${n} ${n === 1 ? "entry" : "entries"} · no money moved`,
    },
    kinds: { all: "Everything", cash: "Money in and out", adjust: "Changes to what's owed" },
    cols: { date: "Date", what: "What", student: "Student", receipt: "Receipt", in: "In", out: "Out", owed: "What's owed" },
    types: {
      fee_payment: "Payment",
      fee_refund: "Refund",
      late_fee_charged: "Late fee",
      concession_applied: "Concession",
      waiver_applied: "Waived",
      opening_balance: "Last session's dues",
      opening_balance_payment: "Paid last session's dues",
      advance_payment: "Paid ahead",
      cheque_bounce_charge: "Bounce charge",
      payment_cancelled: "Payment cancelled",
      security_deposit_received: "Deposit in",
      security_deposit_refunded: "Deposit back",
    } as Record<string, string>,
    school: "School",
    chart: "Money in, day by day",
    empty: "Nothing in the ledger for these dates.",
    csv: {
      file: (s: string) => `ledger-${s}.csv`,
      head: ["Date", "What", "Fee", "Student", "Class", "Receipt", "In", "Out", "What's owed", "Note"],
    },
  },
};

export type BooksCopyEn = typeof booksCopyEn;

export const booksCopy = pickCopy(booksCopyEn, booksCopyBn);

export type Range = "today" | "week" | "month" | "session" | "custom";

/** The from–to dates a range stands for. Session means no limit. */
export function rangeDates(range: Range, from: string | null, to: string | null): { from?: string; to?: string } {
  const today = todayIso();
  if (range === "today") return { from: today, to: today };
  if (range === "week") {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 6);
    return { from: d.toISOString().slice(0, 10), to: today };
  }
  if (range === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (range === "custom") return { from: from ?? undefined, to: to ?? undefined };
  return {};
}

/** Query-string state: read one key, write several, drop the page when filters change. */
export function useUrlState() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const set = useCallback(
    (next: Record<string, string | null>, keepPage = false) => {
      const q = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(next)) {
        if (v === null || v === "") q.delete(k);
        else q.set(k, v);
      }
      if (!keepPage) q.delete("page");
      const s = q.toString();
      router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );
  return { params, set };
}

export function RangePicker({
  range,
  from,
  to,
  onChange,
}: {
  range: Range;
  from: string | null;
  to: string | null;
  onChange: (next: Record<string, string | null>) => void;
}) {
  const r = booksCopy.range;
  const input = "h-[30px] rounded-lg border border-line-strong bg-card px-2 text-[12.5px] outline-none focus:border-primary";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Seg
        value={range}
        label={r.label}
        onChange={(v) => onChange({ range: v === "session" ? null : v, ...(v === "custom" ? { from: from ?? todayIso(), to: to ?? todayIso() } : { from: null, to: null }) })}
        options={(["today", "week", "month", "session", "custom"] as const).map((v) => ({ value: v, label: r[v] }))}
      />
      {range === "custom" ? (
        <span className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <input type="date" aria-label={r.from} value={from ?? ""} onChange={(e) => onChange({ from: e.target.value })} className={input} />
          –
          <input type="date" aria-label={r.to} value={to ?? ""} onChange={(e) => onChange({ to: e.target.value })} className={input} />
        </span>
      ) : null}
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  if (total === 0) return null;
  const last = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex items-center gap-2.5 border-t px-4 py-[11px] text-[13px] text-muted-foreground">
      {booksCopy.showing((page - 1) * pageSize + 1, Math.min(page * pageSize, total), total)}
      <div className="ml-auto flex gap-1.5">
        <button type="button" className={btn.secSm} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          {booksCopy.prev}
        </button>
        <button type="button" className={cn(btn.secSm)} disabled={page >= last} onClick={() => onPage(page + 1)}>
          {booksCopy.next}
        </button>
      </div>
    </div>
  );
}

export function rangeOf(value: string | null): Range {
  return value === "today" || value === "week" || value === "month" || value === "custom" ? value : "session";
}
