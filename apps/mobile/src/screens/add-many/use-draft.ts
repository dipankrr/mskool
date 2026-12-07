import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";
import { readRow, type DraftValues } from "@repo/contracts/student-draft";

import { useActiveContext } from "../../hooks/use-active-context";
import { trpc } from "../../lib/trpc";

type Outputs = inferRouterOutputs<AppRouter>["studentDraft"];
export type DraftSheetData = Outputs["sheet"];
export type DraftRowView = DraftSheetData["rows"][number];
export type DraftProblem = DraftRowView["problems"][number];
export type DraftSaveResult = Outputs["save"];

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

/** Students per save request: four families at a time on the server, three rounds. */
const SAVE_CHUNK = 12;

export type SyncState = "idle" | "pending" | "saving" | "saved" | "failed";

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

/** A row is untouched when nothing has been typed into it yet. */
export const isBlank = (r: LocalRow) =>
  !r.missingLine && Object.entries(r.values).every(([k, v]) => k === "isNewAdmission" || !v.trim());

/**
 * A draft sheet held on the phone (ADR-084): the rows as typed, sent to the
 * server shortly after each edit; the server answers with every row's
 * problems (duplicates and taken numbers need the database). Until it does,
 * an edited row shows the problems the shared rules find on the phone.
 */
