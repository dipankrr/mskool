"use client";

import { ChevronDownIcon, ChevronUpIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import Link from "@/components/link";
import { useState, type ReactNode } from "react";
import {
  emptyOldFeeRow,
  markedOn,
  OLD_DUE_KEY,
  OLD_FEE_MODES,
  oldFeeIsNew,
  readRupees,
  receiptTotal,
  spread,
  unmark,
  type OldFeeMode,
  type OldFeeReceipt,
  type OldFeeRow,
  type OldFeeStamp,
} from "@repo/contracts/old-fees";

import { cn } from "@/lib/utils";

import { modeLabel, shortDate } from "../format";
import { Tag, btn } from "../ui";
import { oldFeesCopy as t } from "./copy";
import { AmountBox } from "./grid";
import { covers, newId, rs, type Sheet, type Work } from "./use-old-fees";

const field =
  "h-9 w-full min-w-0 rounded-[9px] border border-line-strong bg-card px-2.5 text-[13.5px] outline-none focus:border-primary focus:ring-[3px] focus:ring-ring/25 disabled:opacity-60";

function Labelled({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("grid min-w-0 gap-1 text-[12.5px] font-medium text-muted-foreground", className)}>
      {label}
      {children}
    </label>
  );
}

const Head = ({ children }: { children: ReactNode }) => <h3 className="mb-2 text-[13px] font-semibold">{children}</h3>;

// ---------------------------------------------------------------------------
// The class
// ---------------------------------------------------------------------------

export type ClassTotals = { received: number; waiting: number; off: number; due: number; oldDue: number };

/** Under the sheet: the class in three figures, beside what the school's own book says. */
export function ClassStrip({ sheet, totals, onRegister }: { sheet: Sheet; totals: ClassTotals; onRegister: (paise: number | null) => void }) {
  const gap = sheet.registerTotal === null ? null : totals.received - sheet.registerTotal;
  const one = (label: string, value: string, note?: string | null) => (
    <div className="min-w-0">
      <dt className="text-[12.5px] text-muted-foreground">{label}</dt>
      <dd className="font-heading text-[19px] leading-tight font-semibold tabular-nums">{value}</dd>
      {note ? <dd className="text-[12px] text-muted-foreground">{note}</dd> : null}
    </div>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-line-strong px-3.5 py-2.5">
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {one(t.rail.received, rs(totals.received), totals.waiting > 0 ? t.rail.waiting(rs(totals.waiting)) : null)}
        {totals.off > 0 ? one(t.rail.off, rs(totals.off)) : null}
        {one(t.rail.due, rs(totals.due), totals.oldDue > 0 ? t.rail.oldPart(rs(totals.oldDue)) : null)}
      </dl>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:ml-auto">
        <span className={cn("text-[13px]", gap === null ? "text-muted-foreground" : gap === 0 ? "font-semibold text-primary-strong" : "font-semibold text-caution")}>
          {gap === null ? null : gap === 0 ? t.rail.match : gap > 0 ? t.rail.more(rs(gap)) : t.rail.less(rs(-gap))}
        </span>
        <label className="flex items-center gap-2 text-[13px] font-medium" title={t.rail.registerHint}>
          {t.rail.register}
          <AmountBox
            label={t.rail.register}
            value={sheet.registerTotal ?? 0}
            onSave={(n) => onRegister(n > 0 ? n : null)}
            className="h-9 w-[120px] rounded-[9px] border border-line-strong bg-card"
          />
        </label>
      </div>
    </div>
  );
}

