"use client";

import { useEffect, useMemo, useState } from "react";

import { fromPaise } from "@/lib/money";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import {
  lineMoney,
  longDate,
  monthLong,
  monthLongYear,
  paise,
  rupees,
  rupeesOf,
  usePayrollInfo,
  usePayrollScope,
  useSave,
  type PayAdvance,
  type PayDue,
  type PayMode,
  type PayPayment,
  type PayPerson,
  type PaySlip,
  type PayWaiting,
  type SalaryPreview,
  type SalaryRow,
} from "./data";
import { firstNames, monthsToReturn, shiftMonth, signed, spread, sum, type PayTarget } from "./logic";
import { DeskDialog, Field, RupeeInput, Seg, btn, inputClass } from "./ui";

/**
 * Payroll's dialogs. Each one owns its save: it asks, says what will happen,
 * and closes once it is done. A refusal keeps it open with everything typed.
 */

const MODES = Object.keys(c.mode) as PayMode[];
const MODE_KEY = "mskool.pay-mode";
/** Most schools pay everyone the same way, so the last choice is the next default. */
function lastMode(): PayMode {
  try {
    const saved = window.localStorage.getItem(MODE_KEY) as PayMode | null;
    return saved && MODES.includes(saved) ? saved : "bank_transfer";
  } catch {
    return "bank_transfer";
  }
}
const keepMode = (mode: PayMode) => {
  try {
    window.localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Only a convenience.
  }
};

// ── Paying ─────────────────────────────────────────────────────────────────

/**
 * Record payments. Targets for one person can span months, and a typed amount
 * fills the oldest first. For several people everyone gets their full amount.
 */
