import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { usePull } from "../staff-days/data";
import { CardBox, Face, Hint, Line, Section, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { byId, groupOf, usePayScope } from "./data";
import type { PaySlip } from "./data";
import { ZERO, monthsOfYear, rupees, sum } from "./logic";
import { MoneyEnd } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { YearBar } from "./year-bar";

const t = c.year;
const BAR = 84;

/** Twelve months don't fit across a phone, so it is months first, then people (frame 54). */
export function PayYearScreen() {
  return <PayrollReady title={t.title}>{(info) => <Year info={info} />}</PayrollReady>;
}

function Year({ info }: { info: PayReady }) {
  const { scope } = usePayScope();
  const [year, setYear] = useState<number>();
  const page = trpc.payroll.home.useQuery({ ...scope, year }, { placeholderData: (prev) => prev });
  const pull = usePull(page.refetch);
  const data = page.data;
  const people = byId(data?.people ?? []);
  const slips = data?.slips ?? [];
  const months = data ? monthsOfYear(data.year).map((month) => ({ month, slips: slips.filter((s) => s.month === month) })) : [];
  const netOf = (rows: readonly PaySlip[]) => sum(rows.map((s) => s.net));
  const top = months.reduce((n, m) => (netOf(m.slips) > n ? netOf(m.slips) : n), 1n);
  const draft = data?.draft && monthsOfYear(data.year).includes(data.draft.month) ? data.draft : null;
  const added = months.filter((m) => m.slips.length).reverse();
  const rows = [...new Set(slips.map((s) => s.staffId))]
    .map((id) => ({ person: people.get(id), slips: slips.filter((s) => s.staffId === id) }))
    .filter((r) => r.person)
    .sort((a, b) => a.person!.name.localeCompare(b.person!.name));

  return (
    <ScreenFrame title={t.title} titleInTopRow compactTitle backAccessibilityLabel={c.back} {...pull}>
      {!data ? (
        page.error ? (
          <ErrorCard cause={page.error} onRetry={() => void page.refetch()} />
        ) : (
          <View style={styles.loading}>
            <Skeleton height={200} />
            <Skeleton height={260} />
          </View>
        )
      ) : (
        <>
          <YearBar year={data.year} years={data.years} onYear={setYear} />
          <CardBox style={styles.chart}>
            <ThemedText variant="meta">{`${t.net}, ${t.span(data.year)}`}</ThemedText>
            <ThemedText variant="numeric" style={styles.total}>
              {rupees(netOf(slips))}
            </ThemedText>
            <View style={styles.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {months.map((m) => {
                const net = netOf(m.slips);
                return (
                  <View key={m.month} style={styles.barCol}>
                    <View style={styles.barRoom}>
                      <View style={[styles.bar, net > ZERO ? { height: Math.max(8, Number((net * BigInt(BAR)) / top)), backgroundColor: colors.area.homework.fg } : null]} />
                    </View>
                    <ThemedText variant="caption" style={styles.barWord} maxFontSizeMultiplier={1}>
                      {monthOnly(m.month).slice(0, 1)}
                    </ThemedText>
                  </View>
                );
              })}
            </View>
          </CardBox>
          {draft ? (
            <CardBox style={styles.gap}>
              <Line last title={monthOnly(draft.month)} sub={t.monthSub(draft.ready)} right={<MoneyEnd amount={rupees(draft.net)} word={t.draft} tone={colors.tone.caution.fg} />} onPress={() => router.push({ pathname: "/payroll", params: { month: draft.month } })} testID="year-draft" />
            </CardBox>
          ) : null}
          {added.length ? (
            <>
              <CardBox style={styles.gap}>
                {added.map((m, i) => {
                  const left = sum(m.slips.map((s) => s.left));
                  const latest = m.month === info.latestMonth;
                  return (
                    <Line
                      key={m.month}
                      last={i === added.length - 1}
                      title={monthOnly(m.month)}
                      sub={t.monthSub(m.slips.length)}
                      right={<MoneyEnd amount={rupees(netOf(m.slips))} word={left === ZERO ? c.status.paid : latest && left === netOf(m.slips) ? c.status.toPay : t.due(rupees(left))} tone={left === ZERO ? colors.accentDeep : colors.tone.caution.fg} />}
                      onPress={() => router.push({ pathname: "/payroll", params: { month: m.month } })}
                      testID={`year-${m.month}`}
                    />
                  );
                })}
              </CardBox>
              {monthsOfYear(data.year).includes(info.settings.firstMonth) && info.settings.firstMonth !== `${data.year}-04` ? <Hint>{t.began(monthOnly(info.settings.firstMonth))}</Hint> : null}
              <Section title={t.byPerson}>
                <CardBox>
                  {rows.map((r, i) => {
                    const left = sum(r.slips.map((s) => s.left));
                    const unpaid = r.slips.reduce((n, s) => n + (s.detail?.unpaid ?? 0), 0);
                    return (
                      <Line
                        key={r.person!.staffId}
                        last={i === rows.length - 1}
                        leading={<Face name={r.person!.name} group={groupOf(r.person!)} />}
                        title={r.person!.name}
                        sub={[t.count(r.slips.length), unpaid ? t.unpaid(unpaid) : null].filter(Boolean).join(" · ")}
                        right={<MoneyEnd amount={rupees(netOf(r.slips))} word={left > ZERO ? t.due(rupees(left)) : null} tone={colors.tone.caution.fg} />}
                        onPress={() => router.push({ pathname: "/payroll/salary", params: { staffId: r.person!.staffId } })}
                        testID={`year-person-${r.person!.employeeCode}`}
                      />
                    );
                  })}
                </CardBox>
              </Section>
            </>
          ) : draft ? null : (
            <EmptyState icon="wallet" title={t.none} style={styles.gap} />
          )}
        </>
      )}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  loading: { gap: spacing.md },
  gap: { marginTop: spacing.md },
  chart: { padding: spacing.lg, gap: 2, marginTop: spacing.sm },
  total: { fontSize: 28, letterSpacing: -0.8 },
  bars: { flexDirection: "row", gap: 5, marginTop: spacing.md },
  barCol: { flex: 1, alignItems: "center", gap: 4 },
  barRoom: { height: BAR, alignSelf: "stretch", justifyContent: "flex-end" },
  bar: { height: 5, borderRadius: radius.sm / 2, backgroundColor: "#E3E6EC" },
  barWord: { color: colors.muted, fontSize: 10 },
});
