"use client";

import { SlidersHorizontalIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { deskCopy } from "./copy";
import { DeskPopover } from "./desk-popover";
import { ATTENDANCE_BELOW, MISSING, type DeskFilters } from "./types";

/**
 * The one Filters button (mockup `.fpop`): option groups as segmented chips,
 * applied the moment they are tapped, so Done only closes. Attendance is drawn
 * only for callers who can read it; earlier admission years come from the
 * summary, because the roster filters by year, not by "before a day".
 */

type Option<T> = { value: T | undefined; label: string };

function OptionGroup<T>({
  label,
  options,
  value,
  onChange,
  same,
}: {
  label: string;
  options: Option<T>[];
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  same: (a: T | undefined, b: T | undefined) => boolean;
}) {
  return (
    <fieldset className="m-0 border-0 p-0 [&+&]:mt-3.5">
      <legend className="mb-1.5 p-0 text-xs font-semibold text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {options.map((option) => {
          const on = same(option.value, value);
          return (
            <button
              key={option.label}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(option.value)}
              className={cn(
                "h-8 rounded-[9px] px-3 font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none transition-[box-shadow,background-color] duration-150 hover:shadow-[inset_0_0_0_1px_rgb(16_24_40/0.24)] focus-visible:ring-[3px] focus-visible:ring-primary/20",
                on &&
                  "bg-primary-tint font-semibold text-primary-strong shadow-[inset_0_0_0_1px_rgb(15_122_68/0.4)] hover:shadow-[inset_0_0_0_1px_rgb(15_122_68/0.4)]",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function FiltersPanel({
  open,
  onOpenChange,
  filters,
  onChange,
  count,
  canAttendance,
  canDues,
  earlierYears,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: DeskFilters;
  onChange: (filters: DeskFilters) => void;
  count: number;
  canAttendance: boolean;
  canDues: boolean;
  earlierYears: number[];
}) {
  const f = deskCopy.filters;
  return (
    <DeskPopover
      open={open}
      onOpenChange={onOpenChange}
      set={count > 0}
      triggerLabel={count > 0 ? deskCopy.toolbar.filtersActive(count) : undefined}
      popupClassName="w-[400px] p-3.5"
      trigger={
        <>
          <SlidersHorizontalIcon aria-hidden className="lead size-[15px] text-muted-foreground" />
          {deskCopy.toolbar.filters}
          {count > 0 ? (
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-[11.5px] text-primary-foreground tabular-nums">
              {count}
            </span>
          ) : null}
        </>
      }
    >
      {canDues ? (
        <OptionGroup
          label={f.fees}
          value={filters.hasDues}
          same={(a, b) => a === b}
          onChange={(hasDues) => onChange({ ...filters, hasDues })}
          options={[
            { value: undefined, label: f.any },
            { value: true as const, label: f.withDues },
          ]}
        />
      ) : null}
      <OptionGroup
        label={f.gender}
        value={filters.gender}
        same={(a, b) => a === b}
        onChange={(gender) => onChange({ ...filters, gender })}
        options={[
          { value: undefined, label: f.any },
          { value: "male" as const, label: f.boys },
          { value: "female" as const, label: f.girls },
        ]}
      />
      {canAttendance ? (
        <OptionGroup
          label={f.attendance}
          value={filters.attendanceBelow}
          same={(a, b) => a === b}
          onChange={(attendanceBelow) => onChange({ ...filters, attendanceBelow })}
          options={[
            { value: undefined, label: f.any },
            ...ATTENDANCE_BELOW.map((n) => ({ value: n, label: f.below(n) })),
          ]}
        />
      ) : null}
      <OptionGroup
        label={f.admitted}
        value={filters.admitted}
        same={(a, b) =>
          a?.kind === b?.kind && (a?.kind !== "year" || (b?.kind === "year" && a.year === b.year))
        }
        onChange={(admitted) => onChange({ ...filters, admitted })}
        options={[
          { value: undefined, label: f.anyTime },
          { value: { kind: "thisMonth" as const }, label: f.thisMonth },
          { value: { kind: "thisSession" as const }, label: f.thisSession },
          ...earlierYears.map((year) => ({
            value: { kind: "year" as const, year },
            label: f.inYear(year),
          })),
        ]}
      />
      <OptionGroup
        label={f.missing}
        value={filters.missing}
        same={(a, b) => a === b}
        onChange={(missing) => onChange({ ...filters, missing })}
        options={[
          { value: undefined, label: f.any },
          ...MISSING.map((key) => ({ value: key, label: f[key] })),
        ]}
      />
      <div className="mt-4 flex items-center justify-between border-t pt-3">
        <Button variant="link" className="h-auto" onClick={() => onChange({})}>
          {f.clear}
        </Button>
        <Button size="sm" onClick={() => onOpenChange(false)}>
          {f.done}
        </Button>
      </div>
    </DeskPopover>
  );
}

export function ActiveFilterChips({
  filters,
  onChange,
}: {
  filters: DeskFilters;
  onChange: (filters: DeskFilters) => void;
}) {
  const f = deskCopy.filters;
  const chips: { key: keyof DeskFilters; label: string }[] = [];
  if (filters.hasDues) chips.push({ key: "hasDues", label: f.chipDues });
  if (filters.gender) chips.push({ key: "gender", label: filters.gender === "male" ? f.boys : f.girls });
  if (filters.attendanceBelow)
    chips.push({ key: "attendanceBelow", label: f.chipAttendance(filters.attendanceBelow) });
  if (filters.admitted)
    chips.push({
      key: "admitted",
      label:
        filters.admitted.kind === "thisMonth"
          ? f.chipAdmittedThisMonth
          : filters.admitted.kind === "thisSession"
            ? f.chipAdmittedThisSession
            : f.chipAdmittedYear(filters.admitted.year),
    });
  if (filters.missing) chips.push({ key: "missing", label: f.chipMissing[filters.missing] });
  if (chips.length === 0) return null;

  return (
    <div className="-mt-1 mb-3.5 flex flex-wrap items-center gap-1.5">
      <span className="mr-0.5 text-[12.5px] text-muted-foreground">{f.filteredBy}</span>
      {chips.map((chip) => (
        <span
          key={chip.key}
          className="inline-flex h-7 items-center gap-1 rounded-full bg-card pr-1 pl-[11px] text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)]"
        >
          {chip.label}
          <button
            type="button"
            aria-label={f.remove(chip.label)}
            onClick={() => onChange({ ...filters, [chip.key]: undefined })}
            className="relative grid size-[22px] place-items-center rounded-full text-muted-foreground outline-none after:absolute after:-inset-1.5 hover:bg-neutral-tint hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-primary/25"
          >
            <XIcon aria-hidden className="size-3.5" strokeWidth={2.2} />
          </button>
        </span>
      ))}
      <Button variant="link" className="ml-1 h-auto text-[13px]" onClick={() => onChange({})}>
        {f.clearAll}
      </Button>
    </div>
  );
}
