import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, radius, spacing } from "../../theme/tokens";
import { staffDaysCopy as c } from "./copy";
import { GROUPS, addDays, dayName, spanOf, useAttScope, useSave, weekdayOf, usePull } from "./data";
import type { Calendar, CalendarDay, Group } from "./data";
import { calendarRuns, staffDiffer } from "./logic";
import { AttendanceReady } from "./ready";
import type { ReadyInfo } from "./ready";
import { Big, CardBox, DateBox, Field, GROUP_HUE, Hint, Label, Line, MonthBar, Pills, Refusal, Section, Sheet, SmallButton, Tag, Tile } from "./ui";

const t = c.calendar;
const BARS = { students: colors.accent, teaching: "#22A3C0", office: "#8B5CE6", off: "#E1E4EA" };
const OFF_HUE = { fg: colors.tone.critical.fg, bg: colors.tone.critical.bg };

/** Staff days beside school days (frames 26 to 29). Three bars a date: students, teaching, office. */
export function StaffCalendarScreen() {
  return <AttendanceReady title={t.title}>{(info) => <StaffCalendar info={info} />}</AttendanceReady>;
}

function StaffCalendar({ info }: { info: ReadyInfo }) {
  const { scope, can } = useAttScope();
  const [month, setMonth] = useState(info.today.slice(0, 7));
  const [day, setDay] = useState<CalendarDay | null>(null);
  const [changing, setChanging] = useState<{ from: CalendarDay; to: string } | null>(null);
  const page = trpc.staffAttendance.calendar.month.useQuery({ ...scope, month });
  const pull = usePull(page.refetch);
  const data = page.data;
  const runs = useMemo(() => calendarRuns(data?.days ?? []), [data]);
  const differ = runs.filter((r) => staffDiffer(r.from));
  const same = runs.filter((r) => !staffDiffer(r.from));

  const open = (from: CalendarDay, to: string) => (can.manage && from.date !== to ? setChanging({ from, to }) : setDay(from));

  return (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      secondaryAction={can.manage ? { label: c.settings.title, icon: "settings", iconOnly: true, onPress: () => router.push("/staff-days/settings") } : undefined}
      {...pull}
    >
      <MonthBar month={month} onChange={setMonth} />
      {!data ? (
        page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} style={styles.gap} /> : <Skeleton height={380} style={styles.gap} />
      ) : (
        <>
          <Grid data={data} onDay={setDay} />
          <View style={styles.legend}>
            {(["students", "teaching", "office", "off"] as const).map((k) => (
              <View key={k} style={styles.key}>
                <View style={[styles.keyBar, { backgroundColor: BARS[k] }]} />
                <ThemedText variant="meta">{t[k]}</ThemedText>
              </View>
            ))}
          </View>
          {!data.hasSchoolCalendar ? (
            <EmptyState icon="calendar" title={t.noSchool} message={t.noSchoolSub} style={styles.gap}>
              <SmallButton title={t.openSchool} onPress={() => router.push("/attendance/manage/calendar")} />
            </EmptyState>
          ) : null}
          {differ.length ? (
            <Section title={t.differ}>
              <CardBox>
                {differ.map((r, i) => (
                  <Line
                    key={r.from.date}
                    last={i === differ.length - 1}
                    leading={<Tile icon="calendar" hue={r.from.groups.teaching.in ? GROUP_HUE.teaching : GROUP_HUE.office} />}
                    title={spanOf(r.from.date, r.to.date)}
                    lines={2}
                    sub={[r.from.name ?? t.unnamed, whoLine(r.from)].join(". ")}
                    onPress={() => open(r.from, r.to.date)}
                  />
                ))}
              </CardBox>
            </Section>
          ) : null}
          {same.length ? (
            <Section title={t.offAll}>
              <CardBox>
                {same.map((r, i) => (
                  <Line key={r.from.date} last={i === same.length - 1} leading={<Tile icon="calendar" hue={OFF_HUE} />} title={spanOf(r.from.date, r.to.date)} sub={r.from.name ?? t.unnamed} onPress={() => open(r.from, r.to.date)} />
                ))}
              </CardBox>
            </Section>
          ) : null}
          {!runs.length && data.hasSchoolCalendar ? <Hint>{t.none}</Hint> : null}
        </>
      )}
      {day ? <DaySheet day={day} canChange={can.manage} onClose={() => setDay(null)} onChange={() => (setChanging({ from: day, to: day.date }), setDay(null))} /> : null}
      {changing ? <ChangeSheet from={changing.from} to={changing.to} onClose={() => setChanging(null)} /> : null}
    </ScreenFrame>
  );
}

const whoLine = (d: CalendarDay) => [d.students === "unset" ? null : `${t.students} ${d.students === "off" ? "off" : "in"}`, ...GROUPS.map((g) => `${t[g].toLowerCase()} ${d.groups[g].in ? "in" : "off"}`)].filter(Boolean).join(", ");

