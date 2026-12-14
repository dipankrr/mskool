import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useAhead } from "../../hooks/use-ahead";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { staffDaysCopy as c } from "./copy";
import { CopyBranch } from "./copy-branch";
import { GROUPS, dayName, jobOf, useAttScope, useSave } from "./data";
import type { Group, SettingsPage } from "./data";
import { weekText } from "./logic";
import { PickPerson } from "./pick-person";
import { AttendanceReady, Frame } from "./ready";
import { Big, CardBox, DateBox, Face, GROUP_HUE, Hint, Label, Line, Option, Pills, Refusal, Section, Sheet, Tile, Toggle } from "./ui";

const t = c.settings;

/** Working weeks, phone check-in, kinds of leave, and the few choices behind them (frame 60). */
export function StaffDaysSettingsScreen() {
  return <AttendanceReady title={t.title}>{() => <Loader />}</AttendanceReady>;
}

function Loader() {
  const { scope } = useAttScope();
  const page = trpc.staffAttendance.settings.page.useQuery(scope);
  return (
    <Frame title={t.title}>
      {page.data ? (
        <Settings page={page.data} />
      ) : page.error ? (
        <ErrorCard cause={page.error} onRetry={() => void page.refetch()} />
      ) : (
        <View style={styles.loading}>
          <Skeleton height={190} />
          <Skeleton height={70} />
          <Skeleton height={320} />
        </View>
      )}
    </Frame>
  );
}

type Open = { kind: "week"; group: Group } | { kind: "pick" } | { kind: "person"; staffId: string } | { kind: "people" } | { kind: "worked" } | { kind: "start" } | null;

