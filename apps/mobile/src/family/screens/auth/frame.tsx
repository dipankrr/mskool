import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Glyph } from "../../art";
import { Enter, Pop } from "../../motion";
import { useFamilyTheme } from "../../theme";
import type { SkyHue } from "../../theme";
import { FBox, FSkyButton, FSkyHead, FSkyHero, FSkyNote, FSkyScreen, FSkyWord, FTap, FText } from "../../ui";

/**
 * One question of signing in: what is asked on the sky with a drawing, the
 * answer and its button in the one card below. Staff and families share it,
 * so each passes its own words.
 */
export function AuthFrame({
  id,
  title,
  note,
  art,
  step,
  phone,
  error,
  action,
  busy = false,
  onAction,
  onBack,
  hue = "blue",
  children,
  footer,
  testID,
}: {
  /** The step's name: a new one brings its card in again. */
  id: string;
  title: string;
  note?: string;
  art: ReactNode;
  step?: { at: number; of: number };
  /** The number being signed in with, and the way to change it. */
  phone?: { number: string; change: string; label: string; onChange: () => void };
  /** What went wrong, when it is not about one box. */
  error?: string | null;
  action: string;
  busy?: boolean;
  onAction: () => void;
  onBack?: () => void;
  hue?: SkyHue;
  children?: ReactNode;
  /** Quieter ways on, under the card. */
  footer?: ReactNode;
  testID?: string;
}) {
  const { sky } = useFamilyTheme();
  return (
    <FSkyScreen
      testID={testID}
      hue={hue}
      top={
        <>
          <FSkyHead testID={testID ? `${testID}-back` : undefined} onBack={onBack} end={step ? <Steps {...step} /> : null} />
          <FSkyHero compact art={<Pop replayKey={id}>{art}</Pop>}>
            <FSkyWord long>{title}</FSkyWord>
            {note ? <FSkyNote>{note}</FSkyNote> : null}
          </FSkyHero>
        </>
      }
    >
      <Enter key={id}>
        <FBox style={styles.card}>
          {phone ? (
            <FTap testID={testID ? `${testID}-change` : undefined} label={phone.label} onPress={phone.onChange} hitSlop={4} style={styles.phone}>
              <FText variant="skyRowStrong" tint={sky.ink} tabular style={styles.grow}>
                {phone.number}
              </FText>
              <FText variant="skyNoteStrong" tint={sky.button.soft.fg}>
                {phone.change}
              </FText>
            </FTap>
          ) : null}
          {phone ? <View style={[styles.rule, { backgroundColor: sky.line }]} /> : null}
          {children}
          {error ? (
            <View style={styles.error}>
              <Glyph name="info" size={20} weight={2.2} color={sky.hue.red.fg} />
              <FText testID={testID ? `${testID}-error` : undefined} variant="skyNote" tint={sky.hue.red.fg} accessibilityLiveRegion="polite" style={styles.grow}>
                {error}
              </FText>
            </View>
          ) : null}
          <FSkyButton testID={testID ? `${testID}-submit` : undefined} label={action} loading={busy} onPress={onAction} />
        </FBox>
      </Enter>
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </FSkyScreen>
  );
}

function Steps({ at, of }: { at: number; of: number }) {
  const { t } = useTranslation("auth");
  const { step } = useFamilyTheme().sky.profile;
  return (
    <View accessible accessibilityLabel={t("step", { at, of })} style={styles.steps}>
      {Array.from({ length: of }, (_, i) => (
        <View key={i} style={[styles.step, { borderRadius: step.radius, backgroundColor: i < at ? step.on : step.rest }]} />
      ))}
    </View>
  );
}

/** A quiet way on under the card. */
export function AuthLink({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  const { sky } = useFamilyTheme();
  return (
    <FTap testID={testID} label={label} onPress={onPress} style={styles.link}>
      <FText variant="skyRowStrong" tint={sky.button.soft.fg} align="center">
        {label}
      </FText>
    </FTap>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  card: { padding: 20, gap: 18 },
  phone: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 28 },
  rule: { height: 1, marginBottom: 2 },
  error: { flexDirection: "row", gap: 8 },
  footer: { marginTop: 10, gap: 4, paddingHorizontal: 20 },
  link: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  steps: { flexDirection: "row", gap: 6, paddingRight: 6 },
  step: { width: 28, height: 6 },
});