export function Figures({ totals, inApp }: { totals: ClassTotals; inApp: number }) {
  return (
    <dl className="grid gap-2.5 text-[13.5px]">
      <Figure label={t.rail.received} value={rs(totals.received)} note={totals.waiting > 0 ? t.rail.waiting(rs(totals.waiting)) : null} />
      {inApp > 0 ? <Figure label={t.rail.saved} value={rs(inApp)} /> : null}
      {totals.off > 0 ? <Figure label={t.rail.off} value={rs(totals.off)} /> : null}
      <Figure label={t.rail.due} value={rs(totals.due)} note={totals.oldDue > 0 ? t.rail.oldPart(rs(totals.oldDue)) : null} />
    </dl>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt>
        {label}
        {note ? <span className="block text-[12.5px] text-muted-foreground">{note}</span> : null}
      </dt>
      <dd className="font-heading text-[19px] font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/** The school's own total beside ours: the quickest way to see that nothing was missed. */
export function Register({ sheet, received, onRegister }: { sheet: Sheet; received: number; onRegister: (paise: number | null) => void }) {
  const gap = sheet.registerTotal === null ? null : received - sheet.registerTotal;
  return (
    <div className="border-t pt-4">
      <Labelled label={t.rail.register}>
        <AmountBox
          label={t.rail.register}
          value={sheet.registerTotal ?? 0}
          onSave={(n) => onRegister(n > 0 ? n : null)}
          className="h-9 rounded-[9px] border border-line-strong bg-card"
        />
      </Labelled>
      <p className={cn("mt-1.5 text-[13px]", gap === null ? "text-muted-foreground" : gap === 0 ? "font-semibold text-primary-strong" : "font-semibold text-caution")}>
        {gap === null ? t.rail.registerHint : gap === 0 ? t.rail.match : gap > 0 ? t.rail.more(rs(gap)) : t.rail.less(rs(-gap))}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// One student
// ---------------------------------------------------------------------------

export function StudentRail({
  work,
  firstMonth,
  names,
  stamp,
  today,
  canLetOff,
  readOnly,
  sameAsk,
  notes,
  onChange,
  onSameForAll,
  onStep,
  onClose,
}: {
  work: Work;
  /** The sheet's first month, for the old due's hint. */
  firstMonth: string;
  names: Map<string, string>;
  stamp: OldFeeStamp;
  today: string;
  canLetOff: boolean;
  readOnly: boolean;
  /** Others with the same "new?" question open. */
  sameAsk: number;
  notes: ReactNode;
  onChange: (row: OldFeeRow) => void;
  onSameForAll: () => void;
  onStep: (by: 1 | -1) => void;
  onClose: () => void;
}) {
  const { student: s, row, cells, totals } = work;
  const [adding, setAdding] = useState(false);
  const isNew = oldFeeIsNew(s.facts, row);
  const ask = s.facts.newUnknown && !s.facts.billed && s.facts.dues.some((d) => d.only !== null);
  const receiptOf = (id: string, next: Partial<OldFeeReceipt>) => onChange({ ...row, receipts: row.receipts.map((r) => (r.id === id ? { ...r, ...next } : r)) });
  const marked = cells.filter((c) => c.marked > 0 || (c.off > 0 && !row.free));

  return (
    <div className="grid gap-5 p-[18px]">
      <div>
        <div className="flex items-start gap-1">
          <h2 className="min-w-0 flex-1 font-heading text-[19px] leading-tight font-semibold">{s.name}</h2>
          <button type="button" className={btn.iconSm} aria-label={t.rail.prev} title={t.rail.prev} onClick={() => onStep(-1)}>
            <ChevronUpIcon />
          </button>
          <button type="button" className={btn.iconSm} aria-label={t.rail.next} title={t.rail.next} onClick={() => onStep(1)}>
            <ChevronDownIcon />
          </button>
          <button type="button" className={btn.iconSm} aria-label={t.rail.close} title={t.rail.close} onClick={onClose}>
            <XIcon />
          </button>
        </div>
        <p className="text-[13px] text-muted-foreground">
          {[s.rollNumber, s.admissionNumber].filter(Boolean).join(" · ")}
        </p>
        <p className="mt-2 flex gap-5 text-[13.5px]">
          <span>
            {t.rail.received} <b className="font-semibold tabular-nums">{rs(totals.received + s.saved.reduce((n, p) => n + p.amount, 0))}</b>
          </span>
          <span>
            {t.rail.due} <b className="font-semibold tabular-nums">{rs(totals.due)}</b>
          </span>
        </p>
      </div>
      {notes}

      {ask ? (
        <div className={cn("rounded-xl p-3", isNew === null ? "bg-caution-tint" : "bg-sunk")}>
          <p className="text-[13.5px] font-semibold">{t.rail.newAsk}</p>
          <p className="mb-2.5 text-[12.5px] text-muted-foreground">{t.rail.newWhy}</p>
          <div className="flex flex-wrap gap-1.5">
            {([true, false] as const).map((v) => (
              <button
                key={String(v)}
                type="button"
                disabled={readOnly}
                aria-pressed={isNew === v && row.isNew !== null}
                className={cn(btn.secSm, row.isNew === v && "border-primary bg-primary-tint text-primary-strong")}
                onClick={() => onChange({ ...row, isNew: v })}
              >
                {v ? t.rail.yes : t.rail.no}
              </button>
            ))}
            {sameAsk > 0 && isNew === null ? (
              <button type="button" className={btn.ghostSm} disabled={readOnly} onClick={onSameForAll}>
                {t.rail.sameForAll(sameAsk)}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <section>
        <Head>{t.rail.receipts}</Head>
        {row.receipts.length === 0 && !adding ? <p className="mb-2 text-[13px] text-muted-foreground">{t.rail.empty}</p> : null}
        <div className="grid gap-2.5">
          {row.receipts.map((r) => (
            <Receipt
              key={r.id}
              r={r}
              dues={s.facts.dues}
              names={names}
              today={today}
              readOnly={readOnly}
              onChange={(next) => receiptOf(r.id, next)}
              onRemove={() => {
                const keys = Object.keys(r.items);
                const next = { ...row, receipts: row.receipts.filter((x) => x.id !== r.id) };
                // A let-off goes with the payment it was made on.
                onChange(keys.reduce((acc, k) => (markedOn(acc, k) === 0 ? unmark(acc, k) : acc), next));
              }}
            />
          ))}
          {adding ? (
            <AddReceipt
              work={work}
              names={names}
              stamp={stamp}
              today={today}
              onAdd={(receipt) => {
                const prices = Object.fromEntries(cells.filter((c) => receipt.items[c.due.key]).map((c) => [c.due.key, c.due.net]));
                onChange({ ...row, nothingPaid: false, receipts: [...row.receipts, receipt], prices: { ...row.prices, ...prices } });
                setAdding(false);
              }}
              onCancel={() => setAdding(false)}
            />
          ) : readOnly || row.free ? null : (
            <button type="button" className={cn(btn.secSm, "justify-self-start")} onClick={() => setAdding(true)}>
              <PlusIcon />
              {t.rail.add}
            </button>
          )}
        </div>
      </section>

      {marked.length > 0 ? (
        <section>
          <Head>{t.rail.fees}</Head>
          <div className="divide-y">
            {marked.map((c) => {
              const how = row.off[c.due.key];
              const rest = c.due.net - c.due.paid - c.marked;
              const setOff = (v: string) => {
                const off = { ...row.off };
                delete off[c.due.key];
                if (v === "once" || v === "monthly") off[c.due.key] = v;
                onChange({ ...row, off });
              };
              return (
                <div key={c.due.key} className="grid gap-1.5 py-2">
                  <div className="flex items-baseline justify-between gap-2 text-[13.5px]">
                    <span>{names.get(c.due.key) ?? c.due.label}</span>
                    <span className="tabular-nums">
                      <b className="font-semibold">{rs(c.marked)}</b> <span className="text-muted-foreground">{t.rail.price(rs(c.due.net - c.due.paid))}</span>
                    </span>
                  </div>
                  {rest > 0 && c.marked > 0 && !row.free ? (
                    <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                      <span className="whitespace-nowrap">{t.rail.rest(rs(rest))}</span>
                      <select
                        className={cn(field, "h-8 text-[13px] text-foreground")}
                        value={how ?? ""}
                        disabled={readOnly || !canLetOff}
                        title={canLetOff ? undefined : t.rail.noRight}
                        onChange={(e) => setOff(e.target.value)}
                      >
                        <option value="">{t.rail.restDue}</option>
                        <option value="once">{t.rail.restOnce}</option>
                        {c.due.month && !c.due.service && c.due.paid === 0 ? <option value="monthly">{t.rail.restMonthly}</option> : null}
                      </select>
                    </label>
                  ) : c.off > 0 && !how ? (
                    <span className="text-[12.5px] text-caution">{t.grid.off(rs(c.off))}</span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="grid gap-3 border-t pt-4">
        <Labelled label={t.rail.oldDueHint(firstMonth)}>
          {s.facts.oldDueInApp === null ? (
            <AmountBox
              label={t.rail.oldDue}
              value={row.oldDue}
              readOnly={readOnly}
              onSave={(n) => onChange({ ...row, oldDue: n, nothingPaid: row.nothingPaid })}
              className="h-9 rounded-[9px] border border-line-strong bg-card"
            />
          ) : (
            <span className="text-[13.5px] text-foreground">
              {rs(s.facts.oldDueInApp)} · {t.grid.inApp}
            </span>
          )}
        </Labelled>
        {s.facts.billed ? null : (
          <Labelled label={t.rail.noFees}>
            <select
              className={cn(field, "text-foreground")}
              value={row.free ?? ""}
              disabled={readOnly || !canLetOff}
              title={canLetOff ? undefined : t.rail.noRight}
              onChange={(e) => onChange({ ...row, free: (e.target.value || null) as OldFeeRow["free"], nothingPaid: false })}
            >
              <option value="">{t.rail.freeNo}</option>
              <option value="rte">{t.rail.freeRte}</option>
              <option value="staff">{t.rail.freeStaff}</option>
              <option value="other">{t.rail.freeOther}</option>
            </select>
          </Labelled>
        )}
        {row.receipts.length === 0 && !row.free && !s.facts.billed ? (
          <label className="flex items-center gap-2 text-[13.5px]">
            <input type="checkbox" className="size-4 accent-primary" checked={row.nothingPaid} disabled={readOnly} onChange={(e) => onChange({ ...row, nothingPaid: e.target.checked })} />
            {t.rail.nothing}
          </label>
        ) : null}
      </section>

      {s.saved.length > 0 ? (
        <section className="border-t pt-4">
          <Head>{t.rail.saved}</Head>
          <ul className="grid gap-1.5 text-[13px]">
            {s.saved.map((p) => (
              <li key={p.id} className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate">
                  {shortDate(p.date)} · {modeLabel(p.mode)}
                  <span className="text-muted-foreground"> · {p.paperNumber ?? p.receiptNumber}</span>
                </span>
                <b className="font-semibold tabular-nums">{rs(p.amount)}</b>
              </li>
            ))}
          </ul>
          <Link href={`/fees/students/${s.studentId}`} className={cn(btn.link, "mt-2 inline-block text-[13px]")}>
            {t.rail.page}
          </Link>
        </section>
      ) : null}

      {!readOnly && (row.receipts.length > 0 || row.oldDue > 0 || row.free) ? (
        <button type="button" className={cn(btn.ghostSm, "justify-self-start text-danger")} onClick={() => onChange({ ...emptyOldFeeRow(), isNew: row.isNew })}>
          {t.rail.clear}
        </button>
      ) : null}
    </div>
  );
}

function When({
  value,
  today,
  readOnly,
  onChange,
}: {
  value: { date: string | null; mode: OldFeeMode; number?: string; chequeNo?: string; bank?: string; waiting?: boolean };
  today: string;
  readOnly?: boolean;
  onChange: (next: Partial<OldFeeReceipt>) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Labelled label={t.rail.day}>
          <input type="date" className={field} max={today} value={value.date ?? ""} disabled={readOnly} onChange={(e) => onChange({ date: e.target.value || null })} />
        </Labelled>
        <Labelled label={t.rail.how}>
          <select className={field} value={value.mode} disabled={readOnly} onChange={(e) => onChange({ mode: e.target.value as OldFeeMode })}>
            {OLD_FEE_MODES.map((m) => (
              <option key={m} value={m}>
                {t.modes[m]}
              </option>
            ))}
          </select>
        </Labelled>
      </div>
      <Labelled label={t.rail.number}>
        <input className={field} maxLength={50} placeholder={t.rail.optional} value={value.number ?? ""} disabled={readOnly} onChange={(e) => onChange({ number: e.target.value })} />
      </Labelled>
      {value.mode === "cheque" ? (
        <>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" className="size-4 accent-primary" checked={value.waiting ?? false} disabled={readOnly} onChange={(e) => onChange({ waiting: e.target.checked })} />
            {t.rail.waitingBox}
          </label>
          <div className="grid grid-cols-2 gap-2">
            <Labelled label={t.rail.chequeNo}>
              <input className={field} maxLength={50} value={value.chequeNo ?? ""} disabled={readOnly} onChange={(e) => onChange({ chequeNo: e.target.value })} />
            </Labelled>
            <Labelled label={t.rail.bank}>
              <input className={field} maxLength={100} value={value.bank ?? ""} disabled={readOnly} onChange={(e) => onChange({ bank: e.target.value })} />
            </Labelled>
          </div>
        </>
      ) : null}
    </>
  );
}

/** One paper receipt. Closed it is one line; open, its day, number and way of paying. */
function Receipt({
  r,
  dues,
  names,
  today,
  readOnly,
  onChange,
  onRemove,
}: {
  r: OldFeeReceipt;
  dues: Work["student"]["facts"]["dues"];
  names: Map<string, string>;
  today: string;
  readOnly: boolean;
  onChange: (next: Partial<OldFeeReceipt>) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-line-strong">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-start gap-2 rounded-xl p-3 text-left hover:bg-sunk">
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-semibold">
            {r.date ? shortDate(r.date) : t.stamp.unknown} · {t.modes[r.mode]}
            {r.number ? ` · ${r.number}` : ""}
            {r.mode === "cheque" && r.waiting ? (
              <Tag tone="cau" className="ml-1.5">
                {t.rail.waitingBox}
              </Tag>
            ) : null}
          </span>
          <span className="block text-[12.5px] text-muted-foreground">{covers(r, dues, names)}</span>
        </span>
        <b className="text-[13.5px] font-semibold tabular-nums">{rs(receiptTotal(r))}</b>
      </button>
      {open ? (
        <div className="grid gap-2.5 border-t p-3">
          <When value={r} today={today} readOnly={readOnly} onChange={onChange} />
          {Object.entries(r.items).map(([k, n]) => (
            <div key={k} className="grid grid-cols-[1fr_120px] items-center gap-2 text-[13px]">
              {k === OLD_DUE_KEY ? t.rail.oldPaid : names.get(k)}
              <AmountBox
                label={names.get(k) ?? ""}
                value={n}
                readOnly={readOnly}
                onSave={(v) => {
                  const items = { ...r.items };
                  if (v > 0) items[k] = v;
                  else delete items[k];
                  onChange({ items });
                }}
                className="h-9 rounded-[9px] border border-line-strong bg-card"
              />
            </div>
          ))}
          <div className="grid grid-cols-[1fr_120px] items-end gap-2">
            <Labelled label={t.rail.other}>
              <input
                className={field}
                maxLength={100}
                placeholder={t.rail.otherWhat}
                disabled={readOnly}
                value={r.other?.what ?? ""}
                onChange={(e) => onChange({ other: { what: e.target.value, amount: r.other?.amount ?? 0 } })}
              />
            </Labelled>
            <AmountBox
              label={t.rail.other}
              value={r.other?.amount ?? 0}
              readOnly={readOnly}
              onSave={(v) => onChange({ other: { what: r.other?.what ?? "", amount: v } })}
              className="h-9 rounded-[9px] border border-line-strong bg-card"
            />
          </div>
          {readOnly ? null : (
            <button type="button" className={cn(btn.ghostSm, "justify-self-start text-danger")} onClick={onRemove}>
              <Trash2Icon />
              {t.rail.remove}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** From a receipt book: the amount, the day and the number; the fees are worked out, oldest first. */
function AddReceipt({
  work,
  names,
  stamp,
  today,
  onAdd,
  onCancel,
}: {
  work: Work;
  names: Map<string, string>;
  stamp: OldFeeStamp;
  today: string;
  onAdd: (r: OldFeeReceipt) => void;
  onCancel: () => void;
}) {
  const [amount, setAmount] = useState("");
  const [r, setR] = useState<Omit<OldFeeReceipt, "items">>({ id: newId(), date: stamp.date, mode: stamp.mode });
  const [what, setWhat] = useState("");
  const [other, setOther] = useState("");
  const total = readRupees(amount) ?? 0;
  const forOther = Math.min(readRupees(other) ?? 0, total);
  const plan = spread(work.student.facts, work.row, total - forOther);
  const parts = Object.entries(plan.items);
  const ok = total > 0 && plan.over === 0 && (forOther === 0 || what.trim() !== "");
  return (
    <form
      className="grid gap-2.5 rounded-xl border border-primary p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onAdd({ ...r, items: plan.items, ...(forOther > 0 ? { other: { what: what.trim(), amount: forOther } } : {}) });
      }}
    >
      <Labelled label={t.rail.amount}>
        <input autoFocus inputMode="decimal" className={cn(field, "text-[15px] font-semibold tabular-nums")} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Labelled>
      <When value={r} today={today} onChange={(next) => setR({ ...r, ...next })} />
      <div className="grid grid-cols-[1fr_96px] items-end gap-2">
        <Labelled label={t.rail.other}>
          <input className={field} maxLength={100} placeholder={t.rail.otherWhat} value={what} onChange={(e) => setWhat(e.target.value)} />
        </Labelled>
        <input inputMode="decimal" aria-label={t.rail.other} className={cn(field, "text-right tabular-nums")} value={other} onChange={(e) => setOther(e.target.value)} />
      </div>
      <div className="text-[13px]">
        {parts.length === 0 ? (
          <p className="text-muted-foreground">{t.rail.coversNone}</p>
        ) : (
          <>
            <p className="mb-1 text-muted-foreground">{t.rail.covers}</p>
            {parts.map(([k, n]) => (
              <p key={k} className="flex justify-between tabular-nums">
                <span>{names.get(k)}</span>
                <span className="font-semibold">{rs(n)}</span>
              </p>
            ))}
          </>
        )}
        {plan.over > 0 ? <p className="mt-1 text-danger">{t.rail.tooMuch(rs(plan.over))}</p> : null}
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={!ok} className={cn(btn.pri, "h-[34px]")}>
          {t.rail.put}
        </button>
        <button type="button" className={btn.ghostSm} onClick={onCancel}>
          {t.rail.cancel}
        </button>
      </div>
    </form>
  );
}
