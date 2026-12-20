import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { AppIcon } from "../../../components/app-icon";
import { usePushPrompt } from "../../../hooks/use-push";
import { Enter } from "../../motion";
import { useFamilyTheme } from "../../theme";
import { FButton, FCard, FText } from "../../ui";

/**
 * Asked on Home after sign-in, never at first launch: what they'll get, then
 * "Turn on" (the phone's own prompt) or "Not now" (back in a week).
 */
export function FamilyPushPrompt() {
  const { t } = useTranslation("notifications");
  const theme = useFamilyTheme();
  const k = theme.components.inbox;
  const prompt = usePushPrompt();
  if (!prompt.offer) return null;
  return (
    <Enter>
      <FCard testID="push-prompt">
        <View style={[styles.row, { gap: theme.space.md }]}>
          <View
            style={[
              styles.center,
              { width: k.mark, height: k.mark, borderRadius: k.mark / 2, backgroundColor: k.category.homework.bg },
            ]}
          >
            <AppIcon name="bell" size={20} color={k.category.homework.fg} />
          </View>
          <View style={styles.text}>
            <FText variant="label">{t("prompt.title")}</FText>
            <FText variant="meta" color="muted">
              {t("prompt.body")}
            </FText>
          </View>
        </View>
        <View style={[styles.row, { gap: theme.space.sm }]}>
          <FButton
            testID="push-prompt-on"
            label={t("prompt.turnOn")}
            size="sm"
            loading={prompt.asking}
            onPress={() => void prompt.turnOn()}
          />
          <FButton testID="push-prompt-later" label={t("prompt.notNow")} size="sm" variant="quiet" onPress={prompt.notNow} />
        </View>
      </FCard>
    </Enter>
  );
}

/** The inbox's top card when the phone refused for good: only settings can change it. */
export function FamilyPushOff() {
  const { t } = useTranslation("notifications");
  const theme = useFamilyTheme();
  const prompt = usePushPrompt();
  if (!prompt.blocked) return null;
  return (
    <FCard testID="push-off">
      <View style={[styles.row, { gap: theme.space.md }]}>
        <AppIcon name="bellOff" size={22} color={theme.color.muted} />
        <View style={styles.text}>
          <FText variant="label">{t("off.title")}</FText>
          <FText variant="meta" color="muted">
            {t("off.body")}
          </FText>
        </View>
      </View>
      <FButton label={t("off.action")} size="sm" variant="primary" onPress={prompt.openSettings} style={styles.start} />
    </FCard>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  center: { alignItems: "center", justifyContent: "center" },
  text: { flex: 1, minWidth: 0, gap: 2 },
  start: { alignSelf: "flex-start" },
});
