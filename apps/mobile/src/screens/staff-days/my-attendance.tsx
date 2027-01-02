import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { formatClock, todayIso } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { num, staffDaysCopy as c } from "./copy";
import { dayName, timeOf, usePull } from "./data";
import { describe } from "./logic";
import { leaveLine } from "./leave";
import { MonthGrid } from "./month-grid";
import type { GridDay } from "./month-grid";
import { Big, CardBox, Figures, Hint, Line, MonthBar, Section, Sheet } from "./ui";

const t = c.mine;

/** A staff member's own month and leave (frame 57). Nothing here can be changed, and no one else's shows. */
export function MyAttendanceScreen() {
  const { organizationId } = useActiveContext();
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [day, setDay] = useState<GridDay | null>(null);
  const page = trpc.staffAttendance.my.month.useQuery({ organizationId: organizationId ?? "", month }, { enabled: Boolean(organizationId) });
  const pull = usePull(page.refetch);
  const data = page.data;
  const limited = data?.types.filter((x) => !x.archived && x.kind !== "unpaid" && !x.everyDay && data.balances.some((b) => b.typeId === x.id && b.total !== null && (b.total > 0 || b.used > 0))) ?? [];
  const first = data ? [data.startsOn, data.joinedOn ?? data.startsOn].sort().at(-1)!.slice(0, 7) : null;
  const tapped = day ? data?.days.find((d) => d.date === day.date) : null;

  return (
    <ScreenFrame title={t.title} titleInTopRow compactTitle backAccessibilityLabel={c.back} {...pull}>
      {data === null ? (
        <EmptyState icon="calendar" title={t.notStaff} message={t.notStaffSub} />
      ) : (
        <>
          <MonthBar month={month} min={first} max={todayIso().slice(0, 7)} onChange={setMonth} />
          {!data ? (
            page.error ? (
              <ErrorCard cause={page.error} onRetry={() => void page.refetch()} style={styles.gap} />
            ) : (
              <View style={styles.loading}>
                <Skeleton height={66} />
                <Skeleton height={340} />
              </View>
            )
          ) : (
            <>
              <Figures
                style={styles.gap}
                items={[
                  { key: "in", value: num(data.totals.worked), label: t.in, tone: colors.accentDeep },
                  { key: "paid", value: num(data.totals.leave), label: t.paid },
                  { key: "unpaid", value: num(data.totals.unpaid), label: t.unpaid, tone: colors.tone.critical.fg },
                  { key: "late", value: data.totals.late, label: t.late, tone: colors.tone.caution.fg },
                ]}
              />
              <MonthGrid days={data.days} types={data.types} today={data.today} onDay={setDay} />
              <Section title={t.left}>
                {limited.length ? (
                  <CardBox>
                    {limited.map((x, i) => {
                      const b = data.balances.find((z) => z.typeId === x.id)!;
                      return <Line key={x.id} last={i === limited.length - 1} title={x.name} sub={c.balance.used(num(b.used), num(b.total ?? 0))} right={<ThemedText variant="numeric" color={(b.left ?? 0) <= 0 ? colors.tone.critical.fg : colors.ink}>{num(b.left ?? 0)}</ThemedText>} />;
                    })}
                  </CardBox>
                ) : (
                  <Hint>{t.noLeave}</Hint>
                )}
              </Section>
              {data.ahead.length ? (
                <Section title={t.ahead}>
                  <CardBox>
                    {data.ahead.map((l, i) => (
                      <Line key={l.id} last={i === data.ahead.length - 1} title={leaveLine(l, data)} lines={2} />
                    ))}
                  </CardBox>
                </Section>
              ) : null}
              <Hint>{t.footnote}</Hint>
            </>
          )}
        </>
      )}
      {day && tapped && data ? (
        <Sheet title={dayName(day.date)} sub={tapped.state.kind === "off" && tapped.name ? tapped.name : describe(tapped.state, data.types)} onClose={() => setDay(null)} footer={<Big title={c.close} tone="plain" onPress={() => setDay(null)} />}>
          {tapped.checkedInAt ? <Hint>{t.checkedIn(timeOf(tapped.checkedInAt)) + (tapped.state.kind === "late" && tapped.due ? `, ${c.due(formatClock(tapped.due.at))}` : "")}</Hint> : null}
        </Sheet>
      ) : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: spacing.md },
  loading: { gap: spacing.md, marginTop: spacing.md },
});
