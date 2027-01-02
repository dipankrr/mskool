"use client";

import { ChevronRightIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import Link from "@/components/link";
import { useAhead } from "@/hooks/use-ahead";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { staffAttCopy as c } from "./copy";
import { GROUPS, clock, useAttScope, useSave, type Group, type SettingsPage } from "./data";
import { MONDAY_FIRST, sayStarts } from "./logic";
import { DeskDialog, Field, Seg, Switch, btn, inputClass } from "./ui";

const t = c.times;
const SPARE = [0, 5, 10, 15, 20, 30];
export type DayStarts = (string | null)[];
export const NO_STARTS: DayStarts = Array<string | null>(7).fill(null);

/** When people are due (ADR-137): teachers from the timetable, everyone else from their group, each with days that differ. */
export function StartTimesSetting({ data }: { data: SettingsPage }) {
  const { shown: saved, showWhile } = useAhead(data.checkIn);
  const { scope, can } = useAttScope();
  const update = trpc.staffAttendance.settings.updateCheckIn.useMutation();
  const { pending, save } = useSave();
  const [days, setDays] = useState<Group | null>(null);
  const locked = !can.manage || pending;
  const set = (change: Partial<Pick<typeof saved, "startsAt" | "dayStarts" | "teachersFromTimetable" | "spareMinutes">>) => showWhile(change, save(() => update.mutateAsync({ ...scope, ...change }), c.settings.saved));
  const own = data.people.filter((p) => p.starts).length;
  const follows = saved.teachersFromTimetable && data.hasTimetable;
  return (
    <div className="grid gap-5">
      <div className="flex items-start gap-3 text-[13.5px]">
        <span className="mt-0.5 flex">
          <Switch on={saved.teachersFromTimetable} disabled={locked} onChange={(teachersFromTimetable) => void set({ teachersFromTimetable })} label={t.timetable} />
        </span>
        <span>
          <b className="block font-semibold">{t.timetable}</b>
          <span className="text-muted-foreground">{saved.teachersFromTimetable && !data.hasTimetable ? t.timetableNone : t.timetableSub}</span>
        </span>
      </div>
      <div className="grid items-start gap-x-3 gap-y-4 sm:grid-cols-3">
        {GROUPS.map((g) => (
          <div key={g} className="grid justify-items-start gap-1.5">
            <Field label={g === "teaching" && follows ? t.otherTeachers : c.group[g]} className="w-full">
              <TimeBox key={saved.startsAt[g]} value={saved.startsAt[g]} disabled={locked} onSave={(v) => void set({ startsAt: { ...saved.startsAt, [g]: v } })} />
            </Field>
            {can.manage ? (
              <button type="button" className={cn(btn.link, "text-left text-[12.5px]")} onClick={() => setDays(g)}>
                {sayStarts(saved.dayStarts[g], clock) || t.someDays}
              </button>
            ) : (
              <span className="text-[12.5px] text-muted-foreground">{sayStarts(saved.dayStarts[g], clock)}</span>
            )}
          </div>
        ))}
        <Field label={c.checkIn.spare} hint={t.spareHint}>
          <select className={inputClass} disabled={locked} value={saved.spareMinutes} onChange={(e) => void set({ spareMinutes: Number(e.target.value) })}>
            {[...new Set([...SPARE, saved.spareMinutes])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {c.checkIn.minutes(n)}
                </option>
              ))}
          </select>
        </Field>
      </div>
      <Link href="/staff/attendance/times" className={cn(btn.secSm, "w-fit")}>
        {own ? t.seeOwn(own) : t.see}
        <ChevronRightIcon />
      </Link>
      {days ? (
        <GroupDaysDialog
          title={t.daysTitle(c.group[days])}
          usual={saved.startsAt[days]}
          starts={saved.dayStarts[days]}
          pending={pending}
          onClose={() => setDays(null)}
          onSave={(starts) => {
            setDays(null);
            void set({ dayStarts: { ...saved.dayStarts, [days]: starts } });
          }}
        />
      ) : null}
    </div>
  );
}

/** A time is saved when the box is left, so typing "8" doesn't move the day to 8 in the morning. */
function TimeBox({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (v: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <input
      type="time"
      className={inputClass}
      disabled={disabled}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => (text ? text !== value && onSave(text) : setText(value))}
    />
  );
}

/** Seven days, Monday first. An empty box is the time it has anyway. */
function DayTimes({ starts, blank, onChange }: { starts: DayStarts; blank: string; onChange: (next: DayStarts) => void }) {
  const put = (day: number, at: string | null) => onChange(starts.map((s, i) => (i === day ? at : s)));
  return (
    <div className="divide-y">
      {MONDAY_FIRST.map((day) => (
        <div key={day} className="flex h-11 items-center gap-3 text-[13.5px]">
          <span className="w-24 font-semibold">{c.weekdays[day]}</span>
          <input type="time" aria-label={c.weekdays[day]} className={cn(inputClass, "h-8 w-32")} value={starts[day] ?? ""} onChange={(e) => put(day, e.target.value || null)} />
          {starts[day] ? (
            <button type="button" className={btn.ghostSm} onClick={() => put(day, null)}>
              {t.clear}
            </button>
          ) : (
            <span className="text-muted-foreground">{blank}</span>
          )}
        </div>
      ))}
    </div>
  );
}

function GroupDaysDialog({ title, usual, starts: saved, pending, onSave, onClose }: { title: string; usual: string; starts: DayStarts; pending: boolean; onSave: (starts: DayStarts) => void; onClose: () => void }) {
  const [starts, setStarts] = useState(saved);
  return (
    <DeskDialog title={title} body={t.daysSub} confirm={c.save} pending={pending} disabled={JSON.stringify(starts) === JSON.stringify(saved)} onClose={onClose} onSubmit={() => onSave(starts)}>
      <DayTimes starts={starts} blank={clock(usual)} onChange={setStarts} />
    </DeskDialog>
  );
}

/** One time, or a time by weekday, for everyone who is ticked. */
export function PeopleTimesDialog({ title, starts: saved, pending, onSave, onClose }: { title: string; starts: DayStarts; pending: boolean; onSave: (starts: DayStarts) => void; onClose: () => void }): ReactNode {
  const every = new Set(saved).size === 1;
  const [way, setWay] = useState<"same" | "days">(every ? "same" : "days");
  const [same, setSame] = useState(every ? (saved[0] ?? "") : "");
  const [starts, setStarts] = useState(saved);
  const next = way === "same" ? NO_STARTS.map(() => same || null) : starts;
  return (
    <DeskDialog title={title} body={t.peopleSub} confirm={c.save} pending={pending} disabled={!next.some(Boolean)} onClose={onClose} onSubmit={() => onSave(next)}>
      <div className="justify-self-start">
        <Seg
          label={title}
          value={way}
          options={[
            { value: "same", label: t.same },
            { value: "days", label: t.byDay },
          ]}
          onChange={setWay}
        />
      </div>
      {way === "same" ? <input type="time" autoFocus aria-label={t.same} className={cn(inputClass, "w-36")} value={same} onChange={(e) => setSame(e.target.value)} /> : <DayTimes starts={starts} blank={t.schools} onChange={setStarts} />}
    </DeskDialog>
  );
}
