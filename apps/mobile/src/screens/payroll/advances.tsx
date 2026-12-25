import { Fragment, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { trpc } from "../../lib/trpc";
import { spacing } from "../../theme/tokens";
import { usePull } from "../staff-days/data";
import { CardBox, Face, Line, Section } from "../staff-days/ui";
import { AdvanceProgress, AdvanceSheet, advanceLine, givenLine } from "./advance-sheet";
import { payrollCopy as c } from "./copy";
import { byId, groupOf, sameNames, underName, usePayScope } from "./data";
import type { PayAdvance, PayPerson } from "./data";
import { ZERO, paise, rupees, sum } from "./logic";
import { MoneyEnd, Amount, Under, perPerson } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";

const t = c.advances;

/** Money staff still owe, and what each gives back a month. */
export function AdvancesScreen() {
  return <PayrollReady title={t.title}>{(info) => <Advances info={info} />}</PayrollReady>;
}

function Advances({ info }: { info: PayReady }) {
  const { scope, can } = usePayScope();
  const page = trpc.payroll.advances.useQuery(scope);
  const pull = usePull(page.refetch);
  const [open, setOpen] = useState<PayAdvance | null>(null);
  const people = byId(page.data?.people ?? []);
  const all = page.data?.advances ?? [];
  const owing = all.filter((a) => paise(a.owed) > ZERO);
  const done = all.filter((a) => paise(a.owed) <= ZERO);
  const person = open ? people.get(open.staffId) : undefined;
  const groups = perPerson(owing);
  const twins = sameNames(perPerson(all).flatMap((g): PayPerson | never[] => people.get(g.staffId) ?? []));
  const under = (p: PayPerson | undefined) => (p ? underName(p, twins.has(p.staffId)) : null);
  const nextMonth = page.data?.nextMonth ?? info.nextMonth.month;
  return (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      action={can.manage ? { label: t.give, icon: "add", iconOnly: true, onPress: () => router.push("/payroll/advance-form"), testID: "give-advance" } : undefined}
      {...pull}
    >
      {!page.data ? (
        page.error ? (
          <ErrorCard cause={page.error} onRetry={() => void page.refetch()} />
        ) : (
          <View style={styles.loading}>
            <Skeleton height={120} />
            <Skeleton height={220} />
          </View>
        )
      ) : (
        <>
          {owing.length ? (
            <>
              <Amount label={t.hero} value={rupees(sum(owing.map((a) => a.owed)))} sub={t.heroSub(new Set(owing.map((a) => a.staffId)).size)} />
              <Section title={t.open}>
                <CardBox>
                  {groups.map((g, n) => {
                    const p = people.get(g.staffId);
                    const many = g.rows.length > 1;
                    const face = <Face name={p?.name ?? "?"} group={p ? groupOf(p) : "office"} />;
                    return (
                      <Fragment key={g.staffId}>
                        {many ? <Line leading={face} title={p?.name ?? ""} sub={[under(p), t.count(g.rows.length)].filter(Boolean).join(" · ")} right={<MoneyEnd amount={rupees(sum(g.rows.map((a) => a.owed)))} />} /> : null}
                        {g.rows.map((a, i) => (
                          <Line
                            key={a.id}
                            last={n === groups.length - 1 && i === g.rows.length - 1}
                            leading={many ? <Under /> : face}
                            title={many ? givenLine(a) : (p?.name ?? "")}
                            sub={many ? null : under(p)}
                            lines={many ? 2 : 1}
                            below={<AdvanceProgress advance={a} nextMonth={p?.leftOn ? null : nextMonth} />}
                            right={<MoneyEnd amount={rupees(a.owed)} />}
                            onPress={() => setOpen(a)}
                            testID={`advance-${p?.employeeCode}`}
                          />
                        ))}
                      </Fragment>
                    );
                  })}
                </CardBox>
              </Section>
            </>
          ) : (
            <EmptyState icon="fees" title={t.emptyTitle} message={t.emptySub} />
          )}
          {done.length ? (
            <Section title={t.done}>
              <CardBox>
                {done.map((a, i) => {
                  const p = people.get(a.staffId);
                  return (
                    <Line
                      key={a.id}
                      last={i === done.length - 1}
                      leading={<Face name={p?.name ?? "?"} group={p ? groupOf(p) : "office"} />}
                      title={p?.name ?? ""}
                      sub={[under(p), advanceLine(a)].filter(Boolean).join(" · ")}
                      right={<MoneyEnd amount={rupees(a.amount)} />}
                      onPress={() => setOpen(a)}
                      testID={`advance-${p?.employeeCode}`}
                    />
                  );
                })}
              </CardBox>
            </Section>
          ) : null}
        </>
      )}
      {open && person ? <AdvanceSheet advance={open} person={person} today={info.today} nextMonth={nextMonth} onClose={() => setOpen(null)} /> : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({ loading: { gap: spacing.md } });
