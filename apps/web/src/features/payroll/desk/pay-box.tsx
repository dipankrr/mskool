"use client";

import { CheckIcon } from "lucide-react";
import { useState } from "react";

import { fromPaise } from "@/lib/money";
import { trpc } from "@/lib/trpc/client";

import { payrollCopy as c } from "./copy";
import { longDate, paise, rupees, rupeesOf, usePayrollScope, useSave, type PayMode } from "./data";
import { sum, type PayTarget } from "./logic";
import { runCopy as t } from "./run-copy";
import { DeskDialog, Field, Seg, btn, inputClass } from "./ui";

const MODES = Object.keys(c.mode) as PayMode[];
/** The same memory as PayDialog's: the last way somebody was paid is the next default. */
const MODE_KEY = "mskool.pay-mode";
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

type Batch = { targets: readonly PayTarget[]; mode: PayMode; paidOn: string; reference: string };

/**
 * Who is ticked. Everybody who can be paid is, until somebody is taken out, so
 * only those are kept. Someone paid drops off the list by themselves.
 */
export function useTicks() {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  return {
    has: (id: string) => !off.has(id),
    set: (ids: readonly string[], on: boolean) =>
      setOff((was) => {
        const next = new Set(was);
        for (const id of ids) {
          if (on) next.delete(id);
          else next.add(id);
        }
        return next;
      }),
  };
}

/** How and when the ticked people were paid. The button asks once more before anything is saved. */
export function PayBox({ targets, hidden, today }: { targets: readonly PayTarget[]; /** Ticked, but not in the list as it is filtered now. */ hidden: number; today: string }) {
  const [mode, setMode] = useState<PayMode>(lastMode);
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState("");
  const [asking, setAsking] = useState<Batch | null>(null);
  const b = t.box;
  const total = rupeesOf(sum(targets.map((x) => x.left)));
  const badDate = !paidOn || paidOn > today;

  return (
    <div>
      <p className="mb-1.5 text-[13px] text-muted-foreground">{b.by}</p>
      <div className="[&>div]:grid [&>div]:grid-cols-4 [&_button]:h-8 [&_button]:px-1">
        <Seg value={mode} label={b.by} onChange={setMode} options={MODES.map((m) => ({ value: m, label: b.modes[m] }))} />
      </div>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
        <Field label={b.date}>
          <input type="date" className={inputClass} value={paidOn} max={today} aria-invalid={badDate || undefined} onChange={(e) => setPaidOn(e.target.value)} />
        </Field>
        <Field label={b.reference}>
          <input className={inputClass} value={reference} maxLength={100} placeholder={b.optional} title={c.pay.referenceHint} onChange={(e) => setReference(e.target.value)} />
        </Field>
      </div>
      <button type="button" className={`${btn.pri} mt-3 h-11 w-full px-2`} disabled={!targets.length || badDate} onClick={() => setAsking({ targets, mode, paidOn, reference: reference.trim() })}>
        {targets.length ? b.mark(targets.length, total) : b.none}
      </button>
      {hidden ? <p className="mt-2 text-[12.5px] text-caution">{b.hidden(hidden)}</p> : null}
      <p className="mt-2 text-[12.5px] text-muted-foreground">
        {c.pay.sub} {b.one}
      </p>
      {asking ? (
        <ConfirmPay
          batch={asking}
          onClose={() => setAsking(null)}
          onSaved={() => {
            // The next batch starts like a new one, so a cheque number is never used twice by mistake.
            setReference("");
            setPaidOn(today);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Everyone about to be marked paid, with their amounts. It saves exactly what
 * PayDialog saves for several people. Each opening is one batch: a second press
 * or a retry sends the same id, and the server records it once.
 */
function ConfirmPay({ batch, onClose, onSaved }: { batch: Batch; onClose: () => void; onSaved: () => void }) {
  const { scope } = usePayrollScope();
  const record = trpc.payroll.recordPayments.useMutation();
  const { pending, save } = useSave(() => {
    onSaved();
    onClose();
  });
  const [batchId] = useState(() => crypto.randomUUID());
  const { targets, mode, paidOn, reference } = batch;
  const total = rupeesOf(sum(targets.map((x) => x.left)));
  const one = targets.length === 1 ? targets[0]! : null;

  return (
    <DeskDialog
      title={one ? c.pay.title(one.name) : c.pay.titleMany(targets.length)}
      body={c.pay.sub}
      confirm={one ? c.pay.save : c.pay.saveMany(targets.length)}
      pending={pending}
      onClose={onClose}
      onSubmit={() =>
        void save(
          async () => {
            const result = await record.mutateAsync({
              ...scope,
              batchId,
              paidOn,
              mode,
              reference: reference || undefined,
              targets: targets.map((x) => ({ kind: x.kind, id: x.id, amount: fromPaise(paise(x.left)) })),
            });
            keepMode(mode);
            return result;
          },
          (r) => (one ? c.pay.done(one.name, total) : c.pay.doneMany(r.recorded)),
        )
      }
    >
      <div className="rounded-[10px] bg-sunk px-4 py-3">
        <b className="block text-[15px] font-semibold tabular-nums">{c.pay.inTotal(total)}</b>
        <span className="mt-0.5 block text-[13px] text-muted-foreground">{[c.mode[mode], longDate(paidOn), reference].filter(Boolean).join(" · ")}</span>
      </div>
      <ul className="max-h-60 overflow-y-auto text-[13.5px]" tabIndex={0} aria-label={c.people(targets.length)}>
        {targets.map((x) => (
          <li key={x.id} className="flex items-baseline justify-between gap-4 border-b py-1.5 pr-2 last:border-b-0">
            <span className="min-w-0">{x.name}</span>
            <span className="font-semibold tabular-nums">{rupees(x.left)}</span>
          </li>
        ))}
      </ul>
    </DeskDialog>
  );
}

export function EveryonePaid() {
  return (
    <p className="flex items-center gap-2 text-[13.5px]">
      <span className="grid size-5 place-items-center rounded-full bg-primary-tint text-primary" aria-hidden>
        <CheckIcon className="size-3" strokeWidth={3} />
      </span>
      {t.allPaid}
    </p>
  );
}
