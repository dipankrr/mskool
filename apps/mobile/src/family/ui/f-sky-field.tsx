import { forwardRef, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import type { TextInputProps } from "react-native";

import { Glyph } from "../art";
import { useFamilyTheme } from "../theme";
import { FTap } from "./f-box";
import { FText } from "./f-text";

/**
 * The new look's text box: its name above, the typed text large, and a hint or
 * what is wrong below. `lead` is fixed text at its start ("+91"); `secure`
 * hides what is typed and adds a button that shows it.
 */
export const FSkyField = forwardRef<
  TextInput,
  Omit<TextInputProps, "style" | "secureTextEntry"> & {
    label: string;
    lead?: string;
    hint?: string;
    /** The hint has been met: it gets a tick. */
    met?: boolean;
    error?: string | null;
    /** Wide figures, for a phone number. */
    figures?: boolean;
    secure?: { show: string; hide: string };
  }
>(function FSkyField({ label, lead, hint, met = false, error, figures = false, secure, onFocus, onBlur, ...input }, ref) {
  const theme = useFamilyTheme();
  const { sky } = theme;
  const { field } = sky.homework;
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.all}>
      <FText variant="skyNoteStrong" tint={sky.ink}>
        {label}
      </FText>
      <View style={[styles.box, { borderRadius: field.radius, backgroundColor: field.bg, borderColor: error ? sky.profile.code.bad : focused ? field.focus : field.bg }]}>
        {lead ? (
          <FText variant="skyCount" tint={sky.soft} maxFontSizeMultiplier={1.15}>
            {lead}
          </FText>
        ) : null}
        <TextInput
          ref={ref}
          blurOnSubmit={false}
          {...input}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          secureTextEntry={secure ? !shown : undefined}
          placeholderTextColor={sky.zero}
          maxFontSizeMultiplier={1.15}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[styles.input, theme.text(figures ? "skyCount" : "skyRowStrong"), { lineHeight: undefined, color: sky.ink }, figures ? styles.figures : null]}
        />
        {secure ? (
          <FTap label={shown ? secure.hide : secure.show} hitSlop={8} onPress={() => setShown((v) => !v)} style={styles.eye}>
            <Glyph name={shown ? "eyeOff" : "eye"} size={24} weight={2} color={sky.soft} />
          </FTap>
        ) : null}
      </View>
      {error ? (
        <FText variant="skyNote" tint={sky.hue.red.fg} accessibilityLiveRegion="polite">
          {error}
        </FText>
      ) : hint ? (
        <View style={styles.hint}>
          {met ? <Glyph name="tick" size={16} weight={3.2} color={sky.hue.green.fg} /> : null}
          <FText variant="skyNote" tint={met ? sky.hue.green.fg : sky.soft} style={styles.shrink}>
            {hint}
          </FText>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  all: { gap: 8 },
  box: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 60, paddingLeft: 18, paddingRight: 8, borderWidth: 2, borderCurve: "continuous" },
  // The box shows the focus, so a browser's own ring is not wanted.
  input: { flex: 1, minWidth: 0, minHeight: 56, paddingVertical: 0, outlineWidth: 0, outlineStyle: "none" as never },
  figures: { fontVariant: ["tabular-nums"], letterSpacing: 0.2 },
  eye: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  hint: { flexDirection: "row", alignItems: "center", gap: 6 },
  shrink: { flexShrink: 1 },
});
