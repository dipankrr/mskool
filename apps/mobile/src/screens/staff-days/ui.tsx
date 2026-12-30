import { useState } from "react";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import type { StyleProp, TextInputProps, ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppIcon } from "../../components/app-icon";
import type { AppIconName } from "../../components/app-icon";
import { initials } from "../../components/avatar";
import { CapsuleButton } from "../../components/capsule-button";
import { DateTimePicker } from "../../components/date-time-picker";
import { Switch } from "../../components/switch";
import { ThemedText } from "../../components/themed-text";
import { isoToLocalDate, localDateToIso } from "../../lib/format";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { staffDaysCopy as c } from "./copy";
import { addMonths } from "./data";
import type { Group } from "./data";

/**
 * The pieces the staff attendance and payroll screens share
 * (`prototype/staff-pay.html`). Two colours tell the groups apart: teal for
 * teaching, violet for office. Everything else keeps the app's own colours.
 */

export type Hue = { fg: string; bg: string };
export const GROUP_HUE: Record<Group, Hue> = {
  teaching: { fg: colors.area.students.fg, bg: colors.area.students.bg },
  office: { fg: colors.area.homework.fg, bg: colors.area.homework.bg },
};
const RULE = "rgba(16, 24, 40, 0.08)";
/** Where a row's rule starts: under the text, not under the face. */
const INSET = 64;

// ── People ─────────────────────────────────────────────────────────────────

export function Face({ name, group, size = 38 }: { name: string; group: Group; size?: number }) {
  const hue = GROUP_HUE[group];
  return (
    <View
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: hue.bg, alignItems: "center", justifyContent: "center" }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <ThemedText style={{ fontFamily: fontFamily.semibold, fontSize: Math.round(size * 0.34) }} color={hue.fg} allowFontScaling={false}>
        {initials(name)}
      </ThemedText>
    </View>
  );
}

// ── Layout ─────────────────────────────────────────────────────────────────

export function Section({ title, right, onRight, children, style }: { title: string; right?: string | null; onRight?: () => void; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.section, style]}>
      <View style={styles.sectionHead}>
        <ThemedText variant="sectionLabel" style={styles.grow} accessibilityRole="header">
          {title}
        </ThemedText>
        {right ? (
          onRight ? (
            <Pressable accessibilityRole="button" onPress={onRight} hitSlop={12}>
              <ThemedText variant="caption" color={colors.accentDeep}>
                {right}
              </ThemedText>
            </Pressable>
          ) : (
            <ThemedText variant="meta">{right}</ThemedText>
          )
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function CardBox({ children, style, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  return (
    <View style={[styles.card, style]} testID={testID}>
      {children}
    </View>
  );
}

export function Tile({ icon, hue }: { icon: AppIconName; hue: Hue }) {
  return (
    <View style={[styles.tile, { backgroundColor: hue.bg }]}>
      <AppIcon name={icon} size={19} color={hue.fg} />
    </View>
  );
}

/** One line in a card: something on the left, a name and a line under it, something on the right. */
export function Line({
  leading,
  title,
  sub,
  subTone,
  below,
  right,
  onPress,
  last,
  wash,
  lines = 1,
  accessibilityLabel,
  testID,
}: {
  leading?: ReactNode;
  title: string;
  sub?: string | null;
  subTone?: string;
  /** In place of `sub`: the last-days squares, a thin month. */
  below?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  last?: boolean;
  wash?: string;
  lines?: number;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const body = (
    <>
      {leading}
      <View style={styles.grow}>
        <ThemedText variant="bodyStrong" numberOfLines={lines}>
          {title}
        </ThemedText>
        {sub ? (
          <ThemedText variant="meta" color={subTone} style={styles.lineSub} numberOfLines={3}>
            {sub}
          </ThemedText>
        ) : null}
        {below}
      </View>
      {right === undefined && onPress ? <AppIcon name="chevronRight" size={18} color={colors.chevron} /> : right}
      {last ? null : <View style={[styles.rule, { left: leading ? INSET : spacing.lg }]} />}
    </>
  );
  const base = [styles.line, wash ? { backgroundColor: wash } : null];
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [...base, pressed ? styles.pressed : null]}
      testID={testID}
    >
      {body}
    </Pressable>
  ) : (
    <View style={base} testID={testID}>
      {body}
    </View>
  );
}

/** A small word on a tint: "Half day", "Paid". */
export function Tag({ text, hue = colors.tone.neutral }: { text: string; hue?: Hue }) {
  return (
    <View style={[styles.tag, { backgroundColor: hue.bg }]}>
      <ThemedText variant="caption" color={hue.fg} numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {text}
      </ThemedText>
    </View>
  );
}

/** A quiet rounded button inside a row. */
export function SmallButton({
  title,
  icon,
  onPress,
  tone = "plain",
  disabled,
  grow,
  accessibilityLabel,
  testID,
}: {
  title: string;
  icon?: AppIconName;
  onPress: () => void;
  tone?: "plain" | "good";
  disabled?: boolean;
  grow?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const fg = tone === "good" ? colors.accentDeep : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.small, { backgroundColor: tone === "good" ? colors.accentTint : colors.field }, grow ? styles.growOnly : null, pressed || disabled ? styles.dim : null]}
      testID={testID}
    >
      {icon ? <AppIcon name={icon} size={16} color={fg} /> : null}
      <ThemedText variant="chip" color={fg} numberOfLines={1}>
        {title}
      </ThemedText>
    </Pressable>
  );
}

