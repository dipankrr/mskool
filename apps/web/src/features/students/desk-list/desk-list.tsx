"use client";

import { Columns3Icon, DownloadIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { BulkBar } from "./bulk-bar";
import { ClassPicker, SectionPicker } from "./class-section-pickers";
import { deskCopy } from "./copy";
import { ActiveFilterChips, FiltersPanel } from "./filters-panel";
import { StudentPanel } from "./student-panel";
import { StudentTable, type TableColumns } from "./student-table";
import type { ColumnKey, DeskView, RosterRow } from "./types";
import { PAGE_SIZE, useDeskList } from "./use-desk-list";
import { ViewTabs, type ViewTab } from "./view-tabs";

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
  const [shown, setShown] = useState<Record<ColumnKey, boolean>>({
    guardian: true,
    attendance: true,
    dues: true,
  });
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
  const tabs: ViewTab[] = [
    { view: "all", count: counts?.counts.current },
    ...(can.dues ? [{ view: "dues" as const, count: counts?.withDues, danger: true }] : []),
    { view: "nophoto", count: counts?.attention.noPhoto },
    { view: "new", count: counts?.newThisMonth },
    { view: "left", count: counts?.counts.left },
    ...((counts?.counts.notPlaced ?? 0) > 0 || view === "notPlaced"
      ? [{ view: "notPlaced" as const, count: counts?.counts.notPlaced }]
      : []),
  ];
  const viewTotal = tabs.find((t) => t.view === view)?.count ?? null;

  const columns: TableColumns = {
    class: !desk.classId,
    section: !desk.sectionId && !(desk.classId && classSections.length === 1),
    guardian: shown.guardian,
    attendance: can.attendance && shown.attendance,
    dues: can.dues && shown.dues,
  };

  const earlierYears = useMemo(() => {
    const start = Number(desk.activeSession?.startDate.slice(0, 4) ?? 0);
    return (counts?.admissionYears ?? []).filter((y) => y < start).slice(0, 4);
  }, [counts?.admissionYears, desk.activeSession?.startDate]);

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

      <ViewTabs tabs={tabs} value={view} onChange={changeView} />

      <div className="mb-3.5 flex items-center gap-2">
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
        <label className="flex h-[38px] max-w-[420px] min-w-0 flex-1 cursor-text items-center gap-2 rounded-lg border border-line-strong bg-card px-3 text-muted-foreground transition-[border-color,box-shadow] duration-150 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/15">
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
          earlierYears={earlierYears}
        />
        <div className="ml-auto flex gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}>
              <Columns3Icon aria-hidden className="size-[15px]" />
              {deskCopy.toolbar.columns}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{deskCopy.columns.showHide}</DropdownMenuLabel>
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
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="ghost" size="sm" disabled title={deskCopy.toolbar.exportSoon}>
            <DownloadIcon aria-hidden className="size-[15px]" />
            {deskCopy.toolbar.export}
          </Button>
        </div>
      </div>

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
                showNoPhotoRing={view !== "left"}
                empty={empty}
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

      <BulkBar count={picked.size} onClear={() => setPicked(new Set())} />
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
