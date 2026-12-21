"use client";

import { ArrowDownUpIcon, ChevronDownIcon, Columns3Icon, DownloadIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { BulkBar } from "./bulk-bar";
import { ClassPicker, SectionPicker } from "./class-section-pickers";
import {
  DEFAULT_SHOWN,
  RECORD_COLUMNS,
  downloadText,
  readShown,
  rowsToCsv,
  saveShown,
} from "./columns";
import { deskCopy } from "./copy";
import { formatCount } from "./format";
import { ActiveFilterChips, FiltersPanel } from "./filters-panel";
import { StudentPanel } from "./student-panel";
import { StudentTable, type TableColumns } from "./student-table";
import { DESK_SORTS, MISSING, type ColumnKey, type DeskSort, type DeskView, type RosterRow } from "./types";
import { PAGE_SIZE, useDeskList } from "./use-desk-list";

/**
 * THE STUDENTS DESK LIST (web desk v1 mockup, `#students`).
 *
 * List and profile side by side: a row opens the panel on the right, J/K walk
 * it, X ticks, Esc clears ticks and then closes the panel, "/" searches. The
 * page owns admitting (its dialog and deep link); this owns everything below
 * the heading's action.
 */

type Pop = "class" | "section" | "filters" | null;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

export function StudentsDeskList({
  headerAction,
  keysSuspended,
}: {
  headerAction: ReactNode;
  keysSuspended: boolean;
}) {
  const desk = useDeskList();
  const { can, view, rows, summary, roster } = desk;

  const [pop, setPop] = useState<Pop>(null);
  const [selected, setSelected] = useState<RosterRow | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShownState] = useState<Record<ColumnKey, boolean>>(DEFAULT_SHOWN);
  // The reader's columns come back from this browser after the first paint.
  useEffect(() => setShownState(readShown()), []);
  const setShown = (update: (prev: Record<ColumnKey, boolean>) => Record<ColumnKey, boolean>) =>
    setShownState((prev) => {
      const next = update(prev);
      saveShown(next);
      return next;
    });
  const [exporting, setExporting] = useState(false);
  const utils = trpc.useUtils();
  const searchRef = useRef<HTMLInputElement>(null);

  const classes = useMemo(() => desk.classes.data ?? [], [desk.classes.data]);
  const allSections = useMemo(() => desk.sections.data ?? [], [desk.sections.data]);
  const classSections = useMemo(
    () => allSections.filter((s) => s.classId === desk.classId),
    [allSections, desk.classId],
  );
  const sectionCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of desk.coverage.data ?? []) map.set(c.sectionId, c.total);
    return map;
  }, [desk.coverage.data]);

  const counts = summary.data;
  // Which students: studying (the default), left, alumni, and not in a
  // section while anyone is. A small picker, not a tab bar.
  const statuses: { view: DeskView; count: number | undefined }[] = [
    { view: "all", count: counts?.counts.current },
    { view: "left", count: counts?.counts.left },
    { view: "alumni", count: counts?.counts.alumni },
    ...((counts?.counts.notPlaced ?? 0) > 0 || view === "notPlaced"
      ? [{ view: "notPlaced" as const, count: counts?.counts.notPlaced }]
      : []),
  ];
  // Filters narrow the list below the status's count, so the footer only
  // claims a total when nothing else is applied.
  const viewTotal =
    desk.activeFilterCount === 0 ? (statuses.find((t) => t.view === view)?.count ?? null) : null;

  const columns: TableColumns = {
    class: !desk.classId,
    section: !desk.sectionId && !(desk.classId && classSections.length === 1),
    guardian: shown.guardian,
    attendance: can.attendance && shown.attendance,
    dues: can.dues && shown.dues,
    record: RECORD_COLUMNS.filter((key) => shown[key]),
  };

  const earlierYears = useMemo(() => {
    const start = Number(desk.activeSession?.startDate.slice(0, 4) ?? 0);
    return (counts?.admissionYears ?? []).filter((y) => y < start).slice(0, 6);
  }, [counts?.admissionYears, desk.activeSession?.startDate]);

  // Export: every page of the list as it is filtered now, with the columns shown.
  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const all: RosterRow[] = [];
      for (let cursor: number | null = 0; cursor != null; ) {
        const page = await utils.student.roster.fetch({ ...desk.exportInput, limit: PAGE_SIZE, cursor });
        all.push(...page.rows);
        cursor = page.nextCursor;
      }
      if (desk.filters.hasDues && desk.sort === "class") {
        all.sort((a, b) => Number(b.dues?.amount ?? "0") - Number(a.dues?.amount ?? "0"));
      }
      downloadText(
        deskCopy.toolbar.exportFile(todayIso()),
        rowsToCsv(all, {
          guardian: columns.guardian,
          attendance: columns.attendance,
          dues: columns.dues,
          record: columns.record,
        }),
      );
      toast.success(deskCopy.toolbar.exportDone(all.length));
    } catch {
      toast.error(deskCopy.toolbar.exportFailed);
    } finally {
      setExporting(false);
    }
  };

  const attention = counts?.attention;
  const attentionChips = (
    view === "all" && attention
      ? (MISSING.map((key) => ({ key, n: attention[key] })).filter((c) => c.n > 0))
      : []
  );

  // Every row seen on any page, so ticks kept across pages still export.
  const seenRows = useRef(new Map<string, RosterRow>());
  for (const r of rows) seenRows.current.set(r.id, r);
  const exportPicked = () => {
    const chosen = [...picked].map((id) => seenRows.current.get(id)).filter((r): r is RosterRow => Boolean(r));
    if (chosen.length === 0) return;
    downloadText(
      deskCopy.toolbar.exportFile(todayIso()),
      rowsToCsv(chosen, { guardian: columns.guardian, attendance: columns.attendance, dues: columns.dues, record: columns.record }),
    );
    toast.success(deskCopy.toolbar.exportDone(chosen.length));
  };

  const openRow = (id: string) => {
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    setSelected(row);
    setPanelOpen(true);
  };
  const togglePick = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const togglePickAll = () =>
    setPicked((prev) => {
      const next = new Set(prev);
      const all = rows.length > 0 && rows.every((r) => next.has(r.id));
      for (const r of rows) {
        if (all) next.delete(r.id);
        else next.add(r.id);
      }
      return next;
    });

  const changeView = (next: DeskView) => {
    desk.setView(next);
    setPop(null);
  };

  // Keyboard: the list's own shortcuts, never while typing or while a popup or
  // dialog is open (Esc belongs to that popup first).
  const keyState = useRef({ rows, selected, panelOpen, picked });
  keyState.current = { rows, selected, panelOpen, picked };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (keysSuspended || pop) return;
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) {
        if (event.key === "Escape" && event.target instanceof HTMLElement) event.target.blur();
        return;
      }
      if (document.querySelector('[role="dialog"][data-open], [role="alertdialog"][data-open], [role="menu"]')) return;
      const s = keyState.current;
      const key = event.key.toLowerCase();

      if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (key === "j" || key === "k") {
        if (s.rows.length === 0) return;
        event.preventDefault();
        const at = s.selected ? s.rows.findIndex((r) => r.id === s.selected?.id) : -1;
        const nextIndex =
          at === -1 ? 0 : Math.max(0, Math.min(s.rows.length - 1, at + (key === "j" ? 1 : -1)));
        const next = s.rows[nextIndex];
        if (!next) return;
        setSelected(next);
        setPanelOpen(true);
        document
          .querySelector(`[data-row-id="${next.id}"]`)
          ?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (key === "x" && s.selected && s.panelOpen) {
        event.preventDefault();
        togglePick(s.selected.id);
        return;
      }
      if (event.key === "Escape") {
        if (s.picked.size > 0) setPicked(new Set());
        else if (s.panelOpen) setPanelOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [keysSuspended, pop]);

  const pickedClass = classes.find((c) => c.id === desk.classId);
  const pickedSection = allSections.find((s) => s.id === desk.sectionId);
  const where = pickedClass
    ? pickedSection
      ? deskCopy.panel.classLine(pickedClass.name, pickedSection.name, null)
      : pickedClass.name
    : null;

  const empty = desk.narrowed ? (
    <>
      {desk.q
        ? where
          ? deskCopy.empty.noMatchIn(desk.q, where)
          : deskCopy.empty.noMatch(desk.q)
        : where
          ? deskCopy.empty.noMatchFiltersIn(where)
          : deskCopy.empty.noMatchFilters}
      <br />
      <Button variant="link" className="mt-2 h-auto" onClick={desk.clearEverything}>
        {deskCopy.empty.showEveryone}
      </Button>
    </>
  ) : (
    deskCopy.empty.viewEmpty[view]
  );

  const from = desk.page * PAGE_SIZE + 1;
  const to = desk.page * PAGE_SIZE + rows.length;
  const footerText =
    rows.length === 0 || roster.isPending
      ? ""
      : desk.narrowed
        ? desk.page === 0 && !desk.hasNext
          ? deskCopy.footer.matches(rows.length)
          : deskCopy.footer.showingOpen(from, to)
        : viewTotal != null
          ? deskCopy.footer.showing(from, to, Math.max(viewTotal, to))
          : deskCopy.footer.showingOpen(from, to);

  const showPanel = panelOpen && selected !== null;

  return (
    <div className="w-full text-sm">
      <header className="mt-2.5 mb-3.5 flex items-end gap-4">
        <div className="min-w-0">
          <h1 className="m-0 font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em] text-balance">
            {deskCopy.title}
          </h1>
          <p className="mt-1.5 mb-0 text-[14.5px] text-muted-foreground tabular-nums">
            {counts
              ? deskCopy.summary(counts.counts.current, desk.coverage.data?.length ?? allSections.length, counts.newThisMonth)
              : deskCopy.summaryLoading}
          </p>
        </div>
        <div className="ml-auto flex gap-2">{headerAction}</div>
      </header>

      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        <ClassPicker
          open={pop === "class"}
          onOpenChange={(o) => setPop(o ? "class" : null)}
          classes={classes}
          classId={desk.classId}
          total={counts?.counts.current}
          onPick={(id) => {
            desk.setClassId(id);
            setPop(null);
          }}
        />
        <SectionPicker
          open={pop === "section"}
          onOpenChange={(o) => setPop(o ? "section" : null)}
          sections={classSections}
          sectionId={desk.sectionId}
          disabled={!desk.classId || classSections.length === 0}
          countOf={(id) => sectionCount.get(id)}
          onPick={(id) => {
            desk.setSectionId(id);
            setPop(null);
          }}
        />
        <label className="flex h-[38px] max-w-[420px] min-w-[200px] flex-1 cursor-text items-center gap-2 rounded-lg border border-line-strong bg-card px-3 text-muted-foreground transition-[border-color,box-shadow] duration-150 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/15">
          <SearchIcon aria-hidden className="size-[15px] flex-none" />
          <span className="sr-only">{deskCopy.toolbar.searchLabel}</span>
          <input
            ref={searchRef}
            type="search"
            value={desk.search}
            onChange={(e) => desk.setSearch(e.target.value)}
            onKeyDown={(e) => {
              // Esc leaves the box (as in the mockup) instead of the browser's clear-on-Esc.
              if (e.key === "Escape") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            placeholder={deskCopy.toolbar.searchPlaceholder}
            aria-keyshortcuts="/"
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 border-0 bg-transparent text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
          />
          <kbd
            aria-hidden
            title={deskCopy.toolbar.searchShortcut}
            className="rounded-[5px] border border-b-2 bg-neutral-tint px-[5px] font-sans text-[11px] leading-[17px] font-medium text-muted-foreground"
          >
            /
          </kbd>
        </label>
        <FiltersPanel
          open={pop === "filters"}
          onOpenChange={(o) => setPop(o ? "filters" : null)}
          filters={desk.filters}
          onChange={desk.setFilters}
          count={desk.activeFilterCount}
          canAttendance={can.attendance}
          canDues={can.dues}
          earlierYears={earlierYears}
        />
        <div className="ml-auto flex gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="sm" />}
              aria-label={deskCopy.views.button(deskCopy.views[view])}
            >
              {deskCopy.views[view]}
              <ChevronDownIcon aria-hidden className="size-[15px] text-faint" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{deskCopy.views.label}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={view} onValueChange={(value) => changeView(value as DeskView)}>
                  {statuses.map((s) => (
                    <DropdownMenuRadioItem key={s.view} value={s.view}>
                      <span className="flex-1">{deskCopy.views[s.view]}</span>
                      {s.count != null ? (
                        <span className="text-xs text-muted-foreground tabular-nums">{formatCount(s.count)}</span>
                      ) : null}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="sm" />}
              aria-label={deskCopy.sort.button(deskCopy.sort[desk.sort])}
            >
              <ArrowDownUpIcon aria-hidden className="size-[15px]" />
              {deskCopy.sort[desk.sort]}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{deskCopy.sort.label}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={desk.sort}
                  onValueChange={(value) => desk.setSort(value as DeskSort)}
                >
                  {DESK_SORTS.map((by) => (
                    <DropdownMenuRadioItem key={by} value={by}>
                      {deskCopy.sort[by]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}>
              <Columns3Icon aria-hidden className="size-[15px]" />
              {deskCopy.toolbar.columns}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[70vh] w-56 overflow-y-auto">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{deskCopy.columns.figures}</DropdownMenuLabel>
                <DropdownMenuCheckboxItem
                  checked={shown.guardian}
                  onCheckedChange={(v) => setShown((s) => ({ ...s, guardian: Boolean(v) }))}
                >
                  {deskCopy.columns.guardian}
                </DropdownMenuCheckboxItem>
                {can.attendance ? (
                  <DropdownMenuCheckboxItem
                    checked={shown.attendance}
                    onCheckedChange={(v) => setShown((s) => ({ ...s, attendance: Boolean(v) }))}
                  >
                    {deskCopy.columns.attendance}
                  </DropdownMenuCheckboxItem>
                ) : null}
                {can.dues ? (
                  <DropdownMenuCheckboxItem
                    checked={shown.dues}
                    onCheckedChange={(v) => setShown((s) => ({ ...s, dues: Boolean(v) }))}
                  >
                    {deskCopy.columns.dues}
                  </DropdownMenuCheckboxItem>
                ) : null}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>{deskCopy.columns.recordGroup}</DropdownMenuLabel>
                {RECORD_COLUMNS.map((key) => (
                  <DropdownMenuCheckboxItem
                    key={key}
                    checked={shown[key]}
                    onCheckedChange={(v) => setShown((s) => ({ ...s, [key]: Boolean(v) }))}
                  >
                    {deskCopy.columns.record[key]}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setShown(() => DEFAULT_SHOWN)}>
                {deskCopy.columns.reset}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="sm"
            disabled={exporting || rows.length === 0 || !can.export}
            title={deskCopy.toolbar.exportTitle}
            onClick={() => void exportCsv()}
          >
            <DownloadIcon aria-hidden className="size-[15px]" />
            {exporting ? deskCopy.toolbar.exporting : deskCopy.toolbar.export}
          </Button>
        </div>
      </div>

      {attentionChips.length > 0 && !desk.filters.missing ? (
        <div role="group" aria-label={deskCopy.attention.label} className="-mt-1 mb-3.5 flex flex-wrap items-center gap-1.5">
          {attentionChips.map(({ key, n }) => (
            <button
              key={key}
              type="button"
              onClick={() => desk.setFilters({ ...desk.filters, missing: key })}
              className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[#FFF4E0] px-[11px] text-[13px] font-semibold text-[#9A5B00] outline-none transition-[box-shadow] duration-150 hover:shadow-[inset_0_0_0_1px_rgb(154_91_0/0.35)] focus-visible:ring-[3px] focus-visible:ring-primary/25"
            >
              <span className="size-1.5 rounded-full bg-current" aria-hidden />
              {deskCopy.attention[key](n)}
            </button>
          ))}
        </div>
      ) : null}

      <ActiveFilterChips filters={desk.filters} onChange={desk.setFilters} />

      <div
        className={cn(
          "grid items-start gap-4",
          showPanel ? "grid-cols-[minmax(0,1fr)_412px]" : "grid-cols-[minmax(0,1fr)]",
        )}
      >
        <div className="overflow-hidden rounded-[14px] bg-card shadow-card">
          {roster.isError && !roster.data ? (
            <div className="px-6 py-14 text-center" role="alert">
              <p className="m-0 font-semibold">{deskCopy.empty.errorTitle}</p>
              <p className="mt-1 mb-3 text-muted-foreground">{deskCopy.empty.errorBody}</p>
              <Button variant="outline" size="sm" onClick={() => void roster.refetch()}>
                {deskCopy.empty.retry}
              </Button>
            </div>
          ) : (
            <div className={cn("transition-opacity duration-150", roster.isPlaceholderData && "opacity-60")} aria-busy={roster.isFetching}>
              <StudentTable
                rows={rows}
                columns={columns}
                loading={roster.isPending}
                selectedId={selected?.id ?? null}
                panelOpen={showPanel}
                picked={picked}
                onOpen={openRow}
                onTogglePick={togglePick}
                onTogglePickAll={togglePickAll}
                monthStart={desk.monthStart}
                showNoPhotoRing={view !== "left" && view !== "alumni"}
                empty={empty}
                sort={desk.sort}
                onSort={desk.setSort}
              />
            </div>
          )}
          <div className="flex items-center gap-2.5 border-t px-4 py-[11px] text-[13px] text-muted-foreground">
            <span className="min-w-0 tabular-nums" aria-live="polite">{footerText}</span>
            <div className="hidden items-center gap-3 text-xs text-faint lg:flex">
              <span>
                <Kbd>J</Kbd>
                <Kbd>K</Kbd>
                {deskCopy.footer.keysMove}
              </span>
              <span>
                <Kbd>X</Kbd>
                {deskCopy.footer.keysSelect}
              </span>
              <span>
                <Kbd>Esc</Kbd>
                {deskCopy.footer.keysClose}
              </span>
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={desk.page === 0 || roster.isFetching}
                onClick={() => desk.setPage(desk.page - 1)}
              >
                {deskCopy.footer.previous}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!desk.hasNext || roster.isFetching}
                onClick={() => desk.setPage(desk.page + 1)}
              >
                {deskCopy.footer.next}
              </Button>
            </div>
          </div>
        </div>
        {showPanel && selected ? (
          <StudentPanel row={selected} onClose={() => setPanelOpen(false)} />
        ) : null}
      </div>

      <BulkBar ids={[...picked]} onExport={can.export ? exportPicked : undefined} onClear={() => setPicked(new Set())} />
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="mr-[3px] rounded-[5px] border border-b-2 bg-neutral-tint px-[5px] font-sans text-[11px] leading-[17px] font-medium text-muted-foreground">
      {children}
    </kbd>
  );
}
