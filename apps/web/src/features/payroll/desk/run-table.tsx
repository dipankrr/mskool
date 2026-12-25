"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { type Fix } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { paise, plusMinus, rupees, rupeesOf, shortDate, type PayPayment, type PayPerson, type PaySlip } from "./data";
import { runCopy as t } from "./run-copy";
import type { Part } from "./run-logic";
import { Card, PersonCell, Tag, Tick, btn, rowOpens, td as baseTd, th as baseTh } from "./ui";

/** The month's one table, for a school on full payroll and one that only tracks payments. Six columns, always. */

export const COLS = 6;
export const td = cn(baseTd, "px-1.5 py-2 whitespace-normal first:pl-[18px] last:pr-4");
export const num = cn(td, "text-right tabular-nums");
/** The total row at the foot. */
const foot = "[&>td]:border-t [&>td]:border-t-line-strong [&>td]:bg-sunk [&>td]:px-1.5 [&>td]:py-3 [&>td]:text-right [&>td]:text-[13px] [&>td]:font-semibold [&>td]:whitespace-nowrap [&>td]:tabular-nums [&>td:first-child]:rounded-bl-[14px] [&>td:first-child]:pl-[18px] [&>td:first-child]:text-left [&>td:first-child]:whitespace-normal [&>td:last-child]:rounded-br-[14px] [&>td:last-child]:pr-4";

export type Col = { label: string; /** Share of the width, in percent. */ width: number; center?: boolean };

/**
 * Fixed shares, so a long name or reason wraps instead of pushing a column off
 * the card. The head stays on screen while a long list scrolls; a phone scrolls
 * the table sideways instead.
 */
