import { StyleSheet } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { useConnection } from "../lib/connection";
import { copy } from "../lib/copy";
import { toFriendlyError } from "../lib/errors";
import { spacing } from "../theme/tokens";
import { CapsuleButton } from "./capsule-button";
import { Card } from "./card";
import { ThemedText } from "./themed-text";

/**
 * The one way a failed fetch renders: the friendly sentence from
 * `lib/errors` (never a raw server string) and, when the failure could
 * plausibly succeed on retry, a Retry control. Screens decide placement;
 * this card owns the wording and the retry semantics. While mskool can't be
 * reached it says the screen will open by itself: the reconnect reads it again.
 */
export function ErrorCard({
  cause,
  onRetry,
  testID,
  flat,
  style,
}: {
  cause: unknown;
  onRetry?: () => void;
  testID?: string;
  /** Inside a card or a sheet: the same words without a second card. */
  flat?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const status = useConnection();
  const friendly = toFriendlyError(cause);
  const line =
    friendly.kind !== "network" || status === "ok"
      ? friendly.message
      : status === "offline"
        ? copy.errors.offlineLoad
        : copy.errors.serverDownLoad;
  return (
    <Card testID={testID} style={[flat ? styles.flat : null, style]}>
      <ThemedText variant="body">{line}</ThemedText>
      {friendly.retryable && onRetry ? (
        <CapsuleButton
          title={copy.common.retry}
          variant="secondary"
          size="compact"
          onPress={onRetry}
          testID={testID ? `${testID}-retry` : undefined}
          style={styles.retry}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  flat: { borderWidth: 0 },
  retry: {
    marginTop: spacing.md,
  },
});
