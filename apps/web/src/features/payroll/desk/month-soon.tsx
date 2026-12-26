"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { trpc } from "@/lib/trpc/client";

import type { Fix } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { byId, longDate, monthLong, rupees, rupeesOf, shortDate, usePayrollScope, useSave, type PayMonth, type PayPerson } from "./data";
import { sum } from "./logic";
import { runCopy as t } from "./run-copy";
import { EarlierLine, Rail, RailLine, railPart } from "./run-rail";
import { EmptyRows, FixRow, Group, Small, Who, WorkTable, num, td } from "./run-table";
import { DeskDialog, btn, orDash, rowOpens } from "./ui";

const m = c.month;
const COLS = [
  { label: m.cols.person, width: 32 },
  { label: m.cols.usual, width: 17 },
  { label: "", width: 11 },
  { label: "", width: 11 },
  { label: "", width: 11 },
  { label: m.cols.expected, width: 18 },
];

/** A month that hasn't been added: who still needs something, who is ready, and what they would get. */
export function SoonMonth({ data, people, twins, fixes, found, today }: { data: PayMonth; people: ReadonlyMap<string, PayPerson>; twins: ReadonlySet<string>; fixes: readonly Fix[]; /** Whether a name matches the search. */ found: (name: string) => boolean; today: string }) {
  const router = useRouter();
  const { can } = usePayrollScope();
  const [adding, setAdding] = useState(false);
  const usual = byId(data.usual);
  const all = data.waiting.filter((w) => w.reason === "ready");
  const ready = all.filter((w) => people.has(w.staffId) && found(people.get(w.staffId)!.name)).sort((a, b) => people.get(a.staffId)!.name.localeCompare(people.get(b.staffId)!.name));
  const listed = rupeesOf(sum(ready.map((w) => w.net ?? "0")));
  const note = (p: PayPerson) => {
    const raisedOn = usual.get(p.staffId)?.raisedOn;
    if (p.joinedOn?.startsWith(data.month)) return m.notes.joined(shortDate(p.joinedOn));
    return raisedOn ? m.notes.raised(shortDate(raisedOn)) : null;
  };

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <WorkTable
        cols={COLS}
        total={
          ready.length ? (
            <>
              <td>{c.run.total(ready.length)}</td>
              <td colSpan={4} />
              <td>{listed}</td>
            </>
          ) : null
        }
      >
        {fixes.length || ready.length ? null : <EmptyRows>{data.waiting.length ? m.empty : m.emptyMonth}</EmptyRows>}
        {fixes.length ? (
          <Group label={t.fix} n={fixes.length}>
            {fixes.map((x) => (
              <FixRow key={x.key} fix={x} twin={twins.has(x.person.staffId)} />
            ))}
          </Group>
        ) : null}
        {ready.length ? (
          <Group label={m.stats.ready} n={ready.length} sum={listed}>
            {ready.map((w) => {
              const person = people.get(w.staffId)!;
              return (
                <tr key={w.staffId} {...rowOpens(() => router.push(`/payroll/salaries/${w.staffId}`))} aria-label={person.name}>
                  <td className={td}>
                    <Who person={person} twin={twins.has(w.staffId)} />
                  </td>
                  <td className={`${num} text-muted-foreground`}>{orDash(usual.get(w.staffId)?.net ?? null)}</td>
                  <td colSpan={3} className={num}>
                    <Small>{note(person)}</Small>
                  </td>
                  <td className={`${num} font-semibold`}>{rupees(w.net)}</td>
                </tr>
              );
            })}
          </Group>
        ) : null}
      </WorkTable>

      <Rail>
        <div className={railPart}>
          <p className="text-muted-foreground">{m.stats.expected}</p>
          <p className="mt-0.5 font-heading text-[36px] leading-[1.1] font-medium tracking-[-0.02em] tabular-nums">{rupeesOf(sum(all.map((w) => w.net ?? "0")))}</p>
          <p className="mt-0.5 mb-2 text-[12.5px] text-muted-foreground">{m.stats.expectedSub}</p>
          <RailLine label={m.stats.ready}>{t.paidOf(all.length, data.waiting.length)}</RailLine>
          <EarlierLine data={data} />
        </div>
        {can.manage && `${data.month}-01` <= today ? (
          <div className={railPart}>
            <button type="button" className={`${btn.sec} w-full`} onClick={() => setAdding(true)}>
              {m.addNow}
            </button>
          </div>
        ) : null}
      </Rail>
      {adding ? <AddNowDialog month={data.month} dueOn={data.dueOn} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

function AddNowDialog({ month, dueOn, onClose }: { month: string; dueOn: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const add = trpc.payroll.addMonth.useMutation();
  const { pending, save } = useSave(onClose);
  return (
    <DeskDialog
      title={m.addNowTitle(monthLong(month))}
      body={m.addNowBody(longDate(dueOn))}
      confirm={m.addNow}
      pending={pending}
      onClose={onClose}
      onSubmit={() => void save(() => add.mutateAsync({ ...scope, month }), (r) => m.addNowDone(monthLong(month), r.people))}
    />
  );
}
