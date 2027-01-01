import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { logout } from "../../lib/auth";
import { toFriendlyError } from "../../lib/errors";
import { useFamilyTheme } from "../theme";
import { FSheet, FSkyButton, FText } from "../ui";

function useSignOut() {
  const { t } = useTranslation("family");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    setError(null);
    try {
      // The family layout's guard sends a signed-out session to sign-in. A
      // second navigation here raced it and crashed Android's view tree.
      await logout();
    } catch {
      setError(t("profile.signOutFailed"));
      setBusy(false);
    }
  };
  return { error, busy, signOut };
}

/** Asks once before signing out: getting back in takes a password. */
export function SignOutSheet({ visible, onDismiss }: { visible: boolean; onDismiss: () => void }) {
  const { t } = useTranslation("family");
  const { sky } = useFamilyTheme();
  const { error, busy, signOut } = useSignOut();
  return (
    <FSheet onSky visible={visible} onDismiss={onDismiss} title={t("profile.signOutTitle")}>
      <FText variant="skyRow" tint={sky.soft}>
        {t("profile.signOutBody")}
      </FText>
      <View style={styles.buttons}>
        <FSkyButton testID="sign-out-stay" look="soft" label={t("profile.stay")} onPress={onDismiss} />
        <FSkyButton testID="sign-out-confirm" label={t("profile.signOut")} loading={busy} onPress={() => void signOut()} />
      </View>
      <Problem text={error} />
    </FSheet>
  );
}

/**
 * Sign out as a button of its own, where this login has nothing to show. Never
 * beside a failure that trying again can fix (no internet, server down): signing
 * out doesn't help there, and getting back in needs the connection (ADR-130).
 */
export function SignOutButton({ cause }: { cause?: unknown }) {
  return cause && toFriendlyError(cause).retryable ? null : <SignOutAlone />;
}

function SignOutAlone() {
  const { t } = useTranslation("family");
  const { error, busy, signOut } = useSignOut();
  return (
    <View style={styles.alone}>
      <FSkyButton testID="family-sign-out" look="soft" fit label={t("profile.signOut")} loading={busy} onPress={() => void signOut()} />
      <Problem text={error} />
    </View>
  );
}

function Problem({ text }: { text: string | null }) {
  const { sky } = useFamilyTheme();
  return text ? (
    <FText variant="skyNote" tint={sky.hue.red.fg} align="center" accessibilityLiveRegion="polite">
      {text}
    </FText>
  ) : null;
}

const styles = StyleSheet.create({
  buttons: { gap: 10, marginTop: 10 },
  alone: { gap: 10, marginTop: 20 },
});
