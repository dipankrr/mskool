import { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { AppIcon } from "../../../components/app-icon";
import { ThemedText } from "../../../components/themed-text";
import { feesListCopy as words } from "../../../lib/fees-list-copy";
import { formatMoney } from "../../../lib/money";
import { WHATSAPP_GREEN, whatsappCopy } from "../../../lib/whatsapp";
import { colors } from "../../../theme/brand-admin";
import { fontSize, radius, spacing } from "../../../theme/tokens";
import { classLabel, standing, type DueMonth, type Standing } from "./logic";

export type FeeRow = inferRouterOutputs<AppRouter>["fees"]["dashboard"]["list"]["rows"][number];

export const ROW_HEIGHT = 50;
export const MAX_SCALE = 1.5;

const LEFT = new Set(["transferred_out", "withdrawn", "expelled"]);

/** One student: roll number, name, class, and what they owe. */
export const StudentFeeRow = memo(function StudentFeeRow({
  row,
  month,
  height,
  first,
  toCollect,
  onOpen,
  onWhatsapp,
}: {
  row: FeeRow;
  month: DueMonth | null;
  height: number;
  first: boolean;
  /** Where a tap goes, for the screen reader. */
  toCollect: boolean;
  onOpen: (row: FeeRow) => void;
  /** Browsing only: a family that owes gets WhatsApp where the arrow was. */
  onWhatsapp?: (row: FeeRow) => void;
}) {
  const state = standing(row, month);
  const place = classLabel(row.className, row.sectionName);
  const left = LEFT.has(row.enrollmentStatus) ? words.left : null;
  // The amount takes the right side, so someone also not billed says it here.
  const unbilled = !row.billed && state.kind === "due" ? words.notBilled : null;

  const canMessage = Boolean(onWhatsapp && row.parentWhatsapp && state.kind === "due");
  // Greyed but still tappable while the class is held: the tap says why.
  const messageLabel = row.held ? whatsappCopy.feesNotFinal : whatsappCopy.label(row.parentName ?? "");

  return (
    <Pressable
      accessibilityRole="button"
      // The row is one item to a screen reader, so the inner button is an action on it.
      accessibilityActions={canMessage ? [{ name: "whatsapp", label: messageLabel }] : undefined}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "whatsapp") onWhatsapp?.(row);
      }}
      accessibilityLabel={[
        row.studentName,
        row.rollNumber ? words.roll(row.rollNumber) : null,
        place,
        left,
        unbilled,
        standingText(state),
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityHint={toCollect ? words.opensCollect : words.opensFees}
      onPress={() => onOpen(row)}
      style={({ pressed }) => [
        styles.row,
        { height },
        first ? null : styles.line,
        pressed ? styles.pressed : null,
      ]}
      testID={`fees-list-row-${row.studentId}`}
    >
      <View style={styles.roll}>
        <ThemedText
          variant="chip"
          color={colors.tone.neutral.fg}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          maxFontSizeMultiplier={1.1}
          style={styles.rollText}
        >
          {row.rollNumber || "–"}
        </ThemedText>
      </View>
      <View style={styles.who}>
        <ThemedText
          variant="bodyStrong"
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_SCALE}
          style={styles.name}
        >
          {row.studentName}
        </ThemedText>
        <ThemedText variant="meta" numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>
          {[place, left].filter(Boolean).join(" · ")}
          {unbilled ? (
            <ThemedText variant="chip" color={colors.tone.critical.fg}>
              {` · ${unbilled}`}
            </ThemedText>
          ) : null}
        </ThemedText>
      </View>
      <View style={state.kind === "not_billed" ? styles.notBilled : null}>
        <ThemedText
          variant={state.kind === "not_billed" ? "caption" : "bodyStrong"}
          color={STANDING_COLOR[state.kind]}
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={state.kind === "due" ? styles.amount : state.kind === "paid" ? styles.paid : null}
        >
          {state.kind === "due" ? formatMoney(state.amount) : standingText(state)}
        </ThemedText>
      </View>
      {canMessage ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={messageLabel}
          hitSlop={4}
          onPress={() => onWhatsapp?.(row)}
          style={({ pressed }) => [styles.whatsapp, row.held ? styles.whatsappHeld : null, pressed ? styles.whatsappPressed : null]}
          testID={`fees-list-whatsapp-${row.studentId}`}
        >
          <AppIcon name="whatsapp" size={20} color={row.held ? colors.chevron : WHATSAPP_GREEN} />
        </Pressable>
      ) : (
        <AppIcon name="chevronRight" size={16} color={colors.chevron} />
      )}
    </Pressable>
  );
});

const STANDING_COLOR = {
  due: colors.tone.critical.fg,
  paid: colors.accent,
  not_billed: colors.missing.urgentFg,
} as const;

function standingText(state: Standing): string {
  if (state.kind === "due") return words.due(formatMoney(state.amount));
  return state.kind === "paid" ? words.paidUp : words.notBilled;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingLeft: spacing.lg,
    paddingRight: spacing.md,
    backgroundColor: colors.surface,
  },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
  roll: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.field,
  },
  rollText: { fontVariant: ["tabular-nums"], textAlign: "center" },
  whatsapp: {
    width: 40,
    height: 40,
    marginRight: -spacing.xs,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: "#E3F7EA",
  },
  whatsappHeld: { backgroundColor: colors.field },
  whatsappPressed: { opacity: 0.6 },
  who: { flex: 1, minWidth: 0 },
  name: { lineHeight: 19 },
  amount: { fontVariant: ["tabular-nums"] },
  paid: { fontSize: fontSize.small },
  notBilled: {
    paddingHorizontal: 10,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.missing.urgentBg,
  },
});
