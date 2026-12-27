import { Fragment, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import Animated, { ReduceMotion, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { Glyph } from "../art";
import { useFamilyTheme } from "../theme";
import type { SkyHue } from "../theme";
import { FTap } from "./f-box";
import { FText } from "./f-text";

/** `lead` stands before the label, `note` is a quiet second line; `heading` starts a group above this row. */
export type FMenuItem = { key: string; label: string; note?: string; heading?: string; value?: ReactNode; lead?: ReactNode; selected?: boolean; disabled?: boolean };

/** A short list that drops from the control that opened it. `top` is where, in window points. */
export function FMenu({
  open,
  onClose,
  top,
  items,
  onPick,
  hue,
  side = "left",
  testID,
}: {
  open: boolean;
  onClose: () => void;
  top: number;
  items: FMenuItem[];
  onPick: (key: string) => void;
  hue: SkyHue;
  /** The edge the opening control stands at. */
  side?: "left" | "right";
  testID?: string;
}) {
  const { sky, motion } = useFamilyTheme();
  const { t } = useTranslation();
  // Stays mounted while it fades out.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  const shown = useSharedValue(0);

  useEffect(() => {
    shown.set(
      withTiming(open ? 1 : 0, { duration: open ? motion.base : motion.quick, reduceMotion: ReduceMotion.System }, (done) => {
        if (done && !open) runOnJS(setMounted)(false);
      }),
    );
  }, [open, shown, motion.base, motion.quick]);

  const scrim = useAnimatedStyle(() => ({ opacity: shown.value }));
  const panel = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: (1 - shown.value) * -10 }, { scale: 0.94 + shown.value * 0.06 }],
  }));

  return (
    <Modal visible={mounted} transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: sky.scrim }, scrim]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t("close")} />
      </Animated.View>
      <Animated.View
        testID={testID}
        accessibilityRole="menu"
        style={[styles.panel, side === "left" ? styles.left : styles.right, { top, backgroundColor: sky.white, borderRadius: sky.round.menu, boxShadow: sky.menuShadow }, panel]}
      >
        <ScrollView contentContainerStyle={styles.inside} showsVerticalScrollIndicator={false}>
          {items.map((item) => (
            <Fragment key={item.key}>
            {item.heading ? (
              <FText variant="skySmall" tint={sky.soft} accessibilityRole="header" style={styles.heading}>
                {item.heading}
              </FText>
            ) : null}
            <FTap
              testID={testID ? `${testID}-${item.key}` : undefined}
              role="menuitem"
              state={{ selected: item.selected }}
              disabled={item.disabled}
              onPress={() => onPick(item.key)}
              style={[styles.row, { borderRadius: sky.round.menuRow }, item.selected ? { backgroundColor: sky.hue[hue].tint } : null]}
            >
              {item.lead}
              <View style={[styles.grow, item.note ? styles.two : null]}>
                <FText variant={item.selected ? "skyRowStrong" : "skyRow"} tint={item.disabled ? sky.soft : sky.ink} numberOfLines={1}>
                  {item.label}
                </FText>
                {item.note ? (
                  <FText variant="skySmall" tint={sky.soft} numberOfLines={1}>
                    {item.note}
                  </FText>
                ) : null}
              </View>
              {item.value}
              <View style={styles.tick}>{item.selected ? <Glyph name="tick" size={20} color={sky.hue[hue].fg} /> : null}</View>
            </FTap>
            </Fragment>
          ))}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  panel: { position: "absolute", width: 290, maxHeight: 520 },
  left: { left: 16, transformOrigin: "40px 0px" },
  right: { right: 16, transformOrigin: "250px 0px" },
  inside: { padding: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, paddingLeft: 14, paddingRight: 8 },
  grow: { flex: 1, minWidth: 0 },
  two: { paddingVertical: 7 },
  heading: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4 },
  tick: { width: 22, alignItems: "flex-end" },
});
