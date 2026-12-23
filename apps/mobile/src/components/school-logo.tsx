import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";

/** The school's logo (ADR-099) on white, or `fallback` when there is none or it can't load. */
export function SchoolLogo({
  logo,
  size,
  radius,
  fallback = null,
}: {
  logo: { id: string; url: string } | null | undefined;
  size: number;
  radius: number;
  fallback?: ReactNode;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!logo || broken === logo.url) return <>{fallback}</>;
  const inner = size - Math.max(4, Math.round(size * 0.14));
  return (
    <View
      style={[styles.box, { width: size, height: size, borderRadius: radius }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image
        source={{ uri: logo.url, cacheKey: logo.id }}
        style={{ width: inner, height: inner }}
        contentFit="contain"
        transition={120}
        onError={() => setBroken(logo.url)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "rgba(16, 24, 40, 0.1)",
  },
});
