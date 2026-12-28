"use client";

import { isRepeatQuestion } from "@repo/contracts/fee-questions";
import { WhatsAppButton, WhatsAppIcon, useParentMessages } from "@/components/whatsapp";
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  MoreHorizontalIcon,
  PhoneIcon,
  PlusIcon,
  PrinterIcon,
  SearchIcon,
} from "lucide-react";
import { whatsappDigits, whatsappLink } from "@repo/contracts/whatsapp";
import Link from "@/components/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage, isConflict } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { fromPaise } from "@/lib/money";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { feesCopy } from "../copy";
import { initials, longDate, modeLabel, monthLong, monthShort, monthSpan, paise, printHtml, rupees, rupeesOf, shortDate } from "../format";
import { TodayCounter } from "../overview/overview-page";
import { StudentFeeDialog } from "../student/dialogs";
import { paidUpTo, useStudentFeeWrites, type Summary } from "../student/use-student-fees";
import { Card, CardHead, Mode, Skeleton, Tag, btn } from "../ui";
import { Shell } from "../student/dialogs";
import { allocate, dueNowKeys, keysCovering, parseRupees, quickAmounts, sum, typedRupees, type Group } from "./logic";
import { buildGroups, useOpenedToday, usePrintAfter, useStudentSearch, type Opened } from "./use-collect";

const t = feesCopy.collect;

/**
 * COLLECT FEE — the counter. Find the student, tick what they're paying for,
 * take the money. The left side is the account (what's owed, grouped by
 * month, oldest first); the right side is the payment, sticky, with the
 * Record button always in reach. Mockup: fees-desk.html#collect.
 */
export function CollectPage() {
  const params = useSearchParams();
  const router = useRouter();
  const studentId = params.get("student") ?? "";
  const dueId = params.get("due");
  const { has, scopeArgs, activeSession } = useActiveContext();
  const opened = useOpenedToday();
  const finderRef = useRef<HTMLInputElement>(null);

  const desk = trpc.fees.dashboard.desk.useQuery(
    { ...scopeArgs(), academicYearId: activeSession?.id ?? "" },
    { enabled: !studentId && has("fee_report:read") && Boolean(activeSession?.id), staleTime: 30 * 1000 },
  );
  const overview = trpc.fees.dashboard.overview.useQuery(
    { ...scopeArgs(), academicYearId: activeSession?.id ?? "" },
    { enabled: has("fee_report:read") && Boolean(activeSession?.id), staleTime: 30 * 1000 },
  );

  const pick = (id: string) => {
    router.replace(id ? `/fees/collect?student=${id}` : "/fees/collect", { scroll: false });
  };

  // "/" jumps to the search from anywhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest("input, textarea, [contenteditable]");
      if (e.key === "/" && !typing) {
        e.preventDefault();
        finderRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="pb-10">
      <div className="mt-2.5 mb-[22px] flex flex-wrap items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{t.lede}</p>
        </div>
        {overview.data ? (
          <Link href="/fees/receipts" className={cn(btn.ghost, "ml-auto")}>
            {t.today(overview.data.receiptsToday, rupees(overview.data.collectedToday))}
          </Link>
        ) : null}
      </div>

      {studentId ? (
        <Counter
          key={studentId}
          studentId={studentId}
          dueId={dueId}
          finder={<Finder inputRef={finderRef} onPick={pick} picked opened={opened} />}
          onPick={pick}
          onOpened={opened.remember}
          focusFinder={() => finderRef.current?.focus()}
        />
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div>
            <Finder inputRef={finderRef} onPick={pick} picked={false} opened={opened} autoFocus />
            <Card className="mt-3 px-6 py-12 text-center">
              <span className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-area-fees-tint text-area-fees">
                <SearchIcon className="size-5" aria-hidden />
              </span>
              <h2 className="font-heading text-xl font-semibold">{t.empty.title}</h2>
              <p className="mx-auto mt-1 max-w-sm text-[13.5px] text-muted-foreground">{t.empty.body}</p>
            </Card>
          </div>
          {has("fee_report:read") ? <TodayCounter today={desk.data?.today} className="hidden xl:block" /> : null}
        </div>
      )}
    </div>
  );
}

// ── Finder ──────────────────────────────────────────────────────────────────

function Finder({
  inputRef,
  onPick,
  picked,
  opened,
  autoFocus,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onPick: (id: string) => void;
  picked: boolean;
  opened: ReturnType<typeof useOpenedToday>;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const search = useStudentSearch(query);
  const rows = query.trim().length >= 2 ? (search.data?.rows ?? []) : [];

  const choose = (id: string) => {
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
    onPick(id);
  };

  return (
    <>
      <div className="relative">
        <label className="flex h-[52px] items-center gap-2.5 rounded-[14px] bg-card px-4 shadow-card focus-within:shadow-[0_0_0_1.5px_var(--primary),0_0_0_5px_rgb(15_122_68/0.12)]">
          <SearchIcon className="size-[18px] text-muted-foreground" aria-hidden />
          <input
            ref={inputRef}
            autoFocus={autoFocus}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              setActive(0);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => Math.min(i + 1, rows.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter" && rows[active]) {
                e.preventDefault();
                choose(rows[active]!.studentId);
              } else if (e.key === "Escape") {
                setQuery("");
                setOpen(false);
              }
            }}
            placeholder={t.find}
            aria-label={t.find}
            role="combobox"
            aria-expanded={open && rows.length > 0}
            className="flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
          />
          {picked ? <span className="text-xs text-faint">{t.findHint}</span> : <kbd className="rounded border px-1.5 text-xs text-faint">/</kbd>}
        </label>
        {open && query.trim().length >= 2 ? (
          <div className="absolute inset-x-0 top-[58px] z-30 overflow-hidden rounded-[14px] bg-popover shadow-pop" role="listbox">
            {rows.length === 0 ? (
              <p className="px-4 py-3 text-[13.5px] text-muted-foreground">{search.isFetching ? t.searching : t.noMatch(query.trim())}</p>
            ) : (
              rows.map((row, i) => (
                <button
                  key={row.studentId}
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(row.studentId)}
                  className={cn("flex w-full items-center gap-3 px-4 py-2.5 text-left", i === active && "bg-sunk")}
                >
                  <span className="grid size-8 place-items-center rounded-full bg-area-students-tint text-xs font-semibold text-area-students">{initials(row.studentName)}</span>
                  <span className="min-w-0 flex-1">
                    <b className="block truncate font-semibold">{row.studentName}</b>
                    <span className="text-[12.5px] text-muted-foreground">
                      {row.admissionNumber} · {[row.className, row.sectionName].filter(Boolean).join(" ")}
                    </span>
                  </span>
                  {paise(row.dueNow) > 0n ? (
                    <b className="text-[13px] font-semibold text-danger tabular-nums">{t.owes(rupees(row.dueNow))}</b>
                  ) : (
                    <span className="text-[12.5px] text-faint">{t.nothingOwed}</span>
                  )}
                </button>
              ))
            )}
          </div>
        ) : null}
      </div>
      {opened.list.length ? (
        <div className="mt-3 mb-3 flex flex-wrap items-center gap-2">
          <span className="mr-0.5 text-[12.5px] text-faint">{t.openedToday}</span>
          {opened.list.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => onPick(entry.id)}
              className="inline-flex h-[34px] items-center gap-2 rounded-full bg-card pr-3 pl-1.5 text-[13px] font-medium shadow-card hover:shadow-[0_0_0_1px_var(--line-strong)]"
            >
              <span className="grid size-6 place-items-center rounded-full bg-area-fees-tint text-[10px] font-semibold text-area-fees">{initials(entry.name)}</span>
              {entry.name} · {entry.where}
              {paise(entry.due) > 0n ? <small className="font-semibold text-danger">{rupees(entry.due)}</small> : null}
            </button>
          ))}
        </div>
      ) : (
        <div className="h-3" />
      )}
    </>
  );
}

