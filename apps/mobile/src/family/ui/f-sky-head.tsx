import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Glyph } from "../art";
import { useFamilyTheme } from "../theme";
import { FTap } from "./f-box";
import { FText } from "./f-text";

/** The bar of a page that has a way back: the button, its name, and maybe something at the end. */
export function FSkyHead({ title, onBack, end, testID }: { title?: string; onBack?: () => void; end?: ReactNode; testID?: string }) {
  const { t } = useTranslation();
  const { sky } = useFamilyTheme();
  return (
    <View style={styles.head}>
      {onBack ? (
        <FTap testID={testID} label={t("back")} onPress={onBack} hitSlop={6} style={[styles.back, { borderRadius: sky.round.button, backgroundColor: sky.inset }]}>
          <Glyph name="left" size={21} color={sky.white} />
        </FTap>
      ) : null}
      <View style={styles.grow}>
        {title ? (
          <FText variant="skyTitle" tint={sky.white} accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.1}>
            {title}
          </FText>
        ) : null}
      </View>
      {end}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