function Grid({ data, onDay }: { data: Calendar; onDay: (d: CalendarDay) => void }) {
  const cells: (CalendarDay | null)[] = [...Array.from({ length: weekdayOf(data.days[0]!.date) }, () => null), ...data.days];
  while (cells.length % 7) cells.push(null);
  return (
    <View style={styles.grid}>
      <View style={styles.week}>
        {c.letters.map((l, i) => (
          <ThemedText key={i} variant="caption" color={colors.muted} style={styles.letter}>
            {l}
          </ThemedText>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={styles.week}>
          {cells.slice(w * 7, w * 7 + 7).map((d, i) =>
            d ? (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={`${dayName(d.date)}, ${d.name ? `${d.name}, ` : ""}${whoLine(d)}`}
                onPress={() => onDay(d)}
                style={({ pressed }) => [styles.cell, staffDiffer(d) ? styles.differ : null, d.date === data.today ? styles.today : null, pressed ? styles.dim : null]}
                testID={`cal-${d.date}`}
              >
                <ThemedText style={styles.number} maxFontSizeMultiplier={1.2} color={d.date < data.startsOn ? colors.muted : colors.ink}>
                  {Number(d.date.slice(8))}
                </ThemedText>
                <View style={[styles.bar, { backgroundColor: d.students === "in" || d.students === "half" ? BARS.students : BARS.off }, d.students === "half" ? styles.halfBar : null]} />
                {GROUPS.map((g) => (
                  <View key={g} style={[styles.bar, { backgroundColor: d.groups[g].in ? BARS[g] : BARS.off }]} />
                ))}
              </Pressable>
            ) : (
              <View key={i} style={styles.cellEmpty} />
            ),
          )}
        </View>
      ))}
    </View>
  );
}

const IN = { fg: colors.accentDeep, bg: colors.accentTint };

/** One date, and which of the four rules decided it (frame 29). */
function DaySheet({ day, canChange, onClose, onChange }: { day: CalendarDay; canChange: boolean; onClose: () => void; onChange: () => void }) {
  const used = new Set(GROUPS.map((g) => ({ change: 0, holiday: 1, own_week: 2, group_week: 3 })[day.groups[g].why]));
  return (
    <Sheet title={dayName(day.date)} sub={day.name} onClose={onClose} testID="calendar-day" footer={canChange ? <Big title={t.changeDay} tone="plain" onPress={onChange} testID="change-staff-day" /> : <Big title={c.close} tone="plain" onPress={onClose} />}>
      <View style={styles.grey}>
        <Line leading={<Tile icon="school" hue={{ fg: colors.accentDeep, bg: colors.accentTint }} />} title={t.students} sub={t.studentsWhy[day.students]} right={day.students === "unset" ? null : <Tag text={day.students === "half" ? t.half : day.students === "in" ? t.in : t.off} hue={day.students === "off" ? undefined : IN} />} />
        {GROUPS.map((g, i) => (
          <Line
            key={g}
            last={i === 1}
            leading={<Tile icon="students" hue={GROUP_HUE[g]} />}
            title={c.groupLong[g]}
            sub={day.groups[g].why === "change" && day.changedBy ? `${t.why.change} · ${day.changedBy}` : t.why[day.groups[g].why]}
            right={<Tag text={day.groups[g].in ? t.in : t.off} hue={day.groups[g].in ? IN : undefined} />}
          />
        ))}
      </View>
      <Section title={t.how} right={t.howSub}>
        <View style={styles.rules}>
          {t.order.map((rule, i) => (
            <View key={rule} style={[styles.ruleRow, i ? styles.ruleLine : null]}>
              <View style={[styles.ruleDot, used.has(i) ? styles.ruleOn : null]}>
                <ThemedText variant="caption" color={used.has(i) ? colors.onAccent : colors.muted} allowFontScaling={false}>
                  {i + 1}
                </ThemedText>
              </View>
              <ThemedText variant={used.has(i) ? "bodyStrong" : "body"} style={styles.grow}>
                {rule}
              </ThemedText>
            </View>
          ))}
        </View>
      </Section>
    </Sheet>
  );
}

