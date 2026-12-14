import { useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { trpc } from "../../lib/trpc";
import { staffDaysCopy as c } from "./copy";
import { dayName, useAttInfo, useAttScope, useSave } from "./data";
import type { Info } from "./data";
import { weekText } from "./logic";
import { Big, CardBox, DateBox, GROUP_HUE, Hint, Line, Refusal, Tile } from "./ui";

export type ReadyInfo = Info & { settings: NonNullable<Info["settings"]> };

/** A plain page with a back button: what every state below sits in. */
export function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ScreenFrame title={title} titleInTopRow compactTitle backAccessibilityLabel={c.back}>
      {children}
    </ScreenFrame>
  );
}

/** Nothing here opens until staff attendance is started, and the same few lines say why. */
export function AttendanceReady({ title, children }: { title: string; children: (info: ReadyInfo) => ReactNode }) {
  const { can, here } = useAttScope();
  const info = useAttInfo();
  if (!can.read || !here) {
    return (
      <Frame title={title}>
        <EmptyState icon="lock" title={here ? c.denied : c.noBranch} message={c.deniedSub} />
      </Frame>
    );
  }
  if (info.data) {
    return info.data.settings ? <>{children({ ...info.data, settings: info.data.settings })}</> : <Start info={info.data} />;
  }
  return (
    <Frame title={title}>
      {info.error ? (
        <ErrorCard cause={info.error} onRetry={() => void info.refetch()} />
      ) : (
        <View style={styles.loading}>
          <Skeleton height={50} />
          <Skeleton height={72} />
          <Skeleton height={420} />
        </View>
      )}
    </Frame>
  );
}

/** The first visit: one date, and everything else already has an answer (A13, A17, C7). */
function Start({ info }: { info: Info }) {
  const { scope, can } = useAttScope();
  const start = trpc.staffAttendance.start.useMutation();
  const { pending, error, save } = useSave();
  const [from, setFrom] = useState(info.today);
  const staff = info.groups.teaching + info.groups.office;
  const t = c.start;

  if (!can.manage || !staff) {
    return (
      <Frame title={t.title}>
        <EmptyState icon={staff ? "lock" : "students"} title={staff ? t.ask : t.noStaff} message={staff ? t.askSub : t.noStaffSub} />
      </Frame>
    );
  }
  return (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      footerVariant="floating"
      footer={
        <Big
          title={from === info.today ? t.go : t.goFrom(dayName(from))}
          loading={pending}
          onPress={() => void save(() => start.mutateAsync({ ...scope, startsOn: from, weeks: { teaching: [...info.suggestedWeek], office: [...info.suggestedWeek] } }))}
          testID="start-attendance"
        />
      }
    >
      <View style={styles.hero}>
        <View style={styles.heroIcon}>
          <AppIcon name="attendance" size={30} color={GROUP_HUE.teaching.fg} />
        </View>
        <ThemedText variant="title" style={styles.center}>
          {t.head}
        </ThemedText>
        <ThemedText variant="body" color={colors.muted} style={styles.center}>
          {t.sub}
        </ThemedText>
      </View>
      <View style={styles.row}>
        <DateBox label={t.from} value={from} text={`${dayName(from)} ${from.slice(0, 4)}`} max={info.today} onChange={setFrom} testID="start-from" />
      </View>
      <Hint>{t.fromSub}</Hint>
      <CardBox style={styles.facts}>
        <Line leading={<Tile icon="students" hue={GROUP_HUE.teaching} />} title={t.staff(staff)} sub={t.split(info.groups.teaching, info.groups.office)} onPress={() => router.push("/staff-list")} />
        <Line
          last
          leading={<Tile icon="calendar" hue={GROUP_HUE.office} />}
          title={t.works(weekText(info.suggestedWeek))}
          sub={info.hasSchoolCalendar ? t.holidays : t.noHolidays}
        />
      </CardBox>
      <Hint>{t.leave}</Hint>
      <Refusal text={error} />
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  loading: { gap: spacing.md },
  hero: { alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.xl },
  heroIcon: { width: 66, height: 66, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: GROUP_HUE.teaching.bg, marginBottom: spacing.sm },
  center: { textAlign: "center" },
  row: { flexDirection: "row" },
  facts: { marginTop: spacing.lg },
});
