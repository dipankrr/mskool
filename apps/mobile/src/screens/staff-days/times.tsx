import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { staffDaysCopy as c } from "./copy";
import { usePull, useAttScope } from "./data";
import type { Group, SettingsPage } from "./data";
import { dueFrom, dueText } from "./logic";
import { AttendanceReady, Frame } from "./ready";
import { StartsSheet } from "./time-sheets";
import { Big, CardBox, Face, Field, Hint, Line, Pills, Section } from "./ui";

const t = c.times;

/** When each person is due and what says so, with one time for many people at once (ADR-137). */
export function StaffTimesScreen() {
  return <AttendanceReady title={t.title}>{(info) => <Loader today={info.today} />}</AttendanceReady>;
}

function Loader({ today }: { today: string }) {
  const { scope } = useAttScope();
  const page = trpc.staffAttendance.settings.page.useQuery(scope);
  if (page.data) return <Times page={page.data} today={today} refetch={page.refetch} />;
  return <Frame title={t.title}>{page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : <Skeleton height={420} />}</Frame>;
}

function Times({ page, today, refetch }: { page: SettingsPage; today: string; refetch: () => Promise<unknown> }) {
  const { can } = useAttScope();
  const pull = usePull(refetch);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<Group | "all">("all");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [setting, setSetting] = useState(false);

  const people = page.people.filter((p) => !p.leftOn || p.leftOn >= today);
  const q = query.trim().toLowerCase();
  const shown = people.filter((p) => (group === "all" || p.group === group) && p.name.toLowerCase().includes(q));
  // Ticks stay while the list is searched, so people can be gathered one search at a time.
  const chosen = people.filter((p) => ticked.has(p.staffId));
  const all = shown.length > 0 && shown.every((p) => ticked.has(p.staffId));
  const tick = (ids: readonly string[], on: boolean) => {
    const next = new Set(ticked);
    for (const id of ids) if (on) next.add(id); else next.delete(id);
    setTicked(next);
  };

  if (!people.length) return <Frame title={t.title}><EmptyState icon="students" title={c.start.noStaff} message={c.settings.nobody} /></Frame>;
  return (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      {...pull}
      footerVariant="floating"
      footer={chosen.length ? <Big title={t.set(chosen.length)} icon="clock" onPress={() => setSetting(true)} testID="set-times" /> : undefined}
    >
      {page.checkIn.way === "off" ? <Hint>{t.checkInOff}</Hint> : null}
      <Field label={t.find} value={query} onChangeText={setQuery} autoCorrect={false} testID="times-search" />
      <View style={styles.pills}>
        <Pills label={t.title} value={group} onChange={setGroup} options={[{ value: "all", label: t.all }, { value: "teaching", label: c.group.teaching }, { value: "office", label: c.group.office }]} testIDPrefix="times" />
      </View>
      {shown.length ? (
        <Section title={c.people(shown.length)} right={can.manage ? (all ? t.untick : t.tickAll) : undefined} onRight={() => tick(shown.map((p) => p.staffId), !all)}>
          <CardBox>
            {shown.map((p, i) => {
              const on = ticked.has(p.staffId);
              const sub = [dueText(p.due), dueFrom(p.due)].filter(Boolean).join(" · ");
              const line = (
                <Line
                  last={i === shown.length - 1}
                  leading={<Face name={p.name} group={p.group} />}
                  title={p.name}
                  sub={sub}
                  right={can.manage ? <View style={[styles.box, on ? styles.boxOn : null]}>{on ? <AppIcon name="check" size={17} color={colors.onAccent} /> : null}</View> : undefined}
                />
              );
              return can.manage ? (
                <Pressable key={p.staffId} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${p.name}, ${sub}`} onPress={() => tick([p.staffId], !on)} testID={`times-${p.employeeCode}`}>
                  {line}
                </Pressable>
              ) : (
                <View key={p.staffId}>{line}</View>
              );
            })}
          </CardBox>
        </Section>
      ) : (
        <Hint>{t.noneMatch}</Hint>
      )}
      {setting && chosen.length ? (
        <StartsSheet
          people={chosen}
          onClose={() => setSetting(false)}
          onSaved={() => {
            setSetting(false);
            setTicked(new Set());
          }}
        />
      ) : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  pills: { marginTop: spacing.md },
  box: { width: 26, height: 26, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.chevron, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
});
