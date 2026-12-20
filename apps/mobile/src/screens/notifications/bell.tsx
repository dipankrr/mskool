import { useCallback } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import type { Href } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { notificationsCopy as c } from "../../lib/notifications-copy";
import { badgeLabel } from "../../lib/push-data";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, radius, touch } from "../../theme/tokens";

/** Staff Home's bell, beside the account avatar: the unread count, and the inbox behind it. */
export function StaffBell() {
  const unread = trpc.notifications.unreadCount.useQuery(undefined, { staleTime: 30_000 });
  const label = badgeLabel(unread.data);
  const { refetch } = unread;

  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={unread.data ? c.bellCount(unread.data) : c.bell}
      hitSlop={4}
      // Typed routes regenerate on the next `expo start`; until then the new route needs the cast.
      onPress={() => router.push("/notifications" as Href)}
      style={({ pressed }) => [styles.button, pressed ? styles.pressed : null]}
      testID="shell-bell"
    >
      <AppIcon name="bell" size={22} color={colors.ink} />
      {label ? (
        <View style={styles.badge}>
          <ThemedText variant="caption" color={colors.onAccent} style={styles.badgeText}>
            {label}
          </ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: touch.min,
    height: touch.min,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  pressed: { backgroundColor: colors.field },
  badge: {
    position: "absolute",
    top: -3,
    right: -5,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.tone.critical.fg,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  badgeText: { fontFamily: fontFamily.bold, fontSize: 11, lineHeight: 14 },
});
