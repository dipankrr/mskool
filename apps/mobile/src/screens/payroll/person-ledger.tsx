import { useState } from "react";
import { StyleSheet } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, firstName, usePull } from "../staff-days/data";
import { CardBox, Figures, Hint, Line, Refusal, Section } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { useDocument, usePayScope } from "./data";
import { ZERO, paise, rupees } from "./logic";
import { lineAmount, lineLabel } from "./ledger-words";
import { MoneyEnd } from "./parts";
import { PayrollReady } from "./ready";
import { YearBar } from "./year-bar";

const t = c.ledger;

/** One person's ledger, newest first, with what was due after each line (frame 48). */
export function PersonLedgerScreen() {
  return <PayrollReady title={t.title}>{() => <PersonLedger />}</PayrollReady>;
}

function PersonLedger() {
  const { scope } = usePayScope();
  const { staffId } = useLocalSearchParams<{ staffId: string }>();
  const [year, setYear] = useState<number>();
  const page = trpc.payroll.ledger.lines.useQuery({ ...scope, staffId, year, pageSize: 500 }, { placeholderData: (prev) => prev });
  const pull = usePull(page.refetch);
  const utils = trpc.useUtils();
  const doc = useDocument();
  const data = page.data;
  const person = data?.people.find((p) => p.staffId === staffId);
  // The server adds up from the oldest; the phone reads from the newest (frame 48).
  const lines = [...(data?.lines ?? [])].reverse();
  const opening = data?.opening && (paise(data.opening.due) !== ZERO || paise(data.opening.advance) !== ZERO) ? data.opening : null;

  return (
    <ScreenFrame
      title={person?.name ?? t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      action={data ? { label: t.share, icon: "share", iconOnly: true, onPress: () => void doc.run("share", () => utils.payroll.print.ledger.fetch({ ...scope, staffId, year: data.year }), `${firstName(person?.name ?? "")}, ${t.title}`), testID: "share-ledger" } : undefined}
      {...pull}
    >
      <Refusal text={doc.error} />
      {!data ? (
        page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : <Skeleton height={460} />
      ) : (
        <>
          <YearBar year={data.year} years={data.years} onYear={setYear} />
          <Figures
            items={[
              { key: "due", value: rupees(data.totals.due), label: t.dueNow, tone: paise(data.totals.due) > ZERO ? colors.tone.caution.fg : colors.muted },
              { key: "advance", value: rupees(data.totals.advance), label: t.advance, tone: paise(data.totals.advance) === ZERO ? colors.muted : undefined },
            ]}
          />
          <CardBox style={styles.link}>
            <Line last title={t.openSalary} onPress={() => router.push({ pathname: "/payroll/salary", params: { staffId } })} testID="open-salary" />
          </CardBox>
          <Section title={t.every}>
            {lines.length || opening ? (
              <CardBox>
                {lines.map((l, i) => {
                  const a = lineAmount(l);
                  return (
                    <Line
                      key={l.id}
                      last={i === lines.length - 1 && !opening}
                      leading={
                        <ThemedText variant="meta" style={styles.day}>
                          {dayShort(l.date)}
                        </ThemedText>
                      }
                      lines={2}
                      title={lineLabel(l)}
                      sub={l.note}
                      right={<MoneyEnd amount={a.text} word={l.due === null ? null : t.dueAfter(rupees(l.due))} />}
                    />
                  );
                })}
                {opening ? <Line last title={t.brought} sub={paise(opening.advance) !== ZERO ? `${t.advance} ${rupees(opening.advance)}` : null} right={<MoneyEnd amount={t.dueAfter(rupees(opening.due))} />} /> : null}
              </CardBox>
            ) : (
              <EmptyState icon="wallet" title={t.empty} />
            )}
          </Section>
          <Hint>{t.foot}</Hint>
        </>
      )}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({ day: { width: 48 }, link: { marginTop: spacing.md } });
