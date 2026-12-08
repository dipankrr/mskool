"use client";

import { LayersIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { useClasses } from "@/features/classes/use-classes";
import { useSections } from "@/features/sections/use-sections";
import { DeskPopover } from "@/features/students/desk-list/desk-popover";

import { sectionLabel } from "./shared";

export type SectionOption = { id: string; label: string; classId: string; className: string; sectionName: string };

/** The session's sections in class order, labelled "Class 6 A". */
export function useSectionOptions(): { options: SectionOption[]; loading: boolean } {
  const sections = useSections();
  const classes = useClasses();
  const options = useMemo(() => {
    const byId = new Map((classes.data ?? []).map((c) => [c.id, c]));
    return (sections.data ?? [])
      .filter((s) => byId.has(s.classId))
      .map((s) => {
        const c = byId.get(s.classId)!;
        return { id: s.id, label: sectionLabel(c.name, s.name), classId: c.id, className: c.name, sectionName: s.name, order: c.numericOrder };
      })
      .sort((a, b) => a.order - b.order || a.sectionName.localeCompare(b.sectionName))
      .map(({ order: _order, ...rest }) => rest);
  }, [sections.data, classes.data]);
  return { options, loading: sections.isLoading || classes.isLoading };
}

/** One button: pick a section, grouped by class, sections side by side. */
export function SectionPicker({
  options,
  value,
  onPick,
  placeholder,
  align = "start",
}: {
  options: SectionOption[];
  value: string;
  onPick: (id: string) => void;
  placeholder: string;
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const picked = options.find((o) => o.id === value);
  const byClass = useMemo(() => {
    const map = new Map<string, SectionOption[]>();
    for (const o of options) map.set(o.classId, [...(map.get(o.classId) ?? []), o]);
    return [...map.values()];
  }, [options]);
  return (
    <DeskPopover
      open={open}
      onOpenChange={setOpen}
      set={Boolean(picked)}
      align={align}
      popupClassName="w-[300px] max-h-[440px] overflow-auto"
      trigger={<><LayersIcon className="lead size-4 text-muted-foreground" />{picked?.label ?? placeholder}</>}
    >
      {byClass.map((list) => (
        <div key={list[0]!.classId} className="flex items-center gap-1.5 rounded-[9px] py-[3px] pr-1 pl-2.5 hover:bg-sunk">
          <span className="flex-1 font-semibold">{list[0]!.className}</span>
          {list.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={o.id === value}
              onClick={() => {
                onPick(o.id);
                setOpen(false);
              }}
              className="h-[30px] min-w-[34px] rounded-lg px-1.5 font-semibold text-ink-2 shadow-[inset_0_0_0_1px_var(--line-strong)] hover:text-primary-strong aria-pressed:bg-primary aria-pressed:text-white aria-pressed:shadow-none"
            >
              {o.sectionName}
            </button>
          ))}
        </div>
      ))}
    </DeskPopover>
  );
}
