"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import Link from "@/components/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { localMonthLabel } from "../format";
import { btn, td, th } from "../ui";
import { checkCopy as t } from "./copy";

export type Check = inferRouterOutputs<AppRouter>["fees"]["check"]["list"];
export type Kind = Check["groups"][number]["kind"];
export type Item = Check["groups"][number]["items"][number];

export function hrefOf(kind: Kind, item: Item): string {
  switch (kind) {
    case "class_no_plan":
    case "not_started":
    case "periods_missing":
    case "retired_type":
      return `/fees/setup?step=plans${item.classId ? `&class=${item.classId}` : ""}`;
    case "dues_missing":
      return "/fees/setup?step=dues";
    case "no_class":
    case "same_child":
    case "no_phone":
      return `/students/${item.studentId}`;
    default:
      return `/fees/students/${item.studentId}`;
  }
}

/** "June 2026" → the page's language, keeping the year; a term's name passes through. */
const period = (label: string) => {
  const [month = "", year] = label.split(" ");
  return year && /^\d{4}$/.test(year) ? `${localMonthLabel(month)} ${year}` : label;
};

type Column = { head: string; cell: (item: Item) => ReactNode };

const c = t.columns;
const place: Column = { head: c.class, cell: (i) => i.place };
const plan: Column = { head: c.plan, cell: (i) => i.place };
const count: Column = { head: c.students, cell: (i) => i.count };
const admission: Column = { head: c.admission, cell: (i) => i.details.join(", ") };

/** Each problem's own columns, after its name: only what tells one row from the next. */
const COLUMNS: Record<Kind, { name: string; rest: Column[] }> = {
  class_no_plan: { name: c.class, rest: [count] },
  not_started: { name: c.plan, rest: [count] },
  plan_unclear: { name: c.student, rest: [place, { head: c.choose, cell: (i) => i.details.join(", ") }] },
  not_billed: { name: c.student, rest: [place, { head: c.plan, cell: (i) => i.details[0] }] },
  no_class: { name: c.student, rest: [admission] },
  record_cancelled: { name: c.student, rest: [place] },
  dues_missing: { name: "", rest: [] },
  wrong_plan: {
    name: c.student,
    rest: [place, { head: c.paysNow, cell: (i) => i.details[0] || "—" }, { head: c.shouldPay, cell: (i) => i.details[1] }],
  },
  periods_missing: { name: c.fee, rest: [plan, { head: c.leftOut, cell: (i) => i.details.map(period).join(", ") }] },
  retired_type: { name: c.fee, rest: [plan] },
  same_child: { name: c.student, rest: [place, admission] },
  no_phone: { name: c.student, rest: [place] },
};

const line = cn(td, "group-last:border-b-0 first:pl-[22px] last:pr-3.5");

/** One problem's rows. The name and the last button both go to where it is put right. */
export function ProblemTable({ kind, items, canMark, busy, onIgnore }: { kind: Kind; items: Item[]; canMark: boolean; busy: boolean; onIgnore: (item: Item) => void }) {
  const { name, rest } = COLUMNS[kind];
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr>
            {[name, ...rest.map((x) => x.head)].map((head) => (
              <th key={head} scope="col" className={cn(th, "first:pl-[22px]")}>
                {head}
              </th>
            ))}
            <th className={th} aria-label={t.columns.action} />
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="group hover:bg-sunk">
              <td className={line}>
                <Link href={hrefOf(kind, item)} className="font-semibold hover:underline">
                  {item.name}
                </Link>
              </td>
              {rest.map((x) => (
                <td key={x.head} className={cn(line, "text-ink-2 whitespace-normal tabular-nums")}>
                  {x.cell(item)}
                </td>
              ))}
              <td className={cn(line, "text-right")}>
                {canMark ? (
                  <button type="button" className={cn(btn.ghostSm, "mr-1 font-medium text-muted-foreground")} title={t.ignoreHint} aria-label={`${t.ignore}: ${item.name}`} disabled={busy} onClick={() => onIgnore(item)}>
                    {t.ignore}
                  </button>
                ) : null}
                <Link href={hrefOf(kind, item)} className={btn.secSm}>
                  {t.kinds[kind].fix}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What the school said to leave alone, and a way to bring each one back. */
export function IgnoredTable({ items, canMark, busy, onPutBack }: { items: Check["intended"]; canMark: boolean; busy: boolean; onPutBack: (kind: Kind, id: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr>
            <th scope="col" className={cn(th, "pl-[22px]")}>{c.name}</th>
            <th scope="col" className={th}>{c.problem}</th>
            <th className={th} aria-label={c.action} />
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={`${item.kind}:${item.id}`} className="group hover:bg-sunk">
              <td className={line}>
                <Link href={hrefOf(item.kind, item)} className="font-semibold hover:underline">
                  {item.name}
                </Link>
                {item.place ? <span className="ml-2 text-muted-foreground">{item.place}</span> : null}
              </td>
              <td className={cn(line, "text-ink-2")}>{t.kinds[item.kind].short}</td>
              <td className={cn(line, "text-right")}>
                {canMark ? (
                  <button type="button" className={btn.secSm} disabled={busy} onClick={() => onPutBack(item.kind, item.id)}>
                    {t.putBack}
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
