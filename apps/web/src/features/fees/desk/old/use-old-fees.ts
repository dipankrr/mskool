"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import {
  emptyOldFeeRow,
  isUntouched,
  OLD_DUE_KEY,
  oldFeeCells,
  oldFeeIssues,
  oldFeeTotals,
  type OldFeeIssue,
  type OldFeeReceipt,
  type OldFeeRow,
} from "@repo/contracts/old-fees";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";

import { monthLongYear, monthShort, rupeesOf } from "../format";
import type { Column } from "./columns";
import { oldFeesCopy as t } from "./copy";

type Out = inferRouterOutputs<AppRouter>["oldFees"];
export type Board = Out["board"];
export type Sheet = Out["sheet"];
export type SheetStudent = Sheet["students"][number];

/** Whole paise as `₹2,500`. */
export const rs = (paise: number) => rupeesOf(BigInt(Math.round(paise)));
export const newId = () => crypto.randomUUID().slice(0, 13);

export function useOldFeesBase() {
  const { scopeArgs, activeSession, has, schoolId } = useActiveContext();
  const yearId = activeSession?.id ?? "";
  return {
    base: { ...scopeArgs(), academicYearId: yearId },
    ready: Boolean(schoolId && yearId),
    allowed: has("student_fee_assignment:create"),
  };
}

/** Every fee any student has, fee by fee: one-time fees first, then the monthly ones, the commonest first. */
export function columnsOf(students: SheetStudent[]): Column[] {
  const by = new Map<string, Column>();
  const uses = new Map<string, number>();
  for (const s of students) {
    for (const d of s.facts.dues) {
      uses.set(d.headId, (uses.get(d.headId) ?? 0) + 1);
      const have = by.get(d.key);
      if (!have) by.set(d.key, { key: d.key, headId: d.headId, head: d.head, month: d.month, ahead: d.ahead, dueDate: d.dueDate });
      else if (d.dueDate < have.dueDate) by.set(d.key, { ...have, dueDate: d.dueDate, ahead: d.ahead });
    }
  }
  const day = (c: Column) => (c.month ? `${c.month}-01` : c.dueDate.slice(0, 7));
  const monthly = new Set([...by.values()].filter((c) => c.month).map((c) => c.headId));
  const rank = (c: Column) => (monthly.has(c.headId) ? 1 : 0);
  return [...by.values()].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (uses.get(b.headId) ?? 0) - (uses.get(a.headId) ?? 0) ||
      a.head.localeCompare(b.head) ||
      a.headId.localeCompare(b.headId) ||
      day(a).localeCompare(day(b)),
  );
}

/** "Oct" when one fee is monthly, "Bus Oct" when several are; else the fee's own name. */
export function feeNames(columns: Column[], students: SheetStudent[]): Map<string, string> {
  const monthlyHeads = new Set(columns.filter((c) => c.month).map((c) => c.headId));
  const perHead = new Map<string, number>();
  for (const c of columns) if (!c.month) perHead.set(c.headId, (perHead.get(c.headId) ?? 0) + 1);
  const labels = new Map(students.flatMap((s) => s.facts.dues.map((d) => [d.key, d.label] as const)));
  return new Map(
    columns.map((c) => [
      c.key,
      c.month ? (monthlyHeads.size > 1 ? `${c.head} ${monthShort(c.month)}` : monthShort(c.month)) : (perHead.get(c.headId) ?? 0) > 1 ? (labels.get(c.key) ?? c.head) : c.head,
    ]),
  );
}

/** What a receipt paid for, the months of one fee together: "Tuition fee: Apr, May". */
export function covers(receipt: OldFeeReceipt, dues: SheetStudent["facts"]["dues"], names: Map<string, string>): string {
  const months = new Map<string, string[]>();
  const out: (string | { head: string; months: string[] })[] = [];
  for (const [key, paise] of Object.entries(receipt.items)) {
    if (paise <= 0) continue;
    const due = dues.find((d) => d.key === key);
    if (key === OLD_DUE_KEY) out.push(t.oldDueLabel);
    else if (!due?.month) out.push(names.get(key) ?? due?.label ?? "");
    else if (months.has(due.headId)) months.get(due.headId)!.push(due.month);
    else {
      months.set(due.headId, [due.month]);
      out.push({ head: due.head, months: months.get(due.headId)! });
    }
  }
  if ((receipt.other?.amount ?? 0) > 0) out.push(receipt.other?.what || t.rail.other);
  return out.map((o) => (typeof o === "string" ? o : `${o.head}: ${[...o.months].sort().map(monthShort).join(", ")}`)).join(" · ");
}

