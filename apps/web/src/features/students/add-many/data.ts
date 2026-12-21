"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { readRow, type DraftValues } from "@repo/contracts/student-draft";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";

import { addManyCopy } from "./copy";

type Out = inferRouterOutputs<AppRouter>["studentDraft"];
export type Board = Out["board"];
export type BoardClass = Board["classes"][number];
export type DraftSheetData = Out["sheet"];
export type DraftRowView = DraftSheetData["rows"][number];
export type DraftProblem = DraftRowView["problems"][number];
export type DraftSaveResult = Out["save"];
export type SavedSheetData = Out["savedSheet"];
export type ReadFileResult = Out["readFile"];

export type LocalRow = {
  id: string;
  sectionId: string;
  position: number;
  page: number | null;
  line: number | null;
  missingLine: boolean;
  values: Record<string, string>;
  unsure: string[];
  notSameAs: string[];
};

export type SyncState = "idle" | "pending" | "saving" | "saved" | "failed";

/** The org, branch and session every Add many call carries. */
export function useAddManyBase() {
  const { scopeArgs, activeSession, has, schoolId } = useActiveContext();
  const base = scopeArgs();
  const yearId = activeSession?.id ?? "";
  return { base, yearId, has, schoolId: schoolId ?? "", session: activeSession, ready: Boolean(schoolId && yearId) };
}

export function useBoard() {
  const { base, yearId, has, ready } = useAddManyBase();
  return trpc.studentDraft.board.useQuery(
    { ...base, academicYearId: yearId },
    { enabled: ready && has("student:create"), staleTime: 5_000 },
  );
}

const toLocal = (r: DraftRowView): LocalRow => ({
  id: r.id,
  sectionId: r.sectionId,
  position: r.position,
  page: r.page,
  line: r.line,
  missingLine: r.missingLine,
  values: r.values,
  unsure: r.unsure,
  notSameAs: r.notSameAs,
});

/** Register order: page and line, then as typed (the server groups by section). */
/** Blank rows kept below fresh server rows take positions after them, so they
 *  stay at the bottom once typed in and saved. */
function after<T extends { position: number }>(served: readonly { position: number }[], blanks: T[]): T[] {
  const last = served.reduce((n, r) => Math.max(n, r.position), -1);
  return blanks.map((r, i) => (r.position > last ? r : { ...r, position: last + 1 + i }));
}
const inOrder = (rows: DraftRowView[]): LocalRow[] => [...rows].sort((a, b) => a.position - b.position).map(toLocal);

/** Nothing typed in yet (the start question's New admission doesn't count). */
export const isBlank = (r: { values: Record<string, string>; missingLine?: boolean }) =>
  !r.missingLine && Object.entries(r.values).every(([k, v]) => k === "isNewAdmission" || !v.trim());

/** Students per save request: the server admits four families at a time. */
const SAVE_CHUNK = 12;
const WAIT_MS = 700;

type UndoStep = { label?: string; rows: { id: string; before: LocalRow | null }[] };

/**
 * A draft sheet held in the browser (ADR-084): rows as typed, sent shortly
 * after each edit; the server answers with every row's problems (duplicates
 * and taken numbers need the database). Until it does, an edited row shows
 * what the shared rules find here. Every change can be undone.
 */
