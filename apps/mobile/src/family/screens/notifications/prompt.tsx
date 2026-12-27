import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { usePushPrompt } from "../../../hooks/use-push";
import { Enter } from "../../motion";
import { useFamilyTheme } from "../../theme";
import { FBox, FSkyButton, FText } from "../../ui";

/**
 * Asked on Home after sign-in, never at first launch: what they'll get, then
 * "Turn on" (the phone's own prompt) or "Not now" (back in a week).
 */
export function FamilyPushPrompt() {
  const prompt = usePushPrompt();
  return prompt.offer ? <PushPromptCard asking={prompt.asking} onYes={() => void prompt.turnOn()} onLater={prompt.notNow} /> : null;
}

export function PushPromptCard({ asking = false, onYes, onLater }: { asking?: boolean; onYes: () => void; onLater: () => void }) {
  const { t } = useTranslation("notifications");
  const { sky } = useFamilyTheme();
  return (
    <Enter style={styles.prompt}>
      <FBox testID="push-prompt" style={styles.card}>
        <View>
          <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header">
            {t("prompt.title")}
          </FText>
          <FText variant="skyNote" tint={sky.soft}>
            {t("prompt.body")}
          </FText>
        </View>
        <View style={styles.buttons}>
          <FSkyButton testID="push-prompt-on" label={t("prompt.turnOn")} loading={asking} onPress={onYes} style={styles.text} />
          <FSkyButton testID="push-prompt-later" look="soft" label={t("prompt.notNow")} onPress={onLater} style={styles.text} />
        </View>
      </FBox>
    </Enter>
  );
}

/** The inbox's top card when the phone refused for good: only settings can change it. */
export function FamilyPushOff() {
  const prompt = usePushPrompt();
  return prompt.blocked ? <PushOffCard onSettings={prompt.openSettings} /> : null;
}

export function PushOffCard({ onSettings }: { onSettings: () => void }) {
  const { t } = useTranslation("notifications");
  const { sky } = useFamilyTheme();
  return (
    <FBox testID="push-off" style={styles.card}>
      <View>
        <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header">
          {t("off.title")}
        </FText>
        <FText variant="skyNote" tint={sky.soft}>
          {t("off.body")}
        </FText>
      </View>
      <FSkyButton look="soft" label={t("off.action")} onPress={onSettings} />
    </FBox>
  );
}

const styles = StyleSheet.create({
  prompt: { marginTop: 12 },
  card: { padding: 18, gap: 14 },
  buttons: { flexDirection: "row", gap: 10 },
  text: { flex: 1, minWidth: 0 },
});
