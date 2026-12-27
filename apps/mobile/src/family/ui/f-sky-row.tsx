import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Glyph } from "../art";
import type { GlyphName } from "../art";
import { useFamilyTheme } from "../theme";
import { FTap } from "./f-box";
import { FText } from "./f-text";

type MarkColor = "green" | "blue" | "yellow" | "red" | "violet";

/**
 * A row in a white card: a picture or a line icon on its own colour, a name,
 * maybe a quiet second line, and one thing at the end. Without `onPress` it
 * only tells something.
 */
export function FSkyRow({
  title,
  note,
  lead,
  icon,
  color = "blue",
  end,
  first = false,
  onPress,
  label,
  role,
  testID,
}: {
  title: string;
  note?: string | null;
  lead?: ReactNode;
  icon?: GlyphName;
  color?: MarkColor;
  end?: ReactNode;
  first?: boolean;
  onPress?: () => void;
  label?: string;
  role?: "button" | "link";
  testID?: string;
}) {
  const { sky } = useFamilyTheme();
  const { mark } = sky.profile;
  const inside = (
    <>
      {first ? null : <View style={[styles.rule, { backgroundColor: sky.line }]} />}
      {lead ?? (icon ? (
        <View style={[styles.mark, { borderRadius: mark.radius, backgroundColor: mark[color].bg }]}>
          <Glyph name={icon} size={21} weight={2.1} color={mark[color].fg} />
        </View>
      ) : null)}
      <View style={styles.grow}>
        <FText variant="skyRowStrong" tint={sky.ink} numberOfLines={2}>
          {title}
        </FText>
        {note ? (
          <FText variant="skyNote" tint={sky.soft} numberOfLines={2}>
            {note}
          </FText>
        ) : null}
      </View>
      {end}
    </>
  );
  if (!onPress) {
    return (
      <View testID={testID} accessible accessibilityLabel={label ?? [title, note].filter(Boolean).join(", ")} style={styles.row}>
        {inside}
      </View>
    );
  }
  return (
    <FTap testID={testID} role={role} label={label ?? [title, note].filter(Boolean).join(", ")} onPress={onPress} scaleTo={0.985} style={styles.row}>
      {inside}
    </FTap>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 70, paddingHorizontal: 16, paddingVertical: 11 },
  mark: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderCurve: "continuous" },
  rule: { position: "absolute", left: 72, right: 16, top: 0, height: 1 },
});
