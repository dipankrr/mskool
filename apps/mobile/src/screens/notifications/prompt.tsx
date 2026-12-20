import { StyleSheet, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { IconTile } from "../../components/icon-tile";
import { Notice } from "../../components/notice";
import { ThemedText } from "../../components/themed-text";
import { usePushPrompt } from "../../hooks/use-push";
import { notificationsCopy as c } from "../../lib/notifications-copy";
import { spacing } from "../../theme/tokens";

/**
 * Staff Home's one-time ask, after sign-in and never at first launch: what
 * they'll hear about, then "Turn on" (the phone's own prompt) or "Not now"
 * (asked again in a week).
 */
export function StaffPushPrompt({ style }: { style?: StyleProp<ViewStyle> }) {
  const prompt = usePushPrompt();
  if (!prompt.offer) return null;
  return (
    <Card style={style} testID="push-prompt">
      <View style={styles.row}>
        <IconTile name="bell" size={40} tone="accent" />
        <View style={styles.text}>
          <ThemedText variant="bodyStrong">{c.prompt.title}</ThemedText>
          <ThemedText variant="meta">{c.prompt.body}</ThemedText>
        </View>
      </View>
      <View style={styles.actions}>
        <CapsuleButton
          title={c.prompt.turnOn}
          size="compact"
          loading={prompt.asking}
          onPress={() => void prompt.turnOn()}
          testID="push-prompt-on"
        />
        <CapsuleButton title={c.prompt.notNow} size="compact" variant="secondary" onPress={prompt.notNow} testID="push-prompt-later" />
      </View>
    </Card>
  );
}

/** The inbox's top notice when the phone refused for good: only settings can change it. */
export function StaffPushOff({ style }: { style?: StyleProp<ViewStyle> }) {
  const prompt = usePushPrompt();
  if (!prompt.blocked) return null;
  return (
    <Notice tone="caution" icon="bellOff" title={c.off.title} message={c.off.body} style={style} testID="push-off">
      <CapsuleButton title={c.off.action} size="mini" variant="secondary" onPress={prompt.openSettings} style={styles.start} />
    </Notice>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  text: { flex: 1, gap: spacing.xxs },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  start: { alignSelf: "flex-start", marginTop: spacing.sm },
});