export function useDraft(target: { classId: string; sectionId?: string }) {
  const { base, yearId, has, ready } = useAddManyBase();
  const utils = trpc.useUtils();
  const input = useMemo(
    () => ({ ...base, academicYearId: yearId, classId: target.classId, ...(target.sectionId ? { sectionId: target.sectionId } : {}) }),
    [base.organizationId, base.schoolId, yearId, target.classId, target.sectionId],
  );
  const on = ready && has("student:create") && Boolean(target.classId);
  const sheet = trpc.studentDraft.sheet.useQuery(input, { enabled: on, gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false });

  const [rows, setRowsState] = useState<LocalRow[] | null>(null);
  const [views, setViews] = useState<Map<string, DraftRowView>>(new Map());
  const [sync, setSync] = useState<SyncState>("idle");
  const rowsRef = useRef<LocalRow[]>([]);
  const setRows = useCallback((fn: (all: LocalRow[]) => LocalRow[]) => {
    rowsRef.current = fn(rowsRef.current);
    setRowsState(rowsRef.current);
  }, []);
  const dirty = useRef(new Map<string, number>());
  const deletes = useRef(new Set<string>());
  const version = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const undoStack = useRef<UndoStep[]>([]);
  const [undoCount, setUndoCount] = useState(0);

  // The first load seeds the sheet.
  useEffect(() => {
    if (sheet.data && rows === null) {
      rowsRef.current = inOrder(sheet.data.rows);
      setRowsState(rowsRef.current);
      setViews(new Map(sheet.data.rows.map((r) => [r.id, r])));
    }
  }, [sheet.data, rows]);

  const send = useCallback(async (): Promise<boolean> => {
    const sent = new Map(dirty.current);
    const dels = [...deletes.current];
    if (sent.size === 0 && dels.length === 0) return true;
    setSync("saving");
    try {
      const out = await utils.client.studentDraft.edit.mutate({
        ...input,
        upserts: rowsRef.current.filter((r) => sent.has(r.id)),
        deletes: dels,
      });
      for (const [id, v] of sent) if (dirty.current.get(id) === v) dirty.current.delete(id);
      for (const id of dels) deletes.current.delete(id);
      setViews(new Map(out.rows.map((r) => [r.id, r])));
      setSync(dirty.current.size > 0 || deletes.current.size > 0 ? "pending" : "saved");
      void utils.studentDraft.board.invalidate();
      return true;
    } catch {
      setSync("failed");
      return false;
    }
  }, [utils, input]);

  const flush = useCallback((): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    chain.current = chain.current.then(send, send);
    return chain.current;
  }, [send]);

  const schedule = useCallback(() => {
    setSync("pending");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), WAIT_MS);
  }, [flush]);

  // Leaving the page sends what is still waiting; closing the tab asks first.
  useEffect(() => () => void flush(), [flush]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current.size > 0 || deletes.current.size > 0) {
        void flush();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [flush]);

  const touch = (id: string) => dirty.current.set(id, ++version.current);

  const pushUndo = (step: UndoStep) => {
    if (step.rows.length === 0) return;
    undoStack.current.push(step);
    if (undoStack.current.length > 100) undoStack.current.shift();
    setUndoCount(undoStack.current.length);
  };

  /** Changes these rows; one undo step. New rows (not in the sheet yet) are added. */
  const change = useCallback(
    (patches: { id: string; patch: (r: LocalRow) => Partial<LocalRow> }[], adds: LocalRow[] = []) => {
      const byId = new Map(rowsRef.current.map((r) => [r.id, r]));
      const step: UndoStep = { rows: [] };
      for (const p of patches) {
        const was = byId.get(p.id);
        if (was) step.rows.push({ id: p.id, before: was });
      }
      for (const a of adds) step.rows.push({ id: a.id, before: null });
      const map = new Map(patches.map((p) => [p.id, p.patch]));
      setRows((all) => [...all.map((r) => (map.has(r.id) ? { ...r, ...map.get(r.id)!(r) } : r)), ...adds]);
      for (const p of patches) if (byId.has(p.id)) touch(p.id);
      for (const a of adds) if (!isBlank(a)) touch(a.id);
      pushUndo(step);
      if (patches.length > 0 || adds.some((a) => !isBlank(a))) schedule();
    },
    [schedule, setRows],
  );

  /** Adds an empty row in the browser only; it reaches the server with its first value. */
  const addBlank = useCallback(
    (row: LocalRow) => {
      setRows((all) => [...all, row]);
    },
    [setRows],
  );

  const remove = useCallback(
    (ids: string[]) => {
      const set = new Set(ids);
      const gone = rowsRef.current.filter((r) => set.has(r.id));
      setRows((all) => all.filter((r) => !set.has(r.id)));
      for (const r of gone) {
        dirty.current.delete(r.id);
        deletes.current.add(r.id);
      }
      pushUndo({ rows: gone.filter((r) => !isBlank(r)).map((r) => ({ id: r.id, before: r })) });
      if (gone.length > 0) schedule();
    },
    [schedule, setRows],
  );

  const undo = useCallback((): boolean => {
    const step = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (!step) return false;
    const present = new Set(rowsRef.current.map((r) => r.id));
    const restore = new Map(step.rows.filter((x) => x.before).map((x) => [x.id, x.before!]));
    const drop = new Set(step.rows.filter((x) => !x.before).map((x) => x.id));
    setRows((all) => {
      const kept = all.filter((r) => !drop.has(r.id)).map((r) => restore.get(r.id) ?? r);
      const back = [...restore.values()].filter((r) => !present.has(r.id));
      return [...kept, ...back].sort((a, b) => a.position - b.position);
    });
    for (const id of drop) {
      dirty.current.delete(id);
      deletes.current.add(id);
    }
    for (const id of restore.keys()) {
      deletes.current.delete(id);
      touch(id);
    }
    schedule();
    return true;
  }, [schedule, setRows]);

  const problemsOf = useCallback(
    (r: LocalRow): DraftProblem[] => {
      const view = views.get(r.id);
      if (view && !dirty.current.has(r.id)) return view.problems;
      const local: DraftProblem[] = readRow(r.values as DraftValues, r.unsure).problems.map((p) => ({ ...p }));
      if (r.missingLine && isBlank(r)) local.unshift({ kind: "missing_line", message: addManyCopy.ui.missingLine, blocks: true });
      // A duplicate the server found stays shown while the row is retyped.
      if (view) for (const p of view.problems) if (p.kind === "already_saved" || p.kind === "in_other_draft" || p.kind === "duplicate_in_draft" || p.kind === "save_failed") local.push(p);
      return local;
    },
    // `sync` moves whenever `dirty` does.
    [views, sync],
  );

  /** Sends an import at once (with the pages it replaces) and takes the server's sheet. */
  const importRows = useCallback(
    async (adds: LocalRow[], replacePages?: number[]) => {
      await flush();
      const out = await utils.client.studentDraft.edit.mutate({
        ...input,
        upserts: adds,
        deletes: [],
        ...(replacePages && replacePages.length > 0 ? { replacePages } : {}),
      });
      // Blank rows typed but not sent yet stay at the bottom.
      const blanks = after(out.rows, rowsRef.current.filter((r) => isBlank(r) && !out.rows.some((x) => x.id === r.id)));
      rowsRef.current = [...inOrder(out.rows), ...blanks];
      setRowsState(rowsRef.current);
      setViews(new Map(out.rows.map((r) => [r.id, r])));
      undoStack.current = [];
      setUndoCount(0);
      setSync("saved");
      void utils.studentDraft.board.invalidate();
      return out;
    },
    [flush, utils, input],
  );

  const reload = useCallback(async () => {
    const fresh = await sheet.refetch();
    if (fresh.data) {
      const blanks = after(fresh.data.rows, rowsRef.current.filter((r) => isBlank(r) && !fresh.data.rows.some((x) => x.id === r.id)));
      rowsRef.current = [...inOrder(fresh.data.rows), ...blanks];
      setRowsState(rowsRef.current);
      setViews(new Map(fresh.data.rows.map((r) => [r.id, r])));
      undoStack.current = [];
      setUndoCount(0);
    }
  }, [sheet]);

  const saveMutation = trpc.studentDraft.save.useMutation();
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const busy = useRef(false);
  const save = useCallback(
    async (rowIds: string[]): Promise<DraftSaveResult | null> => {
      if (busy.current) return null;
      busy.current = true;
      setSaving(true);
      try {
        const ok = await flush();
        if (!ok) return null;
        let out: DraftSaveResult = { saved: [], failed: [], siblings: 0 };
        setProgress({ done: 0, total: rowIds.length });
        for (let i = 0; i < rowIds.length; i += SAVE_CHUNK) {
          const part = await saveMutation.mutateAsync({ ...input, rowIds: rowIds.slice(i, i + SAVE_CHUNK) });
          out = { saved: [...out.saved, ...part.saved], failed: [...out.failed, ...part.failed], siblings: out.siblings + part.siblings };
          setProgress({ done: Math.min(i + SAVE_CHUNK, rowIds.length), total: rowIds.length });
        }
        await reload();
        void utils.studentDraft.board.invalidate();
        void utils.student.invalidate();
        return out;
      } finally {
        busy.current = false;
        setSaving(false);
        setProgress(null);
      }
    },
    [flush, saveMutation, input, reload, utils],
  );

  return {
    sheet,
    rows,
    sync,
    input,
    change,
    addBlank,
    remove,
    undo,
    canUndo: undoCount > 0,
    flush,
    problemsOf,
    importRows,
    save,
    saving,
    progress,
  };
}
