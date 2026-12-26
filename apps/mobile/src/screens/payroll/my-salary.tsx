import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, usePull } from "../staff-days/data";
import { CardBox, Hint, Line, Refusal, Section, Sheet, SmallButton, Tile, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { monthAndYear, useDocument, usePayScope } from "./data";
import type { MySalary } from "./data";
import { ZERO, noteLine, paise, rupees } from "./logic";
import { AmountGo, MoneyEnd, Amount } from "./parts";
import { SlipLines } from "./slip";

const t = c.mine;
type MyMonth = MySalary["months"][number];
const dueWord = colors.tone.caution.fg;

const noteOf = (m: MyMonth) => {
  const s = m.slip;
  if (!s) return t.notReady;
  return noteLine([s.payKind === "daily" ? c.days(s.days) : null, paise(s.advance) > ZERO ? c.advanceBack : null, s.changeReason]) ?? t.full;
};
const counted = (m: MyMonth) => m.payments.filter((p) => !p.cancelled);

/** A person's own pay, newest month first. Read only, and never anyone else's (frames 58 and 59). */
export function MySalaryScreen() {
  const { scope, here } = usePayScope();
  const mine = { organizationId: scope.organizationId };
  const page = trpc.payroll.my.slips.useQuery(mine, { enabled: here });
  const pull = usePull(page.refetch);
  const utils = trpc.useUtils();
  const doc = useDocument();
  const [open, setOpen] = useState<MyMonth | null>(null);
  const months = page.data?.months ?? [];
  const first = months.find((m) => m.slip);
  const rest = months.filter((m) => m !== first);
  const advance = paise(page.data?.advanceOwed);
  const old = paise(page.data?.oldDue);
  const load = (m: MyMonth) => utils.payroll.my.print.fetch({ ...mine, slipId: m.slip!.id });

  return (
    <ScreenFrame title={t.title} titleInTopRow compactTitle backAccessibilityLabel={c.back} {...pull}>
      {page.isPending ? (
        <View style={styles.loading}>
          <Skeleton height={190} />
          <Skeleton height={240} />
        </View>
      ) : page.error ? (
        <ErrorCard cause={page.error} onRetry={() => void page.refetch()} />
      ) : !months.length && advance === ZERO && old === ZERO ? (
        <EmptyState icon="wallet" title={t.none} message={t.noneSub} />
      ) : (
        <>
          {first?.slip ? <Newest month={first} onOpen={() => setOpen(first)} /> : null}
          {advance > ZERO || old > ZERO ? (
            <CardBox style={styles.gap}>
              {old > ZERO ? <Line last={advance === ZERO} title={t.old} sub={t.oldSub} right={<MoneyEnd amount={rupees(old)} />} /> : null}
              {advance > ZERO ? <Line last title={t.advance} sub={t.advanceSub} right={<MoneyEnd amount={rupees(advance)} />} /> : null}
            </CardBox>
          ) : null}
          {rest.length ? (
            <Section title={t.other}>
              <CardBox>
                {rest.map((m, i) => (
                  <Line
                    key={m.month}
                    last={i === rest.length - 1}
                    leading={<Tile icon={m.slip ? "document" : "clock"} hue={colors.tone.neutral} />}
                    title={monthAndYear(m.month)}
                    sub={noteOf(m)}
                    right={m.slip ? <MoneyEnd amount={rupees(m.slip.net)} word={paise(m.slip.left) <= ZERO ? null : paise(m.slip.paid) > ZERO ? c.status.part(rupees(m.slip.left)) : t.notPaid} tone={dueWord} /> : null}
                    onPress={m.slip ? () => setOpen(m) : undefined}
                    testID={`my-${m.month}`}
                  />
                ))}
              </CardBox>
            </Section>
          ) : null}
          <Hint>{t.foot}</Hint>
        </>
      )}
      {open?.slip ? (
        <Sheet title={monthAndYear(open.month)} sub={c.slip.title} onClose={() => setOpen(null)} testID="my-slip">
          <SlipLines slip={open.slip} />
          {counted(open).map((p) => (
            <ThemedText key={p.id} variant="meta" style={styles.paid}>
              {`${rupees(p.amount)} · ${t.paidOn(dayShort(p.paidOn), c.modeShort[p.mode].toLowerCase())}`}
            </ThemedText>
          ))}
          <View style={styles.acts}>
            <SmallButton title={c.slip.share} icon="share" disabled={doc.busy !== null} onPress={() => void doc.run("share", () => load(open), `${c.slip.title}, ${monthAndYear(open.month)}`)} testID="my-share" />
            <SmallButton title={c.slip.print} icon="print" disabled={doc.busy !== null} onPress={() => void doc.run("print", () => load(open), "")} testID="my-print" />
          </View>
          <Refusal text={doc.error} />
        </Sheet>
      ) : null}
    </ScreenFrame>
  );
}

function Newest({ month, onOpen }: { month: MyMonth; onOpen: () => void }) {
  const slip = month.slip!;
  const payments = counted(month);
  const last = payments[0];
  const partly = paise(slip.paid) > ZERO && paise(slip.left) > ZERO;
  const nonePaid = paise(slip.paid) <= ZERO && paise(slip.left) > ZERO;
  return (
    <Amount
      label={`${monthOnly(month.month)} pay`}
      value={rupees(slip.net)}
      sub={[noteOf(month), paise(slip.left) <= ZERO && last ? t.paidOn(dayShort(last.paidOn), c.modeShort[last.mode].toLowerCase()) : nonePaid ? t.notPaid : null].filter(Boolean).join(" · ")}
      rows={
        partly
          ? [
              { key: "paid", value: rupees(slip.paid), label: t.paid },
              { key: "left", value: rupees(slip.left), label: t.toCome, tone: "due" },
            ]
          : []
      }
      testID="my-newest"
    >
      <AmountGo title={t.open} onPress={onOpen} testID="my-open" />
    </Amount>
  );
}

const styles = StyleSheet.create({
  loading: { gap: spacing.md },
  gap: { marginTop: spacing.md },
  paid: { marginTop: spacing.sm },
  acts: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg },
});