/** A row of figures in one card. */
export function Figures({ items, style }: { items: readonly { key: string; value: string | number; label: string; tone?: string }[]; style?: StyleProp<ViewStyle> }) {
  return (
    <CardBox style={[styles.figures, style]}>
      {items.map((x) => (
        <View key={x.key} style={styles.figure} accessible accessibilityLabel={`${x.value} ${x.label}`}>
          <ThemedText variant="numeric" color={x.value === 0 || x.value === "0" ? colors.chevron : (x.tone ?? colors.ink)} maxFontSizeMultiplier={1.4} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            {x.value}
          </ThemedText>
          <ThemedText style={styles.figureLabel} numberOfLines={1} maxFontSizeMultiplier={1.2} adjustsFontSizeToFit minimumFontScale={0.8}>
            {x.label}
          </ThemedText>
        </View>
      ))}
    </CardBox>
  );
}

/** A coloured note across the page, with an optional way to act on it. */
export function Strip({ tone, icon, title, text, onPress, testID }: { tone: "caution" | "critical" | "neutral" | "positive"; icon: AppIconName; title?: string; text?: string; onPress?: () => void; testID?: string }) {
  const hue = colors.tone[tone];
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.strip, { backgroundColor: tone === "neutral" ? colors.surface : hue.bg }, pressed ? styles.dim : null]}
      testID={testID}
    >
      <AppIcon name={icon} size={19} color={hue.fg} />
      <ThemedText variant="meta" color={hue.fg} style={styles.grow}>
        {title ? <ThemedText style={styles.stripTitle} color={hue.fg}>{title}</ThemedText> : null}
        {title && text ? " " : ""}
        {text}
      </ThemedText>
      {onPress ? <AppIcon name="chevronRight" size={18} color={hue.fg} /> : null}
    </Pressable>
  );
}

/** A month whose pay is final keeps its attendance as it was (ADR-091). */
export const ClosedStrip = () => <Strip tone="neutral" icon="lock" title={c.closed.title} text={c.closed.sub} testID="closed-strip" />;

