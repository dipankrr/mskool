"use client";

import { Seg, Tick } from "@/features/academics/desk/ui";
import { cn } from "@/lib/utils";

import { noticesCopy as t } from "./copy";
import type { Options } from "./data";
import { NO_PICKS, classPicked, onlySection, pickAll, pickedLabels, sectionPicked, toggleClass, toggleSection, type ClassOption, type Who } from "./lib";
import { btn } from "./ui";

/**
 * Who gets it. Every class and section is on screen at once, so forty sections
 * are one click each and none is behind a menu. Someone with a single section
 * has nothing to choose and only reads its name.
 */
export function AudienceField({ options, who, onChange }: { options: Options; who: Who; onChange: (who: Who) => void }) {
  const only = onlySection(options);
  if (only) return <p className="text-[14.5px] font-medium">{t.form.onlyYours(pickedLabels(options.classes, only).join(", "))}</p>;
  if (!options.mayStaff && options.classes.length === 0) return <p className="text-[13.5px] text-muted-foreground">{t.form.noClasses}</p>;

  const mayFamilies = options.mayWholeSchool || options.classes.length > 0;
  return (
    <div className="grid gap-4">
      {options.mayStaff ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Check on={who.families} disabled={!mayFamilies} label={t.who.families} onClick={() => onChange({ ...who, families: !who.families })} />
          <Check on={who.staff} label={t.who.staff} onClick={() => onChange({ ...who, staff: !who.staff })} />
        </div>
      ) : null}
      {!options.hasSession ? <p className="text-[13px] text-muted-foreground">{t.form.noSession}</p> : null}
      {who.families && mayFamilies ? (
        <div className="grid gap-3">
          <div className="flex min-h-8 flex-wrap items-center gap-2">
            {options.mayWholeSchool ? (
              <Seg
                label={t.who.families}
                value={who.whole ? "whole" : "pick"}
                onChange={(v) => onChange({ ...who, whole: v === "whole" })}
                options={[
                  { value: "whole", label: t.form.whole },
                  { value: "pick", label: t.form.pick },
                ]}
              />
            ) : (
              <button type="button" className={btn.secSm} onClick={() => onChange({ ...who, picks: pickAll(options.classes) })}>
                {t.form.allMine}
              </button>
            )}
            {!who.whole && who.picks.classIds.length + who.picks.sectionIds.length > 0 ? (
              <button type="button" className={btn.ghostSm} onClick={() => onChange({ ...who, picks: NO_PICKS })}>
                {t.form.clear}
              </button>
            ) : null}
          </div>
          {!who.whole ? (
            <div className="grid gap-x-8 md:grid-cols-2">
              {options.classes.map((cls) => (
                <ClassRow key={cls.id} cls={cls} who={who} onChange={onChange} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function Check({ on, label, disabled, onClick }: { on: boolean; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} disabled={disabled} onClick={onClick} className="inline-flex h-8 items-center gap-2.5 rounded-md text-[14.5px] font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-50">
      <Tick on={on} />
      {label}
    </button>
  );
}

function ClassRow({ cls, who, onChange }: { cls: ClassOption; who: Who; onChange: (who: Who) => void }) {
  const state = classPicked(cls, who.picks);
  const only = cls.sections.length === 1 ? cls.sections[0]! : null;
  const name = only && !cls.whole ? `${cls.name} ${only.name}` : cls.name;
  return (
    <div className="flex items-start gap-3 border-b border-border py-2">
      <button
        type="button"
        role="checkbox"
        aria-checked={state === "all" ? true : state === "some" ? "mixed" : false}
        onClick={() => onChange({ ...who, picks: toggleClass(cls, who.picks) })}
        className={cn(
          "flex h-8 items-center gap-2.5 rounded-md text-left text-[13.5px] font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25",
          only ? "min-w-0 flex-1" : "w-[124px] shrink-0",
        )}
      >
        <Tick on={state === "all"} partial={state === "some"} />
        <span className="truncate" title={name}>
          {name}
        </span>
      </button>
      <div className="flex min-w-0 flex-wrap gap-1.5">
        {(only ? [] : cls.sections).map((s) => {
          const on = sectionPicked(cls, s.id, who.picks);
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              aria-label={`${cls.name} ${s.name}`}
              onClick={() => onChange({ ...who, picks: toggleSection(cls, s.id, who.picks) })}
              className={cn(
                "h-8 min-w-9 rounded-lg px-2.5 text-[13px] font-semibold text-ink-2 shadow-[inset_0_0_0_1px_var(--color-line-strong)] outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-ring/25",
                on && "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1.5px_var(--color-primary)] hover:bg-primary-tint",
              )}
            >
              {s.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
