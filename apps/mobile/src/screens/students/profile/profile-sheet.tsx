import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";

import { BottomSheetModal } from "../../../components/bottom-sheet";
import { SheetScrollView } from "../../../components/sheet-scroll-view";
import { colors } from "../../../theme/brand-admin";
import { spacing } from "../../../theme/tokens";

/**
 * The profile's read-and-pick sheets (More, recent homework, all details): the same
 * bottom sheet ChoiceSheet uses, driven by `visible`. It opens at up to 78% of the
 * screen and rises when scrolled.
 */
export function ProfileSheet({
  visible,
  onDismiss,
  testID,
  children,
}: {
  visible: boolean;
  onDismiss: () => void;
  testID: string;
  children: ReactNode;
}) {
  const ref = useRef<BottomSheetModal>(null);

  useEffect(() => {
    if (visible) ref.current?.present();
    else ref.current?.dismiss();
  }, [visible]);

  return (
    <BottomSheetModal
      ref={ref}
      enablePanDownToClose
      onDismiss={onDismiss}
      backgroundStyle={{ backgroundColor: colors.surface }}
      handleIndicatorStyle={{ backgroundColor: colors.grabber }}
    >
      <SheetScrollView testID={testID} opensAt={0.78} contentContainerStyle={styles.content}>
        {children}
      </SheetScrollView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: spacing.xs,
    paddingBottom: spacing.huge,
  },
});
