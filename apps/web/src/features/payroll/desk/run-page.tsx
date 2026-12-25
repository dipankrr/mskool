"use client";

import { PrinterIcon, Undo2Icon } from "lucide-react";
import { useCallback, useMemo, useState } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { NextLines, useChanged } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { byId, longDate, monthLong, payable, plusMinus, rupees, rupeesOf, sameNames, slipTarget, usePayrollPrint, usePayrollScope, type PayMonth, type PayPayment, type SlipLike } from "./data";
import { PayDialog, SalaryDialog } from "./dialogs";
import type { PayTarget } from "./logic";
import { MonthHead } from "./month-head";
import { SlipPaperDialog } from "./paper";
import { EveryonePaid, PayBox, useTicks } from "./pay-box";
import type { ReadyInfo } from "./ready";
import { runCopy as t } from "./run-copy";
import { DaysDialog, FinaliseDialog, HoldDraftDialog, ReopenDialog, SuspendedPayDialog } from "./run-dialogs";
import { GROUPS, counts, dayCount, groupOf, isDifferent, runRows, statusOf, totalsOf, type GroupKey, type RunRow } from "./run-logic";
import { RunPanel } from "./run-panel";
import { DraftRail, EarlierLine, HeldLine, PaidHead, Rail, SumLines, railPart } from "./run-rail";
import { PersonRow, StatusTag, byUrgency, useProblemRow, type FixDialog, type RowInfo } from "./run-rows";
import { EmptyRows, FixRow, Group, TickBox, WorkTable, type Col } from "./run-table";
import { Seg, btn } from "./ui";

const r = c.run;
type Tab = "all" | "look" | "toPay" | "held";
type Open = { kind: "finalise" | "reopen" } | { kind: "pay"; target: PayTarget } | { kind: FixDialog | "slip"; row: RunRow };

const LABEL: Record<GroupKey, string> = { fix: t.fix, different: t.different, same: t.same, toPay: c.status.toPay, paid: c.status.paid, none: c.status.none, held: c.status.held, notFinal: r.status.notFinal };
const DRAFT_COLS: readonly Col[] = [
  { label: r.cols.person, width: 27.5 },
  { label: r.cols.salary, width: 14 },
  { label: r.cols.unpaid, width: 12, center: true },
  { label: t.cols.change, width: 15.5 },
  { label: r.cols.cuts, width: 16 },
  { label: r.cols.net, width: 15 },
];
const FINAL_COLS: readonly Col[] = [
  { label: r.cols.person, width: 29 },
  { label: r.cols.salary, width: 12.5 },
  { label: c.month.cols.paid, width: 15, center: true },
  { label: t.cols.change, width: 14.5 },
  { label: r.cols.cuts, width: 14.5 },
  { label: t.cols.pay, width: 14.5 },
];

/** Why somebody's month isn't an ordinary one, once it is final. */
const isNoted = ({ staffId, person }: RunRow, data: PayMonth) =>
  Boolean(person.leftOn?.startsWith(data.month) || person.joinedOn?.startsWith(data.month) || data.usual.find((u) => u.staffId === staffId)?.raisedOn);

/**
 * A month of full payroll on one page: a draft that follows attendance, leave
 * and salaries, with what needs fixing on top, then finalised and paid. The
 * list has every person once; the sums and the one button stand beside it, and
 * a click on somebody puts their month in the same place.
 */
