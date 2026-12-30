import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing, touch } from "../../theme/tokens";
import { payrollCopy as c } from "./copy";

export type SumRow = { key: string; label: string; value: string; tone?: "due"; onPress?: () => void; testID?: string };

/** More people than this and the strip of paid people becomes a plain bar. */
const STRIP_UP_TO = 30;

/**
 * The amount a payroll page is about, plainly on the page: never on a coloured
 * card. `rows` are the sums it is made of, in a white list under it.
 */
export function Amount({ label, value, sub, rows, tone, share, strip, children, testID }: { label: string; value: string; sub?: string | null; rows?: readonly SumRow[]; tone?: "due" | "done"; share?: number | null; strip?: { done: number; of: number } | null; children?: ReactNode; testID?: string }) {
  return (
    <View style={styles.amountBox} testID={testID}>
      <View style={styles.amountTop}>
        <ThemedText variant="meta">{label}</ThemedText>
        <ThemedText variant="hero" color={tone === "due" ? colors.tone.caution.fg : tone === "done" ? colors.tone.positive.fg : colors.ink} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {value}
        </ThemedText>
        {strip && strip.of > 0 && strip.of <= STRIP_UP_TO ? (
          <View style={styles.strip} accessible={false}>
            {Array.from({ length: strip.of }, (_, i) => (
              <View key={i} style={[styles.stripBit, i < strip.done ? styles.stripOn : null]} />
            ))}
          </View>
        ) : share !== null && share !== undefined ? (
          <View style={styles.bar}>
            <View style={[styles.barDone, { width: `${Math.round(share * 100)}%` }]} />
          </View>
        ) : null}
        {sub ? <ThemedText variant="meta">{sub}</ThemedText> : null}
      </View>
      {rows?.length ? (
        <View style={styles.sums}>
          {rows.map((r) => (
            <Sum key={r.key} row={r} />
          ))}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** One line of a sum. It opens where the figure comes from when `onPress` is given. */
function Sum({ row }: { row: SumRow }) {
  const body = (
    <>
      <ThemedText variant="meta" style={styles.grow}>
        {row.label}
      </ThemedText>
      <ThemedText variant="bodyStrong" color={row.tone === "due" ? colors.tone.caution.fg : undefined} style={styles.amount}>
        {row.value}
      </ThemedText>
      {row.onPress ? <AppIcon name="chevronRight" size={16} color={colors.chevron} /> : null}
    </>
  );
  return row.onPress ? (
    <Pressable accessibilityRole="button" onPress={row.onPress} style={({ pressed }) => [styles.sum, styles.sumTap, pressed ? styles.dim : null]} testID={row.testID}>
      {body}
    </Pressable>
  ) : (
    <View style={styles.sum} testID={row.testID}>
      {body}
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

/** The one thing to do next, under the amount. */
export function AmountGo({ title, icon = "document", onPress, testID }: { title: string; icon?: "document" | "check" | "wallet"; onPress: () => void; testID?: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.go, pressed ? styles.dim : null]} testID={testID}>
      <AppIcon name={icon} size={18} color={colors.onAccent} />
      <ThemedText variant="bodyStrong" color={colors.onAccent}>
        {title}
      </ThemedText>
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
  amountBox: { gap: spacing.lg },
  amountTop: { gap: 4, paddingHorizontal: spacing.xs },
  strip: { flexDirection: "row", gap: 3, marginVertical: 6 },
  stripBit: { flex: 1, height: 7, borderRadius: 3, backgroundColor: colors.chip },
  stripOn: { backgroundColor: colors.accent },
  bar: { height: 7, borderRadius: 4, marginVertical: 6, backgroundColor: colors.chip, overflow: "hidden" },
  barDone: { height: 7, borderRadius: 4, backgroundColor: colors.accent },
  sums: { borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  sum: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 36 },
  sumTap: { minHeight: touch.min },
  end: { alignItems: "flex-end", gap: 1 },
  amount: { fontVariant: ["tabular-nums"] },
  grow: { flex: 1 },
  foot: { alignSelf: "stretch", gap: spacing.sm },
  footTop: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.xs },
  total: { fontSize: 26, letterSpacing: -0.6 },
  go: { minHeight: 50, borderRadius: radius.full, backgroundColor: colors.accent, flexDirection: "row", gap: spacing.sm, alignItems: "center", justifyContent: "center" },
  dim: { opacity: 0.85 },
});
