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
import { CardBox, Face, Hint, Line, Pills, Section, SmallButton, Strip, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { byId, groupOf, sameNames, underName, usePayScope } from "./data";
import type { PayPerson } from "./data";
import { ZERO, paise, rupees } from "./logic";
import { lineAmount, lineLabel, rowWords } from "./ledger-words";
import { FIND_FROM, Find, MoneyEnd } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { YearBar } from "./year-bar";

const t = c.ledger;
const PAGE = 50;

/** Everything added, paid or given early (frames 47 and 49). */
export function PayLedgerScreen() {
  return <PayrollReady title={t.title}>{(info) => <Ledger info={info} />}</PayrollReady>;
}

export const openPersonLedger = (staffId: string) => router.push({ pathname: "/payroll/person-ledger", params: { staffId } });

function Ledger({ info }: { info: PayReady }) {
  const { scope } = usePayScope();
  const [year, setYear] = useState<number>();
  const [view, setView] = useState<"person" | "line">("person");
  const [query, setQuery] = useState("");
  const page = trpc.payroll.ledger.people.useQuery({ ...scope, year }, { placeholderData: (prev) => prev });
  const pull = usePull(page.refetch);
  const data = page.data;
  const people = byId(data?.people ?? []);
  // Someone with money due comes before everyone who is square (B2).
  const all = [...(data?.rows ?? [])].sort((a, b) => Number(paise(b.due) - paise(a.due)) || (people.get(a.staffId)?.name ?? "").localeCompare(people.get(b.staffId)?.name ?? ""));
  const twins = sameNames(all.flatMap((r): PayPerson | never[] => people.get(r.staffId) ?? []));
  const long = all.length > FIND_FROM;
  const rows = long ? all.filter((r) => matches(people.get(r.staffId) ?? { name: "", designation: null }, query)) : all;

  return (
    <ScreenFrame title={t.title} titleInTopRow compactTitle backAccessibilityLabel={c.back} {...pull}>
      {!data ? (
        page.error ? (
          <ErrorCard cause={page.error} onRetry={() => void page.refetch()} />
        ) : (
          <View style={styles.loading}>
            <Skeleton height={170} />
            <Skeleton height={380} />
          </View>
        )
      ) : (
        <>
          <YearBar year={data.year} years={data.years} onYear={setYear} />
          <CardBox style={styles.sum} testID="ledger-sum">
            <SumRow label={t.start} value={rupees(data.totals.start)} />
            <SumRow label={t.added} value={rupees(data.totals.added)} />
            <SumRow label={t.paid} value={rupees(data.totals.paid)} />
            <View style={styles.rule} />
            <View style={styles.sumRow}>
              <ThemedText variant="bodyStrong" style={styles.grow}>
                {t.due}
              </ThemedText>
              <ThemedText variant="numeric" color={paise(data.totals.due) > ZERO ? colors.tone.caution.fg : colors.ink}>
                {rupees(data.totals.due)}
              </ThemedText>
            </View>
          </CardBox>
          {info.nextMonth.way === "full" && info.nextMonth.month <= info.today.slice(0, 7) ? (
            <Strip tone="neutral" icon="document" title={t.draft(monthOnly(info.nextMonth.month))} text={t.draftSub} onPress={() => router.push({ pathname: "/payroll", params: { month: info.nextMonth.month } })} testID="ledger-draft" />
          ) : null}
          <View style={styles.pills}>
            <Pills
              value={view}
              onChange={setView}
              options={[
                { value: "person", label: t.byPerson },
                { value: "line", label: t.everyLine },
              ]}
              testIDPrefix="view"
            />
          </View>
          {view === "person" && long ? <Find value={query} onChange={setQuery} testID="find-ledger" /> : null}
          {view === "line" ? (
            <Lines key={data.year} year={data.year} />
          ) : rows.length ? (
            <CardBox style={styles.gap}>
              {rows.map((r, i) => {
                const p = people.get(r.staffId);
                const due = paise(r.due);
                return (
                  <Line
                    key={r.staffId}
                    last={i === rows.length - 1}
                    leading={<Face name={p?.name ?? "?"} group={p ? groupOf(p) : "office"} />}
                    title={p?.name ?? ""}
                    sub={[p ? underName(p, twins.has(p.staffId)) : null, rowWords(r)].filter(Boolean).join(" · ")}
                    right={due === ZERO ? <ThemedText variant="meta">{t.nothingDue}</ThemedText> : <MoneyEnd amount={rupees(due)} />}
                    onPress={() => openPersonLedger(r.staffId)}
                    testID={`ledger-${p?.employeeCode}`}
                  />
                );
              })}
            </CardBox>
          ) : all.length ? (
            <Hint>{c.salaries.noMatch}</Hint>
          ) : (
            <EmptyState icon="wallet" title={t.empty} style={styles.gap} />
          )}
        </>
      )}
    </ScreenFrame>
  );
}

function Lines({ year }: { year: number }) {
  const { scope } = usePayScope();
  const [show, setShow] = useState<"all" | "pay" | "payments" | "advances">("all");
  const [pages, setPages] = useState(1);
  const page = trpc.payroll.ledger.lines.useQuery({ ...scope, year, show, page: 1, pageSize: Math.min(PAGE * pages, 500) }, { placeholderData: (prev) => prev });
  const data = page.data;
  const people = byId(data?.people ?? []);
  const twins = sameNames(people.values());
  const days: { date: string; lines: NonNullable<typeof data>["lines"] }[] = [];
  for (const line of data?.lines ?? []) {
    const last = days[days.length - 1];
    if (last?.date === line.date) last.lines.push(line);
    else days.push({ date: line.date, lines: [line] });
  }
  return (
    <>
      <View style={styles.gap}>
        <Pills
          scroll
          value={show}
          onChange={(v) => {
            setShow(v);
            setPages(1);
          }}
          options={(["all", "pay", "payments", "advances"] as const).map((v) => ({ value: v, label: t.shows[v] }))}
          testIDPrefix="show"
        />
      </View>
      {!data ? (
        page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} style={styles.gap} /> : <Skeleton height={380} style={styles.gap} />
      ) : !days.length ? (
        <EmptyState icon="wallet" title={show === "all" ? t.empty : t.emptyKind} style={styles.gap} />
      ) : (
        days.map((d) => (
          <Section key={d.date} title={dayShort(d.date)} right={d.lines.length > 2 ? `${d.lines.length} lines` : null}>
            <CardBox>
              {d.lines.map((l, i) => {
                const p = people.get(l.staffId);
                const a = lineAmount(l);
                return (
                  <Line
                    key={l.id}
                    last={i === d.lines.length - 1}
                    leading={<Face name={p?.name ?? "?"} group={p ? groupOf(p) : "office"} />}
                    title={p?.name ?? ""}
                    sub={[p && twins.has(p.staffId) ? p.employeeCode : null, lineLabel(l), l.note].filter(Boolean).join(", ")}
                    right={<MoneyEnd amount={a.text} word={a.word} />}
                    onPress={() => openPersonLedger(l.staffId)}
                  />
                );
              })}
            </CardBox>
          </Section>
        ))
      )}
      {data && data.lines.length < data.total && pages * PAGE < 500 ? (
        <View style={styles.more}>
          <SmallButton title={t.more} disabled={page.isFetching} onPress={() => setPages(pages + 1)} testID="ledger-more" />
        </View>
      ) : null}
    </>
  );
}

function SumRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.sumRow}>
      <ThemedText variant="body" style={styles.grow}>
        {label}
      </ThemedText>
      <ThemedText variant="bodyStrong">{value}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  loading: { gap: spacing.md },
  gap: { marginTop: spacing.md },
  pills: { marginTop: spacing.lg },
  sum: { padding: spacing.lg, gap: spacing.sm },
  sumRow: { flexDirection: "row", alignItems: "center" },
  rule: { height: 1, backgroundColor: "rgba(16, 24, 40, 0.12)" },
  more: { alignItems: "center", marginTop: spacing.lg },
});
