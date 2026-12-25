import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { ViewStyle } from "react-native";
import { router } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { usePull } from "../staff-days/data";
import { CardBox, Face, Line, Section, StepBar, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { byId, groupOf, monthAndYear, sameNames, underName, usePayScope } from "./data";
import type { PayPerson, PaySlip } from "./data";
import { ZERO, monthsOfYear, paise, rupees, sum } from "./logic";
import { MoneyEnd } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { YearBar } from "./year-bar";

const t = c.year;
const BAR = 84;
const PAID = colors.area.homework.fg;
/** The same violet, let through: the part of a month that isn't paid. */
const LIGHT = "rgba(105, 65, 198, 0.32)";
const netOf = (rows: readonly PaySlip[]) => sum(rows.map((s) => s.net));
const openMonth = (month: string) => router.push({ pathname: "/payroll", params: { month } });

/** Twelve months don't fit across a phone as figures: a bar each, the chosen one in words, then people (frame 54). */
export function PayYearScreen() {
  return <PayrollReady title={t.title}>{(info) => <Year info={info} />}</PayrollReady>;
}

function Year({ info }: { info: PayReady }) {
  const { scope } = usePayScope();
  const [year, setYear] = useState<number>();
  const [picked, setPicked] = useState<string>();
  const page = trpc.payroll.home.useQuery({ ...scope, year }, { placeholderData: (prev) => prev });
  const pull = usePull(page.refetch);
  const data = page.data;
  const people = byId(data?.people ?? []);
  const slips = data?.slips ?? [];
  const draft = data?.draft && monthsOfYear(data.year).includes(data.draft.month) ? data.draft : null;
  const months = data
    ? monthsOfYear(data.year).map((month) => {
        const mine = slips.filter((s) => s.month === month);
        const isDraft = !mine.length && draft?.month === month;
        return { month, slips: mine, isDraft, net: isDraft ? paise(draft.net) : netOf(mine), left: sum(mine.map((s) => s.left)) };
      })
    : [];
  const top = months.reduce((n, m) => (m.net > n ? m.net : n), 1n);
  const { firstMonth } = info.settings;
  // Only months with pay can be chosen. The latest one that is final comes first.
  const choices = months.filter((m) => m.slips.length || m.isDraft);
  const chosen = choices.find((m) => m.month === picked) ?? [...choices].reverse().find((m) => !m.isDraft) ?? choices[0];
  const at = chosen ? choices.indexOf(chosen) : -1;
  const step = (by: number) => {
    const to = choices[at + by];
    return to ? () => setPicked(to.month) : null;
  };
  const someDue = months.some((m) => m.left > ZERO);
  const rows = [...new Set(slips.map((s) => s.staffId))]
    .map((id) => ({ person: people.get(id), slips: slips.filter((s) => s.staffId === id) }))
    .filter((r) => r.person)
    .sort((a, b) => a.person!.name.localeCompare(b.person!.name));

  const twins = sameNames(rows.map((r): PayPerson => r.person!));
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
                const before = m.month < firstMonth && !m.slips.length;
                const height = m.net > ZERO ? Math.max(8, Number((m.net * BigInt(BAR)) / top)) : 3;
                const dueHeight = m.net > ZERO ? Math.min(height, Number((m.left * BigInt(height)) / m.net)) : 0;
                const on = m === chosen;
                return (
                  <Pressable key={m.month} tabIndex={-1} disabled={!m.slips.length && !m.isDraft} onPress={() => setPicked(m.month)} style={styles.barCol} testID={`year-bar-${m.month}`}>
                    <View style={[styles.barRoom, before ? styles.before : null]}>
                      {before ? null : m.isDraft ? (
                        <View style={[styles.bar, styles.barDraft, { height }]} />
                      ) : (
                        <View style={[styles.bar, { height }, m.slips.length ? null : styles.barNone]}>
                          <View style={[styles.barDue, { height: dueHeight }]} />
                          {m.slips.length ? <View style={[styles.grow, styles.barPaid]} /> : null}
                        </View>
                      )}
                    </View>
                    <View style={[styles.letter, on ? styles.letterOn : null]}>
                      <ThemedText variant="caption" style={styles.barWord} color={on ? colors.onAccent : before ? colors.chevron : colors.muted} allowFontScaling={false}>
                        {monthOnly(m.month).slice(0, 1)}
                      </ThemedText>
                    </View>
                  </Pressable>
                );
              })}
            </View>
            {someDue ? (
              <View style={styles.legend}>
                <Key text={c.status.paid} style={styles.barPaid} />
                <Key text={t.stillDue} style={styles.keyDue} />
              </View>
            ) : null}
            {months.some((m) => m.month < firstMonth) ? <ThemedText variant="meta" style={styles.began}>{t.began(monthOnly(firstMonth))}</ThemedText> : null}
          </CardBox>
          {chosen ? (
            <CardBox style={styles.gap}>
              {choices.length > 1 ? <StepBar label={monthAndYear(chosen.month)} previous={t.earlier} next={t.later} onPrevious={step(-1)} onNext={step(1)} /> : null}
              <Line
                last
                title={t.see(monthOnly(chosen.month))}
                sub={c.people(chosen.isDraft ? draft!.ready : chosen.slips.length)}
                right={<MoneyEnd amount={rupees(chosen.net)} word={chosen.isDraft ? t.draft : chosen.left === ZERO ? c.status.paid : t.due(rupees(chosen.left))} tone={!chosen.isDraft && chosen.left === ZERO ? colors.accentDeep : colors.tone.caution.fg} />}
                onPress={() => openMonth(chosen.month)}
                testID={chosen.isDraft ? "year-draft" : `year-${chosen.month}`}
              />
            </CardBox>
          ) : (
            <EmptyState icon="wallet" title={t.none} style={styles.gap} />
          )}
          {rows.length ? (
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
                      sub={[underName(r.person!, twins.has(r.person!.staffId)), t.count(r.slips.length), unpaid ? t.unpaid(unpaid) : null].filter(Boolean).join(" · ")}
                      right={<MoneyEnd amount={rupees(netOf(r.slips))} word={left === ZERO ? null : left === netOf(r.slips) ? t.nonePaid : t.due(rupees(left))} />}
                      onPress={() => router.push({ pathname: "/payroll/salary", params: { staffId: r.person!.staffId } })}
                      testID={`year-person-${r.person!.employeeCode}`}
                    />
                  );
                })}
              </CardBox>
            </Section>
          ) : null}
        </>
      )}
    </ScreenFrame>
  );
}

