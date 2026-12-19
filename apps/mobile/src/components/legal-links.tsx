import type { ReactNode } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";

import { Alert } from "../lib/alert";
import { spacing } from "../theme/tokens";

const PRIVACY_URL = "https://mskool.in/privacy";
const DELETE_ACCOUNT_URL = "https://mskool.in/delete-account";

/**
 * Privacy policy and account deletion, as two quiet web links under an account
 * screen. Google Play asks for both inside the app. Neither deletes anything
 * here: the deletion page explains how to ask. Staff and family screens have
 * their own text components, so the caller draws the label.
 */
export function LegalLinks({
  privacy,
  deleteAccount,
  failed,
  renderLabel,
}: {
  privacy: string;
  deleteAccount: string;
  /** Alert body when the phone cannot open a web page. */
  failed: (address: string) => string;
  renderLabel: (label: string) => ReactNode;
}) {
  const links = [
    { id: "legal-privacy", label: privacy, url: PRIVACY_URL },
    { id: "legal-delete-account", label: deleteAccount, url: DELETE_ACCOUNT_URL },
  ];
  return (
    <View style={styles.row}>
      {links.map(({ id, label, url }) => (
        <Pressable
          key={id}
          accessibilityRole="link"
          accessibilityLabel={label}
          onPress={() => {
            Linking.openURL(url).catch(() => Alert.alert(label, failed(url.replace("https://", ""))));
          }}
          style={({ pressed }) => [styles.link, pressed ? styles.pressed : null]}
          testID={id}
        >
          {renderLabel(label)}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    columnGap: spacing.xl,
  },
  link: {
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: spacing.sm,
  },
  pressed: {
    opacity: 0.6,
  },
});