export function RunBody({ info, data, stale }: { info: ReadyInfo; data: PayMonth; stale: boolean }) {
  const { scope, can } = usePayrollScope();
  const { busy, printSlips } = usePayrollPrint();
  const [asked, setAsked] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const ticks = useTicks();
  const changed = useChanged(data);

  const { draft, added, month } = data;
  const typed = draft?.unpaidFrom === "typed" && !added;
  // Only to say what is new since the last month. Nothing waits for it.
  const lastMonth = added ? undefined : data.months[data.months.indexOf(month) - 1];
  const last = trpc.payroll.month.useQuery({ ...scope, month: lastMonth }, { enabled: Boolean(lastMonth), staleTime: 60_000 });

  const people = useMemo(() => byId(data.people), [data.people]);
  const twins = useMemo(() => sameNames(data.people), [data.people]);
  const rows = useMemo(() => runRows(data, people), [data, people]);
  const name = useCallback((id: string) => people.get(id)?.name ?? "", [people]);
  const closePanel = useCallback(() => setPickedId(null), []);
  const rowInfo = useMemo((): RowInfo => {
    const before = byId<SlipLike>(last.data?.slips ?? []);
    const raised = byId(data.usual);
    const payments = new Map<string, PayPayment[]>();
    for (const p of data.payments) if (p.slipId) payments.set(p.slipId, [...(payments.get(p.slipId) ?? []), p]);
    return { data, typed, countUnmarked: Boolean(data.draft?.countUnmarked), raisedOn: (id) => raised.get(id)?.raisedOn ?? null, before: (id) => before.get(id), payments };
  }, [data, typed, last.data]);
  const groups = useMemo(() => {
    const usual = byId(data.usual);
    return new Map(rows.map((x) => [x.staffId, groupOf(x, added, !added && isDifferent(x, month, usual.get(x.staffId), rowInfo.before(x.staffId)))]));
  }, [rows, data.usual, added, month, rowInfo]);
  const problemRow = useProblemRow({ data, typed, onAsk: (kind, row) => setOpen({ kind, row }), onPick: setPickedId });

  const inGroup = (key: GroupKey, list: readonly RunRow[] = rows) => list.filter((x) => groups.get(x.staffId) === key);
  const counted = rows.filter((x) => counts(x, added));
  const totals = totalsOf(counted);
  const held = rows.filter((x) => x.held !== null);
  const toPay = inGroup("toPay");
  const status = (x: RunRow) => statusOf(x, data, draft);
  const looks = (x: RunRow) => !["ready", "slip", "held"].includes(status(x).kind) || (added ? isNoted(x, data) : groups.get(x.staffId) === "different");
  const lookAt = rows.filter(looks).length;
  const tabs = [
    { value: "all" as const, label: r.tabs.all },
    ...(toPay.length ? [{ value: "toPay" as const, label: `${r.tabs.toPay} ${toPay.length}` }] : []),
    ...(lookAt ? [{ value: "look" as const, label: `${r.tabs.look} ${lookAt}` }] : []),
    ...(held.length ? [{ value: "held" as const, label: `${r.tabs.held} ${held.length}` }] : []),
  ];
  // The last person of a filter can be settled while it is on.
  const tab: Tab = tabs.some((x) => x.value === asked) ? asked : "all";
  const q = query.trim().toLowerCase();
  const found = (who: string) => !q || who.toLowerCase().includes(q);
  const shown = rows.filter((x) => found(x.person.name) && (tab === "held" ? x.held !== null : tab === "look" ? looks(x) : tab === "toPay" ? groups.get(x.staffId) === "toPay" : true));
  const changes = tab === "all" || tab === "look" ? changed.rows.filter((x) => found(x.person.name)) : [];
  const sections = GROUPS.map((key) => ({ key, rows: key === "fix" || key === "notFinal" ? inGroup(key, shown).sort(byUrgency) : inGroup(key, shown) })).filter((g) => g.rows.length || (g.key === "fix" && changes.length));

  const listed = shown.filter((x) => counts(x, added));
  const listedTotals = totalsOf(listed);
  const full = (list: readonly RunRow[]) => list.filter((x) => x.slip && !payable(x.slip)).length;
  const picked = rows.find((x) => x.staffId === pickedId) ?? null;
  const order = sections.flatMap((g) => g.rows.map((x) => x.staffId));
  const at = pickedId ? order.indexOf(pickedId) : -1;
  const goTo = (id: string | undefined) => {
    if (!id) return;
    setPickedId(id);
    document.getElementById(`pay-${id}`)?.scrollIntoView({ block: "nearest" });
  };
  const earlier = !added || data.isLatest ? data.earlier.find((e) => e.staffId === pickedId)?.left : undefined;

  const target = (x: RunRow): PayTarget => slipTarget({ ...x.slip!, id: x.slip!.id! }, twins.has(x.staffId) ? `${x.person.name} (${x.person.employeeCode})` : x.person.name);
  const ticked = toPay.filter((x) => ticks.has(x.slip!.id!));
  const canTick = can.pay && toPay.length > 0;
  const listedToPay = inGroup("toPay", shown).map((x) => x.slip!.id!);
  const listedTicked = listedToPay.filter(ticks.has).length;

  const done = added && totals.net === totals.paid && !held.length && !rows.some((x) => x.draft);
  const next = monthLong(data.next?.month ?? info.nextMonth.month);
  const shut = data.reopen === "paid" ? r.shutPaid(next) : data.reopen === "later" && can.pay ? r.shutLater : null;
  const left = inGroup("notFinal").length;

  const subtotal = (key: GroupKey, list: readonly RunRow[]): string | null => {
    if (key === "fix" || key === "none") return null;
    const sums = totalsOf(list.filter((x) => !x.draft?.problem));
    // What is left is not the sum of the pay above it once somebody is part paid.
    if (key === "toPay") return sums.paid ? c.status.part(rupeesOf(sums.net - sums.paid)) : rupeesOf(sums.net);
    return sums.net || (key !== "held" && key !== "notFinal") ? rupeesOf(sums.net) : null;
  };

  return (
    <div className={cn("pb-24 transition-opacity", stale && "opacity-60")}>
      <MonthHead
        months={data.months}
        month={month}
        state={!added ? { tone: "cau", text: r.stages.draft } : done ? { tone: "pos", text: c.home.allPaid } : toPay.length ? { tone: "cau", text: t.paying } : { tone: "neu", text: r.stages.final }}
        sub={!added ? (typed ? r.subTyped : r.subDraft) : r.subFinal(longDate(data.addedOn), data.by)}
        search={{ value: query, onChange: setQuery }}
        right={
          added && data.slips.length ? (
            <button type="button" className={btn.sec} disabled={busy} onClick={() => void printSlips(data.slips.map((s) => s.id))}>
              <PrinterIcon aria-hidden />
              {c.month.printAll}
            </button>
          ) : null
        }
      />
      {changed.dialog}
      {tabs.length > 1 ? (
        <div className="mb-3">
          <Seg value={tab} label={r.cols.status} onChange={setAsked} options={tabs} />
        </div>
      ) : null}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <WorkTable
            cols={added ? FINAL_COLS : DRAFT_COLS}
            total={
              listed.length ? (
                <>
                  <td>{r.total(listedTotals.people)}</td>
                  <td>{rupeesOf(listedTotals.full)}</td>
                  <td className="!text-center">{added ? t.paidOf(full(listed), listed.length) : dayCount(listed.reduce((n, x) => n + (x.slip?.detail?.unpaid ?? 0), 0))}</td>
                  <td>{plusMinus(listedTotals.gross - listedTotals.full)}</td>
                  <td>{plusMinus(-listedTotals.cuts)}</td>
                  <td>{rupeesOf(listedTotals.net)}</td>
                </>
              ) : null
            }
          >
            {sections.length ? null : <EmptyRows>{rows.length ? c.month.empty : c.month.emptyMonth}</EmptyRows>}
            {sections.map((g) => (
              <Group
                key={g.key}
                id={`pay-group-${g.key}`}
                // Nothing in a final month can be fixed here; what is left is days that changed since.
                label={g.key === "fix" && !g.rows.length ? t.changedSince : LABEL[g.key]}
                n={g.rows.length + (g.key === "fix" ? changes.length : 0)}
                sum={subtotal(g.key, g.rows)}
                note={g.key === "held" || g.key === "notFinal" ? t.notInTotal : undefined}
                tick={g.key === "toPay" && canTick ? <TickBox on={listedTicked === listedToPay.length} partial={listedTicked > 0 && listedTicked < listedToPay.length} label={t.tickAll} onClick={() => ticks.set(listedToPay, listedTicked < listedToPay.length)} /> : null}
              >
                {g.rows.map((x) => {
                  const twin = twins.has(x.staffId);
                  // Someone on hold is left out, so their problem can wait too.
                  if (x.held === null && x.draft?.problem) return <FixRow key={x.staffId} id={`pay-${x.staffId}`} on={x.staffId === pickedId} fix={problemRow(x, x.draft, x.draft.problem)} twin={twin} />;
                  const id = x.slip?.id;
                  return (
                    <PersonRow
                      key={x.staffId}
                      row={x}
                      info={rowInfo}
                      twin={twin}
                      on={x.staffId === pickedId}
                      indent={canTick}
                      tick={g.key === "toPay" && canTick && id ? { on: ticks.has(id), toggle: () => ticks.set([id], !ticks.has(id)) } : null}
                      onPick={() => setPickedId(x.staffId === pickedId ? null : x.staffId)}
                      onPay={() => setOpen({ kind: "pay", target: target(x) })}
                      onSlip={() => setOpen({ kind: "slip", row: x })}
                    />
                  );
                })}
                {g.key === "fix" ? changes.map((x) => <FixRow key={x.key} fix={x} twin={twins.has(x.person.staffId)} />) : null}
              </Group>
            ))}
          </WorkTable>
          <p className="mt-3 text-[12.5px] text-muted-foreground">{!added ? r.footDraft : data.isLatest ? r.footFinal(monthLong(info.nextMonth.month), longDate(info.nextMonth.dueOn)) : c.month.footOld}</p>
        </div>

        {!added && draft ? (
          <DraftRail className={cn(picked && "xl:hidden")} data={data} draft={draft} rows={rows} counted={counted} held={held} changes={changed.rows.length} name={name} onFinalise={() => setOpen({ kind: "finalise" })} />
        ) : (
          <Rail className={cn(picked && "xl:hidden")}>
            <div className={railPart}>
              <PaidHead paid={totals.paid} net={totals.net} open={toPay.length} full={full(counted)} all={totals.people} />
              {left ? (
                <a href="#pay-group-notFinal" className={cn(btn.link, "mt-1 block text-caution")}>
                  {c.home.leftOut(left)}
                </a>
              ) : null}
              {counted.length ? (
                <details className="mt-1">
                  <summary className="cursor-pointer py-1 font-semibold text-primary-strong">{t.sums.how}</summary>
                  <SumLines rows={counted} />
                </details>
              ) : null}
            </div>
            {canTick ? (
              <div className={railPart}>
                <PayBox targets={ticked.map(target)} hidden={ticked.filter((x) => !listedToPay.includes(x.slip!.id!)).length} today={info.today} />
              </div>
            ) : done ? (
              <div className={railPart}>
                <EveryonePaid />
              </div>
            ) : null}
            {(data.isLatest && data.earlierPeople) || held.length || data.next?.lines.length || shut || (can.pay && data.reopen === "yes") ? (
              <div className={cn(railPart, "text-[13px] md:max-xl:col-span-2")}>
                {data.isLatest ? <EarlierLine data={data} /> : null}
                <HeldLine rows={held} />
                {data.next?.lines.length ? <NextLines next={data.next} people={people} /> : null}
                {shut ? <p className="mt-1.5 text-muted-foreground">{shut}</p> : null}
                {can.pay && data.reopen === "yes" ? (
                  <button type="button" className={cn(btn.sec, "mt-2 w-full")} onClick={() => setOpen({ kind: "reopen" })}>
                    <Undo2Icon aria-hidden />
                    {r.reopen}
                  </button>
                ) : null}
              </div>
            ) : null}
          </Rail>
        )}
        {picked ? (
          <>
            <button type="button" aria-label={r.panel.close} tabIndex={-1} className="fixed inset-0 z-30 bg-foreground/20 xl:hidden" onClick={closePanel} />
            <RunPanel
              row={picked}
              status={<StatusTag status={status(picked)} slip={picked.slip} />}
              data={data}
              today={info.today}
              earlier={earlier ? rupees(earlier) : null}
              onBefore={at > 0 ? () => goTo(order[at - 1]) : undefined}
              onNext={at < order.length - 1 ? () => goTo(order[at + 1]) : undefined}
              onClose={closePanel}
            />
          </>
        ) : null}
      </div>

      {open?.kind === "finalise" && draft ? <FinaliseDialog draft={draft} names={name} slips={counted.flatMap((x) => (x.slip ? [x.slip] : []))} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "reopen" ? <ReopenDialog month={month} next={data.next} nameOf={name} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "pay" ? <PayDialog targets={[open.target]} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "slip" && open.row.slip?.detail ? <SlipPaperDialog slip={{ ...open.row.slip, detail: open.row.slip.detail }} person={open.row.person} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "salary" ? <SalaryDialog person={open.row.person} current={null} latestMonth={null} startMonth={month} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "days" && open.row.draft ? <DaysDialog person={open.row.draft} name={open.row.person.name} month={month} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "suspended" && open.row.draft ? <SuspendedPayDialog person={open.row.draft} name={open.row.person.name} month={month} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "hold" ? <HoldDraftDialog staffId={open.row.staffId} name={open.row.person.name} month={month} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
