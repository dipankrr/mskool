"use client";

import { useState } from "react";

import Link from "@/components/link";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { staffAttCopy as c } from "./copy";
import { GROUPS, clock, matches, useAttScope, useSave, type SettingsPage } from "./data";
import { MONDAY_FIRST } from "./logic";
import { AttendanceReady } from "./ready";
import { NO_STARTS, PeopleTimesDialog } from "./start-times";
import { AttTabs, Card, Face, Failed, PageHead, SaveBar, SearchBox, Seg, Skeleton, Tick, btn, td, th } from "./ui";

const t = c.times;
type Person = SettingsPage["people"][number];
type Show = "all" | (typeof GROUPS)[number] | "own";

/** Everyone's start times over the week, where each comes from, and setting them for many at once (ADR-137). */
export function StaffTimesPage() {
  return <AttendanceReady>{() => <TimesLoader />}</AttendanceReady>;
}

function TimesLoader() {
  const { scope } = useAttScope();
  const page = trpc.staffAttendance.settings.page.useQuery(scope);
  if (page.error && !page.data) return <Failed onRetry={() => void page.refetch()} />;
  return (
    <div className="pb-12">
      <PageHead
        title={t.page}
        sub={t.pageSub}
        right={
          <Link href="/staff/attendance/settings" className={btn.sec}>
            {t.schoolTimes}
          </Link>
        }
      />
      <AttTabs on="settings" />
      {page.data ? <Times people={page.data.people} /> : <Skeleton className="h-[640px] w-full rounded-[14px]" />}
    </div>
  );
}

function Times({ people }: { people: readonly Person[] }) {
  const { scope, can } = useAttScope();
  const setStarts = trpc.staffAttendance.settings.setStarts.useMutation();
  const [show, setShow] = useState<Show>("all");
  const [find, setFind] = useState("");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [setting, setSetting] = useState(false);
  const { pending, save } = useSave(() => {
    setSetting(false);
    setTicked(new Set());
  });
  const rows = people.filter((p) => (show === "all" || (show === "own" ? p.starts : p.group === show)) && matches(p, find));
  const chosen = people.filter((p) => ticked.has(p.staffId));
  const shownTicked = rows.filter((p) => ticked.has(p.staffId)).length;
  const all = rows.length > 0 && shownTicked === rows.length;
  const toggle = (ids: readonly string[], on: boolean) =>
    setTicked((old) => {
      const next = new Set(old);
      for (const id of ids) if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const put = (starts: (string | null)[] | null) =>
    void save(() => setStarts.mutateAsync({ ...scope, staffIds: chosen.map((p) => p.staffId), starts }), (r) => (starts ? t.setSaid(r.changed) : t.backSaid(r.changed)));
  // The same times already: start from them. Different ones: start empty.
  const [first] = chosen;
  const alike = first?.starts && chosen.every((p) => JSON.stringify(p.starts) === JSON.stringify(first.starts)) ? first.starts : NO_STARTS;

  return (
    <>
      <div className="mb-3.5 flex flex-wrap items-center gap-3">
        <SearchBox value={find} onChange={setFind} />
        <Seg
          label={t.page}
          value={show}
          options={[{ value: "all", label: t.all }, ...GROUPS.map((g) => ({ value: g, label: c.groupShort[g] })), { value: "own", label: t.from.own }]}
          onChange={setShow}
        />
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[920px] border-separate border-spacing-0 text-[13.5px]">
          <thead>
            <tr>
              {can.manage ? (
                <th className={cn(th, "w-11 pr-0")}>
                  <button type="button" role="checkbox" aria-checked={all ? true : shownTicked ? "mixed" : false} aria-label={t.tickAll} className="grid place-items-center" onClick={() => toggle(rows.map((p) => p.staffId), !all)}>
                    <Tick on={all} partial={shownTicked > 0} />
                  </button>
                </th>
              ) : null}
              <th className={th}>{t.name}</th>
              {MONDAY_FIRST.map((day) => (
                <th key={day} className={th}>
                  {c.weekdays[day]}
                </th>
              ))}
              <th className={th}>{t.source}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <Row key={p.staffId} person={p} ticked={ticked.has(p.staffId)} onTick={can.manage ? (on) => toggle([p.staffId], on) : undefined} />
            ))}
          </tbody>
        </table>
        {rows.length ? null : <p className="px-[18px] py-10 text-center text-[13.5px] text-muted-foreground">{show === "own" && !find ? t.noOwn : c.noMatch}</p>}
      </Card>
      {chosen.length ? (
        <SaveBar
          actions={
            <>
              <button type="button" className="h-9 rounded-[10px] px-3 font-semibold text-white/80 hover:bg-white/10" disabled={pending} onClick={() => setTicked(new Set())}>
                {c.cancel}
              </button>
              {chosen.some((p) => p.starts) ? (
                <button type="button" className="h-9 rounded-[10px] px-3 font-semibold text-white hover:bg-white/10" disabled={pending} onClick={() => put(null)}>
                  {t.back}
                </button>
              ) : null}
              <button type="button" className={btn.pri} disabled={pending} onClick={() => setSetting(true)}>
                {t.setTime}
              </button>
            </>
          }
        >
          <b className="font-semibold text-white">{t.ticked(chosen.length)}</b>
        </SaveBar>
      ) : null}
      {setting ? <PeopleTimesDialog title={chosen.length === 1 ? first!.name : t.forMany(chosen.length)} starts={alike} pending={pending} onClose={() => setSetting(false)} onSave={put} /> : null}
    </>
  );
}

function Row({ person: p, ticked, onTick }: { person: Person; ticked: boolean; onTick?: (on: boolean) => void }) {
  const from = [...new Set(MONDAY_FIRST.flatMap((day) => p.due[day]?.from ?? []))];
  return (
    <tr className={cn(onTick && "cursor-pointer hover:bg-sunk")} onClick={() => onTick?.(!ticked)}>
      {onTick ? (
        <td className={cn(td, "w-11 pr-0")}>
          <button type="button" role="checkbox" aria-checked={ticked} aria-label={p.name} className="grid place-items-center">
            <Tick on={ticked} />
          </button>
        </td>
      ) : null}
      <td className={td}>
        <span className="flex items-center gap-2.5">
          <Face name={p.name} seed={p.staffId} size={28} />
          <b className="font-semibold whitespace-nowrap">{p.name}</b>
        </span>
      </td>
      {MONDAY_FIRST.map((day) => {
        const due = p.due[day];
        return (
          <td key={day} className={cn(td, "whitespace-nowrap tabular-nums", !due && "text-faint", due?.from === "own" && "font-semibold")}>
            {due ? clock(due.at) : c.calendar.off}
          </td>
        );
      })}
      <td className={cn(td, "text-muted-foreground")}>{from.map((f) => t.from[f]).join(", ")}</td>
    </tr>
  );
}
