import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { ErrorCard } from "../../components/error-card";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { Skeleton } from "../../components/skeleton";
import { SwitchRow } from "../../components/switch-row";
import { ThemedText } from "../../components/themed-text";
import { toFriendlyError } from "../../lib/errors";
import { periodKeyOf, tickedPrices, type OldPrices } from "../../lib/fees-correct";
import { feesCorrectCopy } from "../../lib/fees-correct-copy";
import { formatMoney } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { TickRow } from "./tick-row";

const words = feesCorrectCopy.prices;

type Target = { organizationId: string; schoolId: string; feeStructureId: string };

/**
 * Says when dues of this plan were made at a price it no longer has, and offers
 * to correct them. Quiet when there is nothing to correct, or while loading.
 */
export function OldPricesNotice({
  canCorrect,
  onDone,
  ...target
}: Target & { canCorrect: boolean; onDone: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const prices = trpc.fees.correct.oldPrices.useQuery(target, { staleTime: 0 });
  const count = tickedPrices(prices.data?.fees ?? [], new Set()).dues;

  return (
    <>
      {count > 0 ? (
        <Notice
          tone="caution"
          title={words.notice(count)}
          message={words.noticeBody}
          testID="fees-correct-notice"
        >
          {canCorrect ? (
            <CapsuleButton
              title={words.open}
              variant="secondary"
              size="compact"
              onPress={() => setOpen(true)}
              testID="fees-correct-open"
            />
          ) : null}
        </Notice>
      ) : null}
      {/* Its own condition: the sheet has to outlive the notice when a retry finds nothing left. */}
      {open ? (
        <CorrectPricesSheet
          {...target}
          onClose={() => setOpen(false)}
          onDone={(message) => {
            setOpen(false);
            onDone(message);
          }}
        />
      ) : null}
    </>
  );
}

function CorrectPricesSheet({
  onClose,
  onDone,
  ...target
}: Target & { onClose: () => void; onDone: (message: string) => void }) {
  const utils = trpc.useUtils();
  const prices = trpc.fees.correct.oldPrices.useQuery(target, { staleTime: 0 });
  const correct = trpc.fees.correct.prices.useMutation();
  // What is unticked, not what is ticked: a list read again keeps the choice.
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [raise, setRaise] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const fees = prices.data?.fees ?? [];
  const ticked = tickedPrices(fees, unticked);
  const nothingLeft = Boolean(prices.data) && fees.length === 0;

  const toggle = (key: string) => {
    const next = new Set(unticked);
    if (!next.delete(key)) next.add(key);
    setUnticked(next);
    // A yes was for the months on screen then.
    setRaise(false);
  };

  const save = async () => {
    setError(null);
    try {
      const result = await correct.mutateAsync({
        ...target,
        data: {
          periods: ticked.periods,
          expected: { dues: ticked.dues, after: ticked.after },
        },
      });
      // Close first: the list read again is empty, and would flash in the sheet.
      onDone(words.done(result.corrected));
      void utils.fees.invalidate();
    } catch (cause) {
      setError(cause);
      setRaise(false);
      // Part of it, or all of it, may have been saved: show what is left now.
      void utils.fees.invalidate();
    }
  };

  return (
    <FormSheet
      title={words.title}
      onClose={onClose}
      testIDPrefix="fees-correct"
      footer={
        <View style={styles.footer}>
          {error && !nothingLeft ? (
            <Notice
              tone="critical"
              message={toFriendlyError(error).message}
              testID="fees-correct-error"
            />
          ) : null}
          {nothingLeft ? null : (
            <CapsuleButton
              title={words.save(ticked.dues)}
              icon="check"
              onPress={() => void save()}
              loading={correct.isPending}
              disabled={
                ticked.dues === 0 ||
                prices.isFetching ||
                prices.isError ||
                (ticked.raises && !raise)
              }
              style={styles.wide}
              testID="fees-correct-save"
            />
          )}
        </View>
      }
    >
      {prices.isError ? (
        <ErrorCard
          cause={prices.error}
          onRetry={() => void prices.refetch()}
          testID="fees-correct-load-error"
        />
      ) : !prices.data ? (
        <Skeleton height={200} />
      ) : nothingLeft ? (
        <Notice tone="positive" message={words.nothingLeft} testID="fees-correct-nothing" />
      ) : (
        <View style={styles.body}>
          <ThemedText variant="meta">{words.intro}</ThemedText>
          {fees.map((fee) => (
            <View key={fee.feeHeadId} style={styles.group}>
              <ThemedText variant="sectionLabel">{fee.name}</ThemedText>
              <Card padless style={styles.card}>
                {fee.periods.map((period, index) => {
                  const key = periodKeyOf(fee.feeHeadId, period.periodKey);
                  return (
                    <TickRow
                      key={key}
                      first={index === 0}
                      label={period.label}
                      detail={words.dues(period.dues)}
                      amount={feesCorrectCopy.arrow(
                        formatMoney(period.before),
                        formatMoney(period.after),
                      )}
                      checked={!unticked.has(key)}
                      disabled={correct.isPending}
                      onPress={() => toggle(key)}
                      testID={`fees-correct-period-${key}`}
                    />
                  );
                })}
              </Card>
            </View>
          ))}
          {ticked.dues > 0 ? (
            <View style={styles.total} testID="fees-correct-total">
              <ThemedText variant="bodyStrong">{words.total(ticked.dues)}</ThemedText>
              <ThemedText variant="bodyStrong" style={styles.totalAmount}>
                {feesCorrectCopy.arrow(formatMoney(ticked.before), formatMoney(ticked.after))}
              </ThemedText>
            </View>
          ) : (
            <ThemedText variant="meta">{words.noneTicked}</ThemedText>
          )}
          {ticked.raises ? (
            <View>
              <Notice
                tone="caution"
                title={words.raiseTitle}
                message={words.raiseBody}
                testID="fees-correct-raise-notice"
              />
              <SwitchRow
                label={words.raise}
                value={raise}
                onChange={setRaise}
                disabled={correct.isPending}
                testID="fees-correct-raise"
              />
            </View>
          ) : null}
          <LeftList left={prices.data.left} count={prices.data.leftCount} />
        </View>
      )}
    </FormSheet>
  );
}

/** The dues a person has to look at, folded away behind their count. */
function LeftList({ left, count }: { left: OldPrices["left"]; count: number }) {
  const [open, setOpen] = useState(false);
  if (count === 0) return null;
  return (
    <Card padless style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => [styles.leftHead, pressed ? styles.pressed : null]}
        testID="fees-correct-left"
      >
        <View style={styles.leftText}>
          <ThemedText variant="bodyStrong">{words.left(count)}</ThemedText>
          <ThemedText variant="meta">{words.leftHint}</ThemedText>
        </View>
        <AppIcon name={open ? "chevronUp" : "chevronDown"} size={18} color={colors.muted} />
      </Pressable>
      {open
        ? left.map((row, index) => (
            <View key={`${row.studentId}-${index}`} style={styles.leftRow}>
              <ThemedText variant="bodyStrong" numberOfLines={1}>
                {row.name}
              </ThemedText>
              <ThemedText variant="meta">
                {[row.place, row.fee, row.period].filter(Boolean).join(" · ")}
              </ThemedText>
              <ThemedText variant="meta" color={colors.ink}>
                {words.why[row.why](formatMoney(row.paid), formatMoney(row.now))}
              </ThemedText>
            </View>
          ))
        : null}
      {open && count > left.length ? (
        <View style={styles.leftRow}>
          <ThemedText variant="meta">{words.leftMore(count - left.length)}</ThemedText>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  body: {
    marginTop: spacing.sm,
    gap: spacing.lg,
  },
  group: {
    gap: spacing.sm,
  },
  card: {
    backgroundColor: colors.canvas,
  },
  total: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  totalAmount: {
    flexShrink: 1,
    textAlign: "right",
  },
  footer: {
    gap: spacing.sm,
  },
  wide: {
    alignSelf: "stretch",
  },
  leftHead: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
  },
  leftText: {
    flex: 1,
    gap: spacing.xxs,
  },
  leftRow: {
    gap: spacing.xxs,
    padding: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  pressed: {
    backgroundColor: colors.field,
  },
});
