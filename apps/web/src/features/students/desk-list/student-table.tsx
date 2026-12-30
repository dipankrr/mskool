"use client";

import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from "lucide-react";
import Link from "@/components/link";

import { TickBox } from "./tick-box";
import { todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";

import { recordText, rowPills, type RecordColumn } from "./columns";
import { deskCopy } from "./copy";
import { classTileLabel, fullName, hasMoney, rupees, shortDate } from "./format";
import { StudentAvatar } from "./student-avatar";
import type { DeskSort, RosterRow } from "./types";

export type TableColumns = {
  class: boolean;
  section: boolean;
  guardian: boolean;
  attendance: boolean;
  dues: boolean;
  /** Record fields the reader chose in the Columns menu, in menu order. */
  record: RecordColumn[];
};

const PILL_TONE = {
  good: "bg-primary-tint text-primary-strong",
  bad: "bg-danger-tint text-danger",
  warn: "bg-[#FFF4E0] text-[#9A5B00]",
} as const;

/** A header that sorts the list (aria-sort says which way it is sorted now). */
function SortHeader({
  label,
  by,
  sort,
  onSort,
  className,
}: {
  label: string;
  by: DeskSort;
  sort: DeskSort;
  onSort: (sort: DeskSort) => void;
  className?: string;
}) {
  const on = sort === by;
  return (
    <th className={cn(th, className)} aria-sort={on ? (by === "newest" ? "descending" : "ascending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(on && by !== "class" ? "class" : by)}
        title={deskCopy.sort.sortBy(deskCopy.sort[by])}
        className={cn(
          "inline-flex items-center gap-1 rounded-sm font-semibold outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-primary/25",
          on && "text-foreground",
        )}
      >
        {label}
        {on ? (
          by === "newest" ? (
            <ArrowDownIcon aria-hidden className="size-3" strokeWidth={2.4} />
          ) : (
            <ArrowUpIcon aria-hidden className="size-3" strokeWidth={2.4} />
          )
        ) : (
          <ArrowUpDownIcon aria-hidden className="size-3 opacity-40" strokeWidth={2.2} />
        )}
      </button>
    </th>
  );
}

const th = "border-b bg-card px-3.5 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground";
const td = "border-b px-3.5 py-2.5 align-middle group-last/row:border-b-0";

function AttendanceCell({ row }: { row: RosterRow }) {
  if (row.leftOn) {
    return (
      <span className="inline-flex h-[22px] items-center rounded-full bg-neutral-tint px-2 text-xs font-semibold whitespace-nowrap text-neutral">
        {deskCopy.row.leftOn(shortDate(row.leftOn))}
      </span>
    );
  }
  if (row.attendancePercent == null) {
    return <span className="text-[13px] text-faint">{deskCopy.row.notMarked}</span>;
  }
  const p = row.attendancePercent;
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 20 20" className="size-5 flex-none -rotate-90" aria-hidden>
        <circle cx="10" cy="10" r="8" fill="none" strokeWidth="3" className="stroke-neutral-tint" />
        <circle
          cx="10"
          cy="10"
          r="8"
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={`${p} 100`}
          className={p < 80 ? "stroke-absent" : p < 90 ? "stroke-late" : "stroke-present"}
        />
      </svg>
      <b className="min-w-[34px] text-[13px] font-semibold tabular-nums">{deskCopy.row.attendance(p)}</b>
    </div>
  );
}

function DuesCell({ row, today }: { row: RosterRow; today: string }) {
  const dues = row.dues;
  if (!dues || !hasMoney(dues.amount)) {
    return <span className="font-medium text-faint">—</span>;
  }
  const overdue = Boolean(dues.oldestDueDate && dues.oldestDueDate < today);
  return (
    <span className={cn("font-semibold whitespace-nowrap tabular-nums", overdue && "text-danger")}>
      {rupees(dues.amount)}
      {dues.oldestDueDate ? (
        <small className="block text-xs font-medium text-muted-foreground">
          {overdue
            ? deskCopy.row.duesSince(shortDate(dues.oldestDueDate))
            : deskCopy.row.duesOn(shortDate(dues.oldestDueDate))}
        </small>
      ) : null}
    </span>
  );
}

export function StudentTable({
  rows,
  columns,
  loading,
  selectedId,
  panelOpen,
  picked,
  onOpen,
  onTogglePick,
  onTogglePickAll,
  monthStart,
  showNoPhotoRing,
  empty,
  sort,
  onSort,
}: {
  sort: DeskSort;
  onSort: (sort: DeskSort) => void;
  rows: RosterRow[];
  columns: TableColumns;
  loading: boolean;
  selectedId: string | null;
  panelOpen: boolean;
  picked: ReadonlySet<string>;
  onOpen: (id: string) => void;
  onTogglePick: (id: string) => void;
  onTogglePickAll: () => void;
  monthStart: string;
  showNoPhotoRing: boolean;
  empty: React.ReactNode;
}) {
  const today = todayIso();
  const pickedHere = rows.filter((r) => picked.has(r.id)).length;
  const all = rows.length > 0 && pickedHere === rows.length;
  const some = pickedHere > 0 && !all;
  const colCount =
    3 +
    Number(columns.class) +
    Number(columns.section) +
    Number(columns.guardian) +
    Number(columns.attendance) +
    Number(columns.dues) +
    columns.record.length;

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th className={cn(th, "w-11 pr-0")}>
              <TickBox
                label={deskCopy.columns.selectAll}
                checked={all}
                indeterminate={some}
                disabled={rows.length === 0}
                onToggle={onTogglePickAll}
              />
            </th>
            <SortHeader label={deskCopy.columns.student} by="name" sort={sort} onSort={onSort} />
            {columns.class ? (
              <SortHeader
                label={deskCopy.columns.class}
                by="class"
                sort={sort}
                onSort={onSort}
                className="w-px min-w-14"
              />
            ) : null}
            {columns.section ? <th className={cn(th, "w-px min-w-14")}>{deskCopy.columns.section}</th> : null}
            <th className={cn(th, "w-px min-w-14")}>{deskCopy.columns.roll}</th>
            {columns.guardian ? <th className={th}>{deskCopy.columns.guardian}</th> : null}
            {columns.attendance ? (
              <th className={th}>
                {deskCopy.columns.attendance}{" "}
                <span className="font-medium text-faint">{deskCopy.columns.attendanceTerm}</span>
              </th>
            ) : null}
            {columns.dues ? <th className={cn(th, "text-right")}>{deskCopy.columns.dues}</th> : null}
            {columns.record.map((key) =>
              key === "admissionDate" ? (
                <SortHeader key={key} label={deskCopy.columns.record[key]} by="newest" sort={sort} onSort={onSort} />
              ) : (
                <th key={key} className={th}>
                  {deskCopy.columns.record[key]}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: 10 }, (_, i) => (
                <tr key={i} className="group/row" aria-hidden>
                  <td className={cn(td, "pr-0")}>
                    <span className="block size-[17px] rounded-[5px] bg-neutral-tint" />
                  </td>
                  <td className={td}>
                    <div className="flex items-center gap-[11px]">
                      <span className="size-[34px] animate-pulse rounded-full bg-neutral-tint" />
                      <div className="space-y-1.5">
                        <span className="block h-3 w-28 animate-pulse rounded bg-neutral-tint" />
                        <span className="block h-2.5 w-20 animate-pulse rounded bg-neutral-tint" />
                      </div>
                    </div>
                  </td>
                  {Array.from({ length: colCount - 2 }, (_, j) => (
                    <td key={j} className={td}>
                      <span className="block h-3 w-10 animate-pulse rounded bg-neutral-tint" />
                    </td>
                  ))}
                </tr>
              ))
            : null}
          {!loading && rows.length === 0 ? (
            <tr>
              <td colSpan={colCount} className="px-6 py-12 text-center text-muted-foreground">
                {empty}
              </td>
            </tr>
          ) : null}
          {!loading
            ? rows.map((row) => {
                const name = fullName(row);
                const selected = panelOpen && row.id === selectedId;
                const isPicked = picked.has(row.id);
                const isNew = Boolean(row.admissionDate && row.admissionDate >= monthStart);
                return (
                  <tr
                    key={row.id}
                    data-row-id={row.id}
                    aria-selected={selected}
                    onClick={() => onOpen(row.id)}
                    className={cn(
                      "group/row cursor-pointer [&>td]:transition-colors [&>td]:duration-100 hover:[&>td]:bg-sunk",
                      isPicked && "[&>td]:bg-[#F6FAF8]",
                      selected && "[&>td]:bg-[#F1F8F4] hover:[&>td]:bg-[#F1F8F4] [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]",
                    )}
                  >
                    <td className={cn(td, "w-11 pr-0")} onClick={(e) => e.stopPropagation()}>
                      <TickBox
                        label={deskCopy.columns.selectRow(name)}
                        checked={isPicked}
                        onToggle={() => onTogglePick(row.id)}
                      />
                    </td>
                    <td className={td}>
                      <div className="flex items-center gap-[11px]">
                        <StudentAvatar
                          name={name}
                          photo={row.photo}
                          flagMissing={showNoPhotoRing && !row.photo}
                          missingLabel={deskCopy.row.noPhoto}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {/* A real link: ctrl/middle-click opens the profile in a
                                new tab; a plain click opens the side panel. */}
                            <Link
                              href={`/students/${row.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                                e.preventDefault();
                                onOpen(row.id);
                              }}
                              className="block rounded-sm text-left leading-tight font-semibold whitespace-nowrap text-foreground outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-primary/25"
                            >
                              {name}
                            </Link>
                            {rowPills(row).map((pill) => (
                              <span
                                key={pill.label}
                                className={cn(
                                  "inline-flex h-[19px] items-center rounded-full px-[7px] text-[11.5px] font-semibold whitespace-nowrap",
                                  PILL_TONE[pill.tone],
                                )}
                              >
                                {pill.label}
                              </span>
                            ))}
                          </div>
                          <span className="text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums">
                            {row.admissionNumber}
                            {isNew ? (
                              <>
                                {" · "}
                                <span className="font-semibold text-area-staff">{deskCopy.row.newMark}</span>
                              </>
                            ) : null}
                          </span>
                        </div>
                      </div>
                    </td>
                    {columns.class ? (
                      <td className={cn(td, "font-semibold whitespace-nowrap tabular-nums")}>
                        <span className="block max-w-24 truncate" title={row.className ?? undefined}>
                          {row.className ? classTileLabel(row.className) : "—"}
                        </span>
                      </td>
                    ) : null}
                    {columns.section ? (
                      <td className={cn(td, "font-semibold whitespace-nowrap")}>{row.sectionName ?? "—"}</td>
                    ) : null}
                    <td className={cn(td, "whitespace-nowrap text-ink-2 tabular-nums")}>{row.rollNumber ?? "—"}</td>
                    {columns.guardian ? (
                      <td className={td}>
                        {row.guardian ? (
                          <>
                            <b className="block leading-tight font-medium whitespace-nowrap">{row.guardian.name}</b>
                            <span className="text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums">
                              {row.guardian.phone ?? deskCopy.row.noPhone}
                            </span>
                          </>
                        ) : (
                          <span className="text-[13px] whitespace-nowrap text-faint">{deskCopy.row.noGuardian}</span>
                        )}
                      </td>
                    ) : null}
                    {columns.attendance ? (
                      <td className={td}>
                        <AttendanceCell row={row} />
                      </td>
                    ) : null}
                    {columns.dues ? (
                      <td className={cn(td, "text-right")}>
                        <DuesCell row={row} today={today} />
                      </td>
                    ) : null}
                    {columns.record.map((key) => {
                      const text = recordText(row, key);
                      return (
                        <td key={key} className={cn(td, "text-ink-2 tabular-nums")}>
                          {text ? (
                            <span
                              className={cn(
                                "block whitespace-nowrap",
                                (key === "address" || key === "medical" || key === "email") && "max-w-56 truncate",
                              )}
                              title={text}
                            >
                              {text}
                            </span>
                          ) : (
                            <span className="text-faint">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            : null}
        </tbody>
      </table>
    </div>
  );
}
