import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { timedRows, weekdayOf, type PlacedLesson } from "@repo/contracts/timetable";
import { Board, freeTeachers, keyOf } from "@repo/contracts/timetable-board";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily } from "../../theme/tokens";
import { boardOn, useCovers } from "../timetable/covers";
import { clock, dayAhead, lessonsOfTeacher, nextStart, noTeacher, schoolDays, schoolNow, teacherDay } from "../timetable/logic";
import { timetableCopy } from "../timetable/timetable-copy";
import { BLUE, BLUE_TINT, INDIGO_TINT, PRESSED, RED, RED_TINT } from "../timetable/tones";
import { docOf } from "../timetable/use-model";
import { useNow } from "../timetable/use-now";
import { Bar } from "../timetable/views";
import { wordsOf, type Bundle } from "../timetable/words";
import { AreaIcon, HomeCard } from "./ui";

const c = timetableCopy.home;
const t = timetableCopy;
/** Sections on the office's card before "Show all". */
const TILES = 20;

/**
 * The timetable on Home, from what is running (never the draft): a teacher's
 * own day with the class they are in, and for the office every class this
 * period, those without a teacher first.
 */
export function TimetableCard({ bundle, office, ids }: { bundle: Bundle; office: boolean; ids: { organizationId: string; schoolId: string; academicYearId: string } }) {
  const now = useNow();
  const words = useMemo(() => wordsOf(bundle), [bundle]);
  const covers = useCovers(ids, now.date, now.date).data;
  const away = trpc.timetable.coverDay.useQuery({ ...ids, date: now.date }, { enabled: office, staleTime: 60_000, retry: false }).data;
  const board = useMemo(
    () => boardOn(new Board(docOf(bundle), bundle.sections.map((s) => s.id), now.date, bundle.session.endDate), covers ?? [], now.date),
    [bundle, covers, now.date],
  );
  if (!bundle.live || !bundle.lessons.length) return null;
  const mine = words.me && lessonsOfTeacher(board, now.date, words.me).length > 0 ? words.me : null;
  const props = { board, words, now, dirty: bundle.dirty, covers: covers ?? [] };
  return (
    <View>
      {mine ? <MyDay {...props} staffId={mine} /> : null}
      {office ? <Classes {...props} away={away?.people ?? []} /> : null}
    </View>
  );
}

type Props = { board: Board; words: ReturnType<typeof wordsOf>; now: { date: string; minute: number }; dirty: boolean; covers: readonly { ownerId: string; period: number; staffId: string; awayName: string }[] };
type Away = inferRouterOutputs<AppRouter>["timetable"]["coverDay"]["people"];