export function useDraft(target: { classId: string; sectionId?: string }, enabled: boolean) {
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const utils = trpc.useUtils();
  const input = useMemo(
    () => ({
      organizationId: organizationId ?? "",
      schoolId: schoolId ?? "",
      academicYearId: academicYear?.id ?? "",
      classId: target.classId,
      ...(target.sectionId ? { sectionId: target.sectionId } : {}),
    }),
    [organizationId, schoolId, academicYear?.id, target.classId, target.sectionId],
  );
  const on = enabled && Boolean(organizationId && schoolId && academicYear?.id && target.classId);
  const sheet = trpc.studentDraft.sheet.useQuery(input, { enabled: on, gcTime: 0, staleTime: Infinity });

  const [rows, setRows] = useState<LocalRow[] | null>(null);
  const [views, setViews] = useState<Map<string, DraftRowView>>(new Map());
  const [sync, setSync] = useState<SyncState>("idle");
  const rowsRef = useRef<LocalRow[]>([]);
  useEffect(() => {
    rowsRef.current = rows ?? [];
  }, [rows]);
  const dirty = useRef(new Map<string, number>());
  const deletes = useRef(new Set<string>());
  const version = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));

  // The first load seeds the sheet (React's "adjust state while rendering").
  if (sheet.data && rows === null) {
    setRows(sheet.data.rows.map(toLocal));
    setViews(new Map(sheet.data.rows.map((r) => [r.id, r])));
  }

  const send = useCallback(async (): Promise<boolean> => {
    const sent = new Map(dirty.current);
    const dels = [...deletes.current];
    if (sent.size === 0 && dels.length === 0) return true;
    setSync("saving");
    try {
      const out = await utils.client.studentDraft.edit.mutate({
        ...input,
        upserts: rowsRef.current
          .filter((r) => sent.has(r.id))
          .map((r) => ({ ...r, values: r.values })),
        deletes: dels,
      });
      for (const [id, v] of sent) if (dirty.current.get(id) === v) dirty.current.delete(id);
      for (const id of dels) deletes.current.delete(id);
      setViews(new Map(out.rows.map((r) => [r.id, r])));
      setSync(dirty.current.size > 0 ? "pending" : "saved");
      void utils.studentDraft.board.invalidate();
      return true;
    } catch {
      setSync("failed");
      return false;
    }
  }, [utils.client, utils.studentDraft.board, input]);

  const flush = useCallback((): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    chain.current = chain.current.then(send, send);
    return chain.current;
  }, [send]);

  const schedule = useCallback(() => {
    setSync("pending");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 800);
  }, [flush]);

  // Leaving sends what is still waiting.
  useEffect(() => () => void flush(), [flush]);

  const touch = (id: string) => dirty.current.set(id, ++version.current);

  const update = useCallback(
    (id: string, patch: (r: LocalRow) => Partial<LocalRow>) => {
      setRows((all) => (all ?? []).map((r) => (r.id === id ? { ...r, ...patch(r) } : r)));
      touch(id);
      schedule();
    },
    [schedule],
  );

  const updateMany = useCallback(
    (ids: string[], patch: (r: LocalRow) => Partial<LocalRow>) => {
      const set = new Set(ids);
      setRows((all) => (all ?? []).map((r) => (set.has(r.id) ? { ...r, ...patch(r) } : r)));
      for (const id of ids) touch(id);
      schedule();
    },
    [schedule],
  );

  /** Adds a row on the phone only; it reaches the server with its first value. */
  const add = useCallback((row: LocalRow) => {
    setRows((all) => [...(all ?? []), row]);
  }, []);

  const remove = useCallback(
    (id: string) => {
      setRows((all) => (all ?? []).filter((r) => r.id !== id));
      dirty.current.delete(id);
      if (views.has(id)) {
        deletes.current.add(id);
        schedule();
      }
    },
    [views, schedule],
  );

  const problemsOf = useCallback(
    (r: LocalRow): DraftProblem[] => {
      const view = views.get(r.id);
      if (view && !dirty.current.has(r.id)) return view.problems;
      const local: DraftProblem[] = readRow(r.values as DraftValues, r.unsure).problems.map((p) => ({ ...p }));
      if (r.missingLine && isBlank(r)) {
        local.unshift({ kind: "missing_line", message: "Missing line", blocks: true });
      }
      return local;
    },
    // `sync` changes whenever `dirty` does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [views, sync],
  );

  /** Reloads from the server after a save (nothing is waiting then). */
  const reload = useCallback(async () => {
    const fresh = await sheet.refetch();
    if (fresh.data) {
      setRows(fresh.data.rows.map(toLocal));
      setViews(new Map(fresh.data.rows.map((r) => [r.id, r])));
    }
  }, [sheet]);

  const saveMutation = trpc.studentDraft.save.useMutation();
  // Busy from the first send to the reload after, so a second tap can't save twice.
  const [saving, setSaving] = useState(false);
  // How far a long save has got: a request per few students, so the clerk
  // sees it move and no single request runs for minutes.
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const busy = useRef(false);
  const save = useCallback(
    async (rowIds?: string[]): Promise<DraftSaveResult | null> => {
      if (busy.current) return null;
      busy.current = true;
      setSaving(true);
      try {
        const ok = await flush();
        if (!ok) return null;
        let out: DraftSaveResult;
        if (!rowIds || rowIds.length <= SAVE_CHUNK) {
          out = await saveMutation.mutateAsync({ ...input, ...(rowIds ? { rowIds } : {}) });
        } else {
          out = { saved: [], failed: [], siblings: 0 };
          setProgress({ done: 0, total: rowIds.length });
          for (let i = 0; i < rowIds.length; i += SAVE_CHUNK) {
            const part = await saveMutation.mutateAsync({ ...input, rowIds: rowIds.slice(i, i + SAVE_CHUNK) });
            out = {
              saved: [...out.saved, ...part.saved],
              failed: [...out.failed, ...part.failed],
              siblings: out.siblings + part.siblings,
            };
            setProgress({ done: Math.min(i + SAVE_CHUNK, rowIds.length), total: rowIds.length });
          }
        }
        await reload();
        void utils.studentDraft.board.invalidate();
        void utils.student.roster.invalidate();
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
    pending: () => dirty.current.size > 0 || deletes.current.size > 0,
    update,
    updateMany,
    add,
    remove,
    flush,
    reload,
    problemsOf,
    save,
    saving,
    progress,
    input,
  };
}
