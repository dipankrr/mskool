"use client";

import { TickBox } from "./tick-box";
import { todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";

import { deskCopy } from "./copy";
import { attendanceTone, classTileLabel, fullName, hasMoney, rupees, shortDate } from "./format";
import { StudentAvatar } from "./student-avatar";
import type { RosterRow } from "./types";

export type TableColumns = {
  class: boolean;
  section: boolean;
  guardian: boolean;
  attendance: boolean;
  dues: boolean;
};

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
      <div className="h-[5px] w-11 overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
        <i className={cn("block h-full", attendanceTone(p))} style={{ width: `${p}%` }} />
      </div>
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
}: {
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
    Number(columns.dues);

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
            <th className={th}>{deskCopy.columns.student}</th>
            {columns.class ? <th className={cn(th, "w-px min-w-14")}>{deskCopy.columns.class}</th> : null}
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
                          <button
                            type="button"
                            aria-label={deskCopy.row.open(name)}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(row.id);
                            }}
                            className="block rounded-sm text-left leading-tight font-semibold whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-primary/25"
                          >
                            {name}
                          </button>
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
                  </tr>
                );
              })
            : null}
        </tbody>
      </table>
    </div>
  );
}