/** The white bar with arrows either side: a day, or a month. */
export function StepBar({
  label,
  tag,
  previous,
  next,
  onPrevious,
  onNext,
  date,
}: {
  label: string;
  tag?: string | null;
  previous: string;
  next: string;
  onPrevious: (() => void) | null;
  onNext: (() => void) | null;
  /** Tapping the label opens a calendar. */
  date?: { value: string; min?: string; max?: string; label: string; onChange: (next: string) => void };
}) {
  const [open, setOpen] = useState(false);
  const middle = (
    <>
      <ThemedText variant="bodyStrong" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
        {label}
      </ThemedText>
      {tag ? <Tag text={tag} hue={colors.tone.positive} /> : null}
    </>
  );
  return (
    <View style={styles.step}>
      <Pressable accessibilityRole="button" accessibilityLabel={previous} disabled={!onPrevious} onPress={onPrevious ?? undefined} style={[styles.stepArrow, onPrevious ? null : styles.faded]} testID="step-previous">
        <AppIcon name="chevronLeft" size={22} />
      </Pressable>
      {date ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${label}. ${date.label}`} onPress={() => setOpen(true)} style={styles.stepMiddle} testID="step-pick">
          {middle}
        </Pressable>
      ) : (
        <View style={styles.stepMiddle}>{middle}</View>
      )}
      <Pressable accessibilityRole="button" accessibilityLabel={next} disabled={!onNext} onPress={onNext ?? undefined} style={[styles.stepArrow, onNext ? null : styles.faded]} testID="step-next">
        <AppIcon name="chevronRight" size={22} />
      </Pressable>
      {date && open ? (
        <DateTimePicker
          value={isoToLocalDate(date.value) ?? new Date()}
          mode="date"
          {...(Platform.OS === "android" ? { presentation: "dialog" as const } : { display: "inline" as const })}
          accentColor={colors.accent}
          minimumDate={isoToLocalDate(date.min) ?? undefined}
          maximumDate={isoToLocalDate(date.max) ?? undefined}
          onValueChange={(_event, picked) => {
            setOpen(false);
            date.onChange(localDateToIso(picked));
          }}
          onDismiss={() => setOpen(false)}
        />
      ) : null}
    </View>
  );
}

const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthOnly = (month: string) => MONTHS_LONG[Number(month.slice(5, 7)) - 1]!;
export const monthName = (month: string) => `${monthOnly(month)} ${month.slice(0, 4)}`;

export function MonthBar({ month, min, max, onChange }: { month: string; min?: string | null; max?: string | null; onChange: (next: string) => void }) {
  return (
    <StepBar
      label={monthName(month)}
      previous={c.month.previous}
      next={c.month.next}
      onPrevious={min && month <= min ? null : () => onChange(addMonths(month, -1))}
      onNext={max && month >= max ? null : () => onChange(addMonths(month, 1))}
    />
  );
}

// ── Choosing ───────────────────────────────────────────────────────────────

export type PillOption<T extends string> = { value: T; label: string };
/** Dark when chosen. `onGrey` sits on a sheet, the plain one on the page. */
export function Pills<T extends string>({
  options,
  value,
  onChange,
  onWhite,
  scroll,
  label,
  disabled,
  testIDPrefix,
}: {
  options: readonly PillOption<T>[];
  value: T | null;
  onChange: (next: T) => void;
  onWhite?: boolean;
  scroll?: boolean;
  label?: string;
  disabled?: boolean;
  testIDPrefix?: string;
}) {
  const pills = options.map((o) => {
    const on = o.value === value;
    return (
      <Pressable
        key={o.value}
        accessibilityRole="radio"
        accessibilityState={{ selected: on, disabled: Boolean(disabled) }}
        disabled={disabled}
        onPress={() => onChange(o.value)}
        style={({ pressed }) => [styles.pill, { backgroundColor: on ? colors.ink : onWhite ? colors.field : colors.surface }, pressed || (disabled && !on) ? styles.dim : null]}
        testID={testIDPrefix ? `${testIDPrefix}-${o.value}` : undefined}
      >
        <ThemedText variant="chip" color={on ? colors.onAccent : colors.ink} numberOfLines={1} maxFontSizeMultiplier={1.4}>
          {o.label}
        </ThemedText>
      </Pressable>
    );
  });
  return scroll ? (
    <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={styles.pillScroll} contentContainerStyle={styles.pillRow} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {pills}
    </ScrollView>
  ) : (
    <View style={[styles.pillRow, styles.wrap]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {pills}
    </View>
  );
}

/** One answer out of a few, each saying what it does. */
export function Option({ title, sub, aside, asideTone, on, onPress, disabled, testID }: { title: string; sub?: string; aside?: string; asideTone?: string; on: boolean; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: on, disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.option, on ? styles.optionOn : null, pressed || (disabled && !on) ? styles.dim : null]}
      testID={testID}
    >
      <View style={[styles.radio, on ? styles.radioOn : null]}>{on ? <View style={styles.radioDot} /> : null}</View>
      <View style={styles.grow}>
        <ThemedText variant="bodyStrong">{title}</ThemedText>
        {sub ? <ThemedText variant="meta">{sub}</ThemedText> : null}
      </View>
      {aside ? (
        <ThemedText variant="meta" color={asideTone}>
          {aside}
        </ThemedText>
      ) : null}
    </Pressable>
  );
}

export function Toggle({ title, sub, value, onChange, disabled, leading, last = true, testID }: { title: string; sub?: string | null; value: boolean; onChange: (next: boolean) => void; disabled?: boolean; leading?: ReactNode; last?: boolean; testID?: string }) {
  return (
    <View style={styles.line}>
      {leading}
      <View style={styles.grow}>
        <ThemedText variant="bodyStrong">{title}</ThemedText>
        {sub ? (
          <ThemedText variant="meta" style={styles.lineSub}>
            {sub}
          </ThemedText>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        accessibilityLabel={title}
        trackColor={{ false: "#D0D5DD", true: colors.accent }}
        thumbColor={colors.surface}
        ios_backgroundColor="#D0D5DD"
        testID={testID}
      />
      {last ? null : <View style={[styles.rule, { left: leading ? INSET : spacing.lg }]} />}
    </View>
  );
}

// ── Typing ─────────────────────────────────────────────────────────────────

export function Label({ text, right }: { text: string; right?: string }) {
  return (
    <View style={styles.label}>
      <ThemedText variant="caption" color={colors.muted} style={styles.grow}>
        {text}
      </ThemedText>
      {right ? <ThemedText variant="meta">{right}</ThemedText> : null}
    </View>
  );
}

export function Field({
  label,
  right,
  prefix,
  error,
  help,
  big,
  style,
  ...input
}: { label: string; right?: string; prefix?: string; error?: string | null; help?: string | null; big?: boolean; style?: StyleProp<ViewStyle> } & Omit<TextInputProps, "style">) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={style}>
      <Label text={label} right={right} />
      <View style={[styles.input, big ? styles.inputBig : null, focus ? styles.inputFocus : null, error ? styles.inputBad : null, input.editable === false ? styles.dim : null]}>
        {prefix ? (
          <ThemedText variant={big ? "numeric" : "bodyStrong"} color={input.value ? colors.ink : colors.muted}>
            {prefix}
          </ThemedText>
        ) : null}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.muted}
          selectionColor={colors.accent}
          {...input}
          onFocus={(e) => {
            setFocus(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocus(false);
            input.onBlur?.(e);
          }}
          style={[styles.inputText, big ? styles.inputTextBig : null]}
        />
      </View>
      {error || help ? (
        <ThemedText variant="meta" color={error ? colors.tone.critical.fg : undefined} style={styles.hint} accessibilityLiveRegion={error ? "polite" : "none"}>
          {error ?? help}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** A date in a white box, for two side by side. */
export function DateBox({ label, value, text, min, max, error, onChange, disabled, testID }: { label: string; value: string; text: string; min?: string; max?: string; error?: boolean; onChange: (next: string) => void; disabled?: boolean; testID?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.growOnly}>
      <Label text={label} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${text}`}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.input, error ? styles.inputBad : null, pressed || disabled ? styles.dim : null]}
        testID={testID}
      >
        <ThemedText variant="bodyStrong" style={styles.grow} numberOfLines={1}>
          {text}
        </ThemedText>
        <AppIcon name="calendar" size={18} color={colors.muted} />
      </Pressable>
      {open ? (
        <DateTimePicker
          value={isoToLocalDate(value) ?? new Date()}
          mode="date"
          {...(Platform.OS === "android" ? { presentation: "dialog" as const } : { display: "inline" as const })}
          accentColor={colors.accent}
          minimumDate={isoToLocalDate(min) ?? undefined}
          maximumDate={isoToLocalDate(max) ?? undefined}
          onValueChange={(_event, picked) => {
            setOpen(false);
            onChange(localDateToIso(picked));
          }}
          onDismiss={() => setOpen(false)}
        />
      ) : null}
    </View>
  );
}

