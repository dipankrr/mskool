import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { useFamilyTheme } from "../theme";
import { FText } from "./f-text";

/** A short last word ("Exercise 4", "check it") never stands on a line alone. A long pair may part: together it could be too wide. */
const keepLast = (text: string) => text.replace(/(\S+) (\S{1,4})$/, (all, word: string, last: string) => (word.length + last.length > 10 ? all : `${word}\u00a0${last}`));

/** The one main fact on the sky, with a drawing at its end. */
export function FSkyHero({ children, art, compact = false }: { children: ReactNode; art?: ReactNode; compact?: boolean }) {
  return (
    <View style={[styles.hero, compact ? styles.compact : null]}>
      <View style={styles.grow}>{children}</View>
      {art}
    </View>
  );
}

/** Its big word: "2 left". Long ones are set smaller; `title` is for a name someone typed. */
export function FSkyWord({ children, long = false, title = false, testID }: { children: string; long?: boolean; title?: boolean; testID?: string }) {
  const { sky } = useFamilyTheme();
  const small = title || long || children.length > 9;
  return (
    <FText
      variant={title ? "skyFigure" : small ? "skyWordSmall" : "skyWord"}
      tint={sky.white}
      numberOfLines={small ? 3 : 1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
      maxFontSizeMultiplier={1.1}
      accessibilityRole="header"
      testID={testID}
    >
      {keepLast(children)}
    </FText>
  );
}

export function FSkyNote({ children }: { children: string }) {
  const { sky } = useFamilyTheme();
  return (
    <FText variant="skyRow" tint={sky.onSkySoft} numberOfLines={3} maxFontSizeMultiplier={1.2} style={styles.note}>
      {keepLast(children)}
    </FText>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  hero: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 140, paddingLeft: 8, paddingRight: 4, paddingTop: 12, paddingBottom: 22 },
  compact: { minHeight: 126, paddingTop: 8 },
  note: { marginTop: 4 },
});
