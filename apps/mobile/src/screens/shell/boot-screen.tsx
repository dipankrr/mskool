import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";

import { Bookie } from "../../components/bookie";
import { CapsuleButton } from "../../components/capsule-button";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { spacing } from "../../theme/tokens";

/** Matches the still splash's book (`imageWidth` 180 in app.json), so it seems to wake up. */
const BOOKIE_WIDTH = 170;
/** The splash picture carries a shadow below the book, so its book sits this much above centre. */
const BOOKIE_LIFT = 13;
/** A short wait needs no words. */
const SAY_MS = 1_500;
const SLOW_MS = 15_000;

/**
 * What a slow launch shows: the splash's Bookie, now blinking, then a line
 * saying what is happening, then a way to try again. It covers the routes
 * from the root layout until we know who is signed in; the index route shows
 * it again with `error` when that could not be found out.
 */
export function BootScreen({
  onRetry,
  error,
  retrying = false,
}: {
  onRetry: () => void;
  error?: string;
  retrying?: boolean;
}) {
  const [stage, setStage] = useState<"quiet" | "saying" | "slow">("quiet");
  const [tries, setTries] = useState(0);

  useEffect(() => {
    const say = setTimeout(() => setStage("saying"), SAY_MS);
    const slow = setTimeout(() => setStage("slow"), SLOW_MS);
    return () => {
      clearTimeout(say);
      clearTimeout(slow);
    };
  }, [tries]);

  const retry = () => {
    setStage("saying");
    setTries((n) => n + 1);
    onRetry();
  };

  const slow = stage === "slow";
  const line = error ?? (slow ? copy.boot.slow : copy.boot.connecting);

  return (
    <Animated.View style={styles.screen} exiting={FadeOut.duration(180)} testID="boot-screen">
      <Bookie size={BOOKIE_WIDTH} mood={error ? "worried" : "calm"} outline={false} style={styles.bookie} />
      <View style={styles.below} accessibilityLiveRegion="polite">
        {error || stage !== "quiet" ? (
          <Animated.View key={line} entering={FadeIn.duration(250)} style={styles.words}>
            {error ? (
              <ThemedText variant="name" style={styles.centered}>
                {copy.boot.errorTitle}
              </ThemedText>
            ) : null}
            <ThemedText variant="subtitle" style={styles.centered}>
              {line}
            </ThemedText>
            {error || slow ? (
              <CapsuleButton
                title={copy.common.retry}
                size="compact"
                variant="secondary"
                loading={retrying}
                onPress={retry}
                style={styles.retry}
                testID="boot-retry"
              />
            ) : null}
          </Animated.View>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    // The splash's own white, not the app canvas, so the hand-over is unseen.
    backgroundColor: "#FFFFFF",
  },
  bookie: { marginTop: -2 * BOOKIE_LIFT },
  // Placed from the middle, so words arriving never move Bookie.
  below: {
    position: "absolute",
    top: "50%",
    left: spacing.xxl,
    right: spacing.xxl,
    paddingTop: BOOKIE_WIDTH / 2 + spacing.xl,
  },
  words: { alignItems: "center", gap: spacing.md },
  centered: { textAlign: "center" },
  // The compact capsule hugs the start edge by itself.
  retry: { alignSelf: "center" },
});
