import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { usePermissions } from "../../hooks/use-permissions";
import { roleLabel } from "../../lib/labels";
import { trpc } from "../../lib/trpc";
import { spacing } from "../../theme/tokens";
import { dayShort, useSave } from "../staff-days/data";
import { Big, CardBox, Face, Hint, Line, Option, Pills, Refusal, Section, SmallButton, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { monthAndYear, usePayScope } from "./data";
import { DueDay, readDay } from "./due-day";
import { dueDate, noteLine, shiftMonth } from "./logic";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";

const t = c.settings;

export function PaySettingsScreen() {
  return <PayrollReady title={t.title}>{(info) => <Settings info={info} />}</PayrollReady>;
}

function Settings({ info }: { info: PayReady }) {
  const { scope, can } = usePayScope();
  const { has } = usePermissions();
  const access = trpc.payroll.access.useQuery(scope);
  const update = trpc.payroll.updateSettings.useMutation();
  const { pending, error, save } = useSave();
  const [day, setDay] = useState(String(info.settings.dueDay));
  const [first, setFirst] = useState(info.settings.firstMonth);
  const n = readDay(day);
  const now = info.today.slice(0, 7);
  const firsts = [...new Set([info.settings.firstMonth, shiftMonth(now, -1), now, shiftMonth(now, 1)])].sort();
  const changed = n !== info.settings.dueDay || first !== info.settings.firstMonth;
  const next = info.latestMonth ? info.nextMonth.month : first;

  return (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      footer={changed && can.manage ? <Big title={c.save} loading={pending} disabled={n === null} onPress={() => void save(() => update.mutateAsync({ ...scope, dueDay: n!, ...(first !== info.settings.firstMonth ? { firstMonth: first } : {}) }))} testID="pay-settings-save" /> : undefined}
    >
      <Section title={t.how} style={styles.top}>
        <View style={styles.options}>
          <Option title={t.track} sub={t.trackSub} on onPress={() => undefined} />
          <Option title={t.full} sub={t.fullSub} on={false} disabled onPress={() => undefined} />
        </View>
      </Section>
      <Section title={t.day}>
        {can.manage ? <DueDay value={day} onChange={setDay} /> : null}
        {n === null ? null : <Hint>{t.daySub(monthOnly(next), dayShort(dueDate(next, n)))}</Hint>}
      </Section>
      <Section title={t.first}>
        {info.latestMonth || !can.manage ? (
          <>
            <CardBox>
              <Line last title={monthAndYear(info.settings.firstMonth)} />
            </CardBox>
            <Hint>{t.firstLocked}</Hint>
          </>
        ) : (
          <Pills scroll value={first} onChange={setFirst} options={firsts.map((m) => ({ value: m, label: monthOnly(m) }))} testIDPrefix="first" />
        )}
      </Section>
      <Refusal text={error} />
      <Section title={t.who}>
        {access.data ? (
          <CardBox>
            {access.data.map((a, i) => (
              <Line key={`${a.name}|${a.role}`} last={i === access.data.length - 1} leading={<Face name={a.name} group="office" />} title={a.name} lines={1} sub={`${roleLabel(a.role)}. ${noteLine((["read", "manage", "pay"] as const).map((k) => (a[k] ? t.can[k] : null))) ?? ""}`} />
            ))}
          </CardBox>
        ) : access.error ? (
          <ErrorCard cause={access.error} onRetry={() => void access.refetch()} />
        ) : (
          <Skeleton height={140} />
        )}
        <Hint>{t.whoNote}</Hint>
        {has("role_permission:read") ? (
          <View style={styles.link}>
            <SmallButton title={t.openRoles} onPress={() => router.push("/roles")} testID="open-roles" />
          </View>
        ) : null}
      </Section>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({ top: { marginTop: 0 }, options: { gap: spacing.sm }, link: { alignItems: "flex-start", marginTop: spacing.md } });
