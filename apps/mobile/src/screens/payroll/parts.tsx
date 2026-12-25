import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { colors } from "../../theme/brand-admin";
import { gradient } from "../../theme/gradient";
import { fontFamily, fontSize, radius, spacing, touch } from "../../theme/tokens";
import { payrollCopy as c } from "./copy";

export type BoxFigure = { key: string; value: string; label: string };

/** The headline figure of a payroll page, in payroll's own dark blue or salary due's brown. */
export function MoneyHero({ kicker, value, sub, figures, look = "pay", bar, children, testID }: { kicker: string; value: string; sub?: string | null; figures?: readonly BoxFigure[]; look?: "pay" | "due" | "done"; bar?: number | null; children?: ReactNode; testID?: string }) {
  const [from, to] = { pay: ["#151E33", "#33456B"], due: ["#8A3A06", "#BC5A14"], done: ["#0B6B3A", "#2A9660"] }[look];
  return (
    <View style={[styles.hero, gradient(`linear-gradient(120deg, ${from}, ${to})`)]} testID={testID}>
      <View style={styles.blob} />
      <ThemedText variant="caption" color={colors.onBandMuted} style={styles.kicker}>
        {kicker}
      </ThemedText>
      <ThemedText variant="hero" color={colors.onAccent} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {value}
      </ThemedText>
      {sub ? (
        <ThemedText variant="body" color="rgba(255, 255, 255, 0.88)">
          {sub}
        </ThemedText>
      ) : null}
      {bar !== null && bar !== undefined ? (
        <View style={styles.bar}>
          <View style={[styles.barDone, { width: `${Math.round(bar * 100)}%` }]} />
        </View>
      ) : null}
      {figures?.length ? (
        <View style={styles.figures}>
          {figures.map((f) => (
            <View key={f.key} style={styles.figure}>
              <ThemedText variant="name" color={colors.onAccent}>
                {f.value}
              </ThemedText>
              <ThemedText variant="meta" color={colors.onBandMuted}>
                {f.label}
              </ThemedText>
            </View>
          ))}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** An amount over a word, at the right of a row. */
export function MoneyEnd({ amount, word, tone, amountTone }: { amount: string; word?: string | null; tone?: string; amountTone?: string }) {
  return (
    <View style={styles.end}>
      <ThemedText variant="bodyStrong" color={amountTone} style={styles.amount}>
        {amount}
      </ThemedText>
      {word ? (
        <ThemedText variant="caption" color={tone ?? colors.muted}>
          {word}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** The total above the one button, as a till shows it. */
export function Foot({ label, amount, children }: { label: string; amount: string; children?: ReactNode }) {
  return (
    <View style={styles.foot}>
      <View style={styles.footTop}>
        <ThemedText variant="meta" style={styles.grow}>
          {label}
        </ThemedText>
        <ThemedText variant="numeric" style={styles.total}>
          {amount}
        </ThemedText>
      </View>
      {children}
    </View>
  );
}

/** The white button inside a hero. */
export function HeroGo({ title, icon = "document", onPress, testID }: { title: string; icon?: "document" | "check" | "wallet"; onPress: () => void; testID?: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.go, pressed ? styles.dim : null]} testID={testID}>
      <AppIcon name={icon} size={18} color={colors.ink} />
      <ThemedText variant="bodyStrong">{title}</ThemedText>
    </Pressable>
  );
}

/** Lists longer than this get a search box. */
export const FIND_FROM = 8;

/** Finds a person in a long list, with the staff list's search look. */
export function Find({ value, onChange, testID }: { value: string; onChange: (text: string) => void; testID?: string }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={[styles.find, focus ? styles.findOn : null]}>
      <AppIcon name="search" size={18} color={colors.muted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        placeholder={c.salaries.find}
        placeholderTextColor={colors.muted}
        selectionColor={colors.accent}
        autoCorrect={false}
        returnKeyType="search"
        maxLength={100}
        accessibilityLabel={c.salaries.find}
        style={styles.findText}
        testID={testID}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel={c.salaries.clearFind} onPress={() => onChange("")} style={styles.findClear}>
          <AppIcon name="closeCircle" size={20} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** One answer of a question whose answers share a card. `aside` is what this answer comes to. */
export function ChoiceRow({ title, sub, aside, on, onPress, disabled, last, testID }: { title: string; sub?: string; aside?: string; on: boolean; onPress: () => void; disabled?: boolean; last?: boolean; testID?: string }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: on, checked: on, disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, last ? null : styles.choiceRule, pressed || (disabled && !on) ? styles.off : null]}
      testID={testID}
    >
      <View style={[styles.radio, on ? styles.radioOn : null]}>{on ? <View style={styles.radioDot} /> : null}</View>
      <View style={styles.choiceText}>
        <ThemedText variant="bodyStrong">{title}</ThemedText>
        {sub ? <ThemedText variant="meta">{sub}</ThemedText> : null}
      </View>
      {aside ? (
        <ThemedText variant="bodyStrong" style={styles.amount}>
          {aside}
        </ThemedText>
      ) : null}
    </Pressable>
  );
}

/** Holds the place of a face, so a person's further rows start under their name. */
export const Under = () => <View style={styles.under} />;

/** Rows gathered under the person they are about, in the order the people first come up. */
export function perPerson<T extends { staffId: string }>(rows: readonly T[]): { staffId: string; rows: T[] }[] {
  return [...new Set(rows.map((r) => r.staffId))].map((staffId) => ({ staffId, rows: rows.filter((r) => r.staffId === staffId) }));
}

const styles = StyleSheet.create({
  find: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: touch.comfortable, marginTop: spacing.md, paddingLeft: spacing.md, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: colors.surface },
  findOn: { borderColor: colors.accent },
  findText: { flex: 1, minHeight: touch.min, paddingVertical: 0, fontFamily: fontFamily.regular, fontSize: fontSize.body, color: colors.ink },
  findClear: { width: touch.min, height: touch.min, alignItems: "center", justifyContent: "center" },
  choice: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 60, marginLeft: spacing.lg, paddingRight: spacing.lg, paddingVertical: spacing.md },
  choiceRule: { borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomColor: colors.hairline },
  choiceText: { flex: 1, minWidth: 0 },
  off: { opacity: 0.6 },
  radio: { width: 21, height: 21, borderRadius: 11, borderWidth: 2, borderColor: colors.chevron, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.surface },
  under: { width: 38 },
  hero: { borderRadius: radius.xl, padding: spacing.xl, overflow: "hidden", gap: 2 },
  blob: { position: "absolute", right: -50, top: -70, width: 210, height: 210, borderRadius: 105, backgroundColor: "rgba(255, 255, 255, 0.08)" },
  kicker: { textTransform: "uppercase", letterSpacing: 0.7 },
  bar: { height: 7, borderRadius: 4, marginTop: spacing.md, backgroundColor: "rgba(255, 255, 255, 0.25)", overflow: "hidden" },
  barDone: { height: 7, borderRadius: 4, backgroundColor: colors.onAccent },
  figures: { flexDirection: "row", gap: spacing.xxl, marginTop: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.onBandLine },
  figure: { gap: 1 },
  end: { alignItems: "flex-end", gap: 1 },
  amount: { fontVariant: ["tabular-nums"] },
  grow: { flex: 1 },
  foot: { alignSelf: "stretch", gap: spacing.sm },
  footTop: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.xs },
  total: { fontSize: 26, letterSpacing: -0.6 },
  go: { marginTop: spacing.lg, minHeight: 50, borderRadius: radius.full, backgroundColor: colors.surface, flexDirection: "row", gap: spacing.sm, alignItems: "center", justifyContent: "center" },
  dim: { opacity: 0.85 },
});
