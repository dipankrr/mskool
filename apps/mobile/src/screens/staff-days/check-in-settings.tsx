import { useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { TimeField } from "../../components/time-field";
import { formatClock } from "../../lib/format";
import { useAhead } from "../../hooks/use-ahead";
import { trpc } from "../../lib/trpc";
import { whereAmI } from "../../lib/where-am-i";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { staffDaysCopy as c } from "./copy";
import { GROUPS, useAttScope, useSave } from "./data";
import type { Group, SettingsPage } from "./data";
import { otherDays, plusMinutes } from "./logic";
import { LocationHelp } from "./location-help";
import type { LocationTrouble } from "./location-help";
import { AttendanceReady, Frame } from "./ready";
import { DaysSheet } from "./time-sheets";
import { Big, CardBox, Hint, Label, Line, Option, Pills, Refusal, Section, SmallButton, Toggle } from "./ui";

const t = c.checkInSettings;
const RADII = [100, 150, 200, 300];
const SPARE = [0, 5, 10, 15, 30];
/** The school's own place has to be better known than one tap does. */
const SURE_ENOUGH = 75;

/** The one switch and the two ways (frame 11). Every choice saves as it is made. */
export function CheckInSettingsScreen() {
  return (
    <AttendanceReady title={t.title}>
      {() => (
        <Frame title={t.title}>
          <Loader />
        </Frame>
      )}
    </AttendanceReady>
  );
}

function Loader() {
  const { scope } = useAttScope();
  const page = trpc.staffAttendance.settings.page.useQuery(scope);
  if (page.data) return <Body saved={page.data.checkIn} hasTimetable={page.data.hasTimetable} />;
  return page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : <Skeleton height={420} />;
}

type Change = Partial<SettingsPage["checkIn"]>;

function Body({ saved: stored, hasTimetable }: { saved: SettingsPage["checkIn"]; hasTimetable: boolean }) {
  const { scope, can } = useAttScope();
  const update = trpc.staffAttendance.settings.updateCheckIn.useMutation();
  const { pending, error, setError, save } = useSave();
  const utils = trpc.useUtils();
  const { shown: saved, showWhile } = useAhead(stored);
  /** Switched on, but the school's place comes first (K1). */
  const [turningOn, setTurningOn] = useState(false);
  const [finding, setFinding] = useState(false);
  const [trouble, setTrouble] = useState<LocationTrouble | null>(null);
  const [days, setDays] = useState<Group | null>(null);
  const on = saved.way !== "off" || turningOn;
  const byTimetable = saved.teachersFromTimetable && hasTimetable;
  const oneTime = !byTimetable && saved.dayStarts.teaching.every((s) => s === null || s === saved.startsAt.teaching);
  const set = (change: Change) => {
    void showWhile(
      change,
      save(async () => {
        await update.mutateAsync({ ...scope, ...change, place: change.place ?? undefined });
        await utils.staffAttendance.settings.page.invalidate();
      }),
    );
  };
  const frozen = !can.manage || pending;

  const findHere = async () => {
    setError(null);
    setFinding(true);
    const found = await whereAmI().catch(() => ({ ok: false as const, why: "unsure" as const }));
    setFinding(false);
    if (!found.ok) return setTrouble(found.why);
    if (found.spot.accuracy > SURE_ENOUGH) return setError(t.accuracy(Math.round(found.spot.accuracy)));
    set({ place: found.spot.place, ...(turningOn ? { way: "auto" as const } : {}) });
  };

  return (
    <>
      <CardBox>
        <Toggle
          title={t.on}
          sub={on ? t.onSub : c.settings.checkInOff}
          value={on}
          disabled={frozen}
          onChange={(next) => {
            if (!next) {
              setTurningOn(false);
              if (saved.way !== "off") set({ way: "off" });
            } else if (saved.place) set({ way: "auto" });
            else setTurningOn(true);
          }}
          testID="check-in-on"
        />
      </CardBox>
      {trouble ? null : <Refusal text={error} />}

      {on ? (
        <>
          {saved.place ? (
            <Section title={t.after}>
              <View style={styles.options}>
                <Option title={t.auto} sub={t.autoSub} on={saved.way === "auto"} disabled={frozen} onPress={() => saved.way !== "auto" && set({ way: "auto" })} testID="way-auto" />
                <Option title={t.office} sub={t.officeSub} on={saved.way === "office"} disabled={frozen} onPress={() => saved.way !== "office" && set({ way: "office" })} testID="way-office" />
              </View>
            </Section>
          ) : null}

          <Section title={t.area} right={saved.place ? t.metres(saved.radius) : undefined}>
            <AreaPicture radius={saved.radius} placed={saved.place !== null} />
            {saved.place ? (
              <>
                <View style={styles.row}>
                  <Pills label={t.area} disabled={frozen} value={String(saved.radius)} onChange={(r) => set({ radius: Number(r) })} options={[...new Set([...RADII, saved.radius])].sort((a, b) => a - b).map((r) => ({ value: String(r), label: `${r} m` }))} testIDPrefix="radius" />
                </View>
                <Hint>{t.small}</Hint>
                {can.manage ? (
                  <View style={styles.places}>
                    <SmallButton title={t.moveHere} icon="place" disabled={frozen || finding} onPress={() => void findHere()} testID="place-move" />
                    <SmallButton title={t.openMap} onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${saved.place!.lat},${saved.place!.lng}`)} testID="place-map" />
                  </View>
                ) : null}
              </>
            ) : (
              <View style={styles.noPlace}>
                <ThemedText variant="name">{t.noPlace}</ThemedText>
                <ThemedText variant="meta">{t.noPlaceSub}</ThemedText>
                <Big title={finding ? c.here.finding : t.useHere} icon="place" loading={finding || pending} disabled={!can.manage} onPress={() => void findHere()} testID="place-here" />
              </View>
            )}
          </Section>

          {saved.place ? (
            <Section title={t.late}>
              <CardBox>
                <Toggle
                  title={t.fromTimetable}
                  sub={saved.teachersFromTimetable && !hasTimetable ? t.noTimetable : t.fromTimetableSub}
                  value={saved.teachersFromTimetable}
                  disabled={frozen}
                  onChange={(next) => set({ teachersFromTimetable: next })}
                  testID="from-timetable"
                />
              </CardBox>
              <View style={styles.times}>
                {GROUPS.map((g) => (
                  <View key={g} style={styles.grow}>
                    <TimeField
                      label={g === "teaching" ? t.teachingStarts : t.officeStarts}
                      value={saved.startsAt[g]}
                      disabled={frozen}
                      onChange={(v) => v !== saved.startsAt[g] && set({ startsAt: { ...saved.startsAt, [g]: v } })}
                      testID={`starts-${g}`}
                    />
                  </View>
                ))}
              </View>
              {byTimetable ? <Hint>{t.stillUsed}</Hint> : null}
              <CardBox style={styles.more}>
                {GROUPS.map((g) => (
                  <Line key={g} title={c.times.byDay[g]} sub={otherDays(saved.dayStarts[g], saved.startsAt[g])} onPress={frozen ? undefined : () => setDays(g)} testID={`days-${g}`} />
                ))}
                <Line last title={c.times.title} onPress={() => router.push("/staff-days/times")} testID="everyones-times" />
              </CardBox>
              <Label text={t.spare} right={oneTime ? t.lateAfter(formatClock(plusMinutes(saved.startsAt.teaching, saved.spareMinutes))) : t.lateAfterDue(saved.spareMinutes)} />
              <Pills label={t.spare} disabled={frozen} value={String(saved.spareMinutes)} onChange={(n) => set({ spareMinutes: Number(n) })} options={[...new Set([...SPARE, saved.spareMinutes])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: String(n) }))} testIDPrefix="spare" />
            </Section>
          ) : null}
          <Hint>{t.noOut}</Hint>
        </>
      ) : null}
      {days ? <DaysSheet group={days} checkIn={stored} onClose={() => setDays(null)} /> : null}
      {trouble ? <LocationHelp why={trouble} onClose={() => setTrouble(null)} onAgain={() => (setTrouble(null), void findHere())} /> : null}
    </>
  );
}

/** Not a map: a picture of how big the area is beside a school, so 100 and 300 look different. */
function AreaPicture({ radius: metres, placed }: { radius: number; placed: boolean }) {
  const size = 56 + (Math.min(metres, 300) / 300) * 96;
  return (
    <View style={styles.map} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.road} />
      <View style={styles.lane} />
      {placed ? <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }]} /> : null}
      <View style={[styles.school, placed ? null : styles.unplaced]}>
        <AppIcon name="branches" size={20} color={colors.onAccent} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  options: { marginTop: -spacing.sm },
  row: { marginTop: spacing.md },
  places: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  noPlace: { gap: spacing.sm, marginTop: spacing.lg, paddingHorizontal: spacing.xs },
  times: { flexDirection: "row", gap: spacing.sm },
  more: { marginTop: spacing.md },
  map: { height: 168, borderRadius: radius.lg + 2, backgroundColor: "#E3E6ED", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  road: { position: "absolute", left: 0, right: 0, bottom: 38, height: 12, backgroundColor: colors.surface },
  lane: { position: "absolute", top: 0, bottom: 0, right: 64, width: 12, backgroundColor: colors.surface },
  circle: { position: "absolute", borderWidth: 2, borderColor: colors.accent, backgroundColor: "rgba(15, 122, 68, 0.14)" },
  school: { width: 38, height: 38, borderRadius: 11, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  unplaced: { backgroundColor: colors.chevron },
});
