import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { Card } from "../../../components/card";
import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { paymentModeLabel } from "../../../lib/fees";
import { feesHomeCopy as words } from "../../../lib/fees-home-copy";
import { formatMoney } from "../../../lib/money";
import { colors } from "../../../theme/brand-admin";
import { spacing } from "../../../theme/tokens";
import { clockOf } from "../../students/profile/profile-logic";
import type { FeesDesk, FeesOverview } from "../types";
import { SectionHead } from "./section-head";

const SHOWN = 3;
/** A cancelled or bounced receipt isn't money taken, and isn't in today's total. */
const TAKEN = new Set(["cleared", "pending"]);

/** What came in today, and what is still waiting to clear from any day. */
export function Today({
  overview,
  today,
  failed,
  onAll,
  onOpen,
}: {
  overview: FeesOverview;
  /** Undefined until it has loaded. */
  today: FeesDesk["today"] | undefined;
  failed: boolean;
  onAll: () => void;
  onOpen: (paymentId: string) => void;
}) {
  const { pending, receiptsToday } = overview;
  const recent = (today?.recent ?? []).filter((row) => TAKEN.has(row.status)).slice(0, SHOWN);
  const split =
    receiptsToday === 0
      ? words.noneToday
      : today?.byMode
          .map((row) => `${paymentModeLabel(row.mode)} ${formatMoney(row.amount)}`)
          .join(" · ");
  const loading = !today && !failed && receiptsToday > 0;

  return (
    <View testID="fees-today">
      <SectionHead
        title={words.today}
        amount={formatMoney(overview.collectedToday)}
        link={
          receiptsToday > 0
            ? { label: words.all(receiptsToday), onPress: onAll, testID: "fees-today-all" }
            : undefined
        }
      />
      {split ? (
        <ThemedText variant="meta" maxFontSizeMultiplier={1.3} style={styles.split}>
          {split}
        </ThemedText>
      ) : null}
      {pending.count > 0 || recent.length > 0 ? (
        <Card padless style={styles.side}>
          {pending.count > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${words.toClear(pending.count)}, ${formatMoney(pending.amount)}`}
              onPress={onAll}
              style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
              testID="fees-to-clear"
            >
              <AppIcon name="clock" size={20} color={colors.tone.caution.fg} />
              <ThemedText
                variant="bodyStrong"
                color={colors.tone.caution.fg}
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
                style={styles.grow}
              >
                {words.toClear(pending.count)}
              </ThemedText>
              <Money color={colors.tone.caution.fg}>{formatMoney(pending.amount)}</Money>
            </Pressable>
          ) : null}
          {recent.map((row, index) => {
            const meta = [
              clockOf(row.at),
              paymentModeLabel(row.mode),
              row.status === "pending" ? words.toClearTag : null,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <Pressable
                key={row.id}
                accessibilityRole="button"
                accessibilityLabel={`${row.studentName}, ${formatMoney(row.amount)}, ${meta}`}
                onPress={() => onOpen(row.id)}
                style={({ pressed }) => [
                  styles.row,
                  index > 0 || pending.count > 0 ? styles.divider : null,
                  pressed ? styles.pressed : null,
                ]}
                testID={`fees-today-${row.id}`}
              >
                <View style={styles.grow}>
                  <ThemedText variant="bodyStrong" numberOfLines={1} maxFontSizeMultiplier={1.3}>
                    {row.studentName}
                  </ThemedText>
                  <ThemedText variant="meta" numberOfLines={1} maxFontSizeMultiplier={1.3}>
                    {meta}
                  </ThemedText>
                </View>
                <Money color={colors.accent}>{`+ ${formatMoney(row.amount)}`}</Money>
              </Pressable>
            );
          })}
        </Card>
      ) : loading ? (
        <View style={styles.side}>
          <Skeleton height={150} />
        </View>
      ) : null}
    </View>
  );
}

function Money({ color, children }: { color: string; children: string }) {
  return (
    <ThemedText
      variant="bodyStrong"
      color={color}
      numberOfLines={1}
      maxFontSizeMultiplier={1.2}
      style={styles.money}
    >
      {children}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  split: { marginTop: -6, paddingHorizontal: spacing.xl, paddingBottom: spacing.sm },
  side: { marginHorizontal: spacing.lg },
  row: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: spacing.xs,
    paddingHorizontal: 14,
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
  grow: { flex: 1, minWidth: 0 },
  money: { fontVariant: ["tabular-nums"] },
});
