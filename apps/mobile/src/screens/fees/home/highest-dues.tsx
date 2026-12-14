import type { ComponentProps } from "react";
import { StyleSheet, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { Card } from "../../../components/card";
import { ErrorCard } from "../../../components/error-card";
import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { monthNameOf } from "../../../lib/fees";
import { feesHomeCopy as words } from "../../../lib/fees-home-copy";
import { colors } from "../../../theme/brand-admin";
import { spacing } from "../../../theme/tokens";
import type { DashboardRowData } from "../types";
import { YearMatrix } from "../year-matrix";
import { PREVIOUS } from "./figures";
import { SectionHead } from "./section-head";

type Month = ComponentProps<typeof YearMatrix>["months"][number];

/** Who owes most, each with their whole year; or, with a bar chosen, who owes for that month. */
export function HighestDues({
  month,
  data,
  waiting,
  error,
  onRetry,
  onAll,
  onOpen,
}: {
  /** A month, `previous`, or null for everything owed. */
  month: string | null;
  data: { rows: DashboardRowData[]; months?: Month[]; total: number } | undefined;
  /** The rows still belong to the last choice. */
  waiting: boolean;
  error: ComponentProps<typeof ErrorCard>["cause"] | null;
  onRetry: () => void;
  onAll: () => void;
  onOpen: (row: DashboardRowData) => void;
}) {
  const lastYear = month === PREVIOUS;
  const name = month && !lastYear ? monthNameOf(month) : null;
  const title = name ? words.notPaidFor(name) : lastYear ? words.fromLastYear : words.highest;
  const nobody = name
    ? words.nobodyOwesMonth(name)
    : lastYear
      ? words.nobodyOwesLastYear
      : words.nobodyOwes;
  const total = waiting || error ? 0 : (data?.total ?? 0);

  return (
    <View testID="fees-highest">
      <SectionHead
        title={title}
        link={
          total > 0
            ? { label: words.all(total), onPress: onAll, testID: "fees-highest-all" }
            : undefined
        }
      />
      {error ? (
        <View style={styles.side}>
          <ErrorCard cause={error} onRetry={onRetry} testID="fees-list-error" />
        </View>
      ) : !data ? (
        <View style={styles.side}>
          <Skeleton height={252} />
        </View>
      ) : data.rows.length === 0 ? (
        <Card padless style={[styles.card, styles.none, waiting ? styles.waiting : null]}>
          <AppIcon name="checkCircle" size={20} color={colors.accent} />
          <ThemedText style={styles.noneText} testID="fees-empty">
            {nobody}
          </ThemedText>
        </Card>
      ) : (
        <Card padless style={[styles.card, waiting ? styles.waiting : null]}>
          <YearMatrix
            bare
            months={data.months ?? []}
            rows={data.rows}
            highlight={month ?? undefined}
            onOpen={onOpen}
          />
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  side: { marginHorizontal: spacing.lg },
  card: {
    marginHorizontal: spacing.lg,
    paddingHorizontal: 10,
    paddingVertical: spacing.xs,
  },
  waiting: { opacity: 0.45 },
  none: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
  },
  noneText: { flex: 1 },
});
