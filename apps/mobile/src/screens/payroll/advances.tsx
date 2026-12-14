import { useState } from "react";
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
import { AdvanceSheet, advanceLine } from "./advance-sheet";
import { payrollCopy as c } from "./copy";
import { byId, groupOf, usePayScope } from "./data";
import type { PayAdvance } from "./data";
import { ZERO, paise, rupees, sum } from "./logic";
import { MoneyEnd, MoneyHero } from "./parts";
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
  const list = (rows: readonly PayAdvance[]) => (
    <CardBox>
      {rows.map((a, i) => {
        const p = people.get(a.staffId);
        return (
          <Line
            key={a.id}
            last={i === rows.length - 1}
            leading={<Face name={p?.name ?? "?"} group={p ? groupOf(p) : "office"} />}
            title={p?.name ?? ""}
            sub={advanceLine(a)}
            right={<MoneyEnd amount={rupees(paise(a.owed) > ZERO ? a.owed : a.amount)} />}
            onPress={() => setOpen(a)}
            testID={`advance-${p?.employeeCode}`}
          />
        );
      })}
    </CardBox>
  );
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
              <MoneyHero kicker={t.hero} value={rupees(sum(owing.map((a) => a.owed)))} sub={t.heroSub(new Set(owing.map((a) => a.staffId)).size)} />
              <Section title={t.open}>{list(owing)}</Section>
            </>
          ) : (
            <EmptyState icon="fees" title={t.emptyTitle} message={t.emptySub} />
          )}
          {done.length ? <Section title={t.done}>{list(done)}</Section> : null}
        </>
      )}
      {open && person ? <AdvanceSheet advance={open} person={person} today={info.today} nextMonth={page.data?.nextMonth ?? info.nextMonth.month} onClose={() => setOpen(null)} /> : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({ loading: { gap: spacing.md } });
