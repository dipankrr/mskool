"use client";

import { trpc } from "@/lib/trpc/client";

import { fixBtn, type Fix } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { jobLine, monthLong, rupees, usePayrollScope, useSave, type PayMonth, type PayPerson, type PayWaiting } from "./data";
import { runCopy as t } from "./run-copy";

const URGENT: readonly PayWaiting["reason"][] = ["mismatch", "no_salary", "needs_days", "suspended", "ready"];

/**
 * People the month can't work out yet or left out, and pay whose days changed
 * since, each with the one thing that fixes it. Someone only left out waits
 * behind pay that is wrong.
 */
export function useWaiting({ data, people, changed, onSalary, onAdd }: { data: PayMonth | undefined; people: ReadonlyMap<string, PayPerson>; changed: readonly Fix[]; onSalary: (person: PayPerson) => void; onAdd: (waiting: PayWaiting) => void }): Fix[] {
  const { scope, can, isLocked } = usePayrollScope();
  const add = trpc.payroll.addToMonth.useMutation();
  const { pending, save } = useSave(() => undefined);
  if (!data) return [];
  const w = c.month.waiting;
  const month = monthLong(data.month);

  const look = (x: PayWaiting, p: PayPerson): Pick<Fix, "tag" | "sub"> => {
    if (x.reason === "no_salary") return { tag: { tone: "cri", text: t.tag.noPay }, sub: p.leftOn ? w.noSalaryLeft(jobLine(p)) : w.noSalaryNoJob };
    if (x.reason === "needs_days") return { tag: { tone: "cau", text: c.month.byDay }, sub: data.added ? w.daysSub(rupees(x.rate), month) : w.daysSoon(rupees(x.rate)) };
    if (x.reason === "suspended") return { tag: { tone: "cau", text: t.tag.suspended }, sub: data.added ? w.suspendedSub : w.suspendedSoon };
    if (x.reason === "mismatch") return { tag: { tone: "cri", text: c.run.status.mismatch }, sub: w.mismatchSub };
    return { tag: { tone: "neu", text: t.tag.left(month) }, sub: w.readySub(rupees(x.net)) };
  };
  const action = (x: PayWaiting, person: PayPerson): { label: string; run: () => void } | null => {
    if (!can.manage || isLocked(person) || x.reason === "mismatch") return null;
    if (x.reason === "no_salary") return { label: w.setSalary, run: () => onSalary(person) };
    if (!data.added) return null;
    if (x.reason === "ready") return { label: w.add, run: () => void save(() => add.mutateAsync({ ...scope, staffId: x.staffId, month: data.month }), c.addOne.done(person.name, month)) };
    return { label: x.reason === "needs_days" ? w.typeDays : w.decide, run: () => onAdd(x) };
  };

  const waiting = data.waiting
    .filter((x) => people.has(x.staffId) && (data.added || x.reason !== "ready"))
    .sort((a, b) => URGENT.indexOf(a.reason) - URGENT.indexOf(b.reason))
    .map((x) => {
      const person = people.get(x.staffId)!;
      const does = action(x, person);
      const fix: Fix = {
        key: x.staffId,
        person,
        ...look(x, person),
        actions: does ? (
          <button type="button" className={fixBtn} disabled={pending} aria-label={`${does.label}: ${person.name}`} onClick={does.run}>
            {does.label}
          </button>
        ) : null,
      };
      return { late: x.reason === "ready", fix };
    });
  return [...waiting.filter((x) => !x.late).map((x) => x.fix), ...(data.added ? changed : []), ...waiting.filter((x) => x.late).map((x) => x.fix)];
}
