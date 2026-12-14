import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { BottomSheetModal, BottomSheetView } from "../../components/bottom-sheet";
import { SheetScrollView } from "../../components/sheet-scroll-view";
import { useFamilyTheme } from "../theme";
import { FText } from "./f-text";

/**
 * A bottom sheet in the family look (`components.sheet`), on the same
 * engine as the staff sheets. The caller owns `visible`.
 */
export function FSheet({
  visible,
  onDismiss,
  title,
  children,
}: {
  visible: boolean;
  onDismiss: () => void;
  title?: string;
  children: ReactNode;
}) {
  const ref = useRef<BottomSheetModal>(null);
  const theme = useFamilyTheme();
  const k = theme.components.sheet;

  useEffect(() => {
    if (visible) ref.current?.present();
    else ref.current?.dismiss();
  }, [visible]);

  return (
    <BottomSheetModal
      ref={ref}
      enablePanDownToClose
      onDismiss={onDismiss}
      backgroundStyle={{ backgroundColor: k.bg, borderRadius: k.radius }}
      handleIndicatorStyle={{ backgroundColor: k.grabber }}
    >
      <BottomSheetView style={{ paddingHorizontal: k.padding, paddingBottom: theme.space.huge, gap: theme.space.md }}>
        {title ? (
          <FText variant="heading" accessibilityRole="header">
            {title}
          </FText>
        ) : null}
        <SheetScrollView
          opensAt={0.6}
          sheetColor={k.bg}
          below={theme.space.huge}
          contentContainerStyle={{ gap: theme.components.row.stackGap }}
        >
          {children}
        </SheetScrollView>
      </BottomSheetView>
    </BottomSheetModal>
  );
}
