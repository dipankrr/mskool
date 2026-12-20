import { useCallback } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import type { Href } from "expo-router";
import { useTranslation } from "react-i18next";

import { AppIcon } from "../../../components/app-icon";
import { badgeLabel } from "../../../lib/push-data";
import { trpc } from "../../../lib/trpc";
import { useFamilyTheme } from "../../theme";
import { FText } from "../../ui";

/**
 * The bell beside the profile button on Home: opens the inbox, with a coral
 * count of what came since the inbox was last opened ("9+" past nine).
 */
export function FamilyBell() {
  const { t } = useTranslation("notifications");
  const theme = useFamilyTheme();
  const k = theme.components.inbox;
  const unseen = trpc.portalNotifications.unseenCount.useQuery(undefined, { staleTime: 30_000 });
  const label = badgeLabel(unseen.data);
  const { refetch } = unseen;

  // Back on Home (from the inbox or anywhere): the count is fresh.
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  return (
    <Pressable
      testID="home-bell"
      accessibilityRole="button"
      accessibilityLabel={unseen.data ? t("bellCount", { count: unseen.data }) : t("bell")}
      hitSlop={8}
      // Typed routes regenerate on the next `expo start`; until then the new route needs the cast.
      onPress={() => router.push("/family/notifications" as Href)}
    >
      <View
        style={[
          styles.center,
          {
            width: k.bell.size,
            height: k.bell.size,
            borderRadius: k.bell.size / 2,
            backgroundColor: k.bell.bg,
            borderWidth: 1,
            borderColor: k.bell.border,
          },
        ]}
      >
        <AppIcon name="bell" size={k.bell.icon} color={k.bell.fg} />
      </View>
      {label ? (
        <View
          style={[
            styles.center,
            styles.badge,
            {
              height: k.badge.height,
              minWidth: k.badge.minWidth,
              borderRadius: k.badge.height / 2,
              paddingHorizontal: theme.space.xs,
              backgroundColor: k.badge.bg,
              borderColor: k.badge.ring,
            },
          ]}
        >
          <FText variant="caption" tint={k.badge.fg}>
            {label}
          </FText>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: -4, right: -6, borderWidth: 2 },
});
