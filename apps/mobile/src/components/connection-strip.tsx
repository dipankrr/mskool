import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import type { ReactNode } from "react";

import { connection, useConnection } from "../lib/connection";
import type { ConnectionStatus } from "../lib/connection";
import { copy } from "../lib/copy";
import { colors } from "../theme/brand-admin";
import { gutter, spacing } from "../theme/tokens";
import { AppIcon } from "./app-icon";
import { ThemedText } from "./themed-text";

/** How long "Back online" stays before the strip goes. */
const BACK_MS = 2_000;

/**
 * The whole app above one thin strip, there only while mskool can't be
 * reached and for a moment after. The strip takes its own room at the bottom,
 * so it never covers a tab, a save bar or a field; the inner provider measures
 * again, so screens don't leave room for the gesture bar twice.
 */
export function ConnectionFrame({ quiet, children }: { quiet: boolean; children: ReactNode }) {
  return (
    <View style={styles.fill}>
      <SafeAreaProvider style={styles.fill}>{children}</SafeAreaProvider>
      {quiet ? null : <ConnectionStrip />}
    </View>
  );
}

function ConnectionStrip() {
  const status = useConnection();
  const insets = useSafeAreaInsets();
  const [seen, setSeen] = useState<ConnectionStatus>(status);
  const [back, setBack] = useState(false);
  if (seen !== status) {
    setSeen(status);
    setBack(status === "ok");
  }

  useEffect(() => {
    if (!back) return;
    const timer = setTimeout(() => setBack(false), BACK_MS);
    return () => clearTimeout(timer);
  }, [back]);

  if (status === "ok" && !back) return null;
  const c = copy.connection;
  const line = status === "ok" ? c.back : status === "offline" ? c.offline : c.server;

  return (
    <Animated.View
      entering={FadeIn.duration(180)}
      testID="connection-strip"
      style={[styles.strip, { paddingBottom: insets.bottom, backgroundColor: status === "ok" ? colors.accent : colors.ink }]}
    >
      <View style={styles.row}>
        <View style={styles.words} accessible accessibilityRole="alert" accessibilityLiveRegion="polite" accessibilityLabel={line}>
          <AppIcon name={status === "ok" ? "check" : status === "offline" ? "offline" : "warning"} size={16} color="#FFFFFF" />
          <ThemedText variant="caption" color="#FFFFFF" numberOfLines={1} maxFontSizeMultiplier={1.4} style={styles.line}>
            {line}
          </ThemedText>
        </View>
        {status === "ok" ? null : (
          <Pressable
            accessibilityRole="button"
            hitSlop={{ top: 8, bottom: 8 }}
            onPress={() => void connection.checkNow()}
            style={({ pressed }) => [styles.try, pressed ? styles.pressed : null]}
            testID="connection-try"
          >
            <ThemedText variant="caption" color="#FFFFFF" maxFontSizeMultiplier={1.4} style={styles.tryText}>
              {c.tryNow}
            </ThemedText>
          </Pressable>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strip: { paddingHorizontal: gutter },
  row: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: spacing.md },
  words: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  line: { flexShrink: 1 },
  try: { minHeight: 36, justifyContent: "center", paddingLeft: spacing.sm },
  tryText: { textDecorationLine: "underline" },
  pressed: { opacity: 0.6 },
});
