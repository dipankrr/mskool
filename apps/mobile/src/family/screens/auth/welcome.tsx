import type { ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import type { LoginChoice } from "../../../lib/login-choice";
import { BookieScene, SCENE, SchoolBag, Town } from "../../art/home";
import { DuePage } from "../../art/fees";
import { Notebook } from "../../art/homework";
import { useFormat } from "../../i18n/format";
import { localDay } from "../../../lib/push-data";
import { useNow } from "../../lib/use-now";
import { Enter } from "../../motion";
import { FamilyThemeProvider, useFamilyTheme } from "../../theme";
import { FSkyScreen, FTap, FText } from "../../ui";
import { isNight } from "../home/head";

/** Subjects that look out of Bookie's bag. Pictures only, so they need no words. */
const PACKED = ["Science", "Geography", "English"];
const DOOR = 112;
/** Bookie's feet hang over the first door, so its content stands lower. */
const UNDER_FEET = 18;
const BETWEEN = 12;

/**
 * The first screen before sign-in: Bookie sits on the two doors, one for
 * families and one for staff. Shown while the phone has no saved choice.
 */
export function Welcome({ onChoose }: { onChoose: (choice: LoginChoice) => void }) {
  return (
    <FamilyThemeProvider>
      <Screen onChoose={onChoose} />
    </FamilyThemeProvider>
  );
}

function Screen({ onChoose }: { onChoose: (choice: LoginChoice) => void }) {
  const { t } = useTranslation(["auth", "common"]);
  const { sky } = useFamilyTheme();
  const { door } = sky.profile;
  const format = useFormat();
  const now = useNow();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const small = width < 360;
  const today = localDay(now);
  const night = isNight(now);

  // The sky takes whatever the doors leave, and Bookie grows into it.
  const room = Math.max(380, height - insets.top - Math.max(insets.bottom, 12) - DOOR * 2 - UNDER_FEET - BETWEEN - 46);
  const scale = Math.min(1.7, (width - 70) / SCENE.width, Math.max(0.95, (room - 210) / SCENE.height));

  return (
    <FSkyScreen
      testID="welcome"
      hue="blue"
      backdrop={<Town night={night} />}
      top={
        <View style={{ minHeight: room }}>
          <FText variant="skyHeading" tint={sky.white} style={styles.brand}>
            {t("common:appName")}
          </FText>
          <View style={styles.words}>
            <FText variant={width >= 380 ? "skyWord" : "skyWordSmall"} tint={sky.white} accessibilityRole="header" maxFontSizeMultiplier={1.1}>
              {t("auth:welcomeTitle")}
            </FText>
          </View>
          <View style={{ height: SCENE.height * scale + 8 }} />
          <View pointerEvents="none" style={[styles.scene, { bottom: -SCENE.overhang * scale, transform: [{ scale }] }]}>
            <BookieScene night={night} up>
              <SchoolBag subjects={PACKED} />
            </BookieScene>
          </View>
        </View>
      }
    >
      <Enter style={styles.doors}>
        <Door under testID="welcome-family" look={door.family} title={t("auth:roleFamily")} body={t("auth:roleFamilyBody")} art={<Notebook total={3} done={2} width={small ? 58 : 76} />} onPress={() => onChoose("family")} />
        <Door
          testID="welcome-staff"
          look={door.staff}
          title={t("auth:roleStaff")}
          body={t("auth:roleStaffBody")}
          art={<DuePage width={small ? 58 : 76} month={format.month(today, "short").toUpperCase()} day={format.day(today)} mark="good" />}
          onPress={() => onChoose("staff")}
        />
      </Enter>
    </FSkyScreen>
  );
}

function Door({ under = false, look, title, body, art, onPress, testID }: { under?: boolean; look: { bg: string; fg: string; soft: string }; title: string; body: string; art: ReactNode; onPress: () => void; testID: string }) {
  const { sky } = useFamilyTheme();
  const small = useWindowDimensions().width < 360;
  return (
    <FTap testID={testID} label={`${title}. ${body}`} onPress={onPress} style={[styles.door, under ? styles.under : null, { borderRadius: sky.profile.door.radius, backgroundColor: look.bg, boxShadow: sky.card.shadow }]}>
      <View style={styles.grow}>
        <FText variant={small ? "skyHeading" : "skyCount"} tint={look.fg} numberOfLines={2} maxFontSizeMultiplier={1.15}>
          {title}
        </FText>
        <FText variant="skyNote" tint={look.soft} numberOfLines={2} maxFontSizeMultiplier={1.2}>
          {body}
        </FText>
      </View>
      {art}
    </FTap>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  brand: { paddingLeft: 8, paddingTop: 10 },
  words: { paddingHorizontal: 8, paddingTop: 26 },
  scene: { position: "absolute", right: 0, transformOrigin: "right bottom" },
  doors: { gap: BETWEEN },
  under: { minHeight: DOOR + UNDER_FEET, paddingTop: 12 + UNDER_FEET },
  door: { minHeight: DOOR, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 24, paddingRight: 18, paddingVertical: 12, borderCurve: "continuous" },
});
