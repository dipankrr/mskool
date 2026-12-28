"use client";

import { ClockIcon } from "lucide-react";
import Link from "@/components/link";
import { Fragment, useState } from "react";

import { dayLong } from "@/features/attendance/desk/shared";
import { Card, Seg, Skeleton, Tag, btn } from "@/features/fees/desk/ui";
import { intlLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { Blank, Failed, Head, TextLink } from "./bits";
import { homeCopy } from "./copy";
import { shortSection, useBase, useNow, useTimetableDay } from "./data";
import { bellAt, commonBells, doingAt, stateOf, uncovered, type Bell, type Lesson, type SectionDay } from "./logic";
import { tip } from "./tip";

const t = homeCopy.timetable;
type View = "now" | "whole" | "mine";

const CLOCK = new Intl.DateTimeFormat(intlLocale, { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" });
/** 500 → "8:20". The day has one morning and one afternoon, so the half is left out. */
const clock = (m: number) => CLOCK.formatToParts(new Date(m * 60_000)).filter((p) => p.type === "hour" || p.type === "minute" || (p.type === "literal" && p.value === ":")).map((p) => p.value).join("");

const first = (name: string) => name.split(" ")[0]!;
const teacherNames = (l: Lesson) => l.teachers.map((x) => (x.coverFor ? `${x.name}, ${t.inPlace(first(x.coverFor))}` : x.name)).join(", ");

function lessonTip(s: SectionDay, l: Lesson) {
  return tip({
    title: `${shortSection(s)} · ${t.period(l.period + 1)} · ${clock(l.a)} – ${clock(l.b)}`,
    rows: l.what ? [[l.what, l.teachers.map((x) => (x.away ? `${x.name} (${t.away})` : x.coverFor ? `${x.name} (${t.inPlace(x.coverFor)})` : x.name)).join(", ") || t.nobody]] : [[t.free, ""]],
  });
}

/** The day as one strip: periods and breaks as long as they last, and a line where the clock is. */
function Strip({ bells, picked, onPick, now }: { bells: readonly Bell[]; picked: number; onPick: (i: number) => void; now: number | null }) {
  return (
    <div className="mx-[18px] mt-3.5 flex gap-1 overflow-x-auto pt-1.5 pb-1">
      {bells.map((b, i) => {
        const running = now !== null && b.a <= now && now < b.b;
        const over = now !== null && now >= b.b;
        const on = i === picked;
        return (
          <button
            key={b.a}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(i)}
            title={`${b.period === null ? b.name : t.period(b.period + 1)} · ${clock(b.a)} – ${clock(b.b)}`}
            style={{ flexGrow: b.b - b.a, flexBasis: 0 }}
            className={cn(
              "relative h-[52px] rounded-lg px-1.5 text-left transition-colors",
              b.period === null ? "min-w-[52px]" : "min-w-[72px]",
              on ? "bg-foreground text-white" : b.period === null ? "bg-[repeating-linear-gradient(135deg,#F2F4F7_0_5px,#FAFBFC_5px_10px)] text-muted-foreground hover:bg-neutral-tint" : cn("bg-area-classes-tint hover:brightness-[0.97]", over ? "text-muted-foreground opacity-70" : "text-area-classes"),
            )}
          >
            <span className="block truncate px-1 text-[12.5px] font-semibold">{b.period === null ? b.name : t.p(b.period + 1)}</span>
            <span className={cn("block truncate px-1 text-[11.5px] tabular-nums", on ? "text-white/70" : "text-muted-foreground")}>{clock(b.a)}</span>
            {running ? (
              <i className="pointer-events-none absolute -top-1.5 -bottom-1 w-0.5 rounded-full bg-absent" style={{ left: `${((now - b.a) / (b.b - b.a)) * 100}%` }} aria-hidden>
                <span className="absolute -top-0.5 -left-[3px] size-2 rounded-full bg-absent ring-2 ring-card" />
              </i>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function NowTile({ s, minute }: { s: SectionDay; minute: number }) {
  const doing = doingAt(s, minute);
  const lesson = doing && "lesson" in doing ? doing.lesson : null;
  const state = lesson ? stateOf(lesson) : "empty";
  return (
    <div
      {...(lesson ? { ...lessonTip(s, lesson), tabIndex: 0 } : {})}
      className={cn(
        "min-w-0 rounded-[10px] px-2.5 pt-2 pb-2.5 shadow-[inset_0_0_0_1px_var(--border)]",
        { ok: "bg-card", away: "bg-danger-tint shadow-[inset_0_0_0_1px_rgb(220_75_63/0.28)]", no_teacher: "bg-caution-tint", empty: "bg-sunk" }[state],
      )}
    >
      <span className="block text-xs font-semibold text-muted-foreground">{shortSection(s)}</span>
      <b className={cn("mt-0.5 block truncate text-[13.5px] font-semibold", state === "empty" && "font-medium text-muted-foreground")}>{lesson ? (lesson.what ?? t.free) : doing && "breakName" in doing ? doing.breakName : t.notThen}</b>
      <span className={cn("block truncate text-xs text-muted-foreground", state === "away" && "font-medium text-danger", state === "no_teacher" && "font-medium text-caution")}>
        {lesson && lesson.what ? (state === "no_teacher" ? t.nobody : state === "away" ? `${lesson.teachers.map((x) => x.name.split(" ")[0]).join(", ")} · ${t.away}` : teacherNames(lesson)) : " "}
      </span>
    </div>
  );
}

function WholeDay({ sections, bells, now }: { sections: readonly SectionDay[]; bells: readonly Bell[]; now: number | null }) {
  const count = Math.max(0, ...sections.map((s) => s.lessons.length));
  const periods = Array.from({ length: count }, (_, i) => i);
  const bellOf = new Map(bells.flatMap((b) => (b.period === null ? [] : [[b.period, b] as const])));
  return (
    <div className="mt-3 overflow-x-auto pb-1">
      <table className="w-full border-separate border-spacing-0 text-[12.5px]">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 border-b bg-card py-2 pr-3 pl-[18px] text-left text-xs font-semibold text-muted-foreground">{t.section}</th>
            {periods.map((p) => {
              const b = bellOf.get(p);
              const on = b && now !== null && b.a <= now && now < b.b;
              return (
                <th key={p} className={cn("min-w-[96px] border-b px-2 py-2 text-left text-xs font-semibold whitespace-nowrap", on ? "text-absent" : "text-muted-foreground")}>
                  {t.p(p + 1)}
                  {b ? <span className="ml-1 font-normal tabular-nums">{clock(b.a)}</span> : null}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sections.map((s) => (
            <tr key={s.sectionId} className="[&:last-child>*]:border-b-0">
              <th scope="row" className="sticky left-0 z-10 border-b bg-card py-1.5 pr-3 pl-[18px] text-left font-semibold whitespace-nowrap">{shortSection(s)}</th>
              {periods.map((p) => {
                const l = s.lessons.find((x) => x.period === p);
                const state = l ? stateOf(l) : "empty";
                return (
                  <td
                    key={p}
                    {...(l ? lessonTip(s, l) : {})}
                    className={cn("max-w-[140px] border-b px-2 py-1.5", state === "away" && "bg-danger-tint", state === "no_teacher" && "bg-caution-tint", l && now !== null && l.a <= now && now < l.b && state === "ok" && "bg-area-classes-tint/60")}
                  >
                    <span className={cn("block truncate font-medium", state === "empty" && "text-faint")}>{l?.what ?? "–"}</span>
                    <span className={cn("block truncate text-[11.5px] text-muted-foreground", state === "away" && "text-danger", state === "no_teacher" && "text-caution")}>
                      {l?.what ? (l.teachers.length ? l.teachers.map((x) => x.name.split(" ")[0]).join(", ") : t.nobody) : " "}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Mine({ list, now }: { list: readonly { s: SectionDay; l: Lesson }[]; now: number | null }) {
  if (list.length === 0) return <Blank title={t.noneMine} />;
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2 px-[18px] pt-3.5 pb-[18px]">
      {list.map(({ s, l }) => {
        const running = now !== null && l.a <= now && now < l.b;
        return (
          <li key={s.sectionId + l.period} className={cn("flex items-center gap-3 rounded-[10px] px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--border)]", running && "bg-area-classes-tint", now !== null && now >= l.b && "opacity-60")}>
            <span className="w-11 shrink-0 text-center">
              <b className="block font-heading text-[17px] leading-none font-medium tabular-nums">{clock(l.a)}</b>
              <small className="text-[11.5px] text-muted-foreground">{t.p(l.period + 1)}</small>
            </span>
            <span className="min-w-0">
              <b className="block truncate font-semibold">{shortSection(s)}</b>
              <span className="block truncate text-[12.5px] text-muted-foreground">{l.what}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** What every section is having: right now, or across the day. The published timetable only. */
export function TimetableCard() {
  const q = useTimetableDay();
  const { has } = useBase();
  const minute = useNow();
  const [view, setView] = useState<View | null>(null);
  const [asked, setAsked] = useState<number | null>(null);
  if (!q.enabled) return null;

  const sections = (q.data?.sections ?? []).filter((s) => s.lessons.length > 0);
  const now = q.isToday ? minute : null;
  const { bells, mixed } = commonBells(sections);
  const at = now === null ? 0 : bellAt(bells, now);
  const over = now !== null && bells.length > 0 && at === -1;
  const picked = asked !== null && asked < bells.length ? asked : Math.max(0, at);
  // Following the clock means the clock's own minute, so a section on other timings shows its own lesson.
  const shownMinute = asked === null && now !== null && bells[picked] && now >= bells[picked]!.a && now < bells[picked]!.b ? now : (bells[picked]?.a ?? 0);
  const mine = sections.flatMap((s) => s.lessons.filter((l) => l.teachers.some((x) => x.isMe)).map((l) => ({ s, l }))).sort((a, b) => a.l.a - b.l.a);
  const shown = view ?? (over || !q.isToday ? "whole" : "now");
  const away = uncovered(sections, now ?? 0).length;

  const current = bells[at];
  const status = !bells.length
    ? null
    : now === null
      ? null
      : over
        ? t.over
        : now < bells[0]!.a
          ? t.before(clock(bells[0]!.a))
          : current && now < current.b
            ? t.nowIn(current.period === null ? current.name : t.period(current.period + 1), current.b - now)
            : null;

  return (
    <Card>
      <Head
        icon={ClockIcon}
        hue="classes"
        title={q.isToday ? t.title : t.titleOn(dayLong(q.date))}
        meta={
          <span className="flex flex-wrap items-center gap-2">
            {q.offReason === null ? status : q.offReason ? t.offToday(q.offReason) : t.offPlain}
            {away ? <Tag tone="cri">{t.awayCount(away)}</Tag> : null}
            {away && has("timetable:update") ? <TextLink href={`/timetable/cover?date=${q.date}`}>{t.cover}</TextLink> : null}
          </span>
        }
        right={
          <>
            {sections.length ? (
              <Seg<View>
                label={t.view}
                value={shown}
                onChange={setView}
                options={[
                  { value: "now", label: q.isToday ? t.now : t.p((bells[picked]?.period ?? 0) + 1) },
                  { value: "whole", label: t.whole },
                  ...(mine.length ? [{ value: "mine" as const, label: t.mine }] : []),
                ]}
              />
            ) : null}
            <TextLink href="/timetable">{t.open}</TextLink>
          </>
        }
      />
      {q.loading ? (
        <div className="flex flex-col gap-3 p-[18px]">
          <Skeleton className="h-[52px] w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : q.isError ? (
        <Failed retry={() => void q.refetch()} />
      ) : !q.data?.published ? (
        <Blank title={t.empty} body={has("timetable:update") ? t.emptyEdit : t.emptyRead} action={has("timetable:update") ? <Link href="/timetable" className={btn.secSm}>{t.make}</Link> : undefined} />
      ) : sections.length === 0 ? (
        <Blank title={t.noPeriods} />
      ) : (
        <Fragment>
          {shown === "now" ? (
            <>
              <Strip bells={bells} picked={picked} onPick={(i) => setAsked(i === at ? null : i)} now={now} />
              <div className="grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-1.5 px-[18px] pt-2.5 pb-[18px]">
                {sections.map((s) => <NowTile key={s.sectionId} s={s} minute={shownMinute} />)}
              </div>
            </>
          ) : shown === "whole" ? (
            <WholeDay sections={sections} bells={bells} now={now} />
          ) : (
            <Mine list={mine} now={now} />
          )}
          {mixed && shown !== "mine" ? <p className="px-[18px] pt-1 pb-4 text-xs text-muted-foreground">{t.mixed}</p> : null}
        </Fragment>
      )}
    </Card>
  );
}
