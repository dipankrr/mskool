import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";

import { initials } from "../../../components/avatar";
import { ThemedText } from "../../../components/themed-text";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize } from "../../../theme/tokens";

/** The same student always gets the same colour. */
function tintOf(id: string) {
  let sum = 0;
  for (let i = 0; i < id.length; i += 1) sum = (sum * 31 + id.charCodeAt(i)) % 997;
  return colors.person[sum % colors.person.length]!;
}

/**
 * A student's photo, or their initials on a soft colour. Photos in this list are
 * the one exception to the initials-only rule (ADR-057). Decorative: the row
 * around it says the name.
 */
export function StudentFace({
  id,
  name,
  photo,
  size = 32,
}: {
  id: string;
  name: string;
  photo: { id: string; url: string } | null;
  size?: number;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const shape = { width: size, height: size, borderRadius: size / 2 };
  if (photo && failed !== photo.id) {
    return (
      <Image
        source={{
          // A signed link that changes every few hours (ADR-063); the file
          // behind an id never changes, so the id is the cache key.
          uri: photo.url,
          cacheKey: photo.id,
        }}
        cachePolicy="disk"
        recyclingKey={photo.id}
        contentFit="cover"
        transition={120}
        onError={() => setFailed(photo.id)}
        style={[styles.photo, shape]}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    );
  }
  const tint = tintOf(id);
  return (
    <View
      style={[styles.empty, shape, { backgroundColor: tint.bg }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <ThemedText
        variant="caption"
        color={tint.fg}
        allowFontScaling={false}
        style={size >= 44 ? styles.large : null}
      >
        {initials(name)}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { backgroundColor: colors.field },
  empty: { alignItems: "center", justifyContent: "center" },
  large: { fontSize: fontSize.callout, fontFamily: fontFamily.semibold },
});
