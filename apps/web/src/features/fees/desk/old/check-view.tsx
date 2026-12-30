"use client";

import { ArrowLeftIcon, CheckIcon } from "lucide-react";
import Link from "@/components/link";
import { useRef, useState } from "react";
import { hasOldFees } from "@repo/contracts/old-fees";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { Card, btn, td, th } from "../ui";
import { oldFeesCopy as t } from "./copy";
import { Figures, Register, type ClassTotals } from "./rail";
import type { Column } from "./columns";
import { issueText, rs, useOldFeesBase, type Sheet, type Work } from "./use-old-fees";

type Run = { done: number; all: number; failed: { studentId: string; name: string; reason: string }[]; state: "running" | "stopped" | "over"; why?: string; finished: boolean; more: boolean };

/** The last look: what will be saved, what is odd, and only then the button that bills. */
export function CheckView({
  sheet,
  classId,
  work,
  columns,
  names,
  totals,
  inApp,
  onRegister,
  onOpen,
  onShowUntouched,
  onNothing,
  onBack,
  flush,
  reload,
}: {
  sheet: Sheet;
  classId: string;
  work: Work[];
  columns: Column[];
  names: Map<string, string>;
  totals: ClassTotals;
  /** Saved in mskool already, so not in `totals`. */
  inApp: number;
  onRegister: (paise: number | null) => void;
  onOpen: (studentId: string) => void;
  onShowUntouched: () => void;
  onNothing: () => void;
  onBack: () => void;
  flush: () => Promise<boolean>;
  reload: () => Promise<unknown>;
}) {
  const { base } = useOldFeesBase();
  const utils = trpc.useUtils();
  const start = trpc.oldFees.start.useMutation({ retry: false });
  const finish = trpc.oldFees.finish.useMutation({ retry: false });
  const [allIn, setAllIn] = useState<boolean | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const busy = useRef(false);

  const later = sheet.state === "started";
  const can = work.filter((w) => !w.student.noPlan);
  const must = can.flatMap((w) => w.issues.filter((i) => i.blocks).map((i) => ({ w, i })));
  const ask = can.flatMap((w) => w.issues.filter((i) => !i.blocks).map((i) => ({ w, i })));
  const untouched = can.filter((w) => w.untouched);
  const todo = later ? can.filter((w) => !w.student.facts.billed || hasOldFees(w.row)).length : can.length;

  const lines = columns.flatMap((c) => {
    const cells = can.flatMap((w) => w.cells.filter((x) => x.due.key === c.key && (!x.due.ahead || x.marked > 0)));
    if (cells.length === 0) return [];
    const sum = (f: (x: (typeof cells)[number]) => number) => cells.reduce((n, x) => n + f(x), 0);
    return [{ key: c.key, name: names.get(c.key) ?? "", paidBy: cells.filter((x) => x.marked + x.due.paid > 0).length, of: cells.length, received: sum((x) => x.marked), off: sum((x) => x.off), due: c.ahead ? 0 : sum((x) => x.left) }];
  });
  const inLines = lines.reduce((n, l) => n + l.received, 0);

  /** Asks the server again until nobody is left. A dropped connection stops it, and pressing again carries on. */
  const go = async (finishAfter: boolean) => {
    if (busy.current) return;
    busy.current = true;
    const state: Run = { done: 0, all: todo, failed: [], state: "running", finished: false, more: later };
    const show = () => setRun({ ...state, failed: [...state.failed] });
    show();
    try {
      if (!(await flush())) throw new Error(t.save.failed);
      for (let i = 0; i < 200; i += 1) {
        const out = await start.mutateAsync({ ...base, classId, skip: state.failed.map((f) => f.studentId) });
        state.done += out.done;
        state.failed.push(...out.failed);
        show();
        if (out.left === 0) break;
      }
      if (finishAfter && state.failed.length === 0) {
        await finish.mutateAsync({ ...base, classId });
        state.finished = true;
      }
      state.state = "over";
    } catch (error) {
      state.state = "stopped";
      state.why = errorMessage(error);
    }
    show();
    busy.current = false;
    void utils.oldFees.board.invalidate();
    void utils.fees.invalidate();
  };

  if (run) {
    const over = run.state === "over";
    const good = over && run.failed.length === 0;
    return (
      <Card className="mx-auto mt-6 max-w-[620px] p-7">
        <h2 className="font-heading text-[22px] font-semibold">{good ? (run.more ? t.check.savedMore : t.check.done)(sheet.className) : over ? t.check.failedTitle(run.failed.length) : t.check.running(run.done, run.all)}</h2>
        {run.state === "running" ? (
          <>
            <div className="my-4 h-2 overflow-hidden rounded-full bg-neutral-tint" role="progressbar" aria-valuemin={0} aria-valuemax={run.all} aria-valuenow={run.done}>
              <i className="block h-full bg-primary transition-[width]" style={{ width: `${run.all ? Math.max(4, (100 * run.done) / run.all) : 100}%` }} />
            </div>
            <p className="text-muted-foreground">{t.check.keepOpen}</p>
          </>
        ) : run.state === "stopped" ? (
          <>
            <p className="mt-2 text-danger">{run.why}</p>
            <p className="mt-1 text-muted-foreground">{run.done > 0 ? t.check.stopped : null}</p>
            <div className="mt-5 flex gap-2">
              <button type="button" className={btn.pri} onClick={() => void go(allIn === true)}>
                {t.check.carryOn}
              </button>
              <button type="button" className={btn.ghost} onClick={() => void reload().then(() => (setRun(null), onBack()))}>
                {t.check.backToSheet}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 text-muted-foreground">{good ? (run.finished ? t.check.doneFinished : t.check.doneOpen) : t.check.failedBody}</p>
            {run.failed.length > 0 ? (
              <ul className="mt-4 divide-y rounded-xl border">
                {run.failed.map((f) => (
                  <li key={f.studentId} className="px-3.5 py-2.5 text-[13.5px]">
                    <b className="font-semibold">{f.name}</b>
                    <span className="block text-danger">{f.reason}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-2">
              {run.finished ? (
                <Link href="/fees/old" className={btn.pri}>
                  {t.check.nextClass}
                </Link>
              ) : null}
              <button type="button" className={run.finished ? btn.sec : btn.pri} onClick={() => void reload().then(() => (setRun(null), onBack()))}>
                {t.check.backToSheet}
              </button>
              {run.finished ? null : (
                <Link href="/fees/old" className={btn.ghost}>
                  {t.back}
                </Link>
              )}
            </div>
          </>
        )}
      </Card>
    );
  }

  return (
    <div>
      <button type="button" className={cn(btn.ghostSm, "mb-2 -ml-2.5")} onClick={onBack}>
        <ArrowLeftIcon />
        {t.check.backToSheet}
      </button>
      <h1 className="mb-5 font-heading text-[28px] leading-[1.15] font-semibold">{t.check.title(sheet.className)}</h1>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-5">
          {must.length > 0 ? (
            <Card className="overflow-hidden">
              <h2 className="px-[18px] pt-4 pb-2 text-sm font-semibold text-danger">{t.check.must}</h2>
              <IssueList list={must} names={names} onOpen={onOpen} />
            </Card>
          ) : (
            <p className="flex items-center gap-2 text-[14px]">
              <CheckIcon className="size-4 text-primary" aria-hidden />
              {t.check.mustNone}
            </p>
          )}
          {untouched.length > 0 ? (
            <Card className="flex flex-wrap items-center gap-x-4 gap-y-2.5 p-[18px]">
              <div className="min-w-[220px] flex-1">
                <h2 className="text-sm font-semibold">{t.check.untouched(untouched.length)}</h2>
                <p className="text-[13px] text-muted-foreground">
                  {untouched
                    .slice(0, 4)
                    .map((w) => w.student.name)
                    .join(", ")}
                  {untouched.length > 4 ? "…" : ""}. {t.check.untouchedBody}
                </p>
              </div>
              <button type="button" className={btn.secSm} onClick={onShowUntouched}>
                {t.check.see}
              </button>
              <button type="button" className={btn.secSm} onClick={onNothing}>
                {t.check.allNothing}
              </button>
            </Card>
          ) : null}
          {ask.length > 0 ? (
            <Card className="overflow-hidden">
              <h2 className="px-[18px] pt-4 text-sm font-semibold">{t.check.ask}</h2>
              <p className="px-[18px] pb-2 text-[13px] text-muted-foreground">{t.check.askBody}</p>
              <IssueList list={ask} names={names} onOpen={onOpen} />
            </Card>
          ) : null}
          <Card className="overflow-x-auto">
            <h2 className="px-3 pt-4 pb-1 text-sm font-semibold">{t.check.totals}</h2>
            <table className="w-full border-separate border-spacing-0 text-[13.5px]">
              <thead>
                <tr>
                  <th className={th}>{t.check.cols.fee}</th>
                  <th className={cn(th, "text-right")}>{t.check.cols.students}</th>
                  <th className={cn(th, "text-right")}>{t.check.cols.received}</th>
                  <th className={cn(th, "text-right")}>{t.check.cols.off}</th>
                  <th className={cn(th, "text-right")}>{t.check.cols.due}</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {lines.map((l) => (
                  <tr key={l.key}>
                    <td className={td}>{l.name}</td>
                    <td className={cn(td, "text-right")}>{t.board.of(l.paidBy, l.of)}</td>
                    <td className={cn(td, "text-right")}>{rs(l.received)}</td>
                    <td className={cn(td, "text-right")}>{l.off ? rs(l.off) : "–"}</td>
                    <td className={cn(td, "text-right")}>{l.due ? rs(l.due) : "–"}</td>
                  </tr>
                ))}
                {totals.received !== inLines || totals.oldDue > 0 ? (
                  <tr>
                    <td className={td}>{t.check.other}</td>
                    <td className={td} />
                    <td className={cn(td, "text-right")}>{rs(totals.received - inLines)}</td>
                    <td className={cn(td, "text-right")}>–</td>
                    <td className={cn(td, "text-right")}>{totals.oldDue ? rs(totals.oldDue) : "–"}</td>
                  </tr>
                ) : null}
                <tr className="font-semibold [&>td]:border-0">
                  <td className={td}>{t.check.total}</td>
                  <td className={td} />
                  <td className={cn(td, "text-right")}>{rs(totals.received)}</td>
                  <td className={cn(td, "text-right")}>{totals.off ? rs(totals.off) : "–"}</td>
                  <td className={cn(td, "text-right")}>{rs(totals.due)}</td>
                </tr>
              </tbody>
            </table>
          </Card>
        </div>

        <Card className="grid gap-5 p-[18px] lg:sticky lg:top-4">
          <Figures totals={totals} inApp={inApp} />
          <Register sheet={sheet} received={totals.received + inApp} onRegister={onRegister} />
          <fieldset className="border-t pt-4">
            <legend className="float-left mb-2.5 text-[14px] font-semibold">{t.check.question}</legend>
            <div className="clear-both grid gap-2">
              {([true, false] as const).map((v) => (
                <label key={String(v)} className={cn("flex cursor-pointer gap-2.5 rounded-xl border border-line-strong p-3", allIn === v && "border-primary bg-primary-tint/50")}>
                  <input type="radio" name="all-in" className="mt-0.5 size-4 accent-primary" checked={allIn === v} onChange={() => setAllIn(v)} />
                  <span>
                    <span className="block text-[13.5px] font-semibold">{v ? t.check.yes : t.check.no}</span>
                    <span className="block text-[12.5px] text-muted-foreground">{!v ? t.check.noBody : later ? t.check.yesLater : t.check.yesBody}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <button type="button" className={cn(btn.pri, "h-10 w-full")} disabled={allIn === null || must.length > 0 || can.length === 0} onClick={() => void go(allIn === true)}>
              {later ? (todo > 0 ? t.check.saveMore(todo) : t.finish.button) : t.check.start(todo)}
            </button>
            <p className="mt-2 text-[12.5px] text-muted-foreground">{t.check.canStop}</p>
          </div>
        </Card>
      </div>
    </div>
  );
}

function IssueList({ list, names, onOpen }: { list: { w: Work; i: Work["issues"][number] }[]; names: Map<string, string>; onOpen: (id: string) => void }) {
  return (
    <ul className="max-h-[320px] divide-y overflow-auto border-t">
      {list.map(({ w, i }) => (
        <li key={`${w.student.studentId}:${i.id}:${i.code}`}>
          <button type="button" onClick={() => onOpen(w.student.studentId)} className="flex w-full flex-wrap gap-x-3 px-[18px] py-2.5 text-left text-[13.5px] hover:bg-sunk">
            <b className="w-[170px] shrink-0 truncate font-semibold">{w.student.name}</b>
            <span className="text-muted-foreground">{issueText(i, names)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
