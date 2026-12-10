"use client";

import { guessColumns, readRow, type DraftValues } from "@repo/contracts/student-draft";
import { CheckCircle2Icon, Undo2Icon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Spinner } from "@/components/ui/spinner";
import { Card, Crumbs, Empty, NoAccess, Note, PageHead, Skeleton, Tag, btn } from "@/features/exams/desk/ui";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { newRowId, type ColKey } from "./cells";
import { addManyCopy as c } from "./copy";
import { isBlank, useAddManyBase } from "./data";
import { AddRowButton, Grid, type GridHandlers, type GridRow, type Mark, type Sel } from "./grid";
import { steady } from "./sheet-page";
import { CellBar, ColumnMenu, ColumnsPicker, KeysHelp, SetAllDialog, readsAs, useColumns } from "./sheet-parts";

type Added = { key: string; values: Record<string, string> };
type Snap = { edits: Record<string, Record<string, string>>; added: Added[] };

/**
 * A SECTION'S SAVED STUDENTS AS A SHEET (ADR-084): correct details in bulk,
 * the way the draft sheet works, and type new students at the bottom.
 * Nothing is written until Save; leaving with changes asks first.
 */
export function SavedSheetPage() {

  const params = useSearchParams();
  const router = useRouter();
  const sectionId = params.get("section") ?? "";
  const { base, yearId, has, ready } = useAddManyBase();
  const utils = trpc.useUtils();
  const input = { ...base, academicYearId: yearId, sectionId };
  const sheet = trpc.studentDraft.savedSheet.useQuery(input, { enabled: ready && has("student:update") && Boolean(sectionId), refetchOnWindowFocus: false });
  const update = trpc.studentDraft.updateSaved.useMutation();

  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({});
  const [added, setAdded] = useState<Added[]>([]);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<Sel | null>(null);
  const [setAll, setSetAll] = useState<ColKey | null | false>(false);
  const [sortKey, setSortKey] = useState<ColKey | null>(null);
  const undoStack = useRef<Snap[]>([]);
  const steadyRows = useRef(new Map<string, GridRow>());
  const snap = useRef<Snap>({ edits, added });
  useEffect(() => {
    snap.current = { edits, added };
  });

  const baseRows = useMemo(() => sheet.data?.rows ?? [], [sheet.data]);
  const addedFilled = added.filter((a) => !isBlank(a));
  const changeCount = Object.keys(edits).length + addedFilled.length;

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (Object.keys(snap.current.edits).length + snap.current.added.filter((a) => !isBlank(a)).length > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const rows = useMemo(
    () => [
      ...baseRows.map((r) => ({ id: r.studentId, values: { ...r.values, ...(edits[r.studentId] ?? {}) }, isNew: false })),
      ...added.map((a) => ({ id: a.key, values: a.values, isNew: true })),
    ],
    [baseRows, edits, added],
  );
  const cols = useColumns(rows, null);
  const columns = cols.columns;

  const shown = useMemo(() => {
    if (!sortKey) return rows;
    const k = (r: (typeof rows)[number]) => (r.values[sortKey] ?? "").toLowerCase();
    return [...rows].sort((a, b) => Number(a.isNew) - Number(b.isNew) || k(a).localeCompare(k(b), undefined, { numeric: true }));
  }, [rows, sortKey]);

  // Only rows the clerk touched are checked; untouched saved rows are as saved.
  const problems = useMemo(() => {
    const out = new Map<string, ReturnType<typeof readRow>["problems"]>();
    for (const r of rows) {
      if (isBlank(r) || (!r.isNew && !edits[r.id])) continue;
      out.set(r.id, readRow(r.values as DraftValues).problems);
    }
    return out;
  }, [rows, edits]);

  const record = () => {
    undoStack.current.push(snap.current);
    if (undoStack.current.length > 100) undoStack.current.shift();
  };

  const setCells = useCallback(
    (changes: { id: string; key: string; value: string }[], adds: Added[] = []) => {
      record();
      const original = new Map(baseRows.map((r) => [r.studentId, r.values]));
      setAdded((all) => {
        let next = all.map((a) => {
          const mine = changes.filter((x) => x.id === a.key);
          return mine.length ? { ...a, values: { ...a.values, ...Object.fromEntries(mine.map((x) => [x.key, x.value])) } } : a;
        });
        if (adds.length) next = [...next, ...adds];
        return next;
      });
      setEdits((all) => {
        const next = { ...all };
        for (const x of changes) {
          const was = original.get(x.id);
          if (!was) continue;
          const mine = { ...(next[x.id] ?? {}) };
          if (x.value === (was[x.key] ?? "")) delete mine[x.key];
          else mine[x.key] = x.value;
          if (Object.keys(mine).length === 0) delete next[x.id];
          else next[x.id] = mine;
        }
        return next;
      });
    },
    [baseRows],
  );

  const addRow = useCallback(() => {
    const row = { key: newRowId(), values: { isNewAdmission: "No" } };
    setAdded((all) => [...all, row]);
    return row.key;
  }, []);

  // "Add to saved" from the board opens on an empty row, ready to type.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !sheet.data) return;
    opened.current = true;
    if (params.get("add") === "1" || sheet.data.rows.length === 0) setSel({ rowId: addRow(), key: "name" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet.data]);

  const paste = (rowId: string, key: ColKey, cells: string[][]) => {
    const guesses = guessColumns(cells[0] ?? [], []);
    const headerMode = cells.length > 1 && guesses.filter(Boolean).length >= 2 && guesses.includes("name");
    const body = headerMode ? cells.slice(1) : cells;
    const startRow = Math.max(0, shown.findIndex((r) => r.id === rowId));
    const startCol = Math.max(0, columns.findIndex((x) => x.key === key));
    const changes: { id: string; key: string; value: string }[] = [];
    const adds: Added[] = [];
    body.forEach((line, ri) => {
      if (line.every((v) => !v.trim())) return;
      const values: Record<string, string> = {};
      line.forEach((v, ci) => {
        const t = headerMode ? guesses[ci] : columns[startCol + ci]?.key;
        if (t && t !== "section") values[t] = v.trim();
      });
      const existing = shown[startRow + ri];
      if (existing) for (const [k, v] of Object.entries(values)) changes.push({ id: existing.id, key: k, value: v });
      else adds.push({ key: newRowId(), values: { isNewAdmission: "No", ...values } });
    });
    setCells(changes, adds);
    toast.success(c.sheet.pasted(changes.length + adds.reduce((n, a) => n + Object.keys(a.values).length - 1, 0), adds.length));
  };

  const undo = () => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    setEdits(prev.edits);
    setAdded(prev.added);
  };

  const handlers: GridHandlers = {
    onSel: setSel,
    onSet: (rowId, key, value) => setCells([{ id: rowId, key, value }]),
    onPaste: paste,
    onAddRow: addRow,
    onUndo: undo,
  };

  const save = async () => {
    setSel(null);
    try {
      const out = await update.mutateAsync({
        ...input,
        changes: Object.entries(edits).map(([studentId, values]) => ({ studentId, values })),
        added: addedFilled.filter((a) => !(problems.get(a.key) ?? []).some((p) => p.blocks)).map((a) => ({ key: a.key, values: a.values })),
      });
      const bad: Record<string, string> = {};
      for (const f of out.failed) {
        const id = f.studentId ?? f.key;
        if (id) bad[id] = f.message;
      }
      setFailed(bad);
      setEdits((all) => Object.fromEntries(Object.entries(all).filter(([id]) => bad[id])));
      const addedOk = new Set(out.added.map((a) => a.key));
      setAdded((all) => all.filter((a) => !addedOk.has(a.key) && !isBlank(a)));
      undoStack.current = [];
      await sheet.refetch();
      void utils.studentDraft.board.invalidate();
      void utils.student.invalidate();
      if (out.failed.length > 0) toast.error(c.saved.failed(out.failed.length));
      else toast.success(c.saved.done(out.updated, out.added.length));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (!has("student:update")) return <NoAccess />;
  const target = sheet.data ? `${sheet.data.className} ${sheet.data.sectionName}` : "";
  const crumbs = <Crumbs items={[{ label: c.backToBoard, href: "/students/add-many" }, { label: target }]} />;
  if (sheet.isError) return (
    <>
      {crumbs}
      <Empty className="mt-6" title="Couldn't open this section" body={sheet.error.message} />
    </>
  );
  if (!sheet.data) {
    return (
      <>
        {crumbs}
        <Skeleton className="mt-3 mb-5 h-8 w-72" />
        <Card className="space-y-2 p-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </Card>
      </>
    );
  }

  const blocked = addedFilled.filter((a) => (problems.get(a.key) ?? []).some((p) => p.blocks)).length + Object.keys(edits).filter((id) => (problems.get(id) ?? []).some((p) => p.blocks)).length;
  const gridRows: GridRow[] = steady(steadyRows.current, shown.map((r, i) => {
    const marks: Partial<Record<string, Mark>> = {};
    for (const p of problems.get(r.id) ?? []) if (p.blocks) marks[p.field ?? "name"] = "red";
    if (failed[r.id]) marks.name = "red";
    return {
      id: r.id,
      lead: r.isNew ? "+" : String(i + 1),
      values: r.values,
      marks,
      changed: r.isNew ? undefined : new Set(Object.keys(edits[r.id] ?? {})),
      tone: r.isNew ? "new" : failed[r.id] ? "failed" : null,
      blank: isBlank(r),
    };
  }));

  const selRow = sel ? rows.find((r) => r.id === sel.rowId) : undefined;
  const selCol = sel ? columns.find((x) => x.key === sel.key) : undefined;
  const selRaw = selRow && sel ? (selRow.values[sel.key] ?? "") : "";
  const selProblem = selRow && sel ? ((problems.get(selRow.id) ?? []).find((p) => p.blocks && (p.field ?? "name") === sel.key)?.message ?? (sel.key === "name" ? failed[selRow.id] : undefined)) : undefined;
  const baseRow = selRow && !selRow.isNew ? baseRows.find((r) => r.studentId === selRow.id) : undefined;
  const wasValue = baseRow && sel ? (baseRow.values[sel.key] ?? "") : undefined;

  return (
    <>
      {crumbs}
      <PageHead
        title={target}
        chip={<Tag tone="pos" dot>{c.sheet.saved}</Tag>}
        sub={c.saved.sub}
        right={
          <>
            <ColumnsPicker shown={cols.shown} onToggle={cols.toggle} />
            <KeysHelp />
            <span className="mx-1 h-6 w-px bg-line-strong" />
            {changeCount > 0 ? (
              <button
                type="button"
                className={btn.ghost}
                onClick={() => {
                  record();
                  setEdits({});
                  setAdded([]);
                }}
              >
                <Undo2Icon />
                {c.saved.discard}
              </button>
            ) : (
              <button type="button" className={btn.ghost} onClick={() => router.push("/students/add-many")}>
                Close
              </button>
            )}
            <button type="button" className={btn.pri} disabled={changeCount === 0 || update.isPending} onClick={() => void save()}>
              {update.isPending ? <Spinner /> : <CheckCircle2Icon />}
              {changeCount > 0 ? c.saved.changes(changeCount) : c.saved.noChanges}
            </button>
          </>
        }
      />
      {blocked > 0 ? <Note tone="cau" className="mb-3">{`${blocked} changed ${blocked === 1 ? "row has" : "rows have"} a problem and won't save until fixed (red cells).`}</Note> : null}
      <Card className="overflow-hidden">
        <CellBar
          where={selRow && selCol ? `${selRow.isNew ? "New" : shown.indexOf(selRow) + 1} · ${selCol.label}` : null}
          raw={selRaw}
          reads={sel && selRaw ? readsAs(sel.key, selRaw, () => "") : null}
          problem={selProblem ?? null}
          tone={selProblem ? "red" : null}
          idle={c.saved.noDelete}
          action={
            wasValue !== undefined && wasValue !== selRaw && sel ? (
              <button type="button" className={btn.ghostSm} onClick={() => setCells([{ id: selRow!.id, key: sel.key, value: wasValue }])}>
                <Undo2Icon />
                Was “{wasValue || "empty"}”
              </button>
            ) : null
          }
        />
        <Grid
          columns={columns}
          rows={gridRows}
          sel={sel}
          handlers={handlers}
          sortKey={sortKey}
          sectionName={() => ""}
          className="h-[calc(100vh-300px)] min-h-[380px]"
          columnMenu={(col) => (
            <ColumnMenu
              col={col}
              emptyBelow={0}
              sorted={sortKey === col.key}
              canHide={col.key !== "name"}
              onAct={(key, act) => {
                if (act === "setAll") setSetAll(key);
                else if (act === "sort") setSortKey(sortKey === key ? null : key);
                else if (act === "hide" && key !== "name") cols.hide(key);
              }}
            />
          )}
          footer={<AddRowButton onAdd={() => setSel({ rowId: addRow(), key: "name" })} />}
        />
      </Card>
      {setAll !== false ? (
        <SetAllDialog
          columns={columns}
          initial={setAll}
          count={rows.filter((r) => !isBlank(r)).length}
          onApply={(key, value) => setCells(rows.filter((r) => !isBlank(r)).map((r) => ({ id: r.id, key, value })))}
          onClose={() => setSetAll(false)}
        />
      ) : null}
    </>
  );
}
