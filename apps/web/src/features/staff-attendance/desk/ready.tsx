"use client";

import { CalendarDaysIcon, UsersIcon } from "lucide-react";
import Link from "@/components/link";
import { useState, type ReactNode } from "react";

import { Spinner } from "@/components/ui/spinner";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { staffAttCopy as c } from "./copy";
import { GROUPS, useAttInfo, useAttScope, useSave, type Info } from "./data";
import { Card, Failed, NoAccess, Nothing, PageHead, PageSkeleton, WeekPicker, btn, inputClass } from "./ui";

const t = c.start;
export type ReadyInfo = Info & { settings: NonNullable<Info["settings"]> };

/** Every staff attendance page stands behind this: no permission, loading, not started yet, or ready. */
export function AttendanceReady({ children }: { children: (info: ReadyInfo) => ReactNode }) {
  const { can } = useAttScope();
  const info = useAttInfo();
  if (!can.read) return <NoAccess />;
  if (info.error) return <Failed onRetry={() => void info.refetch()} />;
  if (!info.data) return <PageSkeleton />;
  if (!info.data.settings) return <StartPage info={info.data} />;
  return children({ ...info.data, settings: info.data.settings });
}

function StartPage({ info }: { info: Info }) {
  const { scope, can } = useAttScope();
  const start = trpc.staffAttendance.start.useMutation();
  const { pending, save } = useSave();
  const [startsOn, setStartsOn] = useState(`${info.today.slice(0, 7)}-01`);
  const [weeks, setWeeks] = useState({ teaching: info.suggestedWeek, office: info.suggestedWeek });
  const { teaching, office } = info.groups;

  if (!teaching && !office) {
    return (
      <>
        <PageHead title={t.title} sub={t.sub} />
        <Nothing title={t.noStaff} sub={t.sub} action={<Link href="/staff" className={btn.pri}>{t.addStaff}</Link>} />
      </>
    );
  }
  if (!can.manage) {
    return (
      <>
        <PageHead title={t.title} sub={t.sub} />
        <Card className="px-5 py-6 text-muted-foreground">{t.ask}</Card>
      </>
    );
  }
  const ready = Boolean(startsOn) && GROUPS.every((g) => weeks[g].some(Boolean));
  return (
    <div className="pb-12">
      <PageHead title={t.title} sub={t.sub} />
      <Card className="max-w-[860px]">
        <h2 className="border-b px-6 py-4 font-heading text-lg font-semibold">{t.head}</h2>
        <section className="grid gap-x-8 gap-y-3 border-b px-6 py-5 md:grid-cols-[200px_1fr]">
          <div>
            <h3 className="text-sm font-semibold">{t.from}</h3>
            <p className="mt-1 text-[12.5px] text-muted-foreground">{t.fromSub}</p>
          </div>
          <input type="date" aria-label={t.from} className={cn(inputClass, "w-48")} value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
        </section>
        <section className="grid gap-x-8 gap-y-3 border-b px-6 py-5 md:grid-cols-[200px_1fr]">
          <div>
            <h3 className="text-sm font-semibold">{t.week}</h3>
            <p className="mt-1 text-[12.5px] text-muted-foreground">{info.hasSchoolCalendar ? t.weekCopied : t.weekPlain}</p>
          </div>
          <div className="grid gap-3">
            {GROUPS.map((g) => (
              <div key={g} className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="w-28 text-[13.5px] font-semibold">{c.group[g]}</span>
                <WeekPicker label={c.group[g]} days={weeks[g]} onChange={(next) => setWeeks((w) => ({ ...w, [g]: next }))} />
              </div>
            ))}
          </div>
        </section>
        <ul className="grid gap-2.5 px-6 py-5 text-[13.5px] text-ink-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0">
          <li className="flex gap-2.5">
            <UsersIcon className="text-area-staff" aria-hidden />
            {t.groups(teaching, office)}
          </li>
          <li className="flex gap-2.5">
            <CalendarDaysIcon className={info.hasSchoolCalendar ? "text-area-classes" : "text-caution"} aria-hidden />
            <span>
              {info.hasSchoolCalendar ? t.holidays : t.noCalendar}{" "}
              {info.hasSchoolCalendar ? null : (
                <Link href="/attendance/calendar" className={btn.link}>
                  {t.openCalendar}
                </Link>
              )}
            </span>
          </li>
          <li className="pl-[26px] text-muted-foreground">{t.leave}</li>
        </ul>
        <div className="flex justify-end border-t px-6 py-4">
          <button type="button" className={btn.pri} disabled={!ready || pending || start.isSuccess} onClick={() => void save(() => start.mutateAsync({ ...scope, startsOn, weeks }), t.started)}>
            {pending || start.isSuccess ? <Spinner /> : null}
            {t.go}
          </button>
        </div>
      </Card>
    </div>
  );
}
