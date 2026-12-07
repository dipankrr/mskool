"use client";

import { LayersIcon } from "lucide-react";

import type { Class, Section } from "@/lib/trpc/types";
import { cn } from "@/lib/utils";

import { deskCopy } from "./copy";
import { DeskPopover } from "./desk-popover";
import { classTileLabel, formatCount } from "./format";

const allRowClass =
  "flex h-9 w-full items-center rounded-[9px] px-2.5 text-left font-semibold outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-primary/20 aria-pressed:bg-primary-tint aria-pressed:text-primary-strong";

function CountTag({ value }: { value: number | undefined }) {
  if (value === undefined) return null;
  return (
    <small className="ml-auto text-xs font-medium text-faint tabular-nums">{formatCount(value)}</small>
  );
}

export function ClassPicker({
  open,
  onOpenChange,
  classes,
  classId,
  onPick,
  total,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classes: Class[];
  classId: string | null;
  onPick: (classId: string | null) => void;
  total: number | undefined;
}) {
  const picked = classes.find((c) => c.id === classId);
  return (
    <DeskPopover
      open={open}
      onOpenChange={onOpenChange}
      set={Boolean(picked)}
      triggerLabel={deskCopy.toolbar.classPickerLabel(picked ? picked.name : deskCopy.toolbar.allClasses)}
      popupClassName="w-[316px]"
      trigger={
        <>
          <LayersIcon aria-hidden className="lead size-[15px] text-muted-foreground" />
          <span>{picked ? deskCopy.toolbar.className(picked.name) : deskCopy.toolbar.allClasses}</span>
        </>
      }
    >
      <button
        type="button"
        aria-pressed={!classId}
        className={allRowClass}
        onClick={() => onPick(null)}
      >
        {deskCopy.toolbar.allClasses}
        <CountTag value={total} />
      </button>
      <div className="grid grid-cols-5 gap-1.5 px-0.5 pt-1.5 pb-0.5">
        {classes.map((cls) => {
          const label = classTileLabel(cls.name);
          const on = cls.id === classId;
          return (
            <button
              key={cls.id}
              type="button"
              aria-pressed={on}
              aria-label={cls.name}
              title={cls.name}
              onClick={() => onPick(cls.id)}
              className={cn(
                "grid h-11 min-w-0 place-items-center rounded-lg px-1 font-heading leading-[1.1] font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none transition-[box-shadow,background-color] duration-150 hover:shadow-[inset_0_0_0_1px_var(--primary)] focus-visible:ring-[3px] focus-visible:ring-primary/25",
                // Short rungs ("6", "LKG") are tiles; a long name gets the room to be read.
                label.length <= 3
                  ? "text-[19px]"
                  : label.length <= 9
                    ? "col-span-2 text-[15px]"
                    : "col-span-5 px-3 text-[15px]",
                on && "bg-primary text-primary-foreground shadow-none hover:shadow-none",
              )}
            >
              <span className={cn("max-w-full truncate", label.length > 9 && "w-full text-left")}>{label}</span>
            </button>
          );
        })}
      </div>
    </DeskPopover>
  );
}

export function SectionPicker({
  open,
  onOpenChange,
  sections,
  sectionId,
  disabled,
  onPick,
  countOf,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sections: Section[];
  sectionId: string | null;
  disabled: boolean;
  onPick: (sectionId: string | null) => void;
  countOf: (sectionId: string) => number | undefined;
}) {
  const picked = sections.find((s) => s.id === sectionId);
  const classTotal = sections.reduce<number | undefined>((sum, s) => {
    const n = countOf(s.id);
    return n === undefined ? sum : (sum ?? 0) + n;
  }, undefined);

  return (
    <DeskPopover
      open={open}
      onOpenChange={onOpenChange}
      disabled={disabled}
      set={Boolean(picked)}
      triggerTitle={disabled ? deskCopy.toolbar.pickClassFirst : undefined}
      triggerLabel={deskCopy.toolbar.sectionPickerLabel(picked ? deskCopy.toolbar.sectionName(picked.name) : deskCopy.toolbar.allSections)}
      popupClassName="w-[200px]"
      trigger={
        <span>{picked ? deskCopy.toolbar.sectionName(picked.name) : deskCopy.toolbar.allSections}</span>
      }
    >
      <button
        type="button"
        aria-pressed={!sectionId}
        className={allRowClass}
        onClick={() => onPick(null)}
      >
        {deskCopy.toolbar.allSections}
        <CountTag value={classTotal} />
      </button>
      {sections.map((section) => (
        <button
          key={section.id}
          type="button"
          aria-pressed={section.id === sectionId}
          className={allRowClass}
          onClick={() => onPick(section.id)}
        >
          {deskCopy.toolbar.sectionName(section.name)}
          <CountTag value={countOf(section.id)} />
        </button>
      ))}
    </DeskPopover>
  );
}
