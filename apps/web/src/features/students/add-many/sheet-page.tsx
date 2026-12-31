"use client";

import { draftField, guessColumns, otherClassRows, readYesNo, type DraftFieldKey } from "@repo/contracts/student-draft";
import { CameraIcon, CheckCircle2Icon, ChevronRightIcon, DownloadIcon, FileSpreadsheetIcon, MoreHorizontalIcon, ScrollTextIcon, Trash2Icon, UploadIcon, UsersIcon, XIcon } from "lucide-react";
import Link from "@/components/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Card, Crumbs, Empty, NoAccess, Note, PageHead, Skeleton, Tabs, Tag, btn } from "@/features/exams/desk/ui";
import { useOldFeesBase } from "@/features/fees/desk/old/use-old-fees";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { newRowId, sectionFinder, showCell, type ColKey } from "./cells";
import { addManyCopy as c } from "./copy";
import { isBlank, useAddManyBase, useBoard, useDraft, type DraftProblem, type DraftSaveResult, type LocalRow } from "./data";
import { ExcelDialog, useTemplate } from "./excel-dialog";
import { FixList, SAME_KINDS, oneEach } from "./fix-list";
import { AddRowButton, Grid, type GridHandlers, type GridRow, type Mark, type Sel } from "./grid";
import { sheetHref } from "./links";
import { PaperDialog } from "./paper-dialog";
import { CellBar, ColumnMenu, type ColumnAct, ColumnsPicker, KeysHelp, SetAllDialog, SyncBadge, readsAs, useColumns } from "./sheet-parts";

type Chip = "all" | "new" | `p${number}`;
type Modal =
  | { kind: "excel" }
  | { kind: "paper" }
  | { kind: "setAll"; key: ColKey | null; ids: string[] }
  | { kind: "same"; id: string }
  | { kind: "confirm"; ready: string[]; fix: number }
  | { kind: "done"; out: DraftSaveResult };

function marksOf(problems: DraftProblem[]): Partial<Record<string, Mark>> {
  const marks: Partial<Record<string, Mark>> = {};
  for (const p of problems) {
    if (!p.blocks) continue;
    const key = p.field ?? "name";
    const mark: Mark = p.kind === "unsure" || p.kind === "missing_line" || SAME_KINDS.includes(p.kind) ? "amber" : "red";
    if (marks[key] !== "red") marks[key] = mark;
  }
  return marks;
}

/** Keeps a row's last object when nothing it draws changed, so only edited rows redraw. */
export function steady(cache: Map<string, GridRow>, next: GridRow[]): GridRow[] {
  const same = (a: GridRow, b: GridRow) =>
    a.values === b.values &&
    a.lead === b.lead &&
    a.sectionId === b.sectionId &&
    a.tone === b.tone &&
    a.blank === b.blank &&
    JSON.stringify(a.marks) === JSON.stringify(b.marks) &&
    [...(a.changed ?? [])].join() === [...(b.changed ?? [])].join();
  const out = next.map((r) => {
    const was = cache.get(r.id);
    return was && same(was, r) ? was : r;
  });
  cache.clear();
  for (const r of out) cache.set(r.id, r);
  return out;
}

/**
 * ONE DRAFT SHEET (ADR-084): everyone being added to a class or section, in a
 * sheet that saves itself as a draft. Type, paste or import; To fix lists only
 * the rows that can't save yet; Save turns the ready rows into students and
 * leaves the rest in the draft.
 */
