import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { WHATSAPP_GREEN, openWhatsapp, whatsappCopy as words } from "../lib/whatsapp";
import { colors } from "../theme/brand-admin";
import { radius, spacing } from "../theme/tokens";
import { AppIcon } from "./app-icon";
import { CapsuleButton } from "./capsule-button";
import { FormSheet } from "./form-sheet";
import { ThemedText } from "./themed-text";

const TINT = "#E3F7EA";

export type WhatsappItem = {
  key: string;
  /** The student, as the row's title. */
  student: string;
  parent: string;
  digits: string | null;
  text: string | undefined;
};

/**
 * Many families at once. WhatsApp opens one chat at a time, so each family has
 * its own button; coming back, the ticks say who has been opened. Families
 * without a number stay in the list, so nobody is thought to be told.
 */
export function WhatsappSheet({ title, items, onClose }: { title: string; items: readonly WhatsappItem[]; onClose: () => void }) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const reachable = items.filter((item) => item.digits);
  // Who can be told comes first; the rest are for the record.
  const inOrder = [...reachable, ...items.filter((item) => !item.digits)];
  return (
    <FormSheet
      title={title}
      onClose={onClose}
      testIDPrefix="whatsapp-sheet"
      footer={<CapsuleButton title={words.done} variant="secondary" size="compact" onPress={onClose} testID="whatsapp-sheet-done" style={styles.stretch} />}
    >
      <ThemedText variant="meta">{words.oneAtATime}</ThemedText>
      <ThemedText variant="caption" color={colors.muted} accessibilityLiveRegion="polite">
        {words.opened(reachable.filter((item) => opened.has(item.key)).length, reachable.length)}
      </ThemedText>
      <View>
        {inOrder.map((item, index) => {
          const { digits } = item;
          const done = opened.has(item.key);
          return (
            <View key={item.key} style={[styles.row, index > 0 ? styles.rule : null]}>
              <View style={styles.who}>
                <ThemedText variant="bodyStrong" numberOfLines={1}>
                  {item.student}
                </ThemedText>
                <ThemedText variant="meta" numberOfLines={1}>
                  {digits ? [item.parent, digits].filter(Boolean).join(" · ") : words.noNumber}
                </ThemedText>
              </View>
              {digits ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${words.label(item.parent)}, ${item.student}`}
                  accessibilityState={{ checked: done }}
                  onPress={() => {
                    openWhatsapp(digits, item.text);
                    setOpened((now) => new Set(now).add(item.key));
                  }}
                  style={({ pressed }) => [styles.open, done ? styles.done : null, pressed ? styles.pressed : null]}
                  testID={`whatsapp-sheet-open-${item.key}`}
                >
                  <AppIcon name={done ? "check" : "whatsapp"} size={18} color={done ? WHATSAPP_GREEN : colors.onAccent} />
                  <ThemedText variant="chip" color={done ? WHATSAPP_GREEN : colors.onAccent}>
                    {done ? words.openedOne : words.open}
                  </ThemedText>
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </View>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  stretch: { alignSelf: "stretch" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 60, paddingVertical: spacing.xs },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  who: { flex: 1, minWidth: 0 },
  open: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: WHATSAPP_GREEN,
  },
  done: { backgroundColor: TINT },
  pressed: { opacity: 0.8 },
});
