import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveSchoolName } from "../../hooks/use-active-context";
import { errorMessage } from "../../lib/errors";
import { shareDocument } from "../../lib/fee-print";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { num, staffDaysCopy as c } from "./copy";
import { GROUPS, dayShort, useAttScope, usePull } from "./data";
import type { Register } from "./data";
import { toneOf } from "./logic";
import type { DayTone } from "./logic";
import { AttendanceReady } from "./ready";
import type { ReadyInfo } from "./ready";
import { registerHtml } from "./register-html";
import { CardBox, ClosedStrip, Face, Line, MonthBar, Pills, Refusal, Section, monthName } from "./ui";

const t = c.month;

/** The colours of a day in a month, shared with one person's calendar. */
export const DAY_COLOR: Record<Exclude<DayTone, "none">, string> = {
  in: "#BFE3CF",
  part: "#E9A13B",
  absent: "#D9463A",
  leave: "#8492AD",
  worked: "#0E7490",
  unmarked: colors.surface,
  off: "transparent",
};

/** Everyone's month (frame 20): one thin box a day, so a gap stands out without a wide table. */
export function StaffMonthScreen() {
  return <AttendanceReady title={t.title}>{(info) => <Month info={info} />}</AttendanceReady>;
}

function Month({ info }: { info: ReadyInfo }) {
  const { scope } = useAttScope();
  const branch = useActiveSchoolName();
  const [month, setMonth] = useState(info.today.slice(0, 7));
  const [show, setShow] = useState<"all" | "unmarked" | "absent">("all");
  const [sharing, setSharing] = useState<string | boolean>(false);
  const page = trpc.staffAttendance.register.useQuery({ ...scope, month });
  const pull = usePull(page.refetch);
  const data = page.data;

  const counts = data ? { unmarked: data.rows.filter((r) => r.totals.unmarked).length, absent: data.rows.filter((r) => r.states.some((s) => s.kind === "absent")).length } : null;
  const rows = (data?.rows ?? []).filter((r) => show === "all" || (show === "unmarked" ? r.totals.unmarked > 0 : r.states.some((s) => s.kind === "absent")));

  const share = async () => {
    if (!data || sharing === true) return;
    setSharing(true);
    try {
      await shareDocument({ html: registerHtml(data, branch ?? "", monthName(month)), fileName: `staff-attendance-${month}.pdf`, width: 842, height: 595 }, `${t.shareTitle}, ${monthName(month)}`);
      setSharing(false);
    } catch (cause) {
      setSharing(errorMessage(cause));
    }
  };

  return (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      action={data?.rows.length ? { label: t.share, icon: "share", onPress: () => void share(), testID: "share-month" } : undefined}
      {...pull}
    >
      <MonthBar month={month} min={info.settings.startsOn.slice(0, 7)} max={info.today.slice(0, 7)} onChange={setMonth} />
      <Refusal text={typeof sharing === "string" ? sharing : null} />
      {!data ? (
        page.error ? (
          <ErrorCard cause={page.error} onRetry={() => void page.refetch()} style={styles.gap} />
        ) : (
          <View style={styles.loading}>
            <Skeleton height={42} />
            <Skeleton height={480} />
          </View>
        )
      ) : !data.rows.length ? (
        <EmptyState icon="calendar" title={t.empty} message={t.emptySub} style={styles.gap} />
      ) : (
        <>
          {data.closed ? <ClosedStrip /> : null}
          <View style={styles.gap}>
            <Pills
              scroll
              value={show}
              onChange={setShow}
              options={[
                { value: "all", label: t.all(data.rows.length) },
                ...(counts!.unmarked ? [{ value: "unmarked" as const, label: t.unmarked(counts!.unmarked) }] : []),
                ...(counts!.absent ? [{ value: "absent" as const, label: t.absent(counts!.absent) }] : []),
              ]}
              testIDPrefix="show"
            />
          </View>
          <Legend />
          {rows.length ? (
            GROUPS.map((group) => {
              const people = rows.filter((r) => r.person.group === group);
              if (!people.length) return null;
              const working = data.off[group].filter((x) => !x).length;
              return (
                <Section key={group} title={c.group[group]} right={`${working} ${c.person.work.toLowerCase()}`}>
                  <CardBox>
                    {people.map((r, i) => (
                      <Line
                        key={r.person.staffId}
                        last={i === people.length - 1}
                        leading={<Face name={r.person.name} group={r.person.group} />}
                        title={r.person.name}
                        sub={monthLine(r, data)}
                        below={<ThinMonth row={r} data={data} />}
                        right={null}
                        onPress={() => router.push({ pathname: "/staff-days/person", params: { staffId: r.person.staffId, month } })}
                        testID={`month-${r.person.employeeCode}`}
                      />
                    ))}
                  </CardBox>
                </Section>
              );
            })
          ) : (
            <EmptyState icon="checkCircle" title={t.noneMatch} style={styles.gap} />
          )}
        </>
      )}
    </ScreenFrame>
  );
}

/** "16 in, 2 on leave, late 3 times" */
function monthLine({ person, totals }: Register["rows"][number], data: Register): string {
  const within = (d: string | null) => d !== null && d > data.dates[0]! && d <= data.dates.at(-1)!;
  return [
    t.in(num(totals.worked)),
    totals.leave ? t.leave(num(totals.leave)) : null,
    totals.unpaid ? t.unpaid(num(totals.unpaid)) : null,
    totals.late ? t.late(totals.late) : null,
    totals.unmarked ? t.notMarked(totals.unmarked) : null,
    within(person.joinedOn) ? t.joined(dayShort(person.joinedOn!)) : null,
    within(person.leftOn) ? t.left(dayShort(person.leftOn!)) : null,
  ]
    .filter(Boolean)
    .join(", ");
}

function ThinMonth({ row, data }: { row: Register["rows"][number]; data: Register }) {
  return (
    <View style={styles.thin} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {row.states.map((s, i) => {
        const tone = toneOf(s, data.types);
        return (
          <View
            key={data.dates[i]}
            style={[styles.thinDay, tone === "none" ? null : { backgroundColor: DAY_COLOR[tone] }, tone === "off" ? styles.thinOff : null, tone === "unmarked" ? styles.thinGap : null]}
          />
        );
      })}
    </View>
  );
}

function Legend() {
  return (
    <View style={styles.legend}>
      {(["in", "part", "absent", "leave", "worked", "unmarked"] as const).map((k) => (
        <View key={k} style={styles.key}>
          <View style={[styles.dot, { backgroundColor: DAY_COLOR[k] }, k === "unmarked" ? styles.thinGap : null]} />
          <ThemedText variant="meta">{t.legend[k]}</ThemedText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: spacing.md },
  loading: { gap: spacing.md, marginTop: spacing.md },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.lg, rowGap: spacing.xs, marginTop: spacing.md, paddingHorizontal: spacing.xs },
  key: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 11, height: 11, borderRadius: 3 },
  thin: { flexDirection: "row", gap: 2, marginTop: 6 },
  thinDay: { flex: 1, height: 14, borderRadius: 2 },
  thinOff: { borderWidth: 1, borderColor: "rgba(16, 24, 40, 0.10)" },
  thinGap: { borderWidth: 1.5, borderColor: colors.tone.caution.fg },
});