// ── The counter for one student ─────────────────────────────────────────────

type ModeKey = "cash" | "upi" | "cheque" | "neft_rtgs" | "card" | "dd";
const MODES: ModeKey[] = ["cash", "upi", "cheque", "neft_rtgs", "card", "dd"];

function endOfMonth(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, "0")}`;
}

function Counter({
  studentId,
  dueId,
  finder,
  onPick,
  onOpened,
  focusFinder,
}: {
  studentId: string;
  dueId: string | null;
  finder: ReactNode;
  onPick: (id: string) => void;
  onOpened: (entry: Opened) => void;
  focusFinder: () => void;
}) {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const yearId = activeSession?.id ?? "";
  const utils = trpc.useUtils();
  const writes = useStudentFeeWrites();
  const can = {
    collect: has("fee_payment:create"),
    concession: has("fee_waiver:create"),
    manage: has("student_fee_assignment:update"),
    profile: has("student:read"),
  };

  const summary = trpc.fees.dashboard.student.useQuery(
    { ...scopeArgs(), academicYearId: yearId, studentId },
    { enabled: Boolean(yearId), staleTime: 15 * 1000, retry: false },
  );
  const guardians = trpc.guardian.list.useQuery(
    { ...scopeArgs(), id: studentId },
    { enabled: can.profile, staleTime: 5 * 60 * 1000, retry: false },
  );

  // Remember who was opened today, once their summary is in, and again after
  // a payment so the chip doesn't keep showing what they owed before.
  const rememberedFor = useRef<string | null>(null);
  useEffect(() => {
    const d = summary.data;
    const key = d ? `${studentId}:${d.totals.dueNow}` : null;
    if (!d || rememberedFor.current === key) return;
    rememberedFor.current = key;
    onOpened({
      id: studentId,
      name: d.student.name,
      where: [d.student.className, d.student.sectionName].filter(Boolean).join(" "),
      due: d.totals.dueNow,
    });
  }, [summary.data, studentId, onOpened]);

  if (summary.isPending) {
    return (
      <Layout finder={finder} pay={<Card className="h-[460px]" />}>
        <Card className="grid gap-3 p-5">
          <Skeleton className="h-12 w-72" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-40 w-full" />
        </Card>
      </Layout>
    );
  }
  if (summary.isError || !summary.data) {
    return (
      <Layout finder={finder} pay={null}>
        <Card className="p-6 text-muted-foreground">
          {summary.error?.data?.code === "NOT_FOUND" ? feesCopy.student.notFound : feesCopy.common.loadFailed}
        </Card>
      </Layout>
    );
  }

  const parent = (guardians.data ?? []).filter((g) => !g.endedOn).sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))[0] ?? null;
  return (
    <Desk
      data={summary.data}
      dueId={dueId}
      finder={finder}
      parent={parent}
      can={can}
      yearId={yearId}
      sessionStart={activeSession?.startDate ?? ""}
      sessionEnd={activeSession?.endDate ?? ""}
      onPick={onPick}
      focusFinder={focusFinder}
      refetch={async () => {
        await utils.fees.dashboard.student.invalidate();
      }}
      writes={writes}
    />
  );
}

function Layout({ finder, children, pay }: { finder: ReactNode; children: ReactNode; pay: ReactNode }) {
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0">
        {finder}
        {children}
      </div>
      {pay}
    </div>
  );
}

type Parent = { firstName: string; lastName: string | null; phone: string; relation: string } | null;

function Desk({
  data,
  dueId,
  finder,
  parent,
  can,
  yearId,
  sessionStart,
  sessionEnd,
  onPick,
  focusFinder,
  refetch,
  writes,
}: {
  data: Summary;
  dueId: string | null;
  finder: ReactNode;
  parent: Parent;
  can: { collect: boolean; concession: boolean; manage: boolean; profile: boolean };
  yearId: string;
  sessionStart: string;
  sessionEnd: string;
  onPick: (id: string) => void;
  focusFinder: () => void;
  refetch: () => Promise<void>;
  writes: ReturnType<typeof useStudentFeeWrites>;
}) {
  const { scopeArgs } = useActiveContext();
  const utils = trpc.useUtils();
  const today = todayIso();
  const groups = useMemo(() => buildGroups(data, today), [data, today]);

  // Which "ahead" months show: the next one by default, all after Pay the rest of the year.
  const [aheadShown, setAheadShown] = useState(1);
  const ahead = groups.filter((g) => g.state === "ahead");
  const visible = [...groups.filter((g) => g.state !== "ahead"), ...ahead.slice(0, aheadShown)];

  const initialTicked = () => {
    if (dueId) {
      const at = groups.findIndex((g) => g.items.some((i) => i.id === dueId));
      if (at >= 0) return new Set(groups.slice(0, at + 1).map((g) => g.key));
    }
    return new Set(dueNowKeys(groups));
  };
  const [ticked, setTicked] = useState<Set<string>>(initialTicked);
  const tickedBalance = sum(visible.filter((g) => ticked.has(g.key)).map((g) => g.balance));
  const [amountText, setAmountText] = useState(() => typedRupees(tickedBalance));
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<ModeKey>("cash");
  // The day the money came in, when it wasn't today; "" while a date is half typed.
  const [paidOn, setPaidOn] = useState<string | null>(null);
  const [datePicking, setDatePicking] = useState(false);
  const paymentDate = paidOn ?? today;
  const [ref, setRef] = useState("");
  const [bank, setBank] = useState("");
  const [chequeDate, setChequeDate] = useState("");
  const [given, setGiven] = useState("");
  const [discountOn, setDiscountOn] = useState(false);
  const [discountText, setDiscountText] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [forgive, setForgive] = useState(false);
  const [note, setNote] = useState("");
  const [printAfter, setPrintAfter] = usePrintAfter();
  const [busy, setBusy] = useState<string | null>(null);
  // The server asking whether the same amount is meant twice.
  const [repeated, setRepeated] = useState<string | null>(null);
  // `before` is the summary the payment was taken against; the card waits for a
  // newer one before it says what is still due, so it never shows the old balance.
  const [done, setDone] = useState<null | { receipt: string; id: string; total: string; mode: string; pending: boolean; date: string; before: Summary; reloaded: boolean }>(null);
  const [queued, setQueued] = useState<{ id: string; first: string } | null>(null);
  const [charging, setCharging] = useState(false);
  const attempt = useRef<string>(crypto.randomUUID());

  const amount = parseRupees(amountText) ?? -1n;
  const discount = discountOn ? (parseRupees(discountText) ?? -1n) : 0n;
  const overDiscount = discount < 0n || discount > (amount > 0n ? amount : 0n);
  const result = allocate(visible, ticked, amount > 0n && !overDiscount ? amount - discount : 0n, overDiscount ? 0n : discount);
  // A discount comes off this session's fees only, so one bigger than the fees
  // being paid has nowhere to go: the receipt would be for more than the screen says.
  const strandedDiscount = result.discountLeft > 0n;
  const badDiscount = overDiscount || strandedDiscount;
  const dueAllocs = result.allocations.filter((a) => a.item.kind === "due" && a.amount > 0n);
  const prevAllocs = result.allocations.filter((a) => a.item.kind === "prev" && a.amount > 0n);
  const discounts = result.allocations.filter((a) => a.discount > 0n);

  const quote = trpc.fees.payment.quote.useQuery(
    {
      ...scopeArgs(),
      data: {
        studentId: data.student.id,
        academicYearId: yearId,
        // The late fee follows the day it was paid.
        paymentDate,
        allocations: dueAllocs.map((a) => ({ installmentId: a.item.id, amount: fromPaise(a.amount) })),
      },
    },
    { enabled: can.collect && dueAllocs.length > 0 && paymentDate !== "" && !done, staleTime: 10 * 1000, placeholderData: (prev) => prev, retry: false },
  );
  // Until the late fee for exactly these months is in, the total isn't known.
  const quoting = dueAllocs.length > 0 && (quote.isPlaceholderData || !quote.data);
  const lateQuoted = dueAllocs.length ? paise(quote.data?.lateFeeAmount ?? "0") : 0n;
  const late = forgive ? 0n : lateQuoted;
  // Over-typed money isn't fees: the summary shows only what the ticked months
  // can take (the excess is flagged under the amount box and blocks saving).
  const fees = amount > 0n ? amount - (result.excess > 0n ? result.excess : 0n) : 0n;
  const total = fees - (badDiscount ? 0n : discount) + late;

  const dueNowTotal = paise(data.totals.dueNow);
  const paidTowardNow = sum(
    result.allocations
      .filter((a) => a.item.kind === "prev" || (a.item.dueDate ?? "") <= endOfMonth(today.slice(0, 7)))
      .map((a) => a.amount + a.discount),
  );
  const stillDue = dueNowTotal - paidTowardNow;

  const modeNeeds =
    mode === "cheque" ? !(ref.trim() && bank.trim()) : mode === "dd" ? !(ref.trim() && bank.trim()) : false;
  const blocked =
    !can.collect ||
    amount <= 0n ||
    result.excess > 0n ||
    badDiscount ||
    (discountOn && discount > 0n && discountReason.trim().length < 1) ||
    modeNeeds ||
    paymentDate === "" ||
    quoting ||
    total <= 0n ||
    busy !== null;

  const setTickedAndAmount = (next: Set<string>) => {
    setTicked(next);
    setAmountText(typedRupees(sum(visible.filter((g) => next.has(g.key)).map((g) => g.balance))));
  };
  const onType = (text: string) => {
    setAmountText(text);
    const value = parseRupees(text);
    if (value !== null && value > 0n) setTicked(new Set(keysCovering(visible, value)));
  };

  /** Makes dues up to `through` exist (they're made month by month), then shows them. */
  const makeDuesThrough = async (through: string, showAll: boolean) => {
    if (!data.feeRecord) return;
    setBusy("dues");
    try {
      await utils.client.fees.assignment.generateInstallments.mutate({ ...scopeArgs(), id: data.feeRecord.id, through });
      await refetch();
      if (showAll) setAheadShown(99);
      else setAheadShown((n) => n + 1);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  // After a refetch adds months, tick what Pay ahead / Pay the rest asked for.
  const pendingTick = useRef<"next" | "all" | null>(null);
  useEffect(() => {
    if (!pendingTick.current) return;
    const keys = new Set(ticked);
    if (pendingTick.current === "all") for (const g of visible) keys.add(g.key);
    else {
      const next = visible.find((g) => !keys.has(g.key));
      if (next) keys.add(next.key);
    }
    pendingTick.current = null;
    setTickedAndAmount(keys);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, aheadShown]);

  const lastVisibleMonth = visible.at(-1)?.month ?? today.slice(0, 7);
  // Only a month that still asks for something: one already paid, or that the
  // plan doesn't charge, isn't offered.
  const from = lastVisibleMonth < today.slice(0, 7) ? today.slice(0, 7) : lastVisibleMonth;
  const nextAheadMonth =
    ahead[aheadShown]?.month ??
    data.months.find((m) => m.month > from && (paise(m.planned) > 0n || paise(m.balance) > 0n))?.month ??
    null;
  const canPayAhead = Boolean(data.feeRecord) && nextAheadMonth !== null;

  const payAhead = async () => {
    if (!nextAheadMonth) return;
    pendingTick.current = "next";
    if (ahead[aheadShown]) setAheadShown((n) => n + 1);
    else await makeDuesThrough(endOfMonth(nextAheadMonth), false);
  };
  const payRest = async () => {
    pendingTick.current = "all";
    if (sessionEnd) await makeDuesThrough(sessionEnd, true);
    else setAheadShown(99);
  };

  const record = async (sure = false) => {
    if (blocked || (repeated && !sure)) return;
    setRepeated(null);
    setBusy("record");
    try {
      const payment = await utils.client.fees.payment.record.mutate({
        ...scopeArgs(),
        data: {
          studentId: data.student.id,
          academicYearId: yearId,
          paymentDate,
          paymentMode: mode,
          allocations: dueAllocs.map((a) => ({ installmentId: a.item.id, amount: fromPaise(a.amount) })),
          openingBalanceAllocations: prevAllocs.map((a) => ({ openingBalanceId: a.item.id, amount: fromPaise(a.amount) })),
          discounts: discounts.length ? discounts.map((a) => ({ installmentId: a.item.id, amount: fromPaise(a.discount) })) : undefined,
          discountReason: discounts.length ? discountReason.trim() : undefined,
          waiveLateFee: forgive && lateQuoted > 0n ? true : undefined,
          expectedTotal: fromPaise(total),
          askIfRepeated: sure ? undefined : true,
          transactionReference: ref.trim() || null,
          bankName: bank.trim() || null,
          chequeDate: mode === "cheque" && chequeDate ? chequeDate : null,
          remarks: note.trim() || null,
          clientReference: attempt.current,
        },
      });
      attempt.current = crypto.randomUUID();
      setDone({
        receipt: payment.receiptNumber,
        id: payment.id,
        total: payment.totalAmount ?? payment.amount,
        mode: payment.paymentMode,
        pending: payment.paymentStatus === "pending",
        date: paymentDate,
        before: data,
        reloaded: false,
      });
      // An old date must never carry over to the next payment.
      setPaidOn(null);
      setDatePicking(false);
      await writes.refresh();
      // Says the reload is over even when nothing changed (see DonePanel).
      void utils.fees.dashboard.student
        .fetch({ ...scopeArgs(), academicYearId: yearId, studentId: data.student.id }, { staleTime: 0 })
        .then(() => setDone((d) => (d?.id === payment.id ? { ...d, reloaded: true } : d)))
        .catch(() => undefined);
      if (printAfter) void printReceipt(payment.id);
    } catch (error) {
      if (isConflict(error) && error instanceof Error && isRepeatQuestion(error.message)) {
        attempt.current = crypto.randomUUID();
        setRepeated(errorMessage(error));
        // The page may not show that receipt yet.
        await writes.refresh();
        return;
      }
      toast.error(errorMessage(error));
      // The server refused this one, so the next press is a new payment. After a
      // lost reply the reference stays: the first may have been saved.
      if (isConflict(error)) attempt.current = crypto.randomUUID();
      // A refusal usually means the dues changed under this screen (paid in
      // another tab or on a phone); reload so staff see what is left.
      void utils.fees.payment.quote.invalidate();
      await writes.refresh();
    } finally {
      setBusy(null);
    }
  };

  const printReceipt = async (id: string) => {
    try {
      const doc = await utils.fees.document.receipt.fetch({ ...scopeArgs(), id });
      printHtml(doc.html, () => toast.error(feesCopy.common.popupBlocked));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const next = () => {
    if (queued) onPick(queued.id);
    else {
      onPick("");
      setTimeout(focusFinder, 50);
    }
  };

  // Ctrl+Enter records; N moves on once it's done.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !done) {
        e.preventDefault();
        void record();
      }
      const typing = (e.target as HTMLElement | null)?.closest("input, textarea");
      if (done && !typing && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const s = data.student;
  const parentName = parent ? [parent.firstName, parent.lastName].filter(Boolean).join(" ") : null;
  const { m, school } = useParentMessages();
  const relation = parent ? parent.relation.charAt(0).toUpperCase() + parent.relation.slice(1).replace(/_/g, " ") : "";
  const oldest = groups.find((g) => g.state === "overdue");
  const nowKey = today.slice(0, 7);

  const account = (
    <Card>
      <div className="flex flex-wrap items-center gap-3.5 px-[18px] py-4">
        <span className="grid size-12 place-items-center rounded-[14px] bg-area-students-tint font-heading text-base font-semibold text-area-students">{initials(s.name)}</span>
        <div className="min-w-0">
          <b className="block font-heading text-[22px] leading-[1.1] font-semibold tracking-[-0.01em]">{s.name}</b>
          <div className="mt-[3px] text-[13px] text-muted-foreground">
            {[
              s.admissionNumber,
              [s.className, s.sectionName].filter(Boolean).join(" "),
              s.rollNumber ? t.who.roll(s.rollNumber) : null,
              parentName ? `${relation} ${parentName}` : null,
              parent?.phone ?? null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {oldest ? (
            <Tag tone="cri" dot>
              {oldest.dueDate ? feesCopy.student.overdueSince(shortDate(oldest.dueDate)) : feesCopy.student.year.overdue}
            </Tag>
          ) : null}
          {parent?.phone ? (
            <a href={`tel:${parent.phone}`} className={btn.secSm}>
              <PhoneIcon aria-hidden />
              {t.who.call}
            </a>
          ) : null}
          <WhatsAppButton
            look="labelled"
            digits={parent ? whatsappDigits(parent) : null}
            name={parent?.firstName ?? ""}
            why={data.held && paise(data.totals.dueNow) > 0n ? feesCopy.dues.settling.wait : undefined}
            text={
              paise(data.totals.dueNow) > 0n
                ? m?.dues({ parent: parentName, child: data.student.name, school, amount: data.totals.dueNow, since: oldest?.dueDate })
                : m?.hello({ parent: parentName, child: data.student.name, school })
            }
          />
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className={btn.iconSm} aria-label={t.who.more} />}>
              <MoreHorizontalIcon aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem render={<Link href={`/fees/students/${s.id}`} />}>{t.who.feePage}</DropdownMenuItem>
              {can.profile ? <DropdownMenuItem render={<Link href={`/students/${s.id}`} />}>{t.who.profile}</DropdownMenuItem> : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-1 px-[18px] pb-4">
        {data.months.map((m) => {
          const part = paise(m.paid) > 0n && paise(m.balance) > 0n;
          const look =
            m.state === "paid"
              ? "bg-present"
              : part
                ? "bg-[linear-gradient(90deg,var(--present)_50%,#E0574B_50%)]"
                : m.state === "overdue"
                  ? "bg-[#E0574B]"
                  : m.state === "due"
                    ? "bg-[#F0B45A]"
                    : m.state === "upcoming" || m.state === "planned"
                      ? "bg-[repeating-linear-gradient(135deg,var(--neutral-tint)_0_4px,#E4E7EC_4px_8px)]"
                      : "bg-neutral-tint";
          return (
            <div key={m.month} className="text-center" title={`${monthLong(m.month)}: ${m.state === "none" ? feesCopy.student.year.noFee : m.state === "planned" ? `${rupees(m.planned)} · ${feesCopy.student.year.notBilled}` : rupees(m.balance)}`}>
              <i className={cn("block h-2 rounded", look)} aria-hidden />
              <span className={cn("mt-1 block text-[11px] font-medium text-faint", m.month === nowKey && "font-semibold text-foreground")}>
                {monthShort(m.month).charAt(0)}
              </span>
            </div>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <p className="border-t px-[18px] py-6 text-[13.5px] text-muted-foreground">{data.feeRecord ? t.noDues : t.noPlan}</p>
      ) : (
        visible.map((group) => (
          <DueGroup
            key={group.key}
            group={group}
            on={ticked.has(group.key)}
            open={open.has(group.key)}
            previousFrom={data.previousDues[0]?.description ?? null}
            cover={result.covers.find((c) => c.group.key === group.key) ?? null}
            onTick={() => {
              const nextSet = new Set(ticked);
              if (nextSet.has(group.key)) nextSet.delete(group.key);
              else nextSet.add(group.key);
              setTickedAndAmount(nextSet);
            }}
            onOpen={() => {
              const nextSet = new Set(open);
              if (nextSet.has(group.key)) nextSet.delete(group.key);
              else nextSet.add(group.key);
              setOpen(nextSet);
            }}
          />
        ))
      )}

      <div className="flex flex-wrap gap-2 border-t px-[18px] pt-3 pb-4">
        {canPayAhead && nextAheadMonth ? (
          <button type="button" className={btn.secSm} onClick={() => void payAhead()} disabled={busy !== null}>
            <PlusIcon aria-hidden />
            {t.payAhead(monthShort(nextAheadMonth))}
          </button>
        ) : null}
        {canPayAhead && sessionEnd ? (
          <button type="button" className={btn.secSm} onClick={() => void payRest()} disabled={busy !== null}>
            {busy === "dues" ? <Spinner /> : null}
            {busy === "dues" ? t.makingDues : t.restOfYear}
          </button>
        ) : null}
        {can.manage ? (
          <button type="button" className={btn.secSm} onClick={() => setCharging(true)}>
            <PlusIcon aria-hidden />
            {t.addCharge}
          </button>
        ) : null}
        <span className="flex-1" />
        <Link href={`/fees/students/${s.id}`} className={btn.ghostSm}>
          {t.openFeePage}
          <ArrowRightIcon aria-hidden />
        </Link>
      </div>
    </Card>
  );

  const siblings = data.siblings;
  const history = data.payments.slice(0, 3);

  const pay = (
    <Card className="xl:sticky xl:top-[76px] xl:max-h-[calc(100vh-92px)] xl:overflow-auto [scrollbar-width:thin]">
      {done ? (
        <DonePanel
          done={done}
          data={data}
          parentWhatsapp={parent ? whatsappDigits(parent) : null}
          parentName={parentName}
          queued={queued}
          onPrint={() => void printReceipt(done.id)}
          onNext={next}
        />
      ) : (
        <>
          <Section>
            <Label right={null}>{t.pay.amount}</Label>
            <label className="flex h-[54px] items-center rounded-xl bg-card px-3.5 shadow-[inset_0_0_0_1px_var(--line-strong)] focus-within:shadow-[inset_0_0_0_1.5px_var(--primary),0_0_0_4px_rgb(15_122_68/0.12)]">
              <span className="mr-1.5 font-heading text-2xl text-faint">₹</span>
              <input
                value={amountText}
                onChange={(e) => onType(e.target.value)}
                inputMode="decimal"
                aria-label={t.pay.amount}
                className="w-full bg-transparent font-heading text-[28px] font-medium tracking-[-0.01em] tabular-nums outline-none"
              />
            </label>
            <div className="mt-2 grid grid-cols-4 gap-1">
              {quickAmounts(groups.filter((g) => g.state !== "ahead")).map((q) => (
                <button
                  key={q.key}
                  type="button"
                  onClick={() => onType(typedRupees(q.amount))}
                  className="h-9 rounded-lg px-0.5 text-[11.5px] leading-[1.15] font-semibold whitespace-nowrap text-ink-2 shadow-[inset_0_0_0_1px_var(--line-strong)] hover:text-primary-strong hover:shadow-[inset_0_0_0_1px_var(--primary)]"
                >
                  {q.label === "old" ? t.pay.quick.old : q.label === "all" ? t.pay.quick.all : t.pay.quick.upTo(monthShort(q.month!))}
                  <br />
                  {rupeesOf(q.amount)}
                </button>
              ))}
            </div>
            <div className={cn("mt-2.5 rounded-[10px] px-[11px] py-[9px] text-[12.5px]", result.excess > 0n ? "bg-caution-tint text-caution" : "bg-sunk text-muted-foreground")}>
              {result.excess > 0n ? (
                t.pay.tooMuch
              ) : (
                <>
                  {t.pay.covers}
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {result.covers.length === 0 ? (
                      <span className="rounded-md bg-card px-[7px] leading-[22px] font-medium text-ink-2 shadow-[0_0_0_1px_var(--border)]">{t.pay.nothing}</span>
                    ) : (
                      result.covers.map((c) => {
                        const label = c.group.month ? monthShort(c.group.month) : t.pay.quick.old;
                        return (
                          <span
                            key={c.group.key}
                            className={cn(
                              "rounded-md px-[7px] leading-[22px] font-medium",
                              c.full ? "bg-card text-ink-2 shadow-[0_0_0_1px_var(--border)]" : "bg-caution-tint text-caution shadow-[0_0_0_1px_#F0B45A]",
                            )}
                          >
                            {c.full ? label : t.pay.part(label, rupeesOf(c.taken), rupeesOf(c.group.balance))}
                          </span>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          </Section>

          <Section>
            <Label
              right={
                datePicking ? (
                  <input
                    type="date"
                    autoFocus
                    max={today}
                    value={paymentDate}
                    onChange={(e) => setPaidOn(e.target.value)}
                    onBlur={() => {
                      if (!paidOn || paidOn === today) setPaidOn(null);
                      setDatePicking(false);
                    }}
                    aria-label={t.pay.date}
                    className="h-7 rounded-lg border border-line-strong bg-card px-2 text-[12.5px] font-medium text-foreground outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15"
                  />
                ) : (
                  <span className="font-medium">
                    {paidOn ? t.pay.paidOn(longDate(paidOn)) : t.pay.paidToday} ·{" "}
                    <button type="button" className={btn.link} onClick={() => setDatePicking(true)}>
                      {t.pay.changeDate}
                    </button>
                  </span>
                )
              }
            >
              {t.pay.paidBy}
            </Label>
            <div className="grid grid-cols-3 gap-1.5">
              {MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  className={cn(
                    "h-9 rounded-[9px] text-[13px] font-semibold text-ink-2 shadow-[inset_0_0_0_1px_var(--line-strong)] hover:shadow-[inset_0_0_0_1px_rgb(16_24_40/0.24)]",
                    mode === m && "bg-foreground text-white shadow-none hover:shadow-none",
                  )}
                >
                  {t.pay.modes[m]}
                </button>
              ))}
            </div>
            <ModeFields mode={mode} refValue={ref} setRef={setRef} bank={bank} setBank={setBank} chequeDate={chequeDate} setChequeDate={setChequeDate} />
            {mode === "cash" ? (
              <div className="mt-2.5 grid grid-cols-[auto_1fr_auto_auto] items-center gap-2 rounded-[10px] bg-sunk px-2.5 py-2 text-[12.5px] text-muted-foreground">
                <span>{t.pay.given}</span>
                <label className="flex h-[30px] items-center gap-1 rounded-lg bg-card px-2 text-faint shadow-[inset_0_0_0_1px_var(--line-strong)]">
                  ₹
                  <input
                    value={given}
                    onChange={(e) => setGiven(e.target.value)}
                    inputMode="decimal"
                    aria-label={t.pay.given}
                    placeholder={typedRupees(total > 0n ? total : 0n)}
                    className="w-full bg-transparent font-semibold text-foreground outline-none placeholder:font-normal placeholder:text-faint"
                  />
                </label>
                <span>{t.pay.giveBack}</span>
                {(() => {
                  const g = parseRupees(given);
                  if (!given || g === null) return <b className="font-heading text-lg font-medium text-faint">—</b>;
                  const back = g - total;
                  return back >= 0n ? (
                    <b className="font-heading text-lg font-medium text-primary-strong">{rupeesOf(back)}</b>
                  ) : (
                    <b className="font-heading text-lg font-medium text-danger">{t.pay.short(rupeesOf(-back))}</b>
                  );
                })()}
              </div>
            ) : null}
          </Section>

          <Section>
            <div className="grid gap-[7px] text-[13.5px]">
              <Row label={t.pay.fees} value={rupeesOf(fees)} />
              <Row
                label={
                  <span className="flex items-center gap-2">
                    {lateQuoted > 0n ? t.pay.late : t.pay.lateNone}
                    {lateQuoted > 0n && can.concession ? (
                      <button type="button" className="text-xs font-semibold text-primary-strong" onClick={() => setForgive((v) => !v)}>
                        {forgive ? t.pay.chargeIt : t.pay.forgive}
                      </button>
                    ) : null}
                  </span>
                }
                value={lateQuoted > 0n ? <span className={forgive ? "text-faint line-through" : ""}>{rupeesOf(lateQuoted)}</span> : <span className="text-faint">—</span>}
              />
              {can.concession ? (
                discountOn ? (
                  <div className="grid gap-1.5 rounded-[10px] bg-sunk p-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">{t.pay.discountAmount}</span>
                      <label className="ml-auto flex h-[30px] w-28 items-center gap-1 rounded-lg bg-card px-2 text-faint shadow-[inset_0_0_0_1px_var(--line-strong)]">
                        <span className="shrink-0 whitespace-nowrap">−₹</span>
                        <input
                          value={discountText}
                          onChange={(e) => setDiscountText(e.target.value)}
                          inputMode="decimal"
                          aria-label={t.pay.discountAmount}
                          className="w-full min-w-0 bg-transparent text-right font-semibold text-foreground outline-none"
                        />
                      </label>
                    </div>
                    <input
                      value={discountReason}
                      onChange={(e) => setDiscountReason(e.target.value)}
                      maxLength={255}
                      placeholder={`${t.pay.discountReason} — ${t.pay.discountReasonHint}`}
                      aria-label={t.pay.discountReason}
                      className="h-[30px] rounded-lg bg-card px-2 text-[13px] shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none focus:shadow-[inset_0_0_0_1.5px_var(--primary)]"
                    />
                    <button
                      type="button"
                      className="justify-self-start text-xs font-semibold text-muted-foreground hover:text-foreground"
                      onClick={() => {
                        setDiscountOn(false);
                        setDiscountText("");
                        setDiscountReason("");
                      }}
                    >
                      {t.pay.removeDiscount}
                    </button>
                  </div>
                ) : (
                  <Row
                    label={
                      <button type="button" className={btn.link} onClick={() => setDiscountOn(true)}>
                        {t.pay.discount}
                      </button>
                    }
                    value={<span className="text-faint">—</span>}
                  />
                )
              ) : null}
              {paidOn && paidOn !== today ? <Row label={t.pay.date} value={longDate(paidOn)} /> : null}
              <div className="mt-0.5 flex items-center justify-between border-t border-line-strong pt-[9px] text-[15px] font-semibold">
                <span>{t.pay.toCollect}</span>
                <b className="font-heading text-2xl font-medium tabular-nums">{rupeesOf(total > 0n ? total : 0n)}</b>
              </div>
              <Row label={t.pay.after} value={stillDue > 0n ? rupeesOf(stillDue) : <span className="text-faint">{t.pay.afterNothing}</span>} small />
            </div>
          </Section>

          <div className="sticky bottom-0 z-[2] border-t bg-card px-[18px] py-3.5 shadow-[0_-8px_16px_-12px_rgb(16_24_40/0.18)]">
            <label className="flex cursor-pointer items-center gap-2.5 py-1 text-[13px] text-ink-2">
              <input type="checkbox" className="peer sr-only" checked={printAfter} onChange={(e) => setPrintAfter(e.target.checked)} />
              <span className="relative h-[18px] w-8 flex-none rounded-full bg-[#D0D5DD] transition-colors peer-checked:bg-primary after:absolute after:top-0.5 after:left-0.5 after:size-3.5 after:rounded-full after:bg-white after:transition-[left] peer-checked:after:left-4 peer-focus-visible:ring-2 peer-focus-visible:ring-ring/40" aria-hidden />
              {t.pay.printAfter}
            </label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              placeholder={t.pay.note}
              aria-label={t.pay.note}
              className="mt-1.5 h-9 w-full rounded-[9px] border border-line-strong bg-card px-2.5 text-[13.5px] outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15"
            />
            <button type="button" className={cn(btn.pri, "mt-3 h-[46px] w-full rounded-xl text-[15px]")} disabled={blocked} onClick={() => void record()}>
              {busy === "record" ? <Spinner /> : null}
              {busy === "record" ? t.pay.saving : t.pay.take(rupeesOf(total > 0n ? total : 0n), t.pay.how[mode] ?? "")}
              <kbd className="ml-1 rounded border border-transparent bg-white/20 px-1.5 text-[11px] font-semibold">Ctrl ↵</kbd>
            </button>
            {modeNeeds ? <p className="mt-1.5 text-center text-xs text-caution">{t.pay.needCheque}</p> : null}
            {strandedDiscount ? <p className="mt-1.5 text-center text-xs text-caution">{t.pay.discountTooBig}</p> : null}
            {quoting && quote.isError ? (
              <button type="button" className={cn(btn.link, "mx-auto mt-1.5 block text-xs")} onClick={() => void quote.refetch()}>
                {t.pay.quoteFailed}
              </button>
            ) : null}
          </div>
        </>
      )}
    </Card>
  );

  return (
    <>
      {repeated ? (
        <Shell
          title={t.pay.again.title}
          body={repeated}
          confirm={t.pay.again.confirm}
          pending={busy === "record"}
          onClose={() => setRepeated(null)}
          onSubmit={() => void record(true)}
        />
      ) : null}
      <Layout finder={finder} pay={pay}>
        {account}
        {siblings.length ? (
          <div className="mt-3 grid gap-2">
            {siblings.map((sib) => (
              <div key={sib.id} className="flex items-center gap-3 rounded-[14px] bg-area-staff-tint px-3.5 py-3 text-[13.5px] shadow-[0_0_0_1px_rgb(105_65_198/0.12)]">
                <span className="grid size-8 place-items-center rounded-full bg-card text-xs font-semibold text-area-staff">{initials(sib.name)}</span>
                <div className="min-w-0">
                  <b className="font-semibold">{sib.name}</b> {t.sibling.alsoTail} ·{" "}
                  {[sib.className, sib.sectionName].filter(Boolean).join(" ")} · {t.sibling.same(sib.parentName)}
                  <div className="text-[12.5px] text-muted-foreground">{paise(sib.dueNow) > 0n ? t.sibling.owes(rupees(sib.dueNow)) : t.sibling.paidUp}</div>
                </div>
                {paise(sib.dueNow) > 0n ? (
                  <button
                    type="button"
                    className={cn(btn.secSm, "ml-auto", queued?.id === sib.id && "border-primary text-primary-strong")}
                    onClick={() => (done ? onPick(sib.id) : setQueued(queued?.id === sib.id ? null : { id: sib.id, first: sib.name.split(" ")[0]! }))}
                  >
                    {queued?.id === sib.id ? <CheckIcon aria-hidden /> : null}
                    {t.sibling.next(sib.name.split(" ")[0]!)}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
        <Card className="mt-3 pb-1.5">
          <CardHead
            title={t.history.title}
            meta={t.history.meta}
            right={
              data.payments.length > history.length ? (
                <Link href={`/fees/students/${s.id}`} className={cn(btn.link, "text-[12.5px]")}>
                  {t.history.all(data.payments.length)}
                </Link>
              ) : null
            }
            className="pb-1.5"
          />
          {history.length === 0 ? <p className="px-[18px] py-3 text-[13px] text-faint">{t.history.none}</p> : null}
          {history.map((p) => (
            <div key={p.id} className="grid grid-cols-[70px_90px_1fr_1.4fr_36px] items-center gap-2.5 px-[18px] py-2 text-[13px] hover:bg-sunk">
              <span className="justify-self-start">
                <Mode>{modeLabel(p.paymentMode)}</Mode>
              </span>
              <b className={cn("font-semibold tabular-nums", (p.paymentStatus === "bounced" || p.paymentStatus === "reversed" || p.paymentStatus === "cancelled") && "text-faint line-through")}>
                {rupees(p.totalAmount ?? p.amount)}
              </b>
              <span className="truncate">{[p.coversPrevious ? feesCopy.student.payments.lastSession : null, monthSpan(p.coverMonths) || null].filter(Boolean).join(", ") || feesCopy.student.payments.oneOff}</span>
              <span className="truncate text-faint">
                {p.receiptNumber} · {shortDate(p.paymentDate)}
              </span>
              <button type="button" className={btn.iconSm} title={t.history.reprint} aria-label={t.history.reprint} onClick={() => void printReceipt(p.id)}>
                <PrinterIcon aria-hidden />
              </button>
            </div>
          ))}
        </Card>
      </Layout>
      {charging ? (
        <StudentFeeDialog state={{ kind: "charge" }} data={data} yearId={yearId} sessionStart={sessionStart} onClose={() => setCharging(false)} />
      ) : null}
    </>
  );
}

function Section({ children }: { children: ReactNode }) {
  return <div className="border-t px-[18px] py-3.5 first:border-t-0">{children}</div>;
}

function Label({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-[7px] flex items-center text-xs font-semibold text-muted-foreground">
      {children}
      {right ? <span className="ml-auto">{right}</span> : null}
    </div>
  );
}

function Row({ label, value, small }: { label: ReactNode; value: ReactNode; small?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between", small && "text-[12.5px]")}>
      <span className="text-muted-foreground">{label}</span>
      <b className="font-semibold tabular-nums">{value}</b>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="mt-2.5 flex flex-col gap-[5px]">
      <span className="text-xs font-semibold text-ink-2">{label}</span>
      {children}
    </label>
  );
}

const inputCls =
  "h-9 rounded-[9px] border border-line-strong bg-card px-2.5 text-[13.5px] outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15";

function ModeFields({
  mode,
  refValue,
  setRef,
  bank,
  setBank,
  chequeDate,
  setChequeDate,
}: {
  mode: ModeKey;
  refValue: string;
  setRef: (v: string) => void;
  bank: string;
  setBank: (v: string) => void;
  chequeDate: string;
  setChequeDate: (v: string) => void;
}) {
  const f = t.pay.fields;
  const note = t.pay.modeNote[mode];
  const refInput = (label: string, placeholder?: string) => (
    <Field label={label}>
      <input className={inputCls} value={refValue} onChange={(e) => setRef(e.target.value)} placeholder={placeholder} maxLength={150} />
    </Field>
  );
  return (
    <>
      {mode === "upi" ? refInput(f.upiRef, f.upiHint) : null}
      {mode === "cheque" ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            {refInput(f.chequeNo)}
            <Field label={f.chequeDate}>
              <input type="date" className={inputCls} value={chequeDate} onChange={(e) => setChequeDate(e.target.value)} />
            </Field>
          </div>
          <Field label={f.bank}>
            <input className={inputCls} value={bank} onChange={(e) => setBank(e.target.value)} maxLength={100} />
          </Field>
        </>
      ) : null}
      {mode === "neft_rtgs" ? refInput(f.utr) : null}
      {mode === "card" ? refInput(f.cardRef) : null}
      {mode === "dd" ? (
        <div className="grid grid-cols-2 gap-2">
          {refInput(f.ddNo)}
          <Field label={f.bank}>
            <input className={inputCls} value={bank} onChange={(e) => setBank(e.target.value)} maxLength={100} />
          </Field>
        </div>
      ) : null}
      {note ? <p className="mt-1.5 text-xs text-muted-foreground">{note}</p> : null}
    </>
  );
}

function DueGroup({
  group,
  on,
  open,
  previousFrom,
  cover,
  onTick,
  onOpen,
}: {
  group: Group;
  on: boolean;
  open: boolean;
  previousFrom: string | null;
  cover: { taken: bigint; full: boolean } | null;
  onTick: () => void;
  onOpen: () => void;
}) {
  const g = t.groups;
  const title = group.month ? monthLong(group.month) : g.previous;
  const note = !group.month
    ? previousFrom || g.previousNoteBare
    : group.state === "overdue"
      ? g.overdue(shortDate(group.dueDate))
      : group.state === "due"
        ? g.due(shortDate(group.dueDate))
        : g.ahead;
  const part = cover && !cover.full;
  return (
    <div className="border-t">
      <div className="flex items-center gap-3 px-[18px] py-3 hover:bg-sunk">
        <button
          type="button"
          role="checkbox"
          aria-checked={on}
          aria-label={g.tick(title)}
          onClick={onTick}
          className={cn(
            "grid size-[17px] flex-none place-items-center rounded-[5px] border-[1.5px] border-[#C3C9D3] bg-card text-white",
            on && "border-primary bg-primary",
          )}
        >
          {on ? <CheckIcon className="size-[11px]" strokeWidth={3} aria-hidden /> : null}
        </button>
        <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={open}>
          <div className="min-w-0">
            <b className={cn("font-semibold", !on && "text-faint")}>{title}</b>
            <div className={cn("text-[12.5px]", group.state === "overdue" && on ? "text-danger" : "text-muted-foreground")}>{note}</div>
          </div>
          <div className={cn("ml-auto text-right font-semibold tabular-nums", !on && "text-faint")}>
            {rupeesOf(group.balance)}
            {part && on ? <small className="block text-xs font-medium text-caution">{t.pay.part("", rupeesOf(cover!.taken), rupeesOf(group.balance)).replace(/^ · /, "")}</small> : null}
          </div>
          <ChevronDownIcon className={cn("size-4 flex-none text-faint transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </div>
      {open ? (
        <div className="px-[18px] pb-2.5 pl-[52px]">
          {group.items.map((item) => (
            <div key={item.id} className="flex justify-between border-b border-dashed py-[5px] text-[13px] text-ink-2 last:border-b-0">
              <span>
                {item.name || g.previous}
                {item.concession > 0n ? <span className="ml-2 text-primary-strong">−{rupeesOf(item.concession)} {g.concession.toLowerCase()}</span> : null}
                {item.paid > 0n ? <span className="ml-2 text-muted-foreground">{g.part(rupeesOf(item.paid))}</span> : null}
              </span>
              <b className="font-semibold tabular-nums">{rupeesOf(item.balance)}</b>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function DonePanel({
  done,
  data,
  parentWhatsapp,
  parentName,
  queued,
  onPrint,
  onNext,
}: {
  done: { receipt: string; total: string; mode: string; pending: boolean; date: string; before: Summary; reloaded: boolean };
  data: Summary;
  parentWhatsapp: string | null;
  parentName: string | null;
  queued: { id: string; first: string } | null;
  onPrint: () => void;
  onNext: () => void;
}) {
  const d = t.done;
  const run = paidUpTo(data);
  const due = paise(data.totals.dueNow);
  // A payment found again after a lost reply changes nothing, so there is no newer
  // summary to wait for: it's fresh once the reload is over.
  const fresh = data !== done.before || done.reloaded;
  const status = !fresh ? d.updating : [run.upTo ? d.paidUpTo(monthLong(run.upTo)) : null, due > 0n ? d.stillDue(rupees(data.totals.dueNow)) : d.nothingNow]
    .filter(Boolean)
    .join(" · ");
  const { m, school } = useParentMessages();
  const wa = parentWhatsapp
    ? whatsappLink(
        parentWhatsapp,
        m?.receipt({
          parent: parentName,
          child: data.student.name,
          school,
          amount: done.total,
          receipt: done.receipt,
          date: done.date,
          // What is left is only known once the figures after this payment are in,
          // and, for a held class, once its earlier payments are (ADR-113).
          balance: fresh && !data.held ? data.totals.dueNow : null,
        }),
      )
    : null;
  return (
    <div className="bg-primary-tint px-[22px] py-[26px] text-center text-primary-strong">
      <div className="mx-auto mb-3 grid size-14 place-items-center rounded-full bg-card text-primary">
        <CheckIcon className="size-7" aria-hidden />
      </div>
      <h3 className="font-heading text-2xl font-semibold">{d.received(rupees(done.total))}</h3>
      <p className="mt-1 mb-4 text-[13.5px] text-muted-foreground">
        {d.receipt(done.receipt, modeLabel(done.mode).toLowerCase(), data.student.name)}
        <br />
        {done.date !== todayIso() ? (
          <>
            {t.pay.paidOn(longDate(done.date))}
            <br />
          </>
        ) : null}
        {done.pending ? d.waiting : status}
      </p>
      <div className="grid gap-2">
        <button type="button" className={btn.pri} onClick={onPrint}>
          <PrinterIcon aria-hidden />
          {d.print}
        </button>
        {wa ? (
          <a className={btn.sec} href={wa} target="_blank" rel="noreferrer">
            <WhatsAppIcon />
            {d.send}
          </a>
        ) : null}
        <button type="button" className={btn.ghost} onClick={onNext} autoFocus>
          {queued ? d.nextFor(queued.first) : d.next}
          <kbd className="rounded border px-1.5 text-[11px]">N</kbd>
        </button>
      </div>
    </div>
  );
}