function Settings({ page: stored }: { page: SettingsPage }) {
  const { shown: page, showWhile } = useAhead(stored);
  const { scope, can } = useAttScope();
  const update = trpc.staffAttendance.settings.update.useMutation();
  const others = trpc.staffAttendance.settings.copySources.useQuery(scope, { enabled: can.manage, staleTime: 60_000 });
  const copyFrom = trpc.staffAttendance.settings.copyFrom.useMutation();
  const { pending, error, save } = useSave();
  const [open, setOpen] = useState<Open>(null);
  const different = page.people.filter((p) => p.week || p.groupChosen);
  const types = page.types.filter((x) => !x.archived);
  const tap = (next: Open) => (can.manage ? () => setOpen(next) : undefined);

  return (
    <>
      {can.manage ? null : <Hint>{t.readOnly}</Hint>}
      <Section title={t.week} style={styles.first}>
        <CardBox>
          {GROUPS.map((g) => (
            <Line key={g} leading={<Tile icon="students" hue={GROUP_HUE[g]} />} title={c.groupLong[g]} sub={weekText(page.weeks[g])} onPress={tap({ kind: "week", group: g })} testID={`week-${g}`} />
          ))}
          <Line
            last
            leading={<Tile icon="person" hue={colors.tone.neutral} />}
            title={t.ownWeek}
            sub={different.length ? different.map((p) => p.name).slice(0, 3).join(", ") + (different.length > 3 ? ` and ${different.length - 3} more` : "") : t.nobody}
            onPress={tap(different.length ? { kind: "people" } : { kind: "pick" })}
            testID="own-week"
          />
        </CardBox>
      </Section>

      <Section title={t.checkIn}>
        <CardBox>
          <Line
            last
            leading={<Tile icon="phone" hue={colors.tone.positive} />}
            title={t.checkInRow}
            lines={2}
            sub={{ off: t.checkInOff, auto: t.checkInAuto, office: t.checkInOffice }[page.checkIn.way]}
            onPress={() => router.push("/staff-days/check-in")}
            testID="check-in-row"
          />
        </CardBox>
      </Section>

      <Section title={t.leave} right={t.leaveYear}>
        <CardBox>
          {types.map((x, i) => (
            <Line
              key={x.id}
              last={i === types.length - 1 && !can.manage}
              title={x.name}
              sub={c.type.line(x)}
              onPress={can.manage ? () => router.push({ pathname: "/staff-days/leave-type", params: { id: x.id } }) : undefined}
              testID={`type-${x.name}`}
            />
          ))}
          {can.manage ? (
            <Pressable accessibilityRole="button" onPress={() => router.push("/staff-days/leave-type")} style={({ pressed }) => [styles.add, pressed ? styles.dim : null]} testID="add-type">
              <AppIcon name="add" size={18} color={colors.accentDeep} />
              <ThemedText variant="bodyStrong" color={colors.accentDeep}>
                {t.addType}
              </ThemedText>
            </Pressable>
          ) : null}
        </CardBox>
        <CopyBranch branches={others.data} body={c.copyBranch.body} onCopy={(fromSchoolId) => copyFrom.mutateAsync({ ...scope, fromSchoolId })} />
      </Section>

      <Section title={t.other}>
        <CardBox>
          <Toggle title={t.sandwich} sub={t.sandwichSub} value={page.countDaysOffInLeave} disabled={!can.manage || pending} last={false} onChange={(on) => void showWhile({ countDaysOffInLeave: on }, save(() => update.mutateAsync({ ...scope, countDaysOffInLeave: on })))} testID="sandwich" />
          <Line title={t.worked} sub={c.choice[page.dayOffChoice]} onPress={tap({ kind: "worked" })} testID="worked" />
          {can.manage ? <Line title={t.taken} onPress={() => router.push("/staff-days/taken")} testID="taken" /> : null}
          <Line last title={t.start} sub={`${dayName(page.startsOn)} ${page.startsOn.slice(0, 4)}`} onPress={tap({ kind: "start" })} testID="starts-on" />
        </CardBox>
      </Section>
      {open ? null : <Refusal text={error} />}

      {open?.kind === "week" ? <WeekSheet group={open.group} week={page.weeks[open.group]} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "people" ? (
        <Sheet title={t.ownWeek} onClose={() => setOpen(null)} footer={<Big title={t.addPerson} icon="add" tone="plain" onPress={() => setOpen({ kind: "pick" })} />}>
          <View style={styles.list}>
            {different.map((p, i) => (
              <Line key={p.staffId} last={i === different.length - 1} leading={<Face name={p.name} group={p.group} />} title={p.name} sub={`${c.group[p.group]}, ${weekText(p.week ?? page.weeks[p.group])}`} onPress={() => setOpen({ kind: "person", staffId: p.staffId })} />
            ))}
          </View>
        </Sheet>
      ) : null}
      {open?.kind === "pick" ? <PickPerson title={t.pick} people={page.people.filter((p) => !p.leftOn)} onClose={() => setOpen(null)} onPick={(staffId) => setOpen({ kind: "person", staffId })} /> : null}
      {open?.kind === "person" ? <PersonSheet key={open.staffId} person={page.people.find((p) => p.staffId === open.staffId)!} weeks={page.weeks} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "worked" ? (
        <Sheet title={t.worked} sub={t.workedSub} onClose={() => setOpen(null)} locked={pending}>
          <View style={styles.options}>
            {(["pay", "off", "note"] as const).map((k) => (
              <Option
                key={k}
                title={c.choice[k]}
                sub={c.choiceSub[k]}
                on={page.dayOffChoice === k}
                disabled={pending}
                onPress={() =>
                  void save(async () => {
                    await update.mutateAsync({ ...scope, dayOffChoice: k });
                    setOpen(null);
                  })
                }
                testID={`worked-${k}`}
              />
            ))}
          </View>
          <Refusal text={error} />
        </Sheet>
      ) : null}
      {open?.kind === "start" ? <StartSheet page={page} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** Seven switches, Monday first. */
export function WeekDays({ week, onChange, disabled }: { week: readonly boolean[]; onChange: (week: boolean[]) => void; disabled?: boolean }) {
  return (
    <View style={styles.days}>
      {[1, 2, 3, 4, 5, 6, 0].map((d) => {
        const on = week[d]!;
        return (
          <Pressable
            key={d}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled: Boolean(disabled) }}
            accessibilityLabel={c.weekdays[d]}
            disabled={disabled}
            onPress={() => onChange(week.map((x, i) => (i === d ? !x : x)))}
            style={({ pressed }) => [styles.dayBox, on ? styles.dayOn : null, pressed || disabled ? styles.dim : null]}
            testID={`weekday-${d}`}
          >
            <ThemedText variant="chip" color={on ? colors.onAccent : colors.muted} maxFontSizeMultiplier={1.2}>
              {c.weekdays[d]}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

function WeekSheet({ group, week: saved, onClose }: { group: Group; week: readonly boolean[]; onClose: () => void }) {
  const { scope } = useAttScope();
  const setWeek = trpc.staffAttendance.settings.setGroupWeek.useMutation();
  const { pending, error, save } = useSave(onClose);
  const [week, set] = useState<boolean[]>([...saved]);
  const none = !week.some(Boolean);
  return (
    <Sheet title={c.groupLong[group]} sub={t.weekSub} onClose={onClose} locked={pending} testID="week-sheet" footer={<Big title={c.save} loading={pending} disabled={none || week.every((x, i) => x === saved[i])} onPress={() => void save(() => setWeek.mutateAsync({ ...scope, group, weekdays: week }))} testID="week-save" />}>
      <WeekDays week={week} onChange={set} disabled={pending} />
      {none ? <Refusal text={t.oneDay} /> : null}
      <Refusal text={error} />
    </Sheet>
  );
}

function PersonSheet({ person, weeks, onClose }: { person: SettingsPage["people"][number]; weeks: SettingsPage["weeks"]; onClose: () => void }) {
  const { scope } = useAttScope();
  const setProfile = trpc.staffAttendance.settings.setProfile.useMutation();
  const { pending, error, save } = useSave(onClose);
  const [group, setGroup] = useState<Group | "auto">(person.groupChosen ? person.group : "auto");
  const [week, setWeek] = useState<boolean[] | null>(person.week ? [...person.week] : null);
  const none = week !== null && !week.some(Boolean);
  const shown = group === "auto" ? person.group : group;
  return (
    <Sheet
      title={person.name}
      sub={`${jobOf(person)} · ${t.personSub}`}
      leading={<Face name={person.name} group={person.group} size={46} />}
      onClose={onClose}
      locked={pending}
      testID="person-rule"
      footer={<Big title={c.save} loading={pending} disabled={none} onPress={() => void save(() => setProfile.mutateAsync({ ...scope, staffId: person.staffId, group: group === "auto" ? null : group, weekdays: week }))} testID="person-save" />}
    >
      <Label text={t.group} />
      <Pills
        onWhite
        label={t.group}
        value={group}
        onChange={setGroup}
        options={[
          { value: "auto", label: person.groupChosen ? "From their staff page" : t.auto(c.group[person.group]) },
          { value: "teaching", label: c.group.teaching },
          { value: "office", label: c.group.office },
        ]}
        testIDPrefix="group"
      />
      <Label text={t.days} />
      <View style={styles.options}>
        <Option title={t.same} sub={weekText(weeks[shown])} on={week === null} onPress={() => setWeek(null)} testID="same-week" />
        <Option title={t.own} on={week !== null} onPress={() => setWeek((was) => was ?? [...weeks[shown]])} testID="their-week" />
      </View>
      {week ? <WeekDays week={week} onChange={setWeek} disabled={pending} /> : null}
      {none ? <Refusal text={t.oneDay} /> : null}
      <Refusal text={error} />
    </Sheet>
  );
}

function StartSheet({ page, onClose }: { page: SettingsPage; onClose: () => void }) {
  const { scope } = useAttScope();
  const update = trpc.staffAttendance.settings.update.useMutation();
  const { pending, error, save } = useSave(onClose);
  const [from, setFrom] = useState(page.startsOn);
  return (
    <Sheet title={t.start} sub={t.startSub} onClose={onClose} locked={pending} footer={<Big title={c.save} loading={pending} disabled={from === page.startsOn} onPress={() => void save(() => update.mutateAsync({ ...scope, startsOn: from }))} testID="start-save" />}>
      <View style={styles.row}>
        <DateBox label={t.start} value={from} text={`${dayName(from)} ${from.slice(0, 4)}`} max={page.canMoveStart ? undefined : page.startsOn} onChange={setFrom} testID="start-date" />
      </View>
      {page.canMoveStart ? null : <Hint>{t.startLocked}</Hint>}
      <Refusal text={error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  loading: { gap: spacing.lg },
  first: { marginTop: spacing.sm },
  dim: { opacity: 0.6 },
  add: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 58, paddingHorizontal: spacing.lg },
  list: { marginHorizontal: -spacing.md, marginTop: spacing.sm },
  options: { marginTop: spacing.xs },
  row: { flexDirection: "row" },
  days: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.lg },
  dayBox: { flexBasis: "21%", flexGrow: 1, minHeight: 48, borderRadius: radius.md, backgroundColor: colors.field, alignItems: "center", justifyContent: "center" },
  dayOn: { backgroundColor: colors.ink },
});