/** Changing a run of days for staff only (frame 27), with what it does to marks and leave before Save. */
function ChangeSheet({ from: day, to: last, onClose }: { from: CalendarDay; to: string; onClose: () => void }) {
  const { scope } = useAttScope();
  const setDays = trpc.staffAttendance.calendar.setDays.useMutation();
  const clearDays = trpc.staffAttendance.calendar.clearDays.useMutation();
  const { pending, error, save } = useSave(onClose);
  const changed = GROUPS.some((g) => day.groups[g].why === "change");
  const [from, setFrom] = useState(day.date);
  const [to, setTo] = useState(last);
  const [groups, setGroups] = useState<Record<Group, boolean>>({ teaching: day.groups.teaching.in, office: day.groups.office.in });
  const [name, setName] = useState(changed ? (day.name ?? "") : "");
  const same = from === day.date && to === last && GROUPS.every((g) => groups[g] === day.groups[g].in) && (!changed || name.trim() === (day.name ?? ""));
  const preview = trpc.staffAttendance.calendar.preview.useQuery({ ...scope, from, to, groups }, { enabled: !same && to >= from, staleTime: 0 });
  const p = same ? undefined : preview.data;
  const effects = p ? [p.marksHidden ? t.marks(p.marksHidden) : null, p.leaveBack ? t.back(p.leaveBack) : null, p.toMark ? t.unmarked(p.toMark) : null].filter((x) => x !== null) : [];

  return (
    <Sheet
      title={spanOf(from, to)}
      sub={day.students === "unset" ? null : t.studentsWhy[day.students]}
      onClose={onClose}
      locked={pending}
      testID="change-days"
      footer={
        <>
          <Big title={t.save} loading={pending} disabled={same || to < from} onPress={() => void save(() => setDays.mutateAsync({ ...scope, from, to, groups, name: name.trim() || undefined }))} testID="days-save" />
          {changed ? <Big title={t.follow} tone="plain" disabled={pending} onPress={() => void save(() => clearDays.mutateAsync({ ...scope, from, to }))} testID="days-follow" /> : null}
        </>
      }
    >
      <View style={styles.pair}>
        <DateBox
          label={t.first}
          value={from}
          text={dayName(from)}
          onChange={(d) => {
            setFrom(d);
            if (d > to) setTo(d);
          }}
          testID="days-from"
        />
        <DateBox label={t.last} value={to} text={dayName(to)} min={from} max={addDays(from, 120)} onChange={setTo} testID="days-to" />
      </View>
      {GROUPS.map((g) => (
        <View key={g}>
          <Label text={c.groupLong[g]} />
          <Pills
            onWhite
            label={c.groupLong[g]}
            value={groups[g] ? "in" : "off"}
            options={[
              { value: "in", label: t.work },
              { value: "off", label: t.off },
            ]}
            onChange={(v) => setGroups((was) => ({ ...was, [g]: v === "in" }))}
            testIDPrefix={`days-${g}`}
          />
        </View>
      ))}
      <Field label={t.name} placeholder={t.namePh} value={name} maxLength={100} onChangeText={setName} testID="days-name" />
      {same ? <Hint>{t.same}</Hint> : from !== to ? <Hint>{t.weekly}</Hint> : null}
      {effects.length ? (
        <View style={styles.effects} accessibilityLiveRegion="polite">
          {effects.map((x) => (
            <ThemedText key={x} variant="meta" color={colors.area.fees.fg}>
              {x}
            </ThemedText>
          ))}
        </View>
      ) : null}
      <Refusal text={error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  dim: { opacity: 0.6 },
  gap: { marginTop: spacing.md },
  grid: { marginTop: spacing.md, gap: 5 },
  week: { flexDirection: "row", gap: 5 },
  letter: { flex: 1, textAlign: "center", marginBottom: 2 },
  cell: { flex: 1, minHeight: 54, borderRadius: 9, backgroundColor: colors.surface, borderWidth: 2, borderColor: "transparent", alignItems: "center", paddingTop: 3, paddingBottom: 5, paddingHorizontal: 3, gap: 3 },
  // The same border and padding as a day, or a short week stops lining up with its weekdays.
  cellEmpty: { flex: 1, borderWidth: 2, borderColor: "transparent", paddingHorizontal: 3 },
  differ: { borderColor: colors.ink },
  today: { backgroundColor: colors.accentTint },
  number: { fontSize: 14, fontFamily: fontFamily.semibold },
  bar: { alignSelf: "stretch", height: 5, borderRadius: 3 },
  halfBar: { width: "50%" },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.lg, rowGap: spacing.xs, marginTop: spacing.md, paddingHorizontal: spacing.xs },
  key: { flexDirection: "row", alignItems: "center", gap: 6 },
  keyBar: { width: 16, height: 6, borderRadius: 3 },
  grey: { marginTop: spacing.lg, borderRadius: radius.lg, backgroundColor: "#F4F5F8", overflow: "hidden" },
  rules: { borderRadius: radius.lg, borderWidth: 1.5, borderColor: "rgba(16, 24, 40, 0.1)" },
  ruleRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 46, paddingHorizontal: spacing.lg },
  ruleLine: { borderTopWidth: 1, borderTopColor: "rgba(16, 24, 40, 0.08)" },
  ruleDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.field, alignItems: "center", justifyContent: "center" },
  ruleOn: { backgroundColor: colors.ink },
  pair: { flexDirection: "row", gap: spacing.sm },
  effects: { marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.area.fees.bg, gap: 2 },
});
