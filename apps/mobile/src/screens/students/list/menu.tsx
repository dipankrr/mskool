import { useState } from "react";
import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "../../../components/themed-text";
import { colors } from "../../../theme/brand-admin";
import { fontSize, radius, shadow, spacing } from "../../../theme/tokens";

type Anchor = { top: number; bottom: number; left: number; right: number };

/** Opens a menu under the button that was pressed, wherever it is on screen. */
export function useAnchoredMenu() {
  const [button, setButton] = useState<View | null>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const { width, height } = useWindowDimensions();
  return {
    /** Give this to the button as its `ref`. */
    attach: setButton,
    anchor,
    open: () =>
      button?.measureInWindow((x, y, w, h) =>
        setAnchor({
          top: y + h + spacing.sm,
          bottom: height - y + spacing.sm,
          left: x,
          right: width - x - w,
        }),
      ),
    close: () => setAnchor(null),
  };
}

/**
 * A small menu hanging under its button. A Modal, so Android back and a tap
 * anywhere else close it and a screen reader stays inside it.
 */
export function AnchoredMenu({
  anchor,
  span,
  above = false,
  minWidth,
  onClose,
  children,
  testID,
}: {
  anchor: Anchor | null;
  /** `full` fills the screen's width; `start`/`end` line up with the button's side. */
  span: "full" | "start" | "end";
  /** Opens upwards, for a button near the bottom of the screen. */
  above?: boolean;
  minWidth?: number;
  onClose: () => void;
  children: ReactNode;
  testID: string;
}) {
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  if (!anchor) return null;
  const place =
    span === "full"
      ? { left: spacing.lg, right: spacing.lg }
      : span === "end"
        ? { right: anchor.right, maxWidth: width - anchor.right - spacing.lg }
        : { left: anchor.left, maxWidth: width - anchor.left - spacing.lg };
  return (
    <Modal
      transparent
      visible
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close"
      />
      <View
        testID={testID}
        style={[
          styles.menu,
          place,
          {
            ...(above ? { bottom: anchor.bottom } : { top: anchor.top }),
            minWidth,
            maxHeight: above
              ? height - anchor.bottom - insets.top - spacing.xl
              : height - anchor.top - insets.bottom - spacing.xl,
          },
        ]}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** One line in a menu: a label, and a quiet number or tick on the right. */
export function MenuRow({
  label,
  detail,
  selected = false,
  onPress,
  testID,
}: {
  label: string;
  detail?: string;
  selected?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed ? styles.pressed : null,
        selected ? styles.selected : null,
      ]}
      testID={testID}
    >
      <ThemedText
        variant="bodyStrong"
        color={selected ? colors.onAccent : colors.ink}
        style={styles.label}
      >
        {label}
      </ThemedText>
      {detail ? (
        <ThemedText variant="meta" color={selected ? colors.onBandMuted : colors.muted}>
          {detail}
        </ThemedText>
      ) : null}
    </Pressable>
  );
}

/** The classes as a grid, so every one shows at once. Long names get two columns. */
export function ClassGrid({
  options,
  currentId,
  allLabel,
  onSelect,
}: {
  options: { id: string; label: string; name: string }[];
  currentId: string | null;
  allLabel: string;
  onSelect: (id: string | null) => void;
}) {
  const columns = options.some((option) => option.label.length > 8) ? 2 : 4;
  return (
    <View style={styles.grid}>
      <GridCell
        label={allLabel}
        name={allLabel}
        basis="100%"
        selected={currentId === null}
        onPress={() => onSelect(null)}
        testID="students-class-all"
      />
      {options.map((option) => (
        <GridCell
          key={option.id}
          label={columns === 4 ? option.label : option.name}
          name={option.name}
          basis={columns === 4 ? "23%" : "48.6%"}
          selected={currentId === option.id}
          onPress={() => onSelect(option.id)}
          testID={`students-class-${option.id}`}
        />
      ))}
    </View>
  );
}

function GridCell({
  label,
  name,
  basis,
  selected,
  onPress,
  testID,
}: {
  label: string;
  name: string;
  basis: "100%" | "48.6%" | "23%";
  selected: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={name}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.cell,
        { width: basis, flexGrow: basis === "100%" ? 1 : 0 },
        pressed ? styles.pressed : null,
        selected ? styles.selected : null,
      ]}
      testID={testID}
    >
      <ThemedText
        variant={label.length <= 2 ? "name" : "chip"}
        color={selected ? colors.onAccent : colors.ink}
        numberOfLines={2}
        style={styles.cellLabel}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "transparent" },
  menu: {
    position: "absolute",
    borderRadius: 20,
    backgroundColor: colors.surface,
    boxShadow: `0 0 0 1px ${colors.hairline}, ${shadow.floating}`,
    overflow: "hidden",
  },
  content: { padding: spacing.sm },
  row: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  label: { flex: 1 },
  pressed: { backgroundColor: colors.field },
  selected: { backgroundColor: colors.band },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: "2.6%", rowGap: 6 },
  cell: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.canvas,
  },
  cellLabel: { textAlign: "center", lineHeight: fontSize.callout + 4 },
});