export function PayDialog({ targets, today, onClose }: { targets: readonly PayTarget[]; today: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const record = trpc.payroll.recordPayments.useMutation();
  const { pending, save } = useSave(onClose);
  const [batchId] = useState(() => crypto.randomUUID());
  const [mode, setMode] = useState<PayMode>(lastMode);
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState("");
  const total = sum(targets.map((t) => t.left));
  const [amount, setAmount] = useState(() => String(total / 100n));

  const names = [...new Set(targets.map((t) => t.name))];
  const single = new Set(targets.map((t) => t.staffId)).size === 1;
  const typed = single ? paise(amount || "0") : total;
  const parts = spread(targets, typed);
  const error = single && typed > total ? c.pay.tooMuch(rupeesOf(total)) : null;
  const few = firstNames(names);

  return (
    <DeskDialog
      title={single ? c.pay.title(names[0]!) : c.pay.titleMany(names.length)}
      body={c.pay.sub}
      confirm={single ? c.pay.save : c.pay.saveMany(targets.length)}
      pending={pending}
      disabled={typed <= 0n || Boolean(error) || !paidOn || paidOn > today}
      onClose={onClose}
      onSubmit={() =>
        void save(
          async () => {
            const result = await record.mutateAsync({
              ...scope,
              batchId,
              paidOn,
              mode,
              reference: reference.trim() || undefined,
              targets: parts.map((p) => ({ kind: p.target.kind, id: p.target.id, amount: fromPaise(p.amount) })),
            });
            keepMode(mode);
            return result;
          },
          (r) => (single ? c.pay.done(names[0]!, rupeesOf(typed)) : c.pay.doneMany(r.recorded)),
        )
      }
    >
      {single ? (
        <Field label={c.pay.amount} hint={c.pay.amountHint(rupeesOf(total))} error={error}>
          <RupeeInput value={amount} onChange={setAmount} autoFocus invalid={Boolean(error)} />
        </Field>
      ) : (
        <div className="rounded-[10px] bg-sunk px-4 py-3">
          <b className="block text-[15px] font-semibold tabular-nums">{c.pay.inTotal(rupeesOf(total))}</b>
          <span className="mt-0.5 block text-[13px] text-muted-foreground">{c.pay.each(few.more ? c.pay.andMore(few.names, few.more) : few.names)}</span>
        </div>
      )}
      {single && targets.length > 1 ? (
        <div className="rounded-[10px] bg-sunk px-4 py-2.5 text-[13px]">
          <span className="text-muted-foreground">{c.pay.goesTo}</span>
          {targets.map((t) => {
            const part = parts.find((p) => p.target.id === t.id)?.amount ?? 0n;
            return (
              <div key={t.id} className={cn("flex justify-between gap-4 py-1", part === 0n && "text-faint")}>
                <span>{t.month ? monthLongYear(t.month) : c.pay.old}</span>
                <span className="font-semibold tabular-nums">{rupeesOf(part)}</span>
              </div>
            );
          })}
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label={c.pay.how}>
          <select className={inputClass} value={mode} onChange={(e) => setMode(e.target.value as PayMode)}>
            {MODES.map((m) => (
              <option key={m} value={m}>
                {c.mode[m]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={c.pay.date}>
          <input type="date" className={inputClass} value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />
        </Field>
      </div>
      <Field label={c.pay.reference}>
        <input className={inputClass} value={reference} maxLength={100} placeholder={c.pay.referenceHint} onChange={(e) => setReference(e.target.value)} />
      </Field>
    </DeskDialog>
  );
}

/** One question with a typed reason: cancel, hold, close. */
export function ReasonDialog({ title, body, warning, placeholder, confirm, dismiss, danger, pending, onClose, onSave }: { title: string; body: string; warning?: string | null; placeholder: string; confirm: string; dismiss?: string; danger?: boolean; pending: boolean; onClose: () => void; onSave: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <DeskDialog title={title} body={body} confirm={confirm} dismiss={dismiss} danger={danger} pending={pending} disabled={reason.trim().length < 3} onClose={onClose} onSubmit={() => onSave(reason.trim())}>
      {warning ? <p className="rounded-[10px] bg-caution-tint px-4 py-2.5 text-[13px]">{warning}</p> : null}
      <Field label={c.cancelPay.why}>
        <input autoFocus className={inputClass} value={reason} maxLength={255} placeholder={placeholder} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </DeskDialog>
  );
}

export function CancelPaymentDialog({ payment, onClose }: { payment: PayPayment; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const cancel = trpc.payroll.cancelPayment.useMutation();
  const { pending, save } = useSave(onClose);
  return (
    <ReasonDialog
      title={c.cancelPay.title}
      body={c.cancelPay.body(rupees(payment.amount), longDate(payment.paidOn))}
      placeholder={c.cancelPay.placeholder}
      confirm={c.cancelPay.save}
      dismiss={c.cancelPay.keep}
      danger
      pending={pending}
      onClose={onClose}
      onSave={(reason) => void save(() => cancel.mutateAsync({ ...scope, paymentId: payment.id, reason }), c.cancelPay.done)}
    />
  );
}

export function HoldDialog({ slip, name, onClose }: { slip: PaySlip; name: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const hold = trpc.payroll.holdSlip.useMutation();
  const { pending, save } = useSave(onClose);
  return (
    <ReasonDialog
      title={c.hold.title(name)}
      body={c.hold.sub}
      placeholder={c.hold.placeholder}
      confirm={c.hold.save}
      pending={pending}
      onClose={onClose}
      onSave={(reason) => void save(() => hold.mutateAsync({ ...scope, slipId: slip.id, reason }), c.hold.done(name))}
    />
  );
}

/** Take a hold off. Nothing to ask, so no dialog. */
export function useReleaseHold() {
  const { scope } = usePayrollScope();
  const hold = trpc.payroll.holdSlip.useMutation();
  const { pending, save } = useSave(() => undefined);
  return { pending, release: (slipId: string) => void save(() => hold.mutateAsync({ ...scope, slipId, reason: null }), c.slip.released) };
}

// ── One month's amount ─────────────────────────────────────────────────────

/** Change what one person gets this month: the amount, days worked, or the advance taken back. */
export function ChangeSlipDialog({ slip, name, start, onClose }: { slip: PaySlip; name: string; start?: { amount: bigint; reason: string }; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const change = trpc.payroll.changeSlip.useMutation();
  const { pending, save } = useSave(onClose);
  const daily = slip.payKind === "daily";
  const [days, setDays] = useState(String(slip.days));
  const [advance, setAdvance] = useState(String(paise(slip.advance) / 100n));
  // Null while the amount should follow the days and the advance by itself.
  const [typed, setTyped] = useState<string | null>(start ? String(start.amount / 100n) : paise(slip.change.replace("-", "")) > 0n ? String(paise(slip.net) / 100n) : null);
  const [reason, setReason] = useState(start?.reason ?? slip.changeReason ?? "");
  const [tried, setTried] = useState(false);

  const halves = Math.round(Number(days) * 2);
  const daysOk = days.trim() !== "" && Number.isFinite(halves) && halves / 2 === Number(days) && halves >= 0 && halves <= 62;
  const earned = daily && daysOk ? (paise(slip.salary) * BigInt(halves)) / 2n : paise(slip.earned);
  const cuts = paise(slip.pf) + paise(slip.esi) + paise(slip.professionalTax) + paise(slip.tds);
  const base = earned - cuts - paise(advance || "0");
  const normal = base > 0n ? base : 0n;
  const amount = typed === null ? normal : paise(typed || "0");
  const different = amount !== normal;
  const low = amount < paise(slip.paid);
  const month = monthLong(slip.month);

  return (
    <DeskDialog
      title={c.change.title(month, name)}
      body={c.change.sub}
      confirm={c.save}
      pending={pending}
      disabled={low || (daily && !daysOk)}
      onClose={onClose}
      onSubmit={() => {
        setTried(true);
        if (different && !reason.trim()) return;
        void save(
          () =>
            change.mutateAsync({
              ...scope,
              slipId: slip.id,
              amount: fromPaise(amount),
              ...(daily ? { days: halves / 2 } : {}),
              advance: fromPaise(paise(advance || "0")),
              reason: different ? reason.trim() : undefined,
            }),
          c.change.saved(name, rupeesOf(amount)),
        );
      }}
    >
      {daily || paise(slip.advance) > 0n ? (
        <div className="grid grid-cols-2 gap-3">
          {daily ? (
            <Field label={c.change.days} error={daysOk ? null : c.addOne.daysBad(31)}>
              <input autoFocus inputMode="decimal" className={cn(inputClass, "font-semibold tabular-nums")} value={days} onChange={(e) => setDays(e.target.value)} />
            </Field>
          ) : null}
          {paise(slip.advance) > 0n ? (
            <Field label={c.change.advance}>
              <RupeeInput value={advance} onChange={setAdvance} />
            </Field>
          ) : null}
        </div>
      ) : null}
      <Field
        label={c.change.amount(month)}
        error={low ? c.change.belowPaid(rupees(slip.paid)) : null}
        hint={
          <>
            {c.change.normal(rupeesOf(normal))}{" "}
            {different ? (
              <button type="button" className={btn.link} onClick={() => setTyped(null)}>
                {c.change.back}
              </button>
            ) : null}
          </>
        }
      >
        <RupeeInput value={typed ?? String(normal / 100n)} onChange={setTyped} autoFocus={!daily} invalid={low} />
      </Field>
      {different ? (
        <Field label={c.change.why} error={tried && !reason.trim() ? c.change.needWhy : null}>
          <input className={inputClass} value={reason} maxLength={255} placeholder={c.change.placeholder} onChange={(e) => setReason(e.target.value)} />
        </Field>
      ) : null}
    </DeskDialog>
  );
}

/** Put one waiting person into an added month: their days, or what a suspended person gets. */
export function AddToMonthDialog({ waiting, name, month, onClose }: { waiting: PayWaiting; name: string; month: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const add = trpc.payroll.addToMonth.useMutation();
  const { pending, save } = useSave(onClose);
  const [days, setDays] = useState("");
  const [share, setShare] = useState<"full" | "half" | "none">("half");
  const byDay = waiting.reason === "needs_days";
  const max = waiting.maxDays ?? 31;
  const halves = Math.round(Number(days) * 2);
  const ok = !byDay || (days.trim() !== "" && halves / 2 === Number(days) && halves >= 0 && halves <= max * 2);
  const full = paise(waiting.net);
  // Only the suspended days are cut. Pay is whole rupees, so half of an odd amount rounds down to one.
  const stopped = paise(waiting.stopped ?? "0");
  const amount = share === "full" ? full : full - stopped + (share === "half" ? (stopped / 200n) * 100n : 0n);

  return (
    <DeskDialog
      title={byDay ? c.addOne.daysTitle(name) : c.addOne.suspendedTitle(name)}
      body={byDay ? c.addOne.daysSub(rupees(waiting.rate), monthLongYear(month)) : c.addOne.suspendedSub(monthLongYear(month))}
      confirm={c.addOne.save}
      pending={pending}
      disabled={!ok}
      onClose={onClose}
      onSubmit={() =>
        void save(
          () =>
            add.mutateAsync({
              ...scope,
              staffId: waiting.staffId,
              month,
              ...(byDay ? { days: halves / 2 } : share === "full" ? {} : { amount: fromPaise(amount), reason: `${c.addOne.reason}: ${c.addOne[share].toLowerCase()}` }),
            }),
          c.addOne.done(name, monthLong(month)),
        )
      }
    >
      {byDay ? (
        <Field label={c.addOne.days} hint={ok && days ? `= ${rupeesOf((paise(waiting.rate) * BigInt(halves)) / 2n)}` : c.addOne.daysHint(max)} error={days && !ok ? c.addOne.daysBad(max) : null}>
          <input autoFocus inputMode="decimal" className={cn(inputClass, "font-semibold tabular-nums")} value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
      ) : (
        <div className="flex items-center justify-between gap-4">
          <Seg value={share} label={c.change.amount(monthLong(month))} onChange={setShare} options={(["full", "half", "none"] as const).map((v) => ({ value: v, label: c.addOne[v] }))} />
          <b className="text-lg font-semibold tabular-nums">{rupeesOf(amount)}</b>
        </div>
      )}
    </DeskDialog>
  );
}

// ── Salary ─────────────────────────────────────────────────────────────────

const digits = (amount: string | undefined) => (amount && paise(amount) > 0n ? String(paise(amount) / 100n) : "");

/** A first salary, a raise or a correction. Old months keep what they had. */
export function SalaryDialog({ person, current, latestMonth, startMonth, today, onClose }: { person: PayPerson; current: SalaryRow | null; latestMonth: string | null; /** The month it was opened from, when that one is waiting for it. */ startMonth?: string; today: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const info = usePayrollInfo();
  const set = trpc.payroll.setSalary.useMutation();
  const { pending, save } = useSave(onClose);
  const [kind, setKind] = useState<SalaryRow["payKind"]>(current?.payKind ?? "monthly");
  const [amount, setAmount] = useState(digits(current?.amount));
  const [cuts, setCuts] = useState({ pf: digits(current?.pf), esi: digits(current?.esi), professionalTax: digits(current?.professionalTax), tds: digits(current?.tds) });
  // A raise usually starts with the month that isn't added yet. A first salary
  // starts with the month they are waiting on, so they join it.
  const [from, setFrom] = useState(() => {
    const month = startMonth ?? (latestMonth ? (current || info.data?.settings?.way === "full" ? shiftMonth(latestMonth, 1) : latestMonth) : today.slice(0, 7));
    const start = `${month}-01`;
    return !current && person.joinedOn && person.joinedOn > start ? person.joinedOn : start;
  });
  const [note, setNote] = useState("");
  const cut = sum(Object.values(cuts).map((v) => v || "0"));
  const tooMuch = kind === "monthly" && paise(amount || "0") > 0n && cut > paise(amount);
  const ready = Boolean(from) && !tooMuch && (kind === "none" || paise(amount || "0") > 0n);
  const terms = {
    staffId: person.staffId,
    payKind: kind,
    amount: amount || "0",
    pf: cuts.pf || "0",
    esi: cuts.esi || "0",
    professionalTax: cuts.professionalTax || "0",
    tds: cuts.tds || "0",
    effectiveFrom: from,
  };
  // What it does to a draft, and what a finalised month would still owe. Asked
  // once typing stops, and only where months are finalised.
  const settings = info.data?.settings;
  const full = settings?.way === "full" || settings?.nextWay?.way === "full";
  const now = JSON.stringify(terms);
  const asked = useSettled(now);
  const preview = trpc.payroll.salaryPreview.useQuery({ ...scope, ...(JSON.parse(asked) as typeof terms) }, { enabled: full && ready && asked === now, placeholderData: (prev) => prev });

  return (
    <DeskDialog
      wide
      title={current ? c.salary.dialogChange(person.name) : c.salary.dialogNew(person.name)}
      body={current && current.payKind !== "none" ? c.salary.nowLine(`${rupees(current.amount)} ${current.payKind === "daily" ? c.salary.day : c.salary.month}`) : c.salary.first}
      confirm={c.save}
      pending={pending}
      disabled={!ready}
      onClose={onClose}
      onSubmit={() =>
        void save(
          () =>
            set.mutateAsync({
              ...scope,
              ...terms,
              note: note.trim() || undefined,
            }),
          (r) => (r.arrears ? c.salary.savedArrears(person.name, lineMoney(r.arrears.amount), monthLong(r.arrears.month)) : r.addedTo ? c.salary.savedAdded(person.name, monthLong(r.addedTo)) : c.salary.saved(person.name)),
        )
      }
    >
      <div className="flex items-center gap-3">
        <span className="text-[13px] font-semibold">{c.salary.kind}</span>
        <Seg value={kind} label={c.salary.kind} onChange={setKind} options={(["monthly", "daily", "none"] as const).map((v) => ({ value: v, label: c.salary.kinds[v] }))} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {kind === "none" ? (
          <p className="self-center text-[13px] text-muted-foreground">{c.salary.noneNote}</p>
        ) : (
          <Field label={kind === "daily" ? c.salary.amountDaily : c.salary.amountMonthly}>
            <RupeeInput value={amount} onChange={setAmount} autoFocus />
          </Field>
        )}
        <Field label={c.salary.startsFrom}>
          <input type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
      </div>
      {kind === "none" ? null : (
        <div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(["pf", "esi", "professionalTax", "tds"] as const).map((k) => (
              <Field key={k} label={k === "professionalTax" ? c.salaries.cols.tax : c.slip[k]}>
                <RupeeInput value={cuts[k]} onChange={(v) => setCuts((x) => ({ ...x, [k]: v }))} invalid={tooMuch} />
              </Field>
            ))}
          </div>
          <p className={cn("mt-1.5 text-xs", tooMuch ? "text-danger" : "text-muted-foreground")}>{tooMuch ? c.salary.cutsBig : kind === "daily" ? c.salary.cutsDaily : c.salary.cuts}</p>
        </div>
      )}
      <Field label={c.salary.reason}>
        <input className={inputClass} value={note} maxLength={255} placeholder={c.salary.reasonPlaceholder} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {full && ready && preview.data ? <SalaryPreviewBox preview={preview.data} /> : null}
      {!full && current && latestMonth && from && from.slice(0, 7) <= latestMonth ? <p className="rounded-[10px] bg-area-classes-tint px-4 py-2.5 text-[13px]">{c.salary.keeps(monthLongYear(latestMonth))}</p> : null}
    </DeskDialog>
  );
}

/** A value once it has stopped changing. */
function useSettled(value: string, wait = 400): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(timer);
  }, [value, wait]);
  return settled;
}

/** What saving would do, before it is saved. */
function SalaryPreviewBox({ preview }: { preview: SalaryPreview }) {
  const { draft, arrears } = preview;
  const p = c.salary.preview;
  if (!draft && !arrears) return null;
  const month = draft ? monthLong(draft.month) : "";
  const line = !draft ? null : draft.after === null || draft.before === draft.after ? p.same(month) : draft.before === null ? p.first(month, rupees(draft.after)) : p.from(month, rupees(draft.before), rupees(draft.after));
  return (
    <div className="rounded-[10px] bg-area-classes-tint px-4 py-2.5 text-[13px]" role="status">
      {line ? <b className="block font-semibold tabular-nums">{line}</b> : null}
      {arrears ? <span className="mt-0.5 block text-ink-2">{p.arrears(lineMoney(arrears.amount), monthLong(arrears.month), signed(arrears.amount) > 0n ? p.up : p.down)}</span> : null}
    </div>
  );
}

// ── Owed from before mskool ────────────────────────────────────────────────

function PersonSelect({ people, value, onChange, label }: { people: readonly PayPerson[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <Field label={label}>
      <select autoFocus className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{c.due.pick}</option>
        {people.map((p) => (
          <option key={p.staffId} value={p.staffId}>
            {p.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function OldDueDialog({ people, due, onClose }: { people: readonly PayPerson[]; due?: PayDue & { name: string }; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const add = trpc.payroll.oldDue.add.useMutation();
  const change = trpc.payroll.oldDue.change.useMutation();
  const { pending, save } = useSave(onClose);
  const [id] = useState(() => crypto.randomUUID());
  const [staffId, setStaffId] = useState(due?.staffId ?? "");
  const [amount, setAmount] = useState(digits(due?.amount));
  const [note, setNote] = useState(due?.note ?? "");
  const name = due?.name ?? people.find((p) => p.staffId === staffId)?.name ?? "";
  return (
    <DeskDialog
      title={due ? c.due.oldChangeTitle(due.name) : c.due.oldTitle}
      body={c.due.oldSub}
      confirm={c.save}
      pending={pending}
      disabled={!staffId || paise(amount || "0") <= 0n}
      onClose={onClose}
      onSubmit={() =>
        void (due
          ? save(() => change.mutateAsync({ ...scope, openingDueId: due.id, amount, note: note.trim() || undefined }), c.due.oldChanged)
          : save(() => add.mutateAsync({ ...scope, id, staffId, amount, note: note.trim() || undefined }), c.due.oldDone(name)))
      }
    >
      {due ? null : <PersonSelect people={people} value={staffId} onChange={setStaffId} label={c.due.person} />}
      <Field label={c.due.amount}>
        <RupeeInput value={amount} onChange={setAmount} autoFocus={Boolean(due)} />
      </Field>
      <Field label={c.due.note}>
        <input className={inputClass} value={note} maxLength={255} placeholder={c.due.notePlaceholder} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </DeskDialog>
  );
}

export function CloseOldDueDialog({ due, name, onClose }: { due: PayDue; name: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const close = trpc.payroll.oldDue.close.useMutation();
  const { pending, save } = useSave(onClose);
  return (
    <ReasonDialog
      title={c.due.closeTitle(name)}
      body={c.due.closeBody(rupees(due.left))}
      placeholder={c.due.closePlaceholder}
      confirm={c.due.close}
      danger
      pending={pending}
      onClose={onClose}
      onSave={(reason) => void save(() => close.mutateAsync({ ...scope, openingDueId: due.id, reason }), c.due.closed)}
    />
  );
}

// ── Advances ───────────────────────────────────────────────────────────────

/** Monthly amount and first month, with how long it will take in words. */
function TakeBackFields({ owed, monthly, setMonthly, start, setStart, nextMonth }: { owed: bigint; monthly: string; setMonthly: (v: string) => void; start: string; setStart: (v: string) => void; nextMonth: string }) {
  const months = useMemo(() => {
    const list = Array.from({ length: 12 }, (_, i) => shiftMonth(nextMonth, i));
    return list.includes(start) ? list : [start, ...list];
  }, [nextMonth, start]);
  const each = paise(monthly || "0");
  const n = monthsToReturn(owed, each);
  const tooBig = owed > 0n && each > owed;
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={c.advances.monthly}>
          <RupeeInput value={monthly} onChange={setMonthly} invalid={tooBig} />
        </Field>
        <Field label={c.advances.start}>
          <select className={inputClass} value={start} onChange={(e) => setStart(e.target.value)}>
            {months.map((m) => (
              <option key={m} value={m}>
                {c.advances.monthPay(monthLongYear(m))}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <p className={cn("mt-1.5 min-h-4 text-xs", tooBig ? "text-danger" : "text-muted-foreground")}>
        {tooBig ? c.advances.monthlyBig : owed > 0n && n > 0 ? c.advances.takes(n, monthLongYear(shiftMonth(start < nextMonth ? nextMonth : start, n - 1))) : ""}
      </p>
    </div>
  );
}

export function GiveAdvanceDialog({ people, staffId: given, nextMonth, today, onClose }: { people: readonly PayPerson[]; staffId?: string; nextMonth: string; today: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const give = trpc.payroll.advance.give.useMutation();
  const { pending, save } = useSave(onClose);
  const [id] = useState(() => crypto.randomUUID());
  const [staffId, setStaffId] = useState(given ?? "");
  const [amount, setAmount] = useState("");
  const [givenOn, setGivenOn] = useState(today);
  const [monthly, setMonthly] = useState("");
  const [start, setStart] = useState(nextMonth);
  const [reason, setReason] = useState("");
  const name = people.find((p) => p.staffId === staffId)?.name ?? "";
  const owed = paise(amount || "0");
  const each = paise(monthly || "0");
  return (
    <DeskDialog
      title={c.advances.give}
      body={c.advances.dialog}
      confirm={c.advances.save}
      pending={pending}
      disabled={!staffId || owed <= 0n || each <= 0n || each > owed || !givenOn || givenOn > today}
      onClose={onClose}
      onSubmit={() =>
        void save(() => give.mutateAsync({ ...scope, id, staffId, amount, givenOn, monthly, takeBackFrom: start, reason: reason.trim() || undefined }), c.advances.given(rupeesOf(owed), name))
      }
    >
      <PersonSelect people={people} value={staffId} onChange={setStaffId} label={c.due.person} />
      <div className="grid grid-cols-2 gap-3">
        <Field label={c.advances.amount}>
          <RupeeInput value={amount} onChange={setAmount} />
        </Field>
        <Field label={c.advances.date}>
          <input type="date" className={inputClass} value={givenOn} max={today} onChange={(e) => setGivenOn(e.target.value)} />
        </Field>
      </div>
      <TakeBackFields owed={owed} monthly={monthly} setMonthly={setMonthly} start={start} setStart={setStart} nextMonth={nextMonth} />
      <Field label={c.advances.reason}>
        <input className={inputClass} value={reason} maxLength={255} placeholder={c.advances.optional} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </DeskDialog>
  );
}

export function EditAdvanceDialog({ advance, name, nextMonth, onClose }: { advance: PayAdvance; name: string; nextMonth: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const update = trpc.payroll.advance.update.useMutation();
  const { pending, save } = useSave(onClose);
  const [monthly, setMonthly] = useState(digits(advance.monthly));
  const [start, setStart] = useState(advance.takeBackFrom);
  const owed = paise(advance.owed);
  const each = paise(monthly || "0");
  return (
    <DeskDialog
      title={c.advances.editTitle(name)}
      body={c.advances.editSub(rupees(advance.owed))}
      confirm={c.save}
      pending={pending}
      disabled={each <= 0n}
      onClose={onClose}
      onSubmit={() => void save(() => update.mutateAsync({ ...scope, advanceId: advance.id, monthly: fromPaise(each > owed ? owed : each), takeBackFrom: start }), c.advances.saved)}
    >
      <TakeBackFields owed={owed} monthly={monthly} setMonthly={setMonthly} start={start} setStart={setStart} nextMonth={nextMonth} />
    </DeskDialog>
  );
}

export function CashBackDialog({ advance, name, today, onClose }: { advance: PayAdvance; name: string; today: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const back = trpc.payroll.advance.returned.useMutation();
  const { pending, save } = useSave(onClose);
  const [id] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(digits(advance.owed));
  const [on, setOn] = useState(today);
  const value = paise(amount || "0");
  const tooMuch = value > paise(advance.owed);
  return (
    <DeskDialog
      title={c.advances.cashTitle(name)}
      body={c.advances.editSub(rupees(advance.owed))}
      confirm={c.save}
      pending={pending}
      disabled={value <= 0n || tooMuch || !on || on > today}
      onClose={onClose}
      onSubmit={() => void save(() => back.mutateAsync({ ...scope, id, advanceId: advance.id, amount, returnedOn: on }), c.advances.cashDone(rupeesOf(value)))}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label={c.advances.cashAmount} error={tooMuch ? c.advances.cashTooMuch(rupees(advance.owed)) : null}>
          <RupeeInput value={amount} onChange={setAmount} autoFocus invalid={tooMuch} />
        </Field>
        <Field label={c.advances.cashDate}>
          <input type="date" className={inputClass} value={on} min={advance.givenOn} max={today} onChange={(e) => setOn(e.target.value)} />
        </Field>
      </div>
    </DeskDialog>
  );
}

export function CloseAdvanceDialog({ advance, name, onClose }: { advance: PayAdvance; name: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const close = trpc.payroll.advance.close.useMutation();
  const { pending, save } = useSave(onClose);
  return (
    <ReasonDialog
      title={c.advances.closeTitle(name)}
      body={c.advances.closeBody(rupees(advance.owed))}
      placeholder={c.advances.closePlaceholder}
      confirm={c.advances.closeSave}
      danger
      pending={pending}
      onClose={onClose}
      onSave={(reason) => void save(() => close.mutateAsync({ ...scope, advanceId: advance.id, reason }), c.advances.closeDone)}
    />
  );
}

/** "−2,400" style, for a slip's own change line. */
export const changeOf = (slip: PaySlip) => signed(slip.change);
