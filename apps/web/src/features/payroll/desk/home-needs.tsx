"use client";

import { BanknoteIcon, CalendarDaysIcon, CheckIcon, ClockIcon, PauseIcon, TriangleAlertIcon, UserPlusIcon, WalletIcon, type LucideIcon } from "lucide-react";
import Link from "@/components/link";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { byId, jobLine, monthLong, rupees, rupeesOf, sameNames, shortDate, usePayrollScope, type PayDue, type PayrollHome } from "./data";
import { homeCopy } from "./home-copy";
import type { Soon } from "./home-logic";
import { sum } from "./logic";
import { Card, btn } from "./ui";

const t = homeCopy.needs;
type Tone = "red" | "amber" | "blue" | "violet";
type Need = { key: string; icon: LucideIcon; tone: Tone; title: string; sub?: string; label: string } & ({ href: string } | { settle: string; name: string });

const TINT: Record<Tone, string> = {
  red: "bg-danger-tint text-danger",
  amber: "bg-caution-tint text-caution",
  blue: "bg-area-fees-tint text-area-fees",
  violet: "bg-area-staff-tint text-area-staff",
};
const SHOWN = 6;
/** More people than this owed from earlier are one row with the total. */
const OWED_EACH = 3;

/** Everything waiting for somebody, the problems first. Each row opens where it is put right. */
export function useNeeds(data: PayrollHome, soon: Soon | null, tracked: boolean): Need[] {
  const { can, isLocked } = usePayrollScope();
  const people = byId(data.people);
  const twins = sameNames(data.people);
  const name = (id: string) => {
    const p = people.get(id);
    return !p ? c.nothing : twins.has(id) ? `${p.name} (${p.employeeCode})` : p.name;
  };
  /** The word on the button, for whoever may do it. Others can only open and look. */
  const may = (id: string, label: string) => (can.manage && !isLocked(people.get(id)) ? label : c.open);
  const { draft, latest } = data;

  const missing = (id: string, month: string) => {
    const joined = people.get(id)?.joinedOn;
    return { icon: UserPlusIcon, tone: "red" as const, title: c.home.noSalary(name(id)), sub: joined?.startsWith(month) ? t.joinedNotIn(shortDate(joined), monthLong(month)) : t.notIn(monthLong(month)), label: may(id, t.setSalary), href: `/payroll/month?month=${month}` };
  };

  const fixes = (draft?.people ?? []).flatMap((p): Need[] => {
    if (!draft || !p.problem || p.heldReason) return [];
    const id = p.staffId;
    const at = { key: `fix-${id}`, href: `/payroll/month?month=${draft.month}` };
    switch (p.problem) {
      case "no_salary":
        return [{ ...missing(id, draft.month), ...at }];
      case "needs_days":
        return [{ ...at, icon: CalendarDaysIcon, tone: "amber", title: c.home.needsDays(name(id)), sub: p.rate ? c.run.fix.needsDaysSub(rupees(p.rate)) : undefined, label: may(id, t.typeDays) }];
      case "suspended":
        return [{ ...at, icon: PauseIcon, tone: "amber", title: c.home.suspended(name(id)), sub: c.run.fix.suspendedSub, label: may(id, t.decide) }];
      case "short":
        return [{ ...at, icon: TriangleAlertIcon, tone: "red", title: c.home.short(name(id)), sub: p.short ? t.shortBy(rupees(p.short)) : c.run.fix.shortSub, label: c.open }];
      case "mismatch":
        return [{ ...at, icon: TriangleAlertIcon, tone: "red", title: c.home.mismatch(name(id)), sub: p.slip && p.second ? c.run.fix.mismatchSub(rupees(p.slip.net), rupees(p.second)) : undefined, label: c.open }];
    }
  });

  const waiting = (latest?.waiting ?? []).map((w): Need => {
    const month = latest!.month;
    const id = w.staffId;
    const at = { key: `wait-${id}`, href: `/payroll/month?month=${month}` };
    switch (w.reason) {
      case "no_salary":
        return { ...missing(id, month), ...at };
      case "needs_days":
        return { ...at, icon: CalendarDaysIcon, tone: "amber", title: c.month.waiting.days(name(id)), sub: w.rate ? c.month.waiting.daysSub(rupees(w.rate), monthLong(month)) : undefined, label: may(id, t.typeDays) };
      case "suspended":
        return { ...at, icon: PauseIcon, tone: "amber", title: c.home.suspended(name(id)), sub: c.month.waiting.suspendedSub, label: may(id, t.decide) };
      case "mismatch":
        return { ...at, icon: TriangleAlertIcon, tone: "red", title: c.home.mismatch(name(id)), sub: c.month.waiting.mismatchSub, label: c.open };
      case "ready":
        return { ...at, icon: UserPlusIcon, tone: "amber", title: t.notAdded(name(id), monthLong(month)), sub: w.net ? c.month.waiting.readySub(rupees(w.net)) : undefined, label: may(id, t.add) };
    }
  });

  const leavers = data.leavers.flatMap(({ staffId, toPay }): Need[] => {
    const person = people.get(staffId);
    return person ? [{ key: `left-${staffId}`, icon: WalletIcon, tone: "violet", title: t.settle(name(staffId)), sub: t.toPay(jobLine(person), rupees(toPay)), label: c.home.settle, settle: staffId, name: person.name }] : [];
  });

  const rows: Need[] = [...fixes, ...waiting];
  if (latest?.leftOut) {
    rows.push({ key: "leftOut", icon: UserPlusIcon, tone: "amber", title: t.leftOut(latest.leftOut, monthLong(latest.month)), label: c.open, href: `/payroll/month?month=${latest.month}` });
  }
  rows.push(...owedRows(data, name, can.pay), ...leavers);
  if (draft && !draft.countUnmarked) {
    rows.push(...draft.unmarked.map((d): Need => ({ key: d.date, icon: CalendarDaysIcon, tone: "amber", title: c.home.notMarked(shortDate(d.date)), sub: t.unmarked(d.staffIds.length), label: c.home.mark, href: `/staff/attendance?date=${d.date}` })));
  }
  if (tracked && soon && soon.rest > 0) {
    rows.push({ key: "soon", icon: ClockIcon, tone: "amber", title: t.notReady(soon.rest, monthLong(soon.month)), label: t.see, href: `/payroll/month?month=${soon.month}` });
  }
  return [...rows.filter((r) => r.tone === "red"), ...rows.filter((r) => r.tone !== "red")];
}