function Key({ text, style }: { text: string; style: ViewStyle }) {
  return (
    <View style={styles.key}>
      <View style={[styles.dot, style]} />
      <ThemedText variant="meta">{text}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { gap: spacing.md },
  grow: { flex: 1 },
  gap: { marginTop: spacing.md },
  chart: { padding: spacing.lg, gap: 2, marginTop: spacing.sm },
  total: { fontSize: 28, letterSpacing: -0.8 },
  bars: { flexDirection: "row", marginTop: spacing.md },
  barCol: { flex: 1, alignItems: "center", gap: spacing.xs },
  barRoom: { height: BAR, alignSelf: "stretch", justifyContent: "flex-end", paddingHorizontal: 3 },
  before: { backgroundColor: colors.field },
  bar: { borderRadius: 4, overflow: "hidden" },
  barNone: { backgroundColor: "#E3E6EC" },
  barPaid: { backgroundColor: PAID },
  barDue: { backgroundColor: LIGHT },
  barDraft: { borderWidth: 1.5, borderStyle: "dashed", borderColor: PAID },
  letter: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  letterOn: { backgroundColor: colors.ink },
  barWord: { fontSize: 10 },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.lg, marginTop: spacing.sm },
  key: { flexDirection: "row", alignItems: "center", gap: 6 },
  keyDue: { backgroundColor: LIGHT },
  dot: { width: 10, height: 10, borderRadius: 3 },
  began: { marginTop: spacing.sm },
});