/** The same object while what it says is the same, so rows that did not change are not drawn again. */
export function useSame<T>(value: T, key: string): T {
  const [kept, setKept] = useState({ value, key });
  if (kept.key !== key) {
    setKept({ value, key });
    return value;
  }
  return kept.value;
}

/**
 * The sheet's first month: what is unpaid from before it is the old due. A month, not
 * the day they joined, because that whole month is on the sheet.
 */
export const firstMonthOf = (sheet: Pick<Sheet, "session" | "billFromStart">): string =>
  monthLongYear(sheet.billFromStart ? sheet.session.startDate : (sheet.session.joinedOn ?? sheet.session.startDate));

export type Work = {
  student: SheetStudent;
  row: OldFeeRow;
  issues: OldFeeIssue[];
  totals: ReturnType<typeof oldFeeTotals>;
  cells: ReturnType<typeof oldFeeCells>;
  untouched: boolean;
};

export function workOut(student: SheetStudent, row: OldFeeRow, dates: { today: string; earliest: string }): Work {
  return {
    student,
    row,
    issues: student.noPlan ? [] : oldFeeIssues(student.facts, row, dates),
    totals: oldFeeTotals(student.facts, row),
    cells: oldFeeCells(student.facts, row),
    untouched: isUntouched(row) && !student.facts.billed,
  };
}

export function issueText(issue: OldFeeIssue, names: Map<string, string>): string {
  const name = (key?: string, label?: string) => (key === "old" ? t.oldDueLabel : ((key && names.get(key)) ?? label ?? ""));
  return t.issue[issue.code]({
    label: name(issue.key, issue.label),
    other: name(issue.otherKey, issue.other),
    amount: rs(issue.amount ?? 0),
    was: rs(issue.was ?? 0),
  });
}

export type SaveState = "idle" | "waiting" | "saving" | "saved" | "failed";
type Local = { row: OldFeeRow; version: number; dirty: boolean };

/**
 * The class's rows as they are on this screen, saved a moment after each change.
 * One save at a time; a row changed again while it is being saved goes with the
 * next one. When somebody else saved a student first, theirs is kept and said.
 */
