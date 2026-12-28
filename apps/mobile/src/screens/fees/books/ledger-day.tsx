import { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { ErrorCard } from "../../../components/error-card";
import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { feesBooksCopy } from "../../../lib/fees-books-copy";
import { ledgerTypeLabel } from "../../../lib/fees";
import { formatLongWeekday, formatReadableDate } from "../../../lib/format";
import { formatMoney } from "../../../lib/money";
import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, spacing } from "../../../theme/tokens";
import type { FeeLedgerEntry } from "../types";
import { effectOf, money, noteOf, type Effect, type LedgerDay } from "./figures";
import type { LedgerAsked } from "./share-sheet";
import { cardStyle, DateTile, dayBar, MoneyTile, ReceiptChip } from "./ui";

const words = feesBooksCopy.ledger;
/** A whole day of a busy school fits: 200 entries is about 100 payments with late fees. */
const PAGE = 200;

export const SIGN: Record<Effect, string> = { in: "+", out: "−", off: "−", added: "+" };
export const entryType = (type: string): string => words.types[type] ?? ledgerTypeLabel(type);

/** "3 payments, 1 refund". Late fees come with a payment, so they are named only on their own. */
function Holds({ day }: { day: LedgerDay }) {
  const counts = new Map<string, { n: number; back: boolean }>();
  for (const row of day.rows) {
    const had = counts.get(row.type);
    counts.set(row.type, { n: (had?.n ?? 0) + row.rows, back: effectOf(row) === "out" });
  }
  if (counts.has("fee_payment")) counts.delete("late_fee_charged");
  return (
    <ThemedText variant="body" numberOfLines={3} maxFontSizeMultiplier={1.3} style={styles.holds}>
      {[...counts.entries()].map(([type, { n, back }], index) => (
        <ThemedText key={type} variant="body" color={back ? colors.tone.critical.fg : colors.ink} style={styles.holds}>
          {`${index ? ", " : ""}${words.counts[type]?.(n) ?? `${n} ${entryType(type)}`}`}
        </ThemedText>
      ))}
    </ThemedText>
  );
}

/** A day that opens to its entries, fetched when it opens. Opening one leaves the others as they are. */
export const FoldingDay = memo(function FoldingDay({
  day,
  today,
  open,
  asked,
  onToggle,
  onPayment,
}: {
  day: LedgerDay;
  today: boolean;
  open: boolean;
  asked: LedgerAsked;
  onToggle: (date: string, open: boolean) => void;
  onPayment: (id: string) => void;
}) {
  const list = trpc.fees.dashboard.ledger.useInfiniteQuery(
    { ...asked, from: day.date, to: day.date, pageSize: PAGE },
    { enabled: open, getNextPageParam: (last, pages) => (pages.length * PAGE < last.total ? pages.length + 1 : undefined) },
  );
  const rows = list.data?.pages.flatMap((page) => page.rows);
  return (
    <View style={cardStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityHint={words.showDay}
        onPress={() => onToggle(day.date, !open)}
        style={({ pressed }) => [styles.head, open ? dayBar : null, pressed ? styles.pressed : null]}
        testID={`fee-ledger-day-${day.date}`}
      >
        <DateTile date={day.date} plain={open} />
        <View style={styles.grow}>
          {today ? (
            <ThemedText variant="meta" color={colors.blueTile.fg} maxFontSizeMultiplier={1.3} style={styles.today}>
              {feesBooksCopy.today}
            </ThemedText>
          ) : null}
          <Holds day={day} />
          <ThemedText variant="meta" maxFontSizeMultiplier={1.3}>
            {words.soFar(formatMoney(money(day.soFar)))}
          </ThemedText>
        </View>
        <DaySums day={day} />
        <AppIcon name={open ? "chevronUp" : "chevronDown"} size={18} color={colors.chevron} />
      </Pressable>
      {!open ? null : rows ? (
        <>
          {rows.map((row) => (
            <Entry key={row.id} row={row} named onPayment={onPayment} />
          ))}
          {list.hasNextPage ? (
            <Pressable accessibilityRole="button" disabled={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} style={styles.more} testID={`fee-ledger-more-${day.date}`}>
              <ThemedText variant="bodyStrong" color={colors.accentDeep}>
                {list.isFetchingNextPage ? feesBooksCopy.loadingMore : words.entries(day.entries - rows.length)}
              </ThemedText>
            </Pressable>
          ) : null}
        </>
      ) : list.isError ? (
        <View style={styles.pad}>
          <ErrorCard cause={list.error} onRetry={() => void list.refetch()} testID={`fee-ledger-day-error-${day.date}`} />
        </View>
      ) : (
        <View style={styles.pad}>
          <Skeleton height={44} />
        </View>
      )}
    </View>
  );
});

function DaySums({ day }: { day: LedgerDay }) {
  const shown = (["in", "out", "off", "added"] as const).filter((effect) => day.sums[effect] !== 0n);
  return (
    <View style={styles.sums}>
      {shown.map((effect) => (
        <ThemedText key={effect} variant="name" color={colors.entry[effect].fg} numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.figures}>
          {SIGN[effect]}
          {formatMoney(money(day.sums[effect]))}
        </ThemedText>
      ))}
    </View>
  );
}

