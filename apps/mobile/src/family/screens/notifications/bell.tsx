import { useCallback } from "react";
import { StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import type { Href } from "expo-router";
import { useTranslation } from "react-i18next";

import { badgeLabel } from "../../../lib/push-data";
import { ALONE, trpc } from "../../../lib/trpc";
import { Glyph } from "../../art";
import { useFamilyTheme } from "../../theme";
import { FTap, FText } from "../../ui";

/** The bell on Home's sky: opens the inbox, with a count of what came since it was last opened ("9+" past nine). */
export function FamilyBell() {
  const unseen = trpc.portalNotifications.unseenCount.useQuery(undefined, { staleTime: 30_000, trpc: ALONE });
  const { refetch } = unseen;

  // Back on Home (from the inbox or anywhere): the count is fresh.
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  return <BellView count={unseen.data ?? 0} onPress={() => router.push("/family/notifications" as Href)} />;
}

export function BellView({ count, onPress }: { count: number; onPress: () => void }) {
  const { t } = useTranslation("notifications");
  const { sky } = useFamilyTheme();
  const { bell } = sky.home;
  const label = badgeLabel(count);
  return (
    <FTap testID="home-bell" label={count ? t("bellCount", { count }) : t("bell")} hitSlop={6} scaleTo={0.92} onPress={onPress} style={[styles.bell, { borderRadius: bell.radius, backgroundColor: sky.inset }]}>
      <Glyph name="bell" size={23} weight={2.1} color={sky.white} />
      {label ? (
        <View style={[styles.badge, { backgroundColor: bell.badge, borderRadius: bell.badgeRadius }]}>
          <FText variant="skyTiny" tint={bell.badgeFg} allowFontScaling={false}>
            {label}
          </FText>
        </View>
      ) : null}
    </FTap>
  );
}

const styles = StyleSheet.create({
  bell: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderCurve: "continuous" },
  badge: { position: "absolute", top: -5, right: -5, minWidth: 20, height: 20, paddingHorizontal: 5, alignItems: "center", justifyContent: "center" },
});