function Head({ title, onPress, testID }: { title: string; onPress: () => void; testID: string }) {
  return (
    <View style={styles.head}>
      <AreaIcon area="calendar" icon="calendar" size={36} />
      <ThemedText style={styles.headTitle} numberOfLines={1} accessibilityRole="header">{title}</ThemedText>
      <Pressable testID={testID} accessibilityRole="link" hitSlop={8} onPress={onPress} style={styles.link}>
        <ThemedText style={styles.linkText}>{c.timetable}</ThemedText>
        <AppIcon name="chevronRight" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

function Quiet({ title, body }: { title: string; body?: string }) {
  return (
    <View style={styles.quiet}>
      <ThemedText style={styles.quietTitle}>{title}</ThemedText>
      {body ? <ThemedText style={styles.quietBody}>{body}</ThemedText> : null}
    </View>
  );
}

function MyDay({ board, words, now, covers, staffId }: Props & { staffId: string }) {
  const wd = weekdayOf(now.date);
  const items = teacherDay(board, now.date, staffId, wd, now.minute);
  const lessons = items.flatMap((i) => (i.kind === "lesson" ? [i] : []));
  const tones = words.classTones(board, staffId);
  const tone = (l: PlacedLesson) => tones.get(l.sectionIds[0]!) ?? words.tone(l);
  const cur = lessons.find((l) => l.a <= now.minute && now.minute < l.b);
  const next = lessons.find((l) => l.a > now.minute);
  const open = () => router.push({ pathname: "/timetable", params: { teacher: staffId } });
  /** "Maths", or "Maths, for Rita" when it is someone else's today. */
  const what = (l: PlacedLesson) => {
    const cover = covers.find((x) => x.staffId === staffId && x.ownerId === l.ownerId && x.period === l.period);
    return cover ? c.forName(words.what(l), cover.awayName.split(" ")[0]!) : words.what(l);
  };

  const after = dayAhead(board, now.date, staffId);
  const starts = after ? c.startsWith(after.inDays === 1 ? t.tomorrow : t.DAYS_LONG[after.weekday]!, words.classes(after.lesson.sectionIds), clock(after.lesson.a)) : undefined;
  const from = items[0]?.a ?? 0;
  const span = (items.at(-1)?.b ?? 0) - from;
  const mark = span > 0 ? (now.minute - from) / span : -1;
  return (
    <HomeCard style={styles.card} testID="home-my-day">
      <Head title={c.yourDay} onPress={open} testID="home-timetable" />
      {cur ? (
        <Pressable
          testID="home-now"
          accessibilityRole="button"
          accessibilityLabel={`${t.nowPeriod(cur.period)}, ${words.title(cur.lesson.sectionIds)}, ${what(cur.lesson)}, ${t.minLeft(cur.b - now.minute)}`}
          onPress={open}
          style={({ pressed }) => [styles.hero, { backgroundColor: tone(cur.lesson).bg }, pressed ? PRESSED : null]}
        >
          <View style={styles.heroLine}>
            <ThemedText style={[styles.heroSmall, { color: tone(cur.lesson).fg }]}>{t.nowPeriod(cur.period)}</ThemedText>
            <ThemedText style={[styles.heroSmall, { color: tone(cur.lesson).fg }]}>{t.minLeft(cur.b - now.minute)}</ThemedText>
          </View>
          <View style={styles.heroMain}>
            <ThemedText style={[styles.heroClass, { color: tone(cur.lesson).fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{words.classes(cur.lesson.sectionIds)}</ThemedText>
            <ThemedText style={[styles.heroWhat, { color: tone(cur.lesson).fg }]} numberOfLines={1}>{what(cur.lesson)}</ThemedText>
          </View>
          <Bar value={(now.minute - cur.a) / (cur.b - cur.a)} color={tone(cur.lesson).strong} />
        </Pressable>
      ) : !lessons.length ? (
        <Quiet title={board.owners(now.date).some((o) => board.slots(o, wd).length) ? c.noneToday : t.noSchool} body={starts} />
      ) : !next ? (
        <Quiet title={c.doneToday} body={starts} />
      ) : now.minute < lessons[0]!.a ? (
        <Quiet title={c.firstAt(words.classes(next.lesson.sectionIds), clock(next.a))} body={c.today(lessons.length)} />
      ) : (
        <Quiet title={c.freeUntil(clock(next.a))} body={c.then(words.classes(next.lesson.sectionIds), what(next.lesson))} />
      )}
      {lessons.length ? (
        <View style={styles.ribbon} importantForAccessibility="no-hide-descendants">
          {items.map((i) => {
            if (i.kind !== "lesson") return <View key={i.a} style={[{ flex: i.b - i.a }, i.kind === "free" ? styles.ribbonFree : null]} />;
            const on = i === cur;
            const k = tone(i.lesson);
            const name = words.classes(i.lesson.sectionIds);
            return (
              <View key={i.a} style={[styles.ribbonItem, { flex: i.b - i.a, backgroundColor: on ? k.strong : k.bg }, now.minute >= i.b ? styles.ribbonPast : null]}>
                <ThemedText style={[styles.ribbonText, { color: on ? "#FFFFFF" : k.fg }]} numberOfLines={1} allowFontScaling={false}>{name.length > 5 ? "" : name}</ThemedText>
              </View>
            );
          })}
          {mark > 0 && mark < 1 ? <View style={[styles.ribbonMark, { left: `${mark * 100}%` }]} /> : null}
        </View>
      ) : null}
      {cur && next ? (
        <View style={styles.next}>
          <ThemedText style={styles.nextQuiet}>{c.next}</ThemedText>
          <ThemedText style={styles.nextStrong}>{clock(next.a)}</ThemedText>
          <ThemedText style={styles.nextStrong}>{words.classes(next.lesson.sectionIds)}</ThemedText>
          <ThemedText style={[styles.nextQuiet, styles.grow]} numberOfLines={1}>{what(next.lesson)}</ThemedText>
        </View>
      ) : null}
    </HomeCard>
  );
}

function Classes({ board, words, now, dirty, away }: Props & { away: Away }) {
  const [all, setAll] = useState(false);
  const wd = weekdayOf(now.date);
  const moments = schoolNow(board, now.date, wd, now.minute);
  const gaps = moments.filter((m) => noTeacher(m.lesson));
  const open = () => router.push({ pathname: "/timetable", params: { school: "1" } });
  // Someone away with nobody in their place yet, for the periods still to come.
  const need = away.flatMap((p) => p.lessons).filter((l) => !l.cover && !l.withName && l.b > now.minute);
  const empty = new Set(need.map((l) => keyOf(l.ownerId, wd, l.period)));
  const slot = moments[0]?.slot;
  // One period for everyone, or each shift on its own: only the first is a fair title.
  const samePeriod = slot && moments.every((m) => m.slot!.period === slot.period && m.slot!.b === slot.b);

  let quiet: string | null = null;
  if (!moments.length) {
    const next = nextStart(board, now.date, wd, now.minute);
    const starts = board.owners(now.date).flatMap((o) => board.slots(o, wd).map((s) => s.a));
    if (!schoolDays(board, now.date).includes(wd) || !starts.length) quiet = t.noSchool;
    else if (next === null) quiet = c.over;
    else if (now.minute < Math.min(...starts)) quiet = c.schoolStarts(clock(next));
    else {
      const rest = board.owners(now.date).flatMap((o) => timedRows(board.day(o, wd))).find((r) => r.k === "B" && r.a <= now.minute && now.minute < r.b);
      quiet = c.breakUntil(rest?.k === "B" ? rest.name : t.free, clock(next));
    }
  }
  const shown = all ? moments : moments.slice(0, TILES);
  return (
    <HomeCard style={styles.card} testID="home-classes">
      <Head title={samePeriod ? c.period(slot.period, clock(slot.b)) : moments.length ? t.rightNow : c.classesTitle} onPress={open} testID="home-timetable-office" />
      {away.some((p) => p.lessons.length) ? (
        <Pressable testID="home-cover" accessibilityRole="button" onPress={() => router.push("/timetable-cover")} style={({ pressed }) => [styles.gap, need.length ? null : styles.gapDone, pressed ? PRESSED : null]}>
          <View style={styles.grow}>
            <ThemedText style={[styles.gapTitle, need.length ? null : styles.done]} numberOfLines={2}>{need.length ? c.needCover(need.length) : c.coverSet}</ThemedText>
            <ThemedText style={[styles.gapBody, need.length ? null : styles.done]} numberOfLines={1}>{t.cover.away(away.map((p) => p.name))}</ThemedText>
          </View>
          {need.length ? <View style={styles.gapGo}><ThemedText style={styles.gapGoText}>{c.cover}</ThemedText></View> : <AppIcon name="chevronRight" size={20} color={colors.accentDeep} />}
        </Pressable>
      ) : null}
      {quiet ? <Quiet title={quiet} /> : null}
      {gaps.slice(0, 2).map((m) => {
        const cls = words.classes(board.sections(m.ownerId));
        const free = freeTeachers(words.staffIds, board.placed(now.date).filter((l) => l.weekday === wd), m.slot!).length;
        const key = keyOf(m.ownerId, wd, m.slot!.period);
        return (
          <Pressable key={m.ownerId} testID={`home-pick-${m.ownerId}`} accessibilityRole="button" onPress={() => router.push({ pathname: "/timetable", params: { pick: key } })} style={({ pressed }) => [styles.gap, pressed ? PRESSED : null]}>
            <View style={styles.grow}>
              <ThemedText style={styles.gapTitle} numberOfLines={1}>{c.gap(cls)}</ThemedText>
              <ThemedText style={styles.gapBody} numberOfLines={1}>{c.gapBody(words.what(m.lesson!), free)}</ThemedText>
            </View>
            <View style={styles.gapGo}><ThemedText style={styles.gapGoText}>{c.pick}</ThemedText></View>
          </Pressable>
        );
      })}
      {gaps.length > 2 ? <Pressable accessibilityRole="button" onPress={open} style={styles.moreRow}><ThemedText style={styles.moreText}>{c.moreGaps(gaps.length - 2)}</ThemedText></Pressable> : null}
      {moments.length ? (
        <View style={styles.tiles}>
          {shown.map((m) => {
            const ids = board.sections(m.ownerId);
            // A joint lesson sits in several grids; one of them names it.
            const gap = noTeacher(m.lesson) || Boolean(m.lesson && board.members(keyOf(m.ownerId, wd, m.lesson.period)).some((k) => empty.has(k)));
            const tone = m.lesson ? words.tone(m.lesson) : null;
            const fg = gap ? RED : (tone?.fg ?? colors.muted);
            return (
              <Pressable
                key={m.ownerId}
                testID={`home-class-${m.ownerId}`}
                accessibilityRole="button"
                accessibilityLabel={`${words.title(ids)}, ${m.lesson ? words.what(m.lesson) : t.free}${gap ? `, ${t.noTeacher}` : ""}`}
                onPress={() => router.push({ pathname: "/timetable", params: { section: ids[0]! } })}
                style={({ pressed }) => [styles.tile, gap ? styles.tileGap : tone ? { backgroundColor: tone.bg } : styles.tileFree, pressed ? PRESSED : null]}
              >
                <ThemedText style={[styles.tileName, { color: fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{words.classes(ids)}</ThemedText>
                <ThemedText style={[styles.tileWhat, { color: fg }]} numberOfLines={1}>{m.lesson ? words.short(m.lesson) : t.free}</ThemedText>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {moments.length > TILES && !all ? <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={styles.moreRow}><ThemedText style={[styles.moreText, { color: colors.ink }]}>{c.showAll(moments.length)}</ThemedText></Pressable> : null}
      {dirty ? (
        <Pressable testID="home-review" accessibilityRole="button" onPress={() => router.push({ pathname: "/timetable", params: { review: "1" } })} style={({ pressed }) => [styles.waiting, pressed ? PRESSED : null]}>
          <ThemedText style={styles.waitingText}>{c.waiting}</ThemedText>
          <ThemedText style={styles.waitingGo}>{t.review}</ThemedText>
        </Pressable>
      ) : null}
    </HomeCard>
  );
}

const semibold = { fontFamily: fontFamily.semibold };
const tabular = { fontVariant: ["tabular-nums" as const] };
const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  card: { padding: 14, marginBottom: 12 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  headTitle: { flex: 1, fontSize: 16, ...semibold, ...tabular },
  link: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 36 },
  linkText: { fontSize: 14, color: colors.muted, ...semibold },
  quiet: { backgroundColor: INDIGO_TINT, borderRadius: 18, padding: 16 },
  quietTitle: { fontSize: 20, lineHeight: 26, letterSpacing: -0.3, ...semibold },
  quietBody: { fontSize: 15, lineHeight: 20, color: colors.muted, marginTop: 2 },
  hero: { borderRadius: 18, paddingTop: 14, paddingBottom: 16, paddingHorizontal: 16 },
  heroLine: { flexDirection: "row", justifyContent: "space-between" },
  heroSmall: { fontSize: 13, ...semibold, ...tabular },
  heroMain: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginTop: 4, marginBottom: 12 },
  heroClass: { flexShrink: 1, fontSize: 38, lineHeight: 45, letterSpacing: -1, fontFamily: fontFamily.bold },
  heroWhat: { flexShrink: 1, fontSize: 17, lineHeight: 30, ...semibold },
  ribbon: { flexDirection: "row", gap: 3, height: 34, marginTop: 14, marginBottom: 9 },
  ribbonItem: { borderRadius: 8, alignItems: "center", justifyContent: "center", overflow: "hidden", minWidth: 0 },
  ribbonFree: { borderRadius: 8, borderWidth: 1.5, borderColor: "rgba(16, 24, 40, 0.09)" },
  ribbonPast: { opacity: 0.45 },
  ribbonText: { fontSize: 12, ...semibold },
  ribbonMark: { position: "absolute", bottom: -9, width: 8, height: 5, marginLeft: -4, borderRadius: 9, backgroundColor: colors.ink },
  next: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10 },
  nextQuiet: { fontSize: 14, color: colors.muted },
  nextStrong: { fontSize: 14, ...semibold, ...tabular },
  gap: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, borderRadius: 16, paddingVertical: 10, paddingLeft: 14, paddingRight: 10, backgroundColor: RED_TINT, marginBottom: 8 },
  gapTitle: { fontSize: 17, lineHeight: 22, letterSpacing: -0.2, color: RED, ...semibold },
  gapBody: { fontSize: 14, lineHeight: 18, color: RED },
  gapDone: { backgroundColor: colors.accentTint, paddingRight: 14 },
  done: { color: colors.accentDeep },
  gapGo: { height: 40, borderRadius: 99, paddingHorizontal: 18, justifyContent: "center", backgroundColor: RED },
  gapGoText: { color: "#FFFFFF", fontSize: 15, ...semibold },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tile: { width: "18.4%", height: 52, borderRadius: 11, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
  tileGap: { backgroundColor: RED_TINT },
  tileFree: { borderWidth: 1.5, borderColor: "rgba(16, 24, 40, 0.08)" },
  tileName: { fontSize: 15, lineHeight: 19, ...semibold },
  tileWhat: { fontSize: 11, lineHeight: 14, opacity: 0.9 },
  moreRow: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  moreText: { fontSize: 14, color: RED, ...semibold },
  waiting: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, marginTop: 10, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: BLUE_TINT },
  waitingText: { flex: 1, fontSize: 14, lineHeight: 18, color: "#1B4F9C" },
  waitingGo: { fontSize: 14, color: BLUE, ...semibold },
});
