import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";

import { useFamilyTheme } from "../theme";
import { FText } from "./f-text";

/** The same name always gets the same colour. */
function indexOf(name: string, count: number): number {
  let sum = 0;
  for (const letter of name) sum = (sum * 31 + letter.codePointAt(0)!) >>> 0;
  return sum % count;
}

/**
 * A person: their photo when the school has one, else the first letter of
 * their name on a colour of their own. Decorative; the name is beside it.
 */
export function FAvatar({ name, photo, size = 36, ring }: { name: string; photo?: string | null; size?: number; ring?: string }) {
  const { sky } = useFamilyTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const colors = sky.avatar[indexOf(name, sky.avatar.length)]!;
  const show = photo && photo !== failed;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.box,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.bg },
        ring ? { boxShadow: size > 48 ? `0 0 0 2px ${sky.white}, 0 0 0 5px ${ring}` : `0 0 0 2px ${ring}` } : null,
      ]}
    >
      <FText variant={size > 80 ? "skyWordSmall" : size > 48 ? "skyTitle" : size > 44 ? "skyHeading" : "skyNoteStrong"} tint={colors.fg} allowFontScaling={false}>
        {[...name.trim()][0]?.toUpperCase() ?? ""}
      </FText>
      {show ? (
        <Image
          source={{ uri: photo }}
          cachePolicy="disk"
          contentFit="cover"
          transition={160}
          onError={() => setFailed(photo)}
          style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center" },
});