// ── Sheets and buttons ─────────────────────────────────────────────────────

/** Comes up from the bottom. Mount it when it is needed: `{open ? <Sheet/> : null}`. */
export function Sheet({
  title,
  sub,
  leading,
  children,
  footer,
  onClose,
  locked,
  testID,
}: {
  title: string;
  sub?: string | null;
  leading?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  /** While saving: a stray tap outside must not close it. */
  locked?: boolean;
  testID?: string;
}) {
  const insets = useSafeAreaInsets();
  const close = () => (locked ? undefined : onClose());
  return (
    <Modal visible transparent animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      {/* `padding` on Android too: a translucent Modal is its own window and
          `adjustResize` doesn't reach it. */}
      <KeyboardAvoidingView behavior="padding" style={styles.sheetRoom}>
        <Pressable style={styles.scrim} onPress={close} accessibilityLabel={c.close} accessibilityRole="button" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.sm }]} testID={testID} accessibilityViewIsModal>
          <View style={styles.grabber} />
          {title || leading ? (
          <View style={styles.sheetHead}>
            {leading}
            <View style={styles.grow}>
              <ThemedText variant="title" style={styles.sheetTitle} accessibilityRole="header">
                {title}
              </ThemedText>
              {sub ? (
                <ThemedText variant="meta" style={styles.lineSub}>
                  {sub}
                </ThemedText>
              ) : null}
            </View>
          </View>
          ) : null}
          <ScrollView style={styles.sheetBody} contentContainerStyle={styles.sheetBodyIn} keyboardShouldPersistTaps="handled" bounces={false}>
            {children}
          </ScrollView>
          {footer ? <View style={styles.sheetFoot}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Full width: the one action of a sheet or a page. */
export function Big({ title, icon, onPress, loading, disabled, tone = "go", testID }: { title: string; icon?: AppIconName; onPress: () => void; loading?: boolean; disabled?: boolean; tone?: "go" | "plain" | "bad"; testID?: string }) {
  return (
    <CapsuleButton
      title={title}
      icon={icon}
      onPress={onPress}
      loading={loading}
      disabled={Boolean(disabled || loading)}
      variant={tone === "go" ? "primary" : tone === "bad" ? "destructive" : "secondary"}
      style={styles.big}
      testID={testID}
    />
  );
}

/** Why a save was refused, said where the person is looking. */
export function Refusal({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <View style={styles.refusal} accessibilityLiveRegion="polite">
      <AppIcon name="warningCircle" size={17} color={colors.tone.critical.fg} />
      <ThemedText variant="meta" color={colors.tone.critical.fg} style={styles.grow}>
        {text}
      </ThemedText>
    </View>
  );
}

export function Hint({ children }: { children: string }) {
  return (
    <ThemedText variant="meta" style={styles.hintBlock}>
      {children}
    </ThemedText>
  );
}

/** One figure out of another, across a card. */
export function Bar({ parts }: { parts: readonly { key: string; value: number; color: string }[] }) {
  return (
    <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {parts
        .filter((p) => p.value > 0)
        .map((p) => (
          <View key={p.key} style={{ flex: p.value, backgroundColor: p.color, borderRadius: 2 }} />
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  growOnly: { flex: 1 },
  wrap: { flexWrap: "wrap" },
  dim: { opacity: 0.6 },
  faded: { opacity: 0.25 },
  pressed: { backgroundColor: colors.field },

  section: { marginTop: spacing.xl },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm, paddingHorizontal: spacing.xs },
  card: { borderRadius: radius.lg + 2, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine, overflow: "hidden" },
  tile: { width: 38, height: 38, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.md + 2, minHeight: 64, paddingHorizontal: spacing.md, paddingVertical: spacing.md - 1 },
  lineSub: { marginTop: 1 },
  rule: { position: "absolute", right: 0, bottom: 0, height: StyleSheet.hairlineWidth * 2, backgroundColor: RULE },
  tag: { minHeight: 24, paddingHorizontal: 10, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  small: { minHeight: 40, paddingHorizontal: spacing.lg, borderRadius: radius.full, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },

  figures: { flexDirection: "row", paddingVertical: spacing.md, paddingHorizontal: spacing.sm },
  figure: { flex: 1, alignItems: "center", paddingHorizontal: 2 },
  figureLabel: { fontSize: fontSize.micro + 1, fontFamily: fontFamily.medium, color: colors.muted, marginTop: 1 },

  strip: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md + 2, borderRadius: radius.lg, marginTop: spacing.md },
  stripTitle: { fontFamily: fontFamily.semibold, fontSize: fontSize.fine },

  step: { flexDirection: "row", alignItems: "center", minHeight: 50, borderRadius: radius.full, backgroundColor: colors.surface },
  stepArrow: { width: 52, height: 50, alignItems: "center", justifyContent: "center" },
  stepMiddle: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, minHeight: 50 },

  pillScroll: { flexGrow: 0, marginHorizontal: -spacing.xs },
  pillRow: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.xxs },
  pill: { minHeight: 42, paddingHorizontal: spacing.lg, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },

  option: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 54, paddingHorizontal: spacing.lg - 2, paddingVertical: spacing.md - 1, borderRadius: radius.md, borderWidth: 1.5, borderColor: "rgba(16, 24, 40, 0.12)", backgroundColor: colors.surface, marginTop: spacing.sm },
  optionOn: { borderColor: colors.accent },
  radio: { width: 21, height: 21, borderRadius: 11, borderWidth: 2, borderColor: colors.chevron, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.surface },

  label: { flexDirection: "row", alignItems: "center", marginTop: spacing.lg, marginBottom: 6, paddingHorizontal: spacing.xs },
  input: { flexDirection: "row", alignItems: "center", gap: spacing.xs, minHeight: 54, paddingHorizontal: spacing.lg - 2, borderRadius: radius.md, borderWidth: 1.5, borderColor: "rgba(16, 24, 40, 0.14)", backgroundColor: colors.surface },
  inputBig: { minHeight: 62 },
  inputFocus: { borderColor: colors.accent },
  inputBad: { borderColor: colors.tone.critical.fg },
  inputText: { flex: 1, minHeight: 50, paddingVertical: 0, fontSize: fontSize.body, fontFamily: fontFamily.semibold, color: colors.ink },
  inputTextBig: { fontSize: fontSize.title + 2, fontFamily: fontFamily.bold },
  hint: { marginTop: 6, paddingHorizontal: spacing.xs },
  hintBlock: { marginTop: spacing.md, paddingHorizontal: spacing.xs },

  sheetRoom: { flex: 1, justifyContent: "flex-end" },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim, outlineStyle: "solid", outlineWidth: 0 },
  sheet: { maxHeight: "90%", borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, backgroundColor: colors.surface },
  grabber: { alignSelf: "center", marginTop: 10, width: 38, height: 4, borderRadius: 2, backgroundColor: colors.grabber },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: spacing.md + 2, paddingHorizontal: spacing.xl, paddingTop: spacing.lg },
  sheetTitle: { fontSize: 22, letterSpacing: -0.5 },
  sheetBody: { flexGrow: 0 },
  sheetBodyIn: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md },
  sheetFoot: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, gap: spacing.sm },
  big: { alignSelf: "stretch" },
  refusal: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.tone.critical.bg },
  bar: { flexDirection: "row", gap: 2, height: 8, borderRadius: 4, overflow: "hidden" },
});