/** Salary due from earlier. Someone who left has their own row, and settling pays all of it. */
function owedRows(data: PayrollHome, name: (id: string) => string, canPay: boolean): Need[] {
  const left = new Set(data.leavers.map((l) => l.staffId));
  const by = new Map<string, PayDue[]>();
  for (const d of data.dues) if (!left.has(d.staffId)) by.set(d.staffId, [...(by.get(d.staffId) ?? []), d]);
  if (!by.size) return [];
  const base = { icon: BanknoteIcon, tone: "blue" as const, href: "/payroll/due" };
  if (by.size > OWED_EACH) {
    // Every due, leavers too: this is the figure the Salary due page opens with.
    return [{ ...base, key: "owed", title: t.owedMany(new Set(data.dues.map((d) => d.staffId)).size, rupeesOf(sum(data.dues.map((d) => d.left)))), sub: from(data.dues), label: t.see }];
  }
  return [...by].map(([id, dues]) => {
    const held = dues.every((d) => d.held);
    return { ...base, key: `owed-${id}`, title: t.owed(name(id), rupeesOf(sum(dues.map((d) => d.left)))), sub: [from(dues), held ? c.status.held : null].filter(Boolean).join(" · "), label: canPay && !held ? t.pay : c.open };
  });
}

function from(dues: readonly PayDue[]): string {
  const months = [...new Set(dues.flatMap((d) => (d.month ? [d.month] : [])))].sort();
  const listed = months.length > 3 ? `${monthLong(months[0]!)} – ${monthLong(months.at(-1)!)}` : months.map(monthLong).join(", ");
  const old = dues.some((d) => d.month === null);
  return !old ? t.from(listed) : listed ? t.beforeToo(listed) : t.before;
}

export function NeedsCard({ rows, onSettle }: { rows: readonly Need[]; onSettle: (staffId: string) => void }) {
  const [all, setAll] = useState(false);
  if (!rows.length) {
    return (
      <p className="flex items-center gap-2 px-1 text-[13px] text-muted-foreground">
        <CheckIcon className="size-4 text-primary-strong" strokeWidth={2.4} aria-hidden />
        {t.none}
      </p>
    );
  }
  return (
    <Card className="px-[22px] pt-[18px] pb-2.5">
      <h2 className="font-heading text-[17px] font-semibold">{t.title}</h2>
      <ul className="mt-1.5">
        {(all ? rows : rows.slice(0, SHOWN)).map((r) => (
          <li key={r.key} className="flex items-center gap-3.5 border-t py-2.5 first:border-t-0">
            <span className={cn("grid size-9 shrink-0 place-items-center rounded-[10px]", TINT[r.tone])} aria-hidden>
              <r.icon className="size-[17px]" />
            </span>
            <span className="min-w-0 flex-1">
              <b className="block text-[13.5px] font-semibold">{r.title}</b>
              {r.sub ? <span className="block text-[12.5px] text-muted-foreground">{r.sub}</span> : null}
            </span>
            {"href" in r ? (
              <Link href={r.href} className={btn.secSm} aria-label={`${r.label}: ${r.title}`}>
                {r.label}
              </Link>
            ) : (
              <button type="button" className={btn.secSm} aria-label={`${r.label}: ${r.name}`} onClick={() => onSettle(r.settle)}>
                {r.label}
              </button>
            )}
          </li>
        ))}
      </ul>
      {rows.length > SHOWN ? (
        <button type="button" className={cn(btn.ghostSm, "mb-1 -ml-2.5")} aria-expanded={all} onClick={() => setAll((x) => !x)}>
          {all ? c.home.showFewer : c.home.showAll(rows.length)}
        </button>
      ) : null}
    </Card>
  );
}