export function DraftSheetPage() {
  const { classId = "" } = useParams<{ classId: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const sectionParam = params.get("section") ?? undefined;
  const newParam = params.get("new");
  const { has, schoolId } = useAddManyBase();
  const board = useBoard();
  const draft = useDraft({ classId, sectionId: sectionParam });
  const data = draft.sheet.data;
  const sections = useMemo(() => data?.sections ?? [], [data]);
  const sectionName = useCallback((id?: string) => sections.find((s) => s.id === id)?.name ?? "", [sections]);
  const rows = useMemo(() => draft.rows ?? [], [draft.rows]);
  const wholeClass = !sectionParam && sections.length > 1;
  const target = data ? `${data.className}${sectionParam ? ` ${sectionName(sectionParam)}` : ""}` : "";
  const template = useTemplate(draft.input);

  const [tab, setTab] = useState<"sheet" | "fix">("sheet");
  const [sel, setSel] = useState<Sel | null>(null);
  const [chip, setChip] = useState<Chip>("all");
  const [sortKey, setSortKey] = useState<ColKey | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const steadyRows = useRef(new Map<string, GridRow>());
  const cols = useColumns(rows, wholeClass ? sections : null);
  const columns = cols.columns;

  // The start question's answer, else what the rows already say.
  const isNewDefault = newParam === "1" ? "Yes" : newParam === "0" ? "No" : undefined;
  const lastPosition = rows.reduce((n, r) => Math.max(n, r.position), -1);

  const problemsOf = draft.problemsOf;
  const problems = useMemo(() => new Map(rows.map((r) => [r.id, isBlank(r) ? [] : problemsOf(r)])), [rows, problemsOf]);
  const blocking = useCallback((id: string) => (problems.get(id) ?? []).filter((p) => p.blocks), [problems]);

  const lead = useCallback(
    (r: LocalRow) => (r.page || r.line ? `${r.page ?? 1}·${r.line ?? "?"}` : String(rows.indexOf(r) + 1)),
    [rows],
  );

  const pages = useMemo(() => [...new Set(rows.flatMap((r) => (r.page ? [r.page] : [])))].sort((a, b) => a - b), [rows]);
  const newCount = rows.filter((r) => readYesNo(r.values.isNewAdmission ?? "") === true && !isBlank(r)).length;
  const filled = rows.filter((r) => !isBlank(r));
  const shown = useMemo(() => {
    let list = rows.filter((r) => (chip === "all" ? true : chip === "new" ? readYesNo(r.values.isNewAdmission ?? "") === true : r.page === Number(chip.slice(1))));
    if (sortKey) {
      const k = (r: LocalRow) => (sortKey === "section" ? sectionName(r.sectionId) : showCell(sortKey, r.values[sortKey])).toLowerCase();
      list = [...list].sort((a, b) => Number(isBlank(a)) - Number(isBlank(b)) || k(a).localeCompare(k(b), undefined, { numeric: true }));
    }
    return list;
  }, [rows, chip, sortKey, sectionName]);

  const fixIds = filled.filter((r) => blocking(r.id).length > 0).map((r) => r.id);
  const readyIds = filled.filter((r) => !fixIds.includes(r.id)).map((r) => r.id);

  // ── Writing cells ────────────────────────────────────────────────────
  const find = useMemo(() => sectionFinder(sections), [sections]);
  const setCell = useCallback(
    (ids: string[], key: ColKey, value: string) => {
      if (key === "section") {
        const id = find(value);
        if (id) draft.change(ids.map((x) => ({ id: x, patch: () => ({ sectionId: id }) })));
        return;
      }
      draft.change(
        ids.map((x) => ({
          id: x,
          patch: (r: LocalRow) => ({
            values: { ...r.values, [key]: value },
            // A ? gone means the clerk read it off the paper.
            unsure: value.includes("?") ? r.unsure : r.unsure.filter((u) => u !== key),
          }),
        })),
      );
    },
    [draft, find],
  );

  const blankRow = useCallback(
    (at: number, values?: Record<string, string>, sectionId?: string): LocalRow => {
      const last = rows[rows.length - 1];
      const isNew = isNewDefault ?? last?.values.isNewAdmission;
      return {
        id: newRowId(),
        sectionId: sectionId ?? sectionParam ?? last?.sectionId ?? sections[0]?.id ?? "",
        position: Math.min(30000, at),
        page: null,
        line: null,
        missingLine: false,
        values: { ...(isNew ? { isNewAdmission: isNew } : {}), ...values },
        unsure: [],
        notSameAs: [],
      };
    },
    [rows, isNewDefault, sectionParam, sections],
  );

  const addRow = useCallback(() => {
    const row = blankRow(lastPosition + 1);
    draft.addBlank(row);
    return row.id;
  }, [blankRow, lastPosition, draft]);

  const paste = useCallback(
    (rowId: string, key: ColKey, cells: string[][], anyClass = false) => {
      const first = cells[0] ?? [];
      const guesses = guessColumns(first, []);
      const headerMode = cells.length > 1 && guesses.filter(Boolean).length >= 2 && guesses.includes("name");
      const pasted = headerMode ? cells.slice(1) : cells;
      // A row whose own Class column names another class would be charged this one's fees.
      const other = headerMode && !anyClass && data ? otherClassRows(first, pasted, data.className) : null;
      const body = other?.rows.size ? pasted.filter((_, i) => !other.rows.has(i)) : pasted;
      const startRow = anyClass ? shown.length : Math.max(0, shown.findIndex((r) => r.id === rowId));
      const startCol = Math.max(0, columns.findIndex((x) => x.key === key));
      const targetOf = (ci: number): ColKey | null => (headerMode ? ((guesses[ci] as ColKey | null) ?? null) : (columns[startCol + ci]?.key ?? null));
      const patches: { id: string; patch: (r: LocalRow) => Partial<LocalRow> }[] = [];
      const adds: LocalRow[] = [];
      let pos = lastPosition;
      let count = 0;
      let noSection = 0;
      body.forEach((line, ri) => {
        if (line.every((v) => !v.trim())) return;
        const values: Record<string, string> = {};
        let sectionId: string | undefined;
        line.forEach((v, ci) => {
          const t = targetOf(ci);
          if (!t) return;
          if (t === "section") {
            const id = find(v.trim());
            if (id && !sectionParam) sectionId = id;
            // It stays in the row's own section, so say so: a wrong one looks fine.
            else if (!id && v.trim() && !sectionParam) noSection += 1;
            return;
          }
          values[t] = v.trim();
          count += 1;
        });
        const existing = shown[startRow + ri];
        if (existing) {
          patches.push({
            id: existing.id,
            patch: (r) => ({
              values: { ...r.values, ...values },
              ...(sectionId ? { sectionId } : {}),
              unsure: r.unsure.filter((u) => !(u in values) || values[u]!.includes("?")),
            }),
          });
        } else {
          pos += 1;
          adds.push(blankRow(pos, values, sectionId));
        }
      });
      const warnOther = () => {
        if (!other?.rows.size || !data) return;
        const left = pasted.filter((_, i) => other.rows.has(i));
        toast.warning(c.ui.otherClass(left.length, other.names.slice(0, 4).join(", "), data.className), {
          duration: 30_000,
          action: { label: c.ui.addAnyway, onClick: () => pasteAgain.current([first, ...left]) },
        });
      };
      if (patches.length === 0 && adds.length === 0) return warnOther();
      const unused = headerMode ? first.filter((h, i) => h.trim() && !guesses[i]).map((h) => h.trim()) : [];
      draft.change(patches, adds);
      toast.success(c.sheet.pasted(count, adds.length), headerMode
          ? {
              duration: unused.length > 0 ? 12_000 : undefined,
              description: [
                c.ui.matchedHeaders(guesses.filter(Boolean).map((g) => (g === "section" ? c.sheet.section : draftField(g as DraftFieldKey).short)).join(", ")),
                unused.length > 0 ? c.ui.unusedHeaders(unused.join(", ")) : "",
              ]
                .filter(Boolean)
                .join(". "),
            }
          : undefined);
      // After the green one, so they sit in front of it.
      if (noSection > 0) toast.warning(c.ui.pastedNoSection(noSection), { duration: 12_000 });
      warnOther();
    },
    [shown, columns, lastPosition, find, sectionParam, draft, blankRow, data],
  );
  // "Add them anyway" is pressed later, on the sheet as it is by then: always new rows at the end.
  const pasteAgain = useRef<(cells: string[][]) => void>(() => undefined);
  useEffect(() => {
    pasteAgain.current = (cells) => paste("", "name", cells, true);
  });

  const removeRows = useCallback(
    (ids: string[]) => {
      if (sel && ids.includes(sel.rowId)) setSel(null);
      const real = ids.filter((id) => {
        const r = rows.find((x) => x.id === id);
        return r && !isBlank(r);
      });
      draft.remove(ids);
      setChecked((s) => {
        const n = new Set(s);
        for (const id of ids) n.delete(id);
        return n;
      });
      if (real.length > 0) toast(c.sheet.deleted(real.length), { action: { label: c.sheet.undo, onClick: () => draft.undo() } });
    },
    [sel, rows, draft],
  );

  // ── Jump to the next problem cell (F8) ───────────────────────────────
  const problemCells = useMemo(() => {
    const order = columns.map((x) => x.key as string);
    return shown.flatMap((r) => {
      const keys = new Set(
        blocking(r.id)
          .filter((p) => p.kind !== "missing_line" && !SAME_KINDS.includes(p.kind))
          .map((p) => p.field ?? "name"),
      );
      return order.filter((k) => keys.has(k)).map((key) => ({ rowId: r.id, key: key as ColKey }));
    });
  }, [shown, columns, blocking]);
  const atCell = sel ? problemCells.findIndex((x) => x.rowId === sel.rowId && x.key === sel.key) : -1;
  const jumpNext = useCallback(() => {
    if (problemCells.length === 0) return;
    let at = atCell + 1;
    if (atCell < 0 && sel) {
      const order = shown.map((r) => r.id);
      const here = order.indexOf(sel.rowId);
      const after = problemCells.findIndex((x) => order.indexOf(x.rowId) >= here);
      at = after < 0 ? 0 : after;
    }
    setTab("sheet");
    setSel(problemCells[at % problemCells.length]!);
  }, [problemCells, atCell, sel, shown]);

  const handlers: GridHandlers = {
    onSel: setSel,
    onSet: (rowId, key, value) => setCell([rowId], key, value),
    onPaste: paste,
    onAddRow: addRow,
    onUndo: () => {
      if (!draft.undo()) toast(c.sheet.undo + ": nothing to undo");
    },
    onNextProblem: jumpNext,
    onCheckAll: (on) => setChecked(on ? new Set(shown.filter((r) => !isBlank(r) || r.missingLine).map((r) => r.id)) : new Set()),
    onCheck: (rowId, on, range) => {
      setChecked((s) => {
        const n = new Set(s);
        const ids = shown.map((r) => r.id);
        if (range && anchor.current && ids.includes(anchor.current)) {
          const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(rowId)].sort((x, y) => x - y);
          for (const id of ids.slice(a!, b! + 1)) if (on) n.add(id);
          else n.delete(id);
        } else if (on) n.add(rowId);
        else n.delete(rowId);
        return n;
      });
      anchor.current = rowId;
    },
  };

  // ── Column menu actions ──────────────────────────────────────────────
  const valueOf = (r: LocalRow, key: ColKey) => (key === "section" ? r.sectionId : (r.values[key] ?? ""));
  const fillFrom = (key: ColKey) => {
    const startAt = sel && sel.key === key ? shown.findIndex((r) => r.id === sel.rowId) : shown.findIndex((r) => valueOf(r, key).trim());
    if (startAt < 0) return { value: "", ids: [] as string[] };
    const value = valueOf(shown[startAt]!, key);
    const ids = shown.slice(startAt + 1).filter((r) => !isBlank(r) && !valueOf(r, key).trim()).map((r) => r.id);
    return { value, ids };
  };
  const fillOf = (key: ColKey) => (key === "section" ? { value: "", ids: [] as string[] } : fillFrom(key));
  // The menus act through a ref so they keep one callback and skip redraws.
  const actRef = useRef<(key: ColKey, act: ColumnAct) => void>(() => {});
  actRef.current = (key, act) => {
    if (act === "fillDown") {
      const fd = fillOf(key);
      if (fd.value) setCell(fd.ids, key, fd.value);
    } else if (act === "setAll") setModal({ kind: "setAll", key, ids: checked.size > 0 ? [...checked] : filled.map((r) => r.id) });
    else if (act === "sort") setSortKey(sortKey === key ? null : key);
    else if (key !== "name" && key !== "section") cols.hide(key);
  };
  const onColumnAct = useCallback((key: ColKey, act: ColumnAct) => actRef.current(key, act), []);
  const columnMenu = (col: (typeof columns)[number]) => {
    const fd = fillOf(col.key);
    return (
      <ColumnMenu
        col={col}
        emptyBelow={fd.value ? fd.ids.length : 0}
        sorted={sortKey === col.key}
        canHide={col.key !== "name" && col.key !== "section"}
        onAct={onColumnAct}
      />
    );
  };
  const removeRef = useRef(removeRows);
  useEffect(() => {
    removeRef.current = removeRows;
  });
  const rowMenu = useCallback(
    (rowId: string) => (
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(btn.iconSm, "size-6 rounded-md")} aria-label={c.ui.rowActions}>
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-44">
          <DropdownMenuItem onClick={() => removeRef.current([rowId])} className="text-danger focus:text-danger">
            <Trash2Icon />
            {c.sheet.deleteRow}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
    [],
  );

  // ── Opening: an import straight from the start question, or an empty row ready to type
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !draft.rows || sections.length === 0) return;
    opened.current = true;
    const from = params.get("from");
    if (from === "excel" || from === "paper") setModal({ kind: from });
    else if (params.get("add") === "1" || draft.rows.length === 0) {
      const id = addRow();
      setSel({ rowId: id, key: "name" });
    }
    if (from || params.get("add")) router.replace(sheetHref(classId, sectionParam, newParam ? { new: newParam } : undefined), { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.rows, sections.length]);

  // ── Saving ───────────────────────────────────────────────────────────
  const runSave = async (ids: string[]) => {
    setSel(null);
    setModal(null);
    try {
      const out = await draft.save(ids);
      if (!out) return toast.error(c.sheet.status.failed);
      setModal({ kind: "done", out });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  const onSave = async () => {
    if (draft.saving) return;
    setSel(null);
    const ok = await draft.flush();
    if (!ok) return toast.error(c.sheet.status.failed);
    if (readyIds.length === 0) return;
    if (fixIds.length > 0) return setModal({ kind: "confirm", ready: readyIds, fix: fixIds.length });
    void runSave(readyIds);
  };

  // ── States ───────────────────────────────────────────────────────────
  if (!has("student:create")) return <NoAccess />;
  const crumbs = <Crumbs items={[{ label: c.backToBoard, href: "/students/add-many" }, { label: target }]} />;
  if (draft.sheet.isError) {
    return (
      <>
        {crumbs}
        <Empty className="mt-6" title={c.ui.sheetFailed} body={draft.sheet.error.message} action={<button className={btn.sec} onClick={() => void draft.sheet.refetch()}>{c.ui.retry}</button>} />
      </>
    );
  }
  if (!data || !draft.rows) {
    return (
      <>
        {crumbs}
        <div className="mt-3 mb-5 space-y-2">
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-4 w-48" />
        </div>
        <Card className="space-y-2 p-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </Card>
      </>
    );
  }

  // The cell bar
  const selRow = sel ? rows.find((r) => r.id === sel.rowId) : undefined;
  const selCol = sel ? columns.find((x) => x.key === sel.key) : undefined;
  const selProblems = selRow && sel ? oneEach(blocking(selRow.id)).filter((p) => (p.field ?? "name") === sel.key) : [];
  const selProblem = selProblems[0] ?? (selRow?.missingLine && isBlank(selRow) ? { kind: "missing_line" as const, message: c.sheet.missingLine, blocks: true } : undefined);
  const selRaw = selRow && sel ? valueOf(selRow, sel.key) : "";

  const gridRows: GridRow[] = steady(steadyRows.current, shown.map((r) => ({
    id: r.id,
    lead: lead(r),
    leadTitle: c.fix.line(r.page, r.line) ?? undefined,
    values: r.values,
    sectionId: r.sectionId,
    marks: marksOf(oneEach(problems.get(r.id) ?? [])),
    tone: r.missingLine && isBlank(r) ? "missing" : (problems.get(r.id) ?? []).some((p) => p.kind === "save_failed") ? "failed" : null,
    blank: isBlank(r),
  })));

  const chips: { value: Chip; label: string; count?: number }[] = [
    { value: "all", label: c.sheet.chipAll, count: filled.length },
    ...(pages.length > 1 ? pages.map((p) => ({ value: `p${p}` as Chip, label: c.sheet.chipPage(p) })) : []),
    ...(newCount > 0 && newCount < filled.length ? [{ value: "new" as Chip, label: c.sheet.chipNew, count: newCount }] : []),
  ];

  const saveLabel = draft.progress ? c.sheet.savingOf(draft.progress.done, draft.progress.total) : readyIds.length > 0 ? c.sheet.save(readyIds.length) : c.sheet.nothing;
  const sameRow = modal?.kind === "same" ? rows.find((r) => r.id === modal.id) : undefined;

  return (
    <>
      {crumbs}
      <PageHead
        title={target}
        chip={<Tag tone="cau" dot>{c.sheet.draft}</Tag>}
        sub={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{c.sheet.count(filled.length)}</span>
            <span className="text-line-strong">·</span>
            <SyncBadge sync={draft.sync} onRetry={() => void draft.flush()} />
          </span>
        }
        right={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger className={cn(btn.sec, "data-[popup-open]:border-primary")}>
                <UploadIcon />
                {c.sheet.importMenu}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-60">
                <DropdownMenuItem onClick={() => setModal({ kind: "excel" })}>
                  <FileSpreadsheetIcon />
                  {c.sheet.importExcel}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setModal({ kind: "paper" })}>
                  <ScrollTextIcon />
                  {c.sheet.importPaper}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => void template.download()}>
                  <DownloadIcon />
                  {c.sheet.template}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ColumnsPicker shown={cols.shown} onToggle={cols.toggle} section={wholeClass} />
            <KeysHelp />
            <span className="mx-1 h-6 w-px bg-line-strong" />
            <button
              type="button"
              className={btn.ghost}
              title={c.sheet.saveDraftHint}
              onClick={() => void draft.flush().then(() => router.push("/students/add-many"))}
            >
              {c.sheet.saveDraft}
            </button>
            <button type="button" className={btn.pri} disabled={readyIds.length === 0 || draft.saving} onClick={() => void onSave()}>
              {draft.saving ? <Spinner /> : <CheckCircle2Icon />}
              {saveLabel}
            </button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <Tabs
          value={tab}
          onChange={(v) => {
            setSel(null);
            setTab(v);
          }}
          tabs={[
            { value: "sheet", label: c.sheet.tabs.sheet },
            { value: "fix", label: c.sheet.tabs.fix, count: fixIds.length },
          ]}
          right={
            tab === "sheet" ? (
              <div className="flex items-center gap-1.5">
                {chips.length > 1
                  ? chips.map((x) => (
                      <button
                        key={x.value}
                        type="button"
                        aria-pressed={chip === x.value}
                        onClick={() => setChip(x.value)}
                        className={cn("h-7 rounded-full px-2.5 text-[12.5px] font-semibold text-ink-2 hover:bg-foreground/5", chip === x.value && "bg-foreground text-white hover:bg-foreground")}
                      >
                        {x.label}
                        {x.count !== undefined ? <span className="ml-1 opacity-60">{x.count}</span> : null}
                      </button>
                    ))
                  : null}
                {problemCells.length > 0 ? (
                  <button
                    type="button"
                    title={c.sheet.jumpTitle}
                    onClick={jumpNext}
                    className="ml-1 inline-flex h-7 items-center gap-1 rounded-full bg-danger-tint pr-1.5 pl-2.5 text-[12.5px] font-semibold text-danger hover:bg-[#FCDCD7]"
                  >
                    {c.sheet.jump(atCell + 1, problemCells.length)}
                    <ChevronRightIcon className="size-3.5" />
                  </button>
                ) : filled.length > 0 ? (
                  <span className="ml-1 inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary-strong">
                    <CheckCircle2Icon className="size-3.5" />
                    {c.ui.allReady}
                  </span>
                ) : null}
              </div>
            ) : null
          }
        />

        {tab === "sheet" ? (
          <>
            <CellBar
              where={selRow && selCol ? `${lead(selRow)} · ${selCol.label}` : null}
              raw={sel?.key === "section" ? sectionName(selRaw) : selRaw}
              reads={sel && selRaw ? readsAs(sel.key, selRaw, sectionName) : null}
              problem={selProblem?.message ?? null}
              tone={selProblem ? (selProblem.kind === "unsure" || selProblem.kind === "missing_line" || SAME_KINDS.includes(selProblem.kind) ? "amber" : "red") : null}
              idle={filled.length === 0 ? c.sheet.readOnlyNote : c.ui.idle}
              action={
                selRow && sel && selProblem?.kind === "unsure" ? (
                  <button
                    type="button"
                    className={btn.secSm}
                    title={c.sheet.checkedHint}
                    onClick={() => draft.change([{ id: selRow.id, patch: (r) => ({ unsure: r.unsure.filter((u) => u !== sel.key) }) }])}
                  >
                    {c.sheet.checked}
                  </button>
                ) : selRow && selProblem && SAME_KINDS.includes(selProblem.kind) ? (
                  <button type="button" className={btn.secSm} onClick={() => setModal({ kind: "same", id: selRow.id })}>
                    <UsersIcon />
                    {c.fix.compare}
                  </button>
                ) : null
              }
            />
            <Grid
              columns={columns}
              rows={gridRows}
              sel={sel}
              handlers={handlers}
              checked={checked}
              sortKey={sortKey}
              columnMenu={columnMenu}
              rowMenu={rowMenu}
              sectionName={sectionName}
              className={cn("h-[calc(100vh-318px)] min-h-[380px] transition-opacity", draft.saving && "pointer-events-none opacity-60")}
              footer={
                <div className="flex items-center gap-4 pr-4">
                  <AddRowButton
                    onAdd={() => {
                      const id = addRow();
                      setSel({ rowId: id, key: "name" });
                    }}
                  />
                  {filled.length === 0 ? <span className="text-[12.5px] text-muted-foreground">{c.sheet.emptyBody}</span> : null}
                </div>
              }
            />
            <div className="flex items-center gap-4 border-t bg-sunk/60 px-4 py-2 text-[12.5px] text-muted-foreground">
              <span>
                <b className="text-foreground tabular-nums">{readyIds.length}</b> ready
              </span>
              {fixIds.length > 0 ? (
                <button type="button" onClick={() => setTab("fix")} className="hover:text-foreground">
                  <b className="text-danger tabular-nums">{fixIds.length}</b> to fix
                </button>
              ) : null}
              {wholeClass ? (
                <span className="hidden md:inline">
                  {sections.map((s) => `${s.name}: ${filled.filter((r) => r.sectionId === s.id).length}`).join(" · ")}
                </span>
              ) : null}
              <span className="ml-auto hidden lg:inline">{c.ui.keysLine}</span>
            </div>
          </>
        ) : (
          <FixList
            rows={rows}
            problems={problems}
            readyCount={readyIds.length}
            lead={lead}
            actions={{
              set: (id, key, value) => setCell([id], key, value),
              checked: (id, key) => draft.change([{ id, patch: (r) => ({ unsure: r.unsure.filter((u) => u !== key) }) }]),
              show: (id, key) => {
                setChip("all");
                setTab("sheet");
                setSel({ rowId: id, key: (key as ColKey) && columns.some((x) => x.key === key) ? (key as ColKey) : "name" });
              },
              remove: removeRows,
              compare: (id) => setModal({ kind: "same", id }),
              useAuto: data.autoNumbers ? (id) => setCell([id], "admissionNumber", "") : null,
            }}
          />
        )}
      </Card>

      {checked.size > 0 ? (
        <div className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full bg-foreground py-1.5 pr-1.5 pl-4 text-[13px] text-white shadow-pop">
          <span className="mr-2 font-semibold">{c.sheet.selected(checked.size)}</span>
          <button type="button" className="h-8 rounded-full px-3 font-semibold hover:bg-white/10" onClick={() => setModal({ kind: "setAll", key: null, ids: [...checked] })}>
            {c.sheet.setFor}
          </button>
          <button type="button" className="h-8 rounded-full px-3 font-semibold text-[#FDA29B] hover:bg-white/10" onClick={() => removeRows([...checked])}>
            {c.sheet.deleteRows(checked.size)}
          </button>
          <button type="button" className="grid size-8 place-items-center rounded-full hover:bg-white/10" aria-label={c.sheet.clearSel} onClick={() => setChecked(new Set())}>
            <XIcon className="size-4" />
          </button>
        </div>
      ) : null}

      {modal?.kind === "excel" ? (
        <ExcelDialog
          target={target}
          className={data?.className ?? ""}
          input={draft.input}
          sections={sections}
          sectionId={sectionParam ?? (sections.length === 1 ? sections[0]!.id : null)}
          isNew={isNewDefault}
          lastPosition={lastPosition}
          schoolId={schoolId}
          onImport={(adds) => draft.importRows(adds)}
          onClose={() => setModal(null)}
        />
      ) : null}
      {modal?.kind === "paper" ? (
        <PaperDialog
          target={target}
          className={data.className}
          sections={sections}
          sectionId={sectionParam ?? (sections.length === 1 ? sections[0]!.id : null)}
          school={board.data ? { schoolName: board.data.schoolName, schoolCode: board.data.schoolCode, sessionName: board.data.sessionName } : null}
          isNew={isNewDefault ?? (() => {
            const answers = new Set(filled.map((r) => r.values.isNewAdmission ?? ""));
            return answers.size === 1 ? [...answers][0] || undefined : undefined;
          })()}
          lastPosition={lastPosition}
          onImport={(adds, replacePages) => draft.importRows(adds, replacePages)}
          onClose={() => setModal(null)}
        />
      ) : null}
      {modal?.kind === "setAll" ? (
        <SetAllDialog
          columns={columns}
          initial={modal.key}
          count={modal.ids.length}
          onApply={(key, value) => setCell(modal.ids, key, value)}
          onClose={() => setModal(null)}
        />
      ) : null}
      {modal?.kind === "same" && sameRow ? (
        <SameDialog
          row={sameRow}
          problems={blocking(sameRow.id).filter((p) => SAME_KINDS.includes(p.kind))}
          rows={rows}
          sectionName={sectionName}
          onDelete={() => {
            removeRows([sameRow.id]);
            setModal(null);
          }}
          onDifferent={(ids) => {
            draft.change([{ id: sameRow.id, patch: (r) => ({ notSameAs: [...new Set([...r.notSameAs, ...ids])] }) }]);
            setModal(null);
          }}
          onClose={() => setModal(null)}
        />
      ) : null}
      {modal?.kind === "confirm" ? (
        <Dialog open onOpenChange={(o) => (!o ? setModal(null) : undefined)}>
          <DialogContent className="sm:max-w-[440px]">
            <DialogHeader>
              <DialogTitle className="font-heading text-xl font-semibold">{c.save.confirmTitle(modal.ready.length, modal.fix)}</DialogTitle>
              <DialogDescription>{c.save.confirmBody}</DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className={btn.ghost}
                onClick={() => {
                  setModal(null);
                  setTab("fix");
                }}
              >
                {c.save.fixFirst}
              </button>
              <button type="button" className={btn.pri} onClick={() => void runSave(modal.ready)}>
                {c.save.saveSome(modal.ready.length)}
              </button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
      {modal?.kind === "done" ? (
        <DoneDialog classId={classId} out={modal.out} target={target} leftInDraft={filled.length} onKeep={() => setModal(null)} onBoard={() => router.push("/students/add-many")} />
      ) : null}
    </>
  );
}

function SameDialog({
  row,
  problems,
  rows,
  sectionName,
  onDelete,
  onDifferent,
  onClose,
}: {
  row: LocalRow;
  problems: DraftProblem[];
  rows: LocalRow[];
  sectionName: (id: string) => string;
  onDelete: () => void;
  onDifferent: (ids: string[]) => void;
  onClose: () => void;
}) {
  const other = problems.find((p) => p.otherRowId);
  const otherRow = other?.otherRowId ? rows.find((r) => r.id === other.otherRowId) : undefined;
  const saved = problems.find((p) => p.kind === "already_saved" && p.studentId);
  const { base } = useAddManyBase();
  const savedQ = trpc.student.byId.useQuery({ ...base, id: saved?.studentId ?? "" }, { enabled: Boolean(saved?.studentId), retry: false });
  const s = savedQ.data;
  const savedValues: Record<string, string> | null = s
    ? {
        name: [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" "),
        admissionNumber: s.admissionNumber,
        dateOfBirth: String(s.dateOfBirth),
        gender: s.gender,
        address: s.addressLine1 ?? "",
      }
    : null;
  const right: Record<string, string> | null = otherRow?.values ?? savedValues;
  const otherHead = otherRow ? c.same.other : saved ? c.same.saved : null;
  const keys: DraftFieldKey[] = ["name", "admissionNumber", "dateOfBirth", "gender", "guardianName", "phone", "address"];
  const ids = problems.flatMap((p) => [p.studentId, p.otherRowId].filter((x): x is string => Boolean(x)));
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-semibold">{c.same.title}</DialogTitle>
          <DialogDescription>{problems.map((p) => p.message).join(" · ") || c.same.body}</DialogDescription>
        </DialogHeader>
        <div className="overflow-hidden rounded-[12px] shadow-[inset_0_0_0_1px_var(--color-border)]">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-sunk text-left text-xs text-muted-foreground">
                <th className="w-[130px] px-3 py-2 font-semibold" />
                <th className="px-3 py-2 font-semibold">{c.same.thisRow}</th>
                {otherHead ? <th className="px-3 py-2 font-semibold">{otherHead}</th> : null}
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => {
                const a = showCell(k, row.values[k]);
                const b = right ? showCell(k, right[k]) : null;
                const notKept = !otherRow && saved && (k === "guardianName" || k === "phone");
                return (
                  <tr key={k} className="border-t">
                    <td className="px-3 py-1.5 text-xs font-semibold text-muted-foreground">{draftField(k).label}</td>
                    <td className="px-3 py-1.5">{a || <span className="text-faint">—</span>}</td>
                    {otherHead ? (
                      <td className={cn("px-3 py-1.5", b && a && b !== a && "font-semibold text-caution")}>
                        {notKept ? <span className="text-xs text-faint">{c.ui.onProfile}</span> : !s && saved?.studentId && !otherRow ? <span className="inline-block h-3 w-20 animate-pulse rounded bg-neutral-tint" /> : b || <span className="text-faint">—</span>}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
              {otherRow ? (
                <tr className="border-t">
                  <td className="px-3 py-1.5 text-xs font-semibold text-muted-foreground">{c.sheet.section}</td>
                  <td className="px-3 py-1.5">{sectionName(row.sectionId)}</td>
                  <td className="px-3 py-1.5">{sectionName(otherRow.sectionId)}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {saved?.studentId ? (
          <Note tone="info" action={<Link href={`/students/${saved.studentId}`} target="_blank" className={btn.secSm}>{c.same.openStudent}</Link>}>
            {c.ui.guardianOnProfile}
          </Note>
        ) : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={btn.sec} onClick={() => onDifferent(ids)} disabled={ids.length === 0}>
            {c.same.different}
          </button>
          <button type="button" className={cn(btn.pri, "bg-danger hover:bg-[#912018]")} onClick={onDelete}>
            {c.same.sameDelete}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DoneDialog({ out, target, classId, leftInDraft, onKeep, onBoard }: { out: DraftSaveResult; target: string; classId: string; leftInDraft: number; onKeep: () => void; onBoard: () => void }) {
  const numbers = out.saved.map((x) => x.admissionNumber).filter(Boolean);
  // A class that bills already bills them on the spot, as if nothing was ever paid.
  const fees = useOldFeesBase();
  const oldFees = trpc.oldFees.board.useQuery(fees.base, { enabled: fees.ready && fees.allowed && out.saved.length > 0 }).data;
  const state = oldFees?.classes.find((x) => x.classId === classId)?.state;
  const billed = Boolean(oldFees && (oldFees.session.joinedOn || oldFees.billFromStart) && ["billing", "finished", "started"].includes(state ?? ""));
  return (
    <Dialog open onOpenChange={(o) => (!o ? onKeep() : undefined)}>
      <DialogContent className="sm:max-w-[480px]">
        <div className="grid place-items-center pt-2 text-center">
          <span className="grid size-14 place-items-center rounded-full bg-primary-tint">
            <CheckCircle2Icon className="size-8 text-primary" />
          </span>
          <DialogTitle className="mt-3 font-heading text-2xl font-semibold">{c.save.doneTitle(out.saved.length)}</DialogTitle>
          <DialogDescription className="mt-1">{c.save.doneBody(target)}</DialogDescription>
        </div>
        <div className="space-y-2 text-[13px]">
          {numbers.length > 0 ? <div className="rounded-[10px] bg-sunk px-3 py-2 text-center text-muted-foreground">{c.save.numbers(numbers)}</div> : null}
          {out.siblings > 0 ? <Note tone="info">{c.save.siblings(out.siblings)}</Note> : null}
          {billed ? (
            <Note tone="cau" action={<Link href={`/fees/old/${classId}`} className={btn.secSm}>{c.save.billedAdd}</Link>}>
              {c.save.billed(out.saved.length)}
            </Note>
          ) : null}
          {out.failed.length > 0 ? <Note tone="cri">{c.save.failed(out.failed.length)}</Note> : null}
        </div>
        <div className="grid gap-2">
          <Link href="/students/photos" className={cn(btn.sec, "w-full")}>
            <CameraIcon />
            {c.save.photos}
          </Link>
          <div className="grid grid-cols-2 gap-2">
            {leftInDraft > 0 ? (
              <button type="button" className={btn.ghost} onClick={onKeep}>
                {c.save.keep}
              </button>
            ) : (
              <Link href="/students" className={btn.ghost}>
                {c.save.list}
              </Link>
            )}
            <button type="button" className={btn.pri} onClick={onBoard}>
              {c.save.toBoard}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
