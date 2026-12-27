import { useState } from "react";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { Glyph } from "../art";
import { childClass, useFamilyChild } from "../child-context";
import { useFamilyTheme } from "../theme";
import { FAvatar, FSheet, FTap, FText } from "../ui";

/**
 * The child's photo at the end of a new-look header. With more than one
 * child it opens the switcher; with one it opens their profile.
 */
export function SkyChild() {
  const { t } = useTranslation("family");
  const { sky } = useFamilyTheme();
  const { children, child, select, line } = useFamilyChild();
  const [open, setOpen] = useState(false);
  if (!child) return null;
  const many = children.length > 1;
  return (
    <>
      <FTap
        testID="family-child"
        label={line}
        hint={many ? t("switcher.hint") : undefined}
        hitSlop={4}
        onPress={() => (many ? setOpen(true) : router.push("/family/profile"))}
      >
        <FAvatar name={child.name} photo={child.photo?.thumbUrl ?? child.photo?.url} size={40} ring={sky.white} />
      </FTap>
      <FSheet visible={open} onDismiss={() => setOpen(false)} title={t("switcher.title")}>
        {children.map((c) => (
          <FTap
            key={c.studentId}
            testID={`family-child-${c.studentId}`}
            label={c.name}
            state={{ selected: c.studentId === child.studentId }}
            onPress={() => {
              select(c.studentId);
              setOpen(false);
            }}
            style={styles.row}
          >
            <FAvatar name={c.name} photo={c.photo?.thumbUrl ?? c.photo?.url} size={48} />
            <View style={styles.grow}>
              <FText variant="skyRowStrong" tint={sky.ink} numberOfLines={1}>
                {c.name}
              </FText>
              <FText variant="skyNote" tint={sky.soft} numberOfLines={1}>
                {childClass(t, c)}
              </FText>
            </View>
            {c.studentId === child.studentId ? <Glyph name="tick" color={sky.hue.blue.fg} /> : null}
          </FTap>
        ))}
      </FSheet>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 64 },
  grow: { flex: 1, minWidth: 0 },
});
