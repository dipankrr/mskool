import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from "react-native-reanimated";

import { SchoolLogo } from "../../../components/school-logo";
import { Crest } from "../../art/exams";
import { Ribbon } from "../../art/profile";
import { useFormat } from "../../i18n/format";
import { useFamilyTheme } from "../../theme";
import { FAvatar, FSkeleton, FText } from "../../ui";
import type { Details, ProfileChild } from "./view";

/** The ribbon comes from above the screen; this much of it shows between the bar and the card. */
const HANG = 34;
const RIBBON = 230;
const PHOTO = 112;

/**
 * The child's ID card, hanging from its ribbon. It swings once when it
 * arrives, and again for another child.
 */
export function IdCard({
  child,
  rollNumber,
  session,
  school,
  details,
  loading,
}: {
  child: ProfileChild;
  rollNumber: string | null;
  session: string;
  school: { name: string; logo: { id: string; url: string } | null };
  details: Details | null;
  loading: boolean;
}) {
  const { t } = useTranslation("family");
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const c = sky.profile.card;

  const reduced = useReducedMotion();
  const turn = useSharedValue(reduced ? 0 : 5);
  useEffect(() => {
    if (!reduced) turn.set(withSpring(0, { damping: 5, stiffness: 42, mass: 1 }));
  }, [reduced, turn]);
  const swing = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));

  const facts = [
    rollNumber ? { key: "roll", label: t("profile.roll"), value: rollNumber } : null,
    details ? { key: "born", label: t("profile.born"), value: format.date(details.dateOfBirth, "dayMonthYear") } : null,
    details?.bloodGroup ? { key: "blood", label: t("profile.blood"), value: details.bloodGroup } : null,
  ].filter((f) => f !== null);

  return (
    <Animated.View testID="profile-child" style={[styles.hang, swing]}>
      <View pointerEvents="none" style={styles.ribbon}>
        <Ribbon height={RIBBON} />
      </View>
      <View style={[styles.card, { borderRadius: c.radius, backgroundColor: sky.white, boxShadow: c.shadow }]}>
        <View style={[styles.head, { backgroundColor: c.head, borderTopLeftRadius: c.radius, borderTopRightRadius: c.radius }]}>
          <View style={[styles.slot, { borderRadius: c.slotRadius, backgroundColor: c.slot }]} />
          <View style={styles.school}>
            <View style={styles.logo}>
              <SchoolLogo logo={school.logo} size={36} radius={12} fallback={<Crest color={c.headInk} size={28} />} />
            </View>
            <FText variant="skyRowStrong" tint={c.headInk} numberOfLines={3} maxFontSizeMultiplier={1.2} style={styles.shrink}>
              {school.name}
            </FText>
          </View>
        </View>
        <View style={styles.photo}>
          <FAvatar name={child.name} photo={child.photo} size={PHOTO} ring={sky.white} />
        </View>
        <View style={styles.name}>
          <FText variant="skyTitle" tint={sky.ink} align="center" numberOfLines={3} accessibilityRole="header">
            {child.name}
          </FText>
          <FText variant="skyRow" tint={sky.soft} align="center">
            {child.className}
          </FText>
        </View>
        {loading ? (
          <View style={styles.loading}>
            <FSkeleton onSky height={44} radius="sm" />
          </View>
        ) : facts.length > 0 ? (
          <View style={styles.facts}>
            {facts.map((fact, i) => (
              <View key={fact.key} accessible style={[styles.fact, i > 0 ? { borderLeftWidth: 1, borderColor: sky.line } : null]}>
                <FText variant="skySmall" tint={sky.soft} align="center" numberOfLines={1} maxFontSizeMultiplier={1.15}>
                  {fact.label}
                </FText>
                <FText variant="skyRowStrong" tint={sky.ink} align="center" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.15}>
                  {fact.value}
                </FText>
              </View>
            ))}
          </View>
        ) : null}
        <View style={[styles.foot, { backgroundColor: c.foot, borderBottomLeftRadius: c.radius, borderBottomRightRadius: c.radius }]}>
          <FText variant="skySmall" tint={sky.soft} numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.shrink}>
            {details ? t("profile.admission", { number: details.admissionNumber }) : ""}
          </FText>
          <FText variant="skySmall" tint={sky.soft} maxFontSizeMultiplier={1.2}>
            {session}
          </FText>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  logo: { flexShrink: 0 },
  shrink: { flexShrink: 1, minWidth: 0 },
  // Turns about the top of the ribbon, off the screen.
  hang: { paddingTop: HANG, paddingHorizontal: 12, transformOrigin: "50% -160px" },
  ribbon: { position: "absolute", top: HANG + 21 - RIBBON, left: 0, right: 0, alignItems: "center", zIndex: 2 },
  card: { borderCurve: "continuous" },
  head: { paddingTop: 12, paddingBottom: PHOTO / 2 + 16, paddingHorizontal: 20, borderCurve: "continuous" },
  slot: { alignSelf: "center", width: 46, height: 9 },
  school: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 14 },
  photo: { alignItems: "center", marginTop: -PHOTO / 2 },
  name: { paddingHorizontal: 20, paddingTop: 12, gap: 1 },
  facts: { flexDirection: "row", marginTop: 18, marginBottom: 20, paddingHorizontal: 6 },
  // As wide as its words, then an equal share of what is left.
  fact: { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2, paddingHorizontal: 6 },
  loading: { paddingHorizontal: 20, marginTop: 18, marginBottom: 20 },
  foot: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingHorizontal: 20, paddingVertical: 12, borderCurve: "continuous" },
});
