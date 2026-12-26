"use client";

import { LockIcon } from "lucide-react";
import { useState } from "react";

import { fromPaise } from "@/lib/money";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { monthLong, paise, plusMinus, rupees, rupeesOf, usePayrollScope, useSave, type DraftPerson, type PayDraft, type PayMonth, type SlipLike } from "./data";
import { ReasonDialog } from "./dialogs";
import { firstNames, readDays, signed } from "./logic";
import { grossOf, takenOf } from "./slip-lines";
import { DeskDialog, Field, RupeeInput, Seg, btn, inputClass } from "./ui";

/** Full payroll's dialogs: everything that can be said about a draft, and making it final. */

/** One answer about one person's month. The draft works itself out again. */
export function useAnswer(onDone: () => void) {
  const { scope } = usePayrollScope();
  const answer = trpc.payroll.draft.answer.useMutation();
  const { pending, save } = useSave(onDone);
  return {
    pending,
    answer: (staffId: string, month: string, change: Omit<Parameters<typeof answer.mutateAsync>[0], "organizationId" | "schoolId" | "staffId" | "month">, said: string) =>
      void save(() => answer.mutateAsync({ ...scope, staffId, month, ...change }), said),
  };
}

export function FinaliseDialog({ draft, names, slips, onClose }: { draft: PayDraft; names: (staffId: string) => string; /** The slips that would be finalised, without those on hold. */ slips: readonly SlipLike[]; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const finalise = trpc.payroll.draft.finalise.useMutation();
  const { pending, save } = useSave(onClose);
  const f = c.finalise;
  const month = monthLong(draft.month);
  const held = draft.people.filter((p) => p.heldReason);
  const few = firstNames(held.map((p) => names(p.staffId)));
  const details = slips.flatMap((s) => (s.detail ? [s.detail] : []));
  const rows = [
    [f.people, String(draft.ready)],
    [f.earned, rupeesOf(details.reduce((n, d) => n + grossOf(d), 0n))],
    [f.cuts, rupeesOf(details.reduce((n, d) => n + takenOf(d), 0n))],
  ] as const;
  return (
    <DeskDialog
      title={f.title(month)}
      confirm={c.run.finalise(month)}
      pending={pending}
      onClose={onClose}
      onSubmit={() => void save(() => finalise.mutateAsync({ ...scope, month: draft.month, people: draft.ready, net: draft.net }), f.done(month))}
    >
      <div className="text-[13.5px]">
        <div className="pb-2">
          <span className="text-[12.5px] font-medium text-muted-foreground">{f.net}</span>
          <b className="block font-heading text-[30px] leading-[1.15] font-medium tabular-nums">{rupees(draft.net)}</b>
        </div>
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 border-t py-2">
            <span className="text-muted-foreground">{label}</span>
            <b className="font-semibold tabular-nums">{value}</b>
          </div>
        ))}
      </div>
      {held.length ? <p className="rounded-[10px] bg-caution-tint px-4 py-2.5 text-[13px]">{f.held(held.length, few.more ? c.pay.andMore(few.names, few.more) : few.names)}</p> : null}
      <div className="flex gap-3 rounded-[10px] bg-sunk px-4 py-3 text-[13px]">
        <LockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span>
          <b className="block font-semibold">{f.what}</b>
          <span className="text-muted-foreground">{draft.unpaidFrom === "attendance" ? f.whatBody(month) : f.whatTyped(month)}</span>
        </span>
      </div>
    </DeskDialog>
  );
}

