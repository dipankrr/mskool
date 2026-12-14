import { Linking, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import type { WhereResult } from "../../lib/where-am-i";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { staffDaysCopy as c } from "./copy";
import { Big, Sheet } from "./ui";

export type LocationTrouble = Exclude<WhereResult, { ok: true }>["why"];
const t = c.here;

/** Why the phone couldn't say where it is, and the one thing to do about it (frame 16, K9, K15). */
export function LocationHelp({ why, onAgain, onClose }: { why: LocationTrouble; onAgain: () => void; onClose: () => void }) {
  const settings = why === "blocked" || why === "off";
  return (
    <Sheet
      title=""
      onClose={onClose}
      testID="location-help"
      footer={
        <>
          {why === "web" ? null : settings ? <Big title={t.openSettings} onPress={() => (onClose(), void Linking.openSettings())} testID="open-phone-settings" /> : <Big title={t.tryAgain} icon="place" onPress={onAgain} testID="location-again" />}
          <Big title={t.notNow} tone="plain" onPress={onClose} />
          <ThemedText variant="meta" style={styles.center}>
            {t.ask}
          </ThemedText>
        </>
      }
    >
      <View style={styles.body}>
        <View style={styles.icon}>
          <AppIcon name={settings ? "placeOff" : "place"} size={30} color={colors.tone.caution.fg} />
        </View>
        <ThemedText variant="title" style={styles.title}>
          {why === "unsure" ? t.unsureTitle : why === "web" ? t.webTitle : t.offTitle}
        </ThemedText>
        <ThemedText variant="body" color={colors.muted} style={styles.center}>
          {why === "unsure" ? t.unsureBody : why === "web" ? t.webBody : why === "ask" ? t.askBody : t.offBody}
        </ThemedText>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: "center", gap: spacing.sm, paddingBottom: spacing.lg },
  icon: { width: 66, height: 66, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.tone.caution.bg, marginBottom: spacing.sm },
  title: { fontSize: 22, textAlign: "center" },
  center: { textAlign: "center" },
});