export function useSheet(classId: string) {
  const { base, ready, allowed } = useOldFeesBase();
  const query = trpc.oldFees.sheet.useQuery(
    { ...base, classId },
    // Only when asked: a refetch under someone's hands would move what they are typing in.
    { enabled: ready && allowed, refetchOnWindowFocus: false, refetchOnReconnect: false, staleTime: Infinity, gcTime: 0 },
  );
  const save = trpc.oldFees.save.useMutation({ retry: false });
  const [local, setLocal] = useState<Map<string, Local>>(new Map());
  const [state, setState] = useState<SaveState>("idle");
  const at = useRef(local);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flying = useRef<Promise<boolean> | null>(null);
  const tries = useRef(0);

  const put = useCallback((next: Map<string, Local>) => {
    at.current = next;
    setLocal(next);
  }, []);

  const data = query.data;
  const loadedAt = query.dataUpdatedAt;
  useEffect(() => {
    if (!data) return;
    put(
      new Map(
        data.students.map((s) => {
          const mine = at.current.get(s.studentId);
          // Never an older copy over what was saved from here since.
          return [s.studentId, mine && (mine.dirty || mine.version > s.version) ? mine : { row: s.row ?? emptyOldFeeRow(), version: s.version, dirty: false }];
        }),
      ),
    );
    // On a fresh load, not on every render.
  }, [loadedAt, put]);

  const names = useRef(new Map<string, string>());
  useEffect(() => {
    names.current = new Map((data?.students ?? []).map((s) => [s.studentId, s.name]));
  }, [data]);

  const utils = trpc.useUtils();
  // What was saved goes into the loaded copy too, so a page drawn again starts from it.
  const keep = (rows: Map<string, { row: OldFeeRow; version: number }>) =>
    utils.oldFees.sheet.setData({ ...base, classId }, (old) =>
      old ? { ...old, students: old.students.map((s) => (rows.has(s.studentId) ? { ...s, ...rows.get(s.studentId)! } : s)) } : old,
    );
  const args = useRef({ base, classId, send: save.mutateAsync, keep });
  useEffect(() => {
    args.current = { base, classId, send: save.mutateAsync, keep };
  });

  /** Saves everything waiting. True when nothing is left unsaved. */
  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    if (flying.current) await flying.current;
    const waiting = [...at.current].filter(([, r]) => r.dirty);
    if (waiting.length === 0) return true;
    setState("saving");
    const run = (async () => {
      try {
        for (let i = 0; i < waiting.length; i += 100) {
          const part = waiting.slice(i, i + 100);
          const { base: b, classId: c, send, keep: remember } = args.current;
          const out = await send({ ...b, classId: c, rows: part.map(([studentId, r]) => ({ studentId, version: r.version, row: r.row })) });
          const next = new Map(at.current);
          const sent = new Map(part);
          const kept = new Map<string, { row: OldFeeRow; version: number }>();
          for (const s of out.saved) {
            const now = next.get(s.studentId);
            const was = sent.get(s.studentId);
            if (was) kept.set(s.studentId, { row: was.row, version: s.version });
            if (now) next.set(s.studentId, { ...now, version: s.version, dirty: now.row !== sent.get(s.studentId)?.row });
          }
          for (const x of out.conflicts) {
            next.set(x.studentId, { row: x.row ?? emptyOldFeeRow(), version: x.version, dirty: false });
            kept.set(x.studentId, { row: x.row ?? emptyOldFeeRow(), version: x.version });
            toast.warning(t.conflict(names.current.get(x.studentId) ?? "", x.by ?? t.someone), { duration: 10_000 });
          }
          put(next);
          remember(kept);
        }
        tries.current = 0;
        const more = [...at.current.values()].some((r) => r.dirty);
        setState(more ? "waiting" : "saved");
        return !more;
      } catch (error) {
        tries.current += 1;
        setState("failed");
        // Said once, not on every try.
        if (tries.current === 1 && error instanceof Error) toast.error(error.message);
        return false;
      }
    })();
    flying.current = run;
    const ok = await run;
    flying.current = null;
    return ok;
  }, [put]);

  useEffect(() => {
    if (state !== "failed" && state !== "waiting") return;
    const wait = state === "failed" ? Math.min(30_000, 2_000 * 2 ** (tries.current - 1)) : 700;
    timer.current = setTimeout(() => void flush(), wait);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [state, local, flush]);

  const change = useCallback(
    (edits: Map<string, OldFeeRow>) => {
      const next = new Map(at.current);
      for (const [id, row] of edits) {
        const now = next.get(id);
        if (now && now.row !== row) next.set(id, { ...now, row, dirty: true });
      }
      put(next);
      setState((s) => (s === "saving" ? s : "waiting"));
    },
    [put],
  );

  const unsaved = useMemo(() => [...local.values()].some((r) => r.dirty), [local]);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  // Leaving by a link inside the app: what is waiting still goes.
  useEffect(() => () => void flush(), [flush]);

  const dates = useMemo(() => ({ today: data?.today ?? "", earliest: data?.earliest ?? "" }), [data]);
  const cache = useRef(new Map<string, Work>());
  const work = useMemo(() => {
    const next = new Map<string, Work>();
    for (const s of data?.students ?? []) {
      const row = local.get(s.studentId)?.row;
      if (!row) continue;
      const had = cache.current.get(s.studentId);
      next.set(s.studentId, had && had.row === row && had.student === s ? had : workOut(s, row, dates));
    }
    cache.current = next;
    return next;
  }, [data, local, dates]);

  const rowNow = useCallback((id: string) => at.current.get(id)?.row, []);
  return { query, sheet: data, work, change, flush, state, rowNow, allowed, ready };
}

