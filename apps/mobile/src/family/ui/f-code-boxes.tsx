import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { useFamilyTheme } from "../theme";
import { FText } from "./f-text";

const LENGTH = 6;
const places = Array.from({ length: LENGTH }, (_, i) => i);

/**
 * Six boxes for a joining code. One see-through input lies over all of them,
 * so a paste, the keyboard's own code and a tap anywhere all work.
 */
export function FCodeBoxes({
  value,
  onChange,
  onDone,
  label,
  error,
  hint,
  editable = true,
  testID,
}: {
  value: string;
  onChange: (digits: string) => void;
  /** Go pressed on the keyboard. */
  onDone?: () => void;
  label: string;
  error?: string | null;
  hint?: string;
  editable?: boolean;
  testID?: string;
}) {
  const { sky } = useFamilyTheme();
  const { code } = sky.profile;
  const [focused, setFocused] = useState(false);
  const at = Math.min(value.length, LENGTH - 1);
  return (
    <View style={styles.all}>
      <View style={styles.row}>
        {places.map((i) => (
          <View
            key={i}
            style={[
              styles.box,
              i === 2 ? styles.half : null,
              { borderRadius: code.radius, backgroundColor: value[i] || (focused && i === at) ? sky.white : code.bg, borderColor: error ? code.bad : focused && i === at ? code.ring : value[i] ? sky.calendar.grid : code.bg },
            ]}
          >
            <FText variant="skyTitle" tint={sky.ink} tabular allowFontScaling={false}>
              {value[i] ?? ""}
            </FText>
          </View>
        ))}
        <TextInput
          testID={testID}
          value={value}
          onChangeText={(text) => onChange(text.replace(/\D/g, "").slice(0, LENGTH))}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          autoFocus
          caretHidden
          blurOnSubmit={false}
          editable={editable}
          onSubmitEditing={onDone}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          style={styles.input}
        />
      </View>
      {error || hint ? (
        <FText variant="skyNote" tint={error ? sky.hue.red.fg : sky.soft} accessibilityLiveRegion="polite">
          {error ?? hint}
        </FText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: 12 },
  row: { flexDirection: "row", gap: 7 },
  box: { flex: 1, height: 60, alignItems: "center", justifyContent: "center", borderWidth: 2, borderCurve: "continuous" },
  half: { marginRight: 8 },
  input: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, opacity: 0.011, outlineWidth: 0, outlineStyle: "none" as never },
});