/** A day already open: one student's, a search's, or a day of changes to dues. */
export const OpenDay = memo(function OpenDay({ day, today, rows, named, onPayment }: { day: LedgerDay | undefined; today: boolean; rows: { date: string; rows: FeeLedgerEntry[] }; named: boolean; onPayment: (id: string) => void }) {
  return (
    <View style={cardStyle} testID={`fee-ledger-day-${rows.date}`}>
      <View style={styles.head} accessible accessibilityRole="header">
        <DateTile date={rows.date} />
        <View style={styles.grow}>
          <ThemedText variant="name" maxFontSizeMultiplier={1.3}>
            {today ? feesBooksCopy.today : formatLongWeekday(rows.date).split(",")[0]}
          </ThemedText>
        </View>
        {day && day.entries > 1 ? <DaySums day={day} /> : null}
      </View>
      {rows.rows.map((row) => (
        <Entry key={row.id} row={row} named={named} onPayment={onPayment} />
      ))}
    </View>
  );
});

function Entry({ row, named, onPayment }: { row: FeeLedgerEntry; named: boolean; onPayment: (id: string) => void }) {
  const effect = effectOf(row);
  const place = [row.className, row.sectionName].filter(Boolean).join(" ");
  const note = noteOf(row);
  const { paymentId } = row;
  const body = (
    <>
      <View style={styles.grow}>
        <ThemedText variant="name" numberOfLines={2} maxFontSizeMultiplier={1.3}>
          {entryType(row.type)}
        </ThemedText>
        {named ? (
          <ThemedText variant="meta" numberOfLines={2} maxFontSizeMultiplier={1.3}>
            <ThemedText variant="meta" color={colors.ink}>
              {row.studentName ?? words.school}
            </ThemedText>
            {place ? ` · ${place}` : ""}
          </ThemedText>
        ) : null}
        {row.receiptNumber ? <ReceiptChip>{row.receiptNumber}</ReceiptChip> : null}
        {note ? (
          <ThemedText variant="meta" numberOfLines={3} maxFontSizeMultiplier={1.3} style={styles.note}>
            {note}
          </ThemedText>
        ) : null}
      </View>
      <MoneyTile tone={effect}>{`${SIGN[effect]}${formatMoney(row.amount)}`}</MoneyTile>
    </>
  );
  const say = [entryType(row.type), `${SIGN[effect]}${formatMoney(row.amount)}`, named ? row.studentName : null, named ? place : null, row.receiptNumber, formatReadableDate(row.date)].filter(Boolean).join(", ");
  if (!paymentId)
    return (
      <View style={styles.entry} accessible accessibilityLabel={say} testID={`fee-ledger-row-${row.id}`}>
        {body}
      </View>
    );
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={say} accessibilityHint={words.opens} onPress={() => onPayment(paymentId)} style={({ pressed }) => [styles.entry, pressed ? styles.pressed : null]} testID={`fee-ledger-row-${row.id}`}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: { minHeight: 66, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 10, paddingLeft: 10, paddingRight: spacing.md },
  pressed: { backgroundColor: colors.canvas },
  grow: { flex: 1, minWidth: 0 },
  today: { fontFamily: fontFamily.semibold },
  holds: { fontFamily: fontFamily.medium },
  sums: { alignItems: "flex-end", flexShrink: 0 },
  figures: { fontVariant: ["tabular-nums"] },
  entry: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 10, paddingLeft: spacing.lg, paddingRight: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  note: { marginTop: 2 },
  more: { minHeight: 48, alignItems: "center", justifyContent: "center", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pad: { padding: spacing.md },
});
