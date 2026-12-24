import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { Notice } from "../../components/notice";
import { SelectField } from "../../components/select-field";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { toFriendlyError } from "../../lib/errors";
import { changeLine, changeName, startLabel, type MovePreview } from "../../lib/fees-correct";
import { feesCorrectCopy } from "../../lib/fees-correct-copy";
import { formatMoney } from "../../lib/money";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { TickRow } from "./tick-row";
import type { MovePlan } from "./use-move-plan";

const words = feesCorrectCopy.move;
const KINDS = ["new", "price", "cancelled", "kept"] as const;
const SHOWN = 3;
/** A sheet option needs an id; the whole session has no date. */
const WHOLE = "whole";

/** The start, and everything a move would change, shown before it is saved. */
export function MovePlanPreview({ move }: { move: MovePlan }) {
  const { preview } = move;

  if (move.error) {
    return (
      <Notice
        tone="critical"
        message={toFriendlyError(move.error).message}
        style={styles.gapTop}
        testID="fees-move-plan-preview-error"
      >
        <CapsuleButton
          title={feesCorrectCopy.tryAgain}
          variant="secondary"
          size="compact"
          onPress={move.startOver}
          testID="fees-move-plan-retry"
        />
      </Notice>
    );
  }
  if (!preview) {
    return (
      <View style={styles.gapTop}>
        <Skeleton height={180} />
      </View>
    );
  }

  const options = preview.starts.map((start) => ({
    id: start.startsOn ?? WHOLE,
    label: startLabel(start),
  }));
  const startId = preview.startsOn ?? WHOLE;
  const lost = preview.concessionsLost
    .map((row) => {
      const name = row.name || words.allFees;
      return row.amount ? `${name} (${formatMoney(row.amount)})` : name;
    })
    .join(", ");

  return (
    <View>
      <SelectField
        label={words.start}
        valueLabel={options.find((option) => option.id === startId)?.label ?? null}
        placeholder={words.start}
        options={options}
        currentId={startId}
        onSelect={(id) => move.setStart(id === WHOLE ? null : id)}
        disabled={move.busy || options.length < 2}
        testID="fees-move-plan-start"
      />
      <View style={[styles.body, move.busy ? styles.busy : null]}>
        <Card style={styles.totals}>
          <TotalRow
            label={words.owed}
            before={preview.dueBefore}
            after={preview.dueAfter}
            testID="fees-move-plan-owed"
          />
          <TotalRow
            label={words.session}
            before={preview.sessionBefore}
            after={preview.sessionAfter}
            testID="fees-move-plan-session"
          />
        </Card>
        <ThemedText variant="meta">{words.nothingByItself}</ThemedText>

        {preview.oneTime.length > 0 ? (
          <View style={styles.group}>
            <ThemedText variant="sectionLabel">{words.oneTime}</ThemedText>
            <Card padless style={styles.card}>
              {preview.oneTime.map((fee, index) => (
                <TickRow
                  key={fee.feeHeadId}
                  first={index === 0}
                  label={fee.name}
                  amount={formatMoney(fee.amount)}
                  checked={!move.skipHeads.includes(fee.feeHeadId)}
                  disabled={move.busy}
                  onPress={() => move.toggleHead(fee.feeHeadId)}
                  testID={`fees-move-plan-once-${fee.feeHeadId}`}
                />
              ))}
            </Card>
            <ThemedText variant="meta">{words.oneTimeHint}</ThemedText>
          </View>
        ) : null}

        {lost ? (
          <Notice
            tone="caution"
            title={words.lostTitle}
            message={words.lostBody(lost)}
            testID="fees-move-plan-concessions"
          />
        ) : null}

        {preview.changes.length === 0 ? (
          <ThemedText variant="meta">{words.noChanges}</ThemedText>
        ) : (
          KINDS.map((kind) => (
            <ChangeGroup
              key={kind}
              kind={kind}
              rows={preview.changes.filter((change) => change.kind === kind)}
            />
          ))
        )}
      </View>
    </View>
  );
}

function TotalRow({
  label,
  before,
  after,
  testID,
}: {
  label: string;
  before: string;
  after: string;
  testID: string;
}) {
  return (
    <View style={styles.row} testID={testID}>
      <ThemedText variant="body" style={styles.rowText}>
        {label}
      </ThemedText>
      <ThemedText variant="bodyStrong" style={styles.amount}>
        {before === after
          ? formatMoney(after)
          : feesCorrectCopy.arrow(formatMoney(before), formatMoney(after))}
      </ThemedText>
    </View>
  );
}

/** One kind of change: a few rows, and the rest when asked. */
function ChangeGroup({ kind, rows }: { kind: (typeof KINDS)[number]; rows: MovePreview["changes"] }) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  // One row hidden behind a button saves nothing.
  const folds = rows.length > SHOWN + 1;
  const shown = folds && !all ? rows.slice(0, SHOWN) : rows;
  return (
    <View style={styles.group} testID={`fees-move-plan-group-${kind}`}>
      <ThemedText variant="sectionLabel">{`${words.groups[kind]} · ${rows.length}`}</ThemedText>
      <Card padless style={styles.card}>
        {shown.map((change, index) => {
          const line = changeLine(change);
          return (
            <View
              key={`${change.name}-${index}`}
              style={[styles.row, styles.change, index === 0 ? null : styles.divider]}
            >
              <View style={styles.rowText}>
                <ThemedText variant="body" numberOfLines={2}>
                  {changeName(change.name)}
                </ThemedText>
                {line.detail ? <ThemedText variant="meta">{line.detail}</ThemedText> : null}
              </View>
              <ThemedText variant="bodyStrong" maxFontSizeMultiplier={1.2} style={styles.amount}>
                {line.amount}
              </ThemedText>
            </View>
          );
        })}
        {folds ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setAll(!all)}
            style={({ pressed }) => [
              styles.row,
              styles.change,
              styles.divider,
              pressed ? styles.pressed : null,
            ]}
            testID={`fees-move-plan-show-${kind}`}
          >
            <ThemedText variant="bodyStrong" color={colors.accentDeep}>
              {all ? words.showLess : words.showAll(rows.length)}
            </ThemedText>
          </Pressable>
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  gapTop: {
    marginTop: spacing.md,
  },
  body: {
    marginTop: spacing.md,
    gap: spacing.md,
  },
  busy: {
    opacity: 0.5,
  },
  totals: {
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.canvas,
  },
  group: {
    gap: spacing.sm,
  },
  card: {
    backgroundColor: colors.canvas,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  change: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: spacing.xxs,
  },
  amount: {
    flexShrink: 1,
    textAlign: "right",
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  pressed: {
    backgroundColor: colors.field,
  },
});
