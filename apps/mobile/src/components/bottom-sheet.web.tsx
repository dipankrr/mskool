import { useImperativeHandle, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { copy } from "../lib/copy";
import { colors } from "../theme/brand-admin";
import { radius, spacing } from "../theme/tokens";

/**
 * The browser's bottom sheet. It is the same `Modal` the form sheets use, so
 * whichever opened last is on top: a dropdown inside a form sheet works.
 * Mounted only while it shows, which is what keeps that order right.
 */
export function BottomSheetModal({
  ref,
  children,
  onDismiss,
  backgroundStyle,
  handleIndicatorStyle,
}: {
  ref?: Ref<{ present: () => void; dismiss: () => void }>;
  children: ReactNode;
  onDismiss?: () => void;
  /** The phones' prop; every sheet here closes by its backdrop. */
  enablePanDownToClose?: boolean;
  backgroundStyle?: StyleProp<ViewStyle>;
  handleIndicatorStyle?: StyleProp<ViewStyle>;
}) {
  const [visible, setVisible] = useState(false);
  // Outlives `visible` by the slide out.
  const [mounted, setMounted] = useState(false);
  const open = useRef(false);

  const dismiss = () => {
    if (!open.current) return;
    open.current = false;
    setVisible(false);
    // Now, not after the slide: a file chooser only opens from the tap itself.
    onDismiss?.();
  };
  const present = () => {
    open.current = true;
    setMounted(true);
    setVisible(true);
  };
  useImperativeHandle(ref, () => ({ present, dismiss }));

  if (!mounted) return null;
  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={dismiss} onDismiss={() => {
        // Opened again while it was still sliding out: that one stays.
        if (!open.current) setMounted(false);
      }}>
      <View style={styles.page}>
        <Pressable accessibilityRole="none" tabIndex={-1} style={styles.backdrop} onPress={dismiss} />
        <View style={[styles.sheet, backgroundStyle, squareFoot]}>
          <Pressable accessibilityRole="button" accessibilityLabel={copy.common.close} onPress={dismiss} style={styles.handle}>
            <View style={[styles.grabber, handleIndicatorStyle]} />
          </Pressable>
          {children}
        </View>
      </View>
    </Modal>
  );
}

/** Plain, not from `StyleSheet`: only that wins over a caller's own `borderRadius` in a browser. */
const squareFoot = { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 };

export const BottomSheetView = View;
export const BottomSheetScrollView = ScrollView;
export const BottomSheetTextInput = TextInput;

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim, outlineStyle: "solid", outlineWidth: 0 },
  sheet: {
    maxHeight: "94%",
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  handle: { alignItems: "center", paddingVertical: spacing.sm },
  grabber: { width: 40, height: 4, borderRadius: radius.full, backgroundColor: colors.grabber },
});
