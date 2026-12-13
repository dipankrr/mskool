"use client";

import type { DraftWeekDay, TemplateDraft } from "@repo/contracts/setup-template";
import { PlusIcon, Trash2Icon } from "lucide-react";

import { attendanceCopy } from "@/features/attendance/desk/copy";
import { cn } from "@/lib/utils";
import { todayIso } from "@/lib/format";

import { templateCopy as t } from "./copy";
import { Box, Have, Info, Pick, addBtn, binBtn, cell, head, inputCls } from "./draft-bits";
import { addDay, addWeekChange, removeDay, schoolDays, updateDay, updateWeekChange } from "./logic";

const C = t.draft.calendar;
const WEEK = attendanceCopy.calendar;
const TONE: Record<DraftWeekDay, string> = { working: "bg-[#F0F8F3] text-primary-strong", half_day: "bg-[#FDF0D5] text-[#93400A]", weekend: "bg-sunk text-muted-foreground" };
const NEXT: Record<DraftWeekDay, DraftWeekDay> = { working: "half_day", half_day: "weekend", weekend: "working" };

/** The school calendar in the draft: the normal week, then the days that break it. */
export function CalendarTab({
  draft,
  have,
  session,
  onChange,
}: {
  draft: TemplateDraft;
  have: boolean;
  session: { startDate: string; endDate: string };
  onChange: (draft: TemplateDraft) => void;
}) {
  if (have) {
    return (
      <div className="pt-2">
        <Have text={C.have} href="/attendance/calendar" link={C.open} />
      </div>
    );
  }
  const { week, weekChanges, days } = draft.calendar;
  const set = (patch: Partial<TemplateDraft["calendar"]>) => onChange({ ...draft, calendar: { ...draft.calendar, ...patch } });
  const toCheck = days.filter((d) => d.check).length;
  return (
    <div className="space-y-4 pt-5">
      <Box title={C.week} note={WEEK.setupTapHint}>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <WeekRow week={week} onChange={(next) => set({ week: next })} />
          <p className="text-[13px] text-ink-2" aria-live="polite">
            <b className="font-semibold text-foreground">{C.schoolDays(schoolDays(draft, session))}</b> {C.inSession}
          </p>
        </div>
        {weekChanges.map((c, i) => (
          <div key={i} className="mt-3.5 border-t pt-3">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
              <b className="mr-1 font-semibold">{C.changeTitle}</b>
              <input type="date" min={session.startDate} max={session.endDate} aria-label={`${C.changeTitle} ${i + 1}: ${C.from}`} value={c.from} onChange={(e) => onChange(updateWeekChange(draft, i, { from: e.target.value }))} className={cn(inputCls, "w-[132px]")} />
              {C.changeTo}
              <input type="date" min={c.from || session.startDate} max={session.endDate} aria-label={`${C.changeTitle} ${i + 1}: ${C.to}`} value={c.to} onChange={(e) => onChange(updateWeekChange(draft, i, { to: e.target.value }))} className={cn(inputCls, "w-[132px]")} />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <WeekRow week={c.week} onChange={(next) => onChange(updateWeekChange(draft, i, { week: next }))} />
              <button type="button" className={binBtn} title={C.removeChange} aria-label={C.removeChange} onClick={() => set({ weekChanges: weekChanges.filter((_, j) => j !== i) })}>
                <Trash2Icon aria-hidden />
              </button>
            </div>
          </div>
        ))}
        <button type="button" className={addBtn} disabled={weekChanges.length >= 20} onClick={() => onChange(addWeekChange(draft, session, todayIso()))}>
          <PlusIcon aria-hidden />
          {C.addChange}
        </button>
      </Box>

      <Box title={C.days} note={C.daysNote}>
        {days.length ? (
          <table className="w-full border-collapse text-[13px]">
            <thead className="max-sm:hidden">
              <tr>
                <th className={head}>{C.name}</th>
                <th className={head}>{C.from}</th>
                <th className={head}>{C.to}</th>
                <th className={head}>{C.kind}</th>
                <th className="w-9" />
              </tr>
            </thead>
            <tbody>
              {days.map((d, i) => {
                const name = d.name || C.unnamed(i);
                const edit = (patch: Partial<typeof d>) => onChange(updateDay(draft, i, patch));
                return (
                  <tr key={i} className="max-sm:grid max-sm:grid-cols-[1fr_1fr_auto] max-sm:gap-x-2 max-sm:border-b max-sm:py-2 max-sm:[&>td]:border-0 max-sm:[&>td]:py-1 max-sm:[&>td]:pr-0">
                    <td className={cn(cell, "max-sm:col-span-2")}>
                      <input aria-label={C.nameOf(i)} placeholder={C.placeholder} value={d.name} maxLength={255} autoFocus={!d.name} onChange={(e) => edit({ name: e.target.value })} className={cn(inputCls, "w-full min-w-40 font-semibold")} />
                      {d.check ? <small className="mt-0.5 block text-xs font-medium text-caution">{C.check}</small> : null}
                    </td>
                    <td className={cn(cell, "max-sm:order-2")}>
                      <input type="date" min={session.startDate} max={session.endDate} aria-label={`${name} ${C.from}`} value={d.from} onChange={(e) => edit({ from: e.target.value })} className={cn(inputCls, "w-full sm:w-[132px]")} />
                    </td>
                    <td className={cn(cell, "max-sm:order-2")}>
                      <input type="date" min={d.from || session.startDate} max={session.endDate} aria-label={`${name} ${C.to}`} value={d.to} onChange={(e) => edit({ to: e.target.value })} className={cn(inputCls, "w-full sm:w-[132px]")} />
                    </td>
                    <td className={cn(cell, "max-sm:order-3 max-sm:col-span-2")}>
                      <Pick
                        label={`${name}: ${C.kind}`}
                        value={d.dayType}
                        options={(["holiday", "half_day", "exam_day"] as const).map((k) => ({ value: k, label: WEEK.kinds[k]! }))}
                        onChange={(dayType) => edit({ dayType })}
                        className="w-full min-w-[104px]"
                      />
                    </td>
                    <td className="border-b text-right max-sm:order-1">
                      <button type="button" className={binBtn} title={C.remove(name)} aria-label={C.remove(name)} onClick={() => onChange(removeDay(draft, i))}>
                        <Trash2Icon aria-hidden />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="text-[13px] text-muted-foreground">{C.none}</p>
        )}
        <button type="button" className={addBtn} disabled={days.length >= 200} onClick={() => onChange(addDay(draft, session))}>
          <PlusIcon aria-hidden />
          {C.add}
        </button>
        {toCheck ? <Info>{C.checkNote(toCheck)}</Info> : null}
      </Box>
    </div>
  );
}

/** Seven days, Monday first; clicking one goes school, half day, off. */
function WeekRow({ week, onChange }: { week: DraftWeekDay[]; onChange: (week: DraftWeekDay[]) => void }) {
  return (
    <div className="grid w-full max-w-[460px] grid-cols-7 gap-1">
      {[1, 2, 3, 4, 5, 6, 0].map((wd) => {
        const kind = week[wd]!;
        return (
          <button
            key={wd}
            type="button"
            onClick={() => onChange(week.map((d, i) => (i === wd ? NEXT[d] : d)))}
            className={cn("rounded-[9px] py-2 text-center text-xs font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)]", TONE[kind])}
          >
            {WEEK.weekdays[wd]}
            <small className="block text-[10.5px] font-medium opacity-80">{WEEK.weekShort[kind]}</small>
          </button>
        );
      })}
    </div>
  );
}
