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
import { CardBox, Face, Field, Hint, Line, Pills } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { byId, groupOf, jobLine, usePayScope } from "./data";
import { ZERO, paise, rupees } from "./logic";
import { MoneyEnd, MoneyHero } from "./parts";
import { PayrollReady } from "./ready";

const t = c.salaries;

/** What everyone gets. Tap a person for their history, or to change it. */
export function SalariesScreen() {
  return <PayrollReady title={t.title}>{() => <Salaries />}</PayrollReady>;
}

function Salaries() {
  const { scope } = usePayScope();
  const page = trpc.payroll.salaries.useQuery(scope);
  const pull = usePull(page.refetch);
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<"all" | "unset">("all");
  const current = byId(page.data?.current ?? []);
  const upcoming = byId(page.data?.upcoming ?? []);
  const people = (page.data?.people ?? []).filter((p) => !p.leftOn);
  const unset = people.filter((p) => !current.has(p.staffId) && !upcoming.has(p.staffId));
  const shown = (show === "unset" && unset.length ? unset : people).filter((p) => matches(p, query));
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
          <MoneyHero kicker={t.total} value={rupees(monthly)} sub={daily ? t.daily : c.people(people.length - unset.length)} />
          {people.length > 8 ? <Field label={t.find} value={query} onChangeText={setQuery} autoCorrect={false} testID="find-salary" /> : null}
          {unset.length ? (
            <View style={styles.gap}>
              <Pills
                value={show}
                onChange={setShow}
                options={[
                  { value: "all", label: t.all(people.length) },
                  { value: "unset", label: t.notSet(unset.length) },
                ]}
                testIDPrefix="show"
              />
            </View>
          ) : null}
          {shown.length ? (
            <CardBox style={styles.gap}>
              {shown.map((p, i) => {
                const s = current.get(p.staffId);
                const next = upcoming.get(p.staffId);
                return (
                  <Line
                    key={p.staffId}
                    last={i === shown.length - 1}
                    leading={<Face name={p.name} group={groupOf(p)} />}
                    title={p.name}
                    sub={next ? t.from(rupees(next.amount), dayShort(next.effectiveFrom)) : jobLine(p)}
                    subTone={next ? colors.accentDeep : undefined}
                    right={
                      s && s.payKind !== "none" ? (
                        <MoneyEnd amount={rupees(s.amount)} word={s.payKind === "daily" ? t.aDay : null} />
                      ) : (
                        <ThemedText variant="meta" color={s || next ? undefined : colors.tone.caution.fg}>
                          {s ? t.notPaid : next ? "" : t.none}
                        </ThemedText>
                      )
                    }
                    onPress={() => router.push({ pathname: "/payroll/salary", params: { staffId: p.staffId } })}
                    testID={`salary-${p.employeeCode}`}
                  />
                );
              })}
            </CardBox>
          ) : query ? (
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