/** Amounts typed by hand for this month stay in the next one, so fixing the month too would count them twice. */
export function ReopenDialog({ month, next, nameOf, onClose }: { month: string; next: PayMonth["next"]; nameOf: (staffId: string) => string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const reopen = trpc.payroll.draft.reopen.useMutation();
  const { pending, save } = useSave(onClose);
  const name = monthLong(month);
  const typed = (next?.lines ?? []).filter((l) => l.kind === "correction" && l.forMonth === month);
  const list = typed.map((l) => `${nameOf(l.staffId)} ${plusMinus(signed(l.amount))}`).join(", ");
  return (
    <ReasonDialog
      title={c.reopen.title(name)}
      body={c.reopen.body}
      warning={next && typed.length ? c.reopen.twice(monthLong(next.month), name, list) : null}
      placeholder={c.reopen.placeholder}
      confirm={c.run.reopen}
      pending={pending}
      onClose={onClose}
      onSave={(reason) => void save(() => reopen.mutateAsync({ ...scope, month, reason }), c.reopen.done(name))}
    />
  );
}

/** Keep one person out of the finalise, with a reason. */
export function HoldDraftDialog({ staffId, name, month, onClose }: { staffId: string; name: string; month: string; onClose: () => void }) {
  const { pending, answer } = useAnswer(onClose);
  const d = c.draftHold;
  return <ReasonDialog title={d.title(name)} body={d.sub} placeholder={c.hold.placeholder} confirm={c.run.panel.hold} pending={pending} onClose={onClose} onSave={(heldReason) => answer(staffId, month, { heldReason }, d.done(name))} />;
}

/** A bonus or a one-time cut on this draft, or with `fixes`, a correction for a month that is already final. */
export function LineDialog({ staffId, name, month, fixes, start, onClose }: { staffId: string; name: string; month: string; fixes?: string; start?: { label: string; direction: "add" | "cut"; amount: bigint }; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const add = trpc.payroll.draft.addLine.useMutation();
  const { pending, save } = useSave(onClose);
  const [id] = useState(() => crypto.randomUUID());
  const [label, setLabel] = useState(start?.label ?? "");
  const [direction, setDirection] = useState<"add" | "cut">(start?.direction ?? "add");
  const [amount, setAmount] = useState(start ? String(start.amount / 100n) : "");
  const l = c.line;
  const to = monthLong(month);
  return (
    <DeskDialog
      title={fixes ? l.fixTitle(to, name) : l.title}
      body={fixes ? l.fixSub(monthLong(fixes), to) : l.sub(name, to)}
      confirm={l.save}
      pending={pending}
      disabled={label.trim().length < 2 || paise(amount || "0") <= 0n}
      onClose={onClose}
      onSubmit={() => void save(() => add.mutateAsync({ ...scope, id, staffId, month, label: label.trim(), direction, amount, ...(fixes ? { forMonth: fixes, days: Boolean(start) } : {}) }), fixes ? l.fixDone(to) : l.done)}
    >
      <Field label={fixes ? l.why : l.what}>
        <input autoFocus className={inputClass} value={label} maxLength={60} placeholder={fixes ? l.whyPlaceholder : l.placeholder} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={l.direction}>
          <select className={inputClass} value={direction} onChange={(e) => setDirection(e.target.value as "add" | "cut")}>
            <option value="add">{l.add}</option>
            <option value="cut">{l.cut}</option>
          </select>
        </Field>
        <Field label={l.amount}>
          <RupeeInput value={amount} onChange={setAmount} />
        </Field>
      </div>
    </DeskDialog>
  );
}

/** Take back more, less or nothing this month. The rest of the advance waits. */
export function AdvanceNowDialog({ person, name, month, onClose }: { person: DraftPerson; name: string; month: string; onClose: () => void }) {
  const { pending, answer } = useAnswer(onClose);
  const [amount, setAmount] = useState(() => String(paise(person.slip?.advance ?? "0") / 100n));
  const a = c.advanceNow;
  const owed = paise(person.advanceOwed);
  const tooMuch = paise(amount || "0") > owed;
  return (
    <DeskDialog
      title={a.title(name, monthLong(month))}
      body={a.sub(rupeesOf(owed))}
      confirm={c.save}
      pending={pending}
      disabled={tooMuch || amount === ""}
      aside={
        person.advanceTyped !== null ? (
          <button type="button" className={btn.ghost} disabled={pending} onClick={() => answer(person.staffId, month, { advance: null }, a.done)}>
            {a.usual}
          </button>
        ) : undefined
      }
      onClose={onClose}
      onSubmit={() => answer(person.staffId, month, { advance: fromPaise(paise(amount || "0")) }, a.done)}
    >
      <Field label={a.amount(monthLong(month))} hint={a.hint} error={tooMuch ? a.tooMuch(rupeesOf(owed)) : null}>
        <RupeeInput value={amount} onChange={setAmount} autoFocus invalid={tooMuch} />
      </Field>
    </DeskDialog>
  );
}

/** What somebody suspended gets for this month (A14). */
export function SuspendedPayDialog({ person, name, month, onClose }: { person: DraftPerson; name: string; month: string; onClose: () => void }) {
  const { pending, answer } = useAnswer(onClose);
  const [share, setShare] = useState(person.suspendedPay ?? "half");
  return (
    <DeskDialog title={c.addOne.suspendedTitle(name)} body={c.addOne.suspendedSub(monthLong(month))} confirm={c.save} pending={pending} onClose={onClose} onSubmit={() => answer(person.staffId, month, { suspendedPay: share }, `${name}: ${c.addOne[share].toLowerCase()}.`)}>
      <div>
        <Seg value={share} label={c.run.panel.suspendedPay} onChange={setShare} options={(["full", "half", "none"] as const).map((v) => ({ value: v, label: c.addOne[v] }))} />
      </div>
    </DeskDialog>
  );
}

/** Days worked, for someone paid by the day where attendance doesn't say. */
export function DaysDialog({ person, name, month, onClose }: { person: DraftPerson; name: string; month: string; onClose: () => void }) {
  const { pending, answer } = useAnswer(onClose);
  const [text, setText] = useState(person.typedDays === null ? "" : String(person.typedDays));
  const max = person.maxDays ?? 31;
  const days = readDays(text, max);
  const worth = days === null ? null : rupeesOf((paise(person.rate ?? "0") * BigInt(Math.round(days * 2))) / 2n);
  return (
    <DeskDialog
      title={c.addOne.daysTitle(name)}
      body={c.addOne.daysSub(rupees(person.rate), monthLong(month))}
      confirm={c.save}
      pending={pending}
      disabled={days === null}
      onClose={onClose}
      onSubmit={() => answer(person.staffId, month, { typedDays: days }, `${name}: ${c.days(days ?? 0)}.`)}
    >
      <Field label={c.addOne.days} hint={worth ? `= ${worth}` : c.addOne.daysHint(max)} error={text && days === null ? c.addOne.daysBad(max) : null}>
        <input autoFocus inputMode="decimal" className={cn(inputClass, "font-semibold tabular-nums")} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
    </DeskDialog>
  );
}

/** Unpaid days typed straight into the table, for a school that doesn't mark attendance (P12). Enter goes down a row. */
export function DaysCell({ person, name, month, locked }: { person: DraftPerson; name: string; month: string; locked: boolean }) {
  const daily = person.rate !== null;
  const saved = person.typedDays === null ? (daily ? "" : "0") : String(person.typedDays);
  const [text, setText] = useState<string | null>(null);
  const { pending, answer } = useAnswer(() => setText(null));
  const max = person.maxDays ?? 31;
  const shown = text ?? saved;
  const bad = shown !== "" && readDays(shown, max) === null;
  return (
    <span className="inline-flex flex-col items-end">
      <input
        data-days
        inputMode="decimal"
        autoComplete="off"
        aria-label={daily ? c.run.workedFor(name) : c.run.unpaidFor(name)}
        title={bad ? c.run.daysBad(max) : undefined}
        aria-invalid={bad || undefined}
        disabled={locked || pending}
        value={shown}
        onFocus={(e) => {
          const field = e.currentTarget;
          requestAnimationFrame(() => field.select());
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setText(null);
          if (e.key !== "Enter") return;
          const boxes = [...document.querySelectorAll<HTMLInputElement>("[data-days]:not(:disabled)")];
          boxes[boxes.indexOf(e.currentTarget) + 1]?.focus();
          e.currentTarget.blur();
        }}
        onBlur={() => {
          const days = readDays(shown, max);
          if (text === null || text === saved || days === null) return bad ? undefined : setText(null);
          answer(person.staffId, month, { typedDays: days }, `${name}: ${c.days(days)}.`);
        }}
        className={cn(inputClass, "h-8 w-16 px-2 text-right tabular-nums", bad && "border-danger")}
      />
      {daily ? <span className="mt-0.5 text-[11px] text-muted-foreground">{c.run.worked}</span> : null}
    </span>
  );
}