export function WorkTable({ cols, children, total }: { cols: readonly Col[]; children: ReactNode; total?: ReactNode }) {
  return (
    <Card>
      <div className="max-md:overflow-x-auto">
        <table className="w-full min-w-[600px] table-fixed border-separate border-spacing-0 text-[13.5px]">
          <colgroup>
            {cols.map((x, i) => (
              <col key={i} style={{ width: `${x.width}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {cols.map((x, i) => (
                <th key={i} scope="col" className={cn(baseTh, "z-10 px-1.5 align-bottom leading-tight whitespace-normal first:rounded-tl-[14px] first:pl-[18px] last:rounded-tr-[14px] last:pr-4 md:sticky md:top-[60px]", i > 0 && (x.center ? "text-center" : "text-right"))}>
                  {x.label}
                </th>
              ))}
            </tr>
          </thead>
          {children}
          {total ? (
            <tfoot>
              <tr className={foot}>{total}</tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </Card>
  );
}

/** Some of the people, under a line that says who they are and what they come to. */
export function Group({ id, label, n, sum, note, tick, children }: { id?: string; label: string; n: number; sum?: string | null; note?: string; tick?: ReactNode; children: ReactNode }) {
  const cell = "border-b bg-sunk py-2 text-[13.5px] font-semibold";
  return (
    <tbody id={id} className="scroll-mt-28">
      <tr>
        <th scope="rowgroup" colSpan={COLS - 2} className={cn(cell, "pl-[18px] text-left")}>
          <span className="flex items-center gap-2.5">
            {tick}
            <span>
              {label}
              <span className="ml-1.5 font-medium text-muted-foreground tabular-nums">{n}</span>
              {note ? <span className="ml-1.5 text-xs font-medium text-muted-foreground">· {note}</span> : null}
            </span>
          </span>
        </th>
        <td colSpan={2} className={cn(cell, "pr-4 text-right tabular-nums")}>
          {sum}
        </td>
      </tr>
      {children}
    </tbody>
  );
}

export function EmptyRows({ children }: { children: ReactNode }) {
  return (
    <tbody>
      <tr>
        <td colSpan={COLS} className="px-4 py-12 text-center text-muted-foreground">
          {children}
        </td>
      </tr>
    </tbody>
  );
}

/** A name that wraps rather than being cut off: two people can share the start of one. */
export function Who({ person, note, twin }: { person: PayPerson; note?: string | null; twin?: boolean }) {
  return (
    <span className="block [&_b]:[overflow-wrap:anywhere] [&_b]:whitespace-normal [&_b+span]:whitespace-normal">
      <PersonCell person={person} note={note} twin={twin} size={28} />
    </span>
  );
}

export function TickBox({ on, partial, label, onClick }: { on: boolean; partial?: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={partial ? "mixed" : on} aria-label={label} onClick={onClick} className="-m-2 shrink-0 rounded-lg p-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25">
      <Tick on={on} partial={partial} />
    </button>
  );
}

export function FixRow({ fix, twin, id, on }: { fix: Fix; twin: boolean; id?: string; /** Their panel is open. */ on?: boolean }) {
  const opens = fix.onOpen ? rowOpens(fix.onOpen) : null;
  return (
    <tr {...opens} id={id} aria-label={fix.person.name} aria-expanded={opens ? Boolean(on) : undefined} className={cn(opens?.className, "scroll-mt-28 scroll-mb-4", on && "[&>td]:!bg-primary-tint/60")}>
      <td className={td}>
        <Who person={fix.person} twin={twin} />
      </td>
      <td colSpan={COLS - 3} className={td}>
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <Tag tone={fix.tag.tone}>{fix.tag.text}</Tag>
            <span className="mt-0.5 block text-[12.5px] text-muted-foreground tabular-nums">{fix.sub}</span>
          </span>
          {fix.days}
        </span>
      </td>
      <td colSpan={2} className={td}>
        <span className="flex flex-wrap items-center justify-end gap-1.5">{fix.actions}</span>
      </td>
    </tr>
  );
}

const small = "mt-0.5 block text-xs leading-[1.35] font-normal text-muted-foreground";
export function Small({ children, title, className }: { children: ReactNode; title?: string; className?: string }) {
  return (
    <span className={cn(small, className)} title={title}>
      {children}
    </span>
  );
}

const WORD: Partial<Record<Part["kind"], string>> = { ...t.short, pf: c.slip.pf, esi: c.slip.esi, tds: c.slip.tds, professionalTax: t.short.tax };
/** Why, in a few words. With more than one reason each has its amount, so none hides behind the sum. */
export function Reasons({ parts, amounts, unpaid }: { parts: readonly Part[]; /** Say the amount even of a single one. */ amounts?: boolean; unpaid?: number }) {
  if (!parts.length) return null;
  const word = (p: Part) => (p.kind === "unpaid" && unpaid ? c.run.panel.unpaid(unpaid) : (WORD[p.kind] ?? p.label));
  return parts.map((p, i) => (
    <Small key={i} className="[overflow-wrap:anywhere]">
      {word(p)}
      {parts.length > 1 || amounts ? <span className="whitespace-nowrap"> {amounts ? rupeesOf(p.amount) : plusMinus(p.amount)}</span> : null}
    </Small>
  ));
}

/** Whether somebody has their money: how and when, how much is left, or not yet. */
export function PaidCell({ slip, payments, canPay = false }: { canPay?: boolean; slip: Pick<PaySlip, "net" | "paid" | "left" | "held" | "heldReason">; payments: readonly PayPayment[] }) {
  // Newest first already, as the server sends them.
  const made = payments.filter((p) => !p.cancelled);
  const last = made[0];
  const when = last ? (made.length > 1 ? t.payments(made.length, shortDate(last.paidOn)) : `${t.box.modes[last.mode]}, ${shortDate(last.paidOn)}`) : null;
  const title = made.map((p) => [rupees(p.amount), c.mode[p.mode], shortDate(p.paidOn), p.reference].filter(Boolean).join(" · ")).join("\n") || undefined;
  const some = made.length > 0 && paise(slip.paid) > 0n;
  const full = paise(slip.left) === 0n;
  if (slip.held) {
    return (
      <>
        <Tag tone="neu">{c.status.held}</Tag>
        {slip.heldReason ? <Small className="[overflow-wrap:anywhere]">{slip.heldReason}</Small> : null}
        {some ? <Small title={title}>{t.paidBefore(rupees(slip.paid), when!)}</Small> : null}
      </>
    );
  }
  if (paise(slip.net) === 0n) return <Tag tone="neu">{c.status.none}</Tag>;
  if (full) {
    return (
      <>
        <Tag tone="pos">{c.status.paid}</Tag>
        {when ? <Small title={title}>{when}</Small> : null}
      </>
    );
  }
  if (some) {
    return (
      <>
        <Tag tone="cau">{c.status.part(rupees(slip.left))}</Tag>
        <Small title={title}>{t.paidBefore(rupees(slip.paid), when!)}</Small>
      </>
    );
  }
  // The button beside it already says so.
  return canPay ? null : <Tag tone="neu">{t.notYet}</Tag>;
}

export function LinkButton({ label, name, disabled, onClick }: { label: string; name: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={cn(btn.link, "text-xs disabled:opacity-50")} disabled={disabled} aria-label={`${label}: ${name}`} onClick={onClick}>
      {label}
    </button>
  );
}
