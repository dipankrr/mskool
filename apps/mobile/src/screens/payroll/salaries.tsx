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
import { spacing } from "../../theme/tokens";
import { dayShort, matches, usePull } from "../staff-days/data";
import { CardBox, Face, Hint, Line, Section } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { byId, groupOf, sameNames, underName, usePayScope } from "./data";
import type { PayPerson } from "./data";
import { ZERO, paise, rupees } from "./logic";
import { FIND_FROM, Find, MoneyEnd, Amount } from "./parts";
import { PayrollReady } from "./ready";

const t = c.salaries;

/** What everyone gets. Tap a person for their history, or to change it. */
export function SalariesScreen() {
  return <PayrollReady title={t.title}>{() => <Salaries />}</PayrollReady>;
}

function Salaries() {
  const { scope, can, isLocked } = usePayScope();
  const page = trpc.payroll.salaries.useQuery(scope);
  const pull = usePull(page.refetch);
  const [query, setQuery] = useState("");
  const current = byId(page.data?.current ?? []);
  const upcoming = byId(page.data?.upcoming ?? []);
  const people = (page.data?.people ?? []).filter((p) => !p.leftOn);
  const unset = people.filter((p) => !current.has(p.staffId) && !upcoming.has(p.staffId));
  const toSet = unset.filter((p) => matches(p, query));
  const shown = people.filter((p) => !unset.includes(p) && matches(p, query));
  const twins = sameNames(people);
  const under = (p: PayPerson) => underName(p, twins.has(p.staffId));
  const canSet = (p: PayPerson) => can.manage && !isLocked(p);
  const monthly = people.reduce((n, p) => {
    const s = current.get(p.staffId);
    return s?.payKind === "monthly" ? n + paise(s.amount) : n;
  }, ZERO);
  const daily = people.some((p) => current.get(p.staffId)?.payKind === "daily");

  return (
    <ScreenFrame title={t.title} titleInTopRow compactTitle backAccessibilityLabel={c.back} {...pull}>
      {!page.data ? (
        page.error ? (
          <ErrorCard cause={page.error} onRetry={() => void page.refetch()} />
        ) : (
          <View style={styles.loading}>
            <Skeleton height={110} />
            <Skeleton height={420} />
          </View>
        )
      ) : (
        <>
          <Amount label={t.total} value={rupees(monthly)} sub={daily ? t.daily : c.people(people.length - unset.length)} />
          {people.length > FIND_FROM ? <Find value={query} onChange={setQuery} testID="find-salary" /> : null}
          {toSet.length ? (
            <Section title={t.unset} right={String(toSet.length)}>
              <CardBox>
                {toSet.map((p, i) => (
                  <Line
                    key={p.staffId}
                    last={i === toSet.length - 1}
                    leading={<Face name={p.name} group={groupOf(p)} />}
                    title={p.name}
                    sub={under(p)}
                    right={
                      canSet(p) ? (
                        <ThemedText variant="bodyStrong" color={colors.accentDeep}>
                          {c.salary.set}
                        </ThemedText>
                      ) : undefined
                    }
                    onPress={() => router.push({ pathname: canSet(p) ? "/payroll/salary-form" : "/payroll/salary", params: { staffId: p.staffId } })}
                    testID={`salary-${p.employeeCode}`}
                  />
                ))}
              </CardBox>
            </Section>
          ) : null}
          {shown.length ? (
            <Section title={t.isSet} style={toSet.length ? null : styles.gap}>
              <CardBox>
                {shown.map((p, i) => {
                  const s = current.get(p.staffId);
                  const next = upcoming.get(p.staffId);
                  return (
                    <Line
                      key={p.staffId}
                      last={i === shown.length - 1}
                      leading={<Face name={p.name} group={groupOf(p)} />}
                      title={p.name}
                      sub={[under(p), next ? t.from(rupees(next.amount), dayShort(next.effectiveFrom)) : null].filter(Boolean).join(" · ")}
                      subTone={next ? colors.accentDeep : undefined}
                      right={s && s.payKind !== "none" ? <MoneyEnd amount={rupees(s.amount)} word={s.payKind === "daily" ? t.aDay : null} /> : s ? <ThemedText variant="meta">{t.notPaid}</ThemedText> : undefined}
                      onPress={() => router.push({ pathname: "/payroll/salary", params: { staffId: p.staffId } })}
                      testID={`salary-${p.employeeCode}`}
                    />
                  );
                })}
              </CardBox>
            </Section>
          ) : toSet.length ? null : query ? (
            <Hint>{t.noMatch}</Hint>
          ) : (
            <EmptyState icon="person" title={c.setup.noStaff} message={c.setup.noStaffSub} style={styles.gap} />
          )}
        </>
      )}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({ loading: { gap: spacing.md }, gap: { marginTop: spacing.md } });
