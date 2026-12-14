import { StyleSheet } from "react-native";
import { router } from "expo-router";

import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { AREAS } from "../more/areas";
import { Head, Hero, HeroButtons, HeroNote, Panel, Row, caution } from "../more/parts";
import { staffDaysCopy as c } from "./copy";
import { dayName, useAttInfo, useAttScope, whenOf } from "./data";
import type { Day } from "./data";
import { draftOf, isMarked, sortCheckIns, tally } from "./logic";
import { GROUP_HUE } from "./ui";

const look = AREAS.staff;
const openDay = (date?: string) => router.push(date ? { pathname: "/staff-days", params: { date } } : "/staff-days");

/** Today in one headline (frames 1 and 63). */
function wordsFor(day: Day): { title: string; sub: string; button: string } {
  const working = day.people.filter((p) => !["off", "worked_off", "out"].includes(p.state.kind));
  const away = working.filter((p) => p.state.kind === "leave").map((p) => p.name);
  const awayLine = away.length === 1 ? `${away[0]} is on leave` : away.length ? `${away.length} on leave` : null;
  const staff = `${working.length} staff`;
  if (!working.length) return { title: day.groups.teaching.name ?? day.groups.office.name ?? "A day off", sub: "Nobody is expected today", button: "Mark someone who worked" };
  if (day.checkIn) {
    const s = sortCheckIns(day.people);
    const ask = s.odd.length + s.right.length;
    return { title: c.check.title(s.in.length, ask), sub: c.check.sub(s.notIn.length, s.out.length), button: ask ? "Check them" : "See today" };
  }
  const marked = working.filter((p) => isMarked(p.state));
  const left = working.length - marked.length;
  // Leave entered ahead of time doesn't mean somebody has marked the day.
  if (!marked.some((p) => p.state.kind !== "leave" && p.state.kind !== "half")) return { title: "Not marked yet", sub: [staff, awayLine].filter(Boolean).join(" · "), button: "Mark staff" };
  const t = tally(working.map((p) => draftOf(p.state)));
  return {
    title: c.day.inOut(t.in, t.out),
    sub: left ? `${c.people(left)} not marked` : day.lastSaved ? c.day.savedBy(day.lastSaved.by, whenOf(day.lastSaved.at, day.today)) : staff,
    button: left ? "Finish today" : "See today",
  };
}

/** Staff attendance's part of the Staff area: today first, then what was missed, then the doors. */
export function StaffTodayPart({ note }: { note?: string | null }) {
  const { scope, can, here } = useAttScope();
  const info = useAttInfo();
  const started = Boolean(info.data?.settings);
  const today = info.data?.today;
  const day = trpc.staffAttendance.day.useQuery({ ...scope, date: today ?? "" }, { enabled: here && started && Boolean(today), staleTime: 30_000 });

  if (info.error) return <ErrorCard cause={info.error} onRetry={() => void info.refetch()} />;
  if (!info.data || (started && !day.data && !day.error)) return <Skeleton height={196} style={styles.hero} />;
  if (!started) {
    const staff = info.data.groups.teaching + info.data.groups.office;
    return (
      <Hero h0={look.h0} h1={look.h1} kicker="Staff attendance" title={can.manage ? "Start marking staff" : "Not started yet"} sub={can.manage ? `${staff} staff. One date, and you are ready.` : c.start.askSub} testID="staff-today">
        {can.manage ? <HeroButtons ink={look.h0} buttons={[{ key: "start", label: "Start", icon: "attendance", onPress: () => openDay() }]} /> : null}
      </Hero>
    );
  }
  const words = day.data ? wordsFor(day.data) : null;
  const gaps = day.data?.gaps ?? [];
  const waiting = day.data?.waiting ?? [];
  const away = day.data?.people.filter((p) => p.state.kind === "leave" || p.state.kind === "half").length ?? 0;
  return (
    <>
      <Hero h0={look.h0} h1={look.h1} kicker={dayName(info.data.today)} title={words?.title ?? c.title} sub={words?.sub} testID="staff-today">
        {note ? <HeroNote icon="calendar" text={note} /> : null}
        <HeroButtons ink={look.h0} buttons={[{ key: "day", label: can.mark ? (words?.button ?? c.title) : "See today", icon: "attendance", onPress: () => openDay() }]} />
      </Hero>
      {can.mark && (gaps.length || waiting.length) ? (
        <>
          <Head title="Needs you" count={gaps.length + waiting.length} />
          <Panel>
            {waiting.slice(0, 2).map((w, i) => (
              <Row key={`w${w.date}`} first={i === 0} icon="place" hue={caution} title={`${w.count} ${w.count === 1 ? "check-in" : "check-ins"} to check`} meta={dayName(w.date)} onPress={() => openDay(w.date)} />
            ))}
            {gaps.slice(0, 2).map((g, i) => (
              <Row key={g.date} first={i === 0 && !waiting.length} icon="warning" hue={caution} title={`${dayName(g.date)} is not marked`} meta={g.names.length === 1 ? g.names[0] : `For ${g.names.length} people`} onPress={() => openDay(g.date)} testID={`gap-${g.date}`} />
            ))}
          </Panel>
        </>
      ) : null}
      <Head title="Attendance" />
      <Panel>
        <Row first icon="calendar" hue={colors.tone.positive} title={c.month.title} meta="Everyone's days, and correcting one" onPress={() => router.push("/staff-days/month")} testID="open-staff-month" />
        <Row icon="leave" hue={colors.tone.neutral} title={c.leave.title} meta={away ? `${away} away today` : "Nobody is away today"} onPress={() => router.push("/staff-days/leave")} testID="open-staff-leave" />
        <Row icon="sessions" hue={GROUP_HUE.office} title={c.calendar.title} meta="Days staff work when students are off" onPress={() => router.push("/staff-days/calendar")} testID="open-staff-calendar" />
        {can.manage ? <Row icon="settings" hue={colors.tone.neutral} title={c.settings.title} meta={info.data.checkInWay === "off" ? "Working week, leave, phone check-in" : c.settings.checkInRow} onPress={() => router.push("/staff-days/settings")} testID="open-staff-settings" /> : null}
      </Panel>
    </>
  );
}

const styles = StyleSheet.create({ hero: { borderRadius: spacing.xxl } });
