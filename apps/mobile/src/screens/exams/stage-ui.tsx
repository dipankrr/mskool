import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import { Alert } from "../../lib/alert";
import { toFriendlyError } from "../../lib/errors";
import Svg, { Circle } from "react-native-svg";

import { AppIcon } from "../../components/app-icon";
import type { AppIconName } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";

/**
 * The pieces of the exam screens after setup, drawn to match
 * `docs/design/mobile/prototype/exams-marks-to-publish.html` (ADR-078):
 * 20-radius cards, outlined buttons with a › (never mistaken for a tag),
 * square-cornered tags, dark selected pills, the bead track, toasts that
 * leave on their own, and sheets with a 20px heading.
 *
 * Colour is by meaning (owner, 2026-11-20): green acts and done, amber waits,
 * blue is checked, indigo is dates, red fails, slate is quiet.
 */

export const ink = {
  blue: colors.area.fees.fg,
  blueTint: colors.area.fees.bg,
  indigo: colors.area.calendar.fg,
  indigoTint: colors.area.calendar.bg,
  /** Entered, not yet checked: a pale green. */
  mint: "#8CC9A8",
  /** Compartment: its own outcome, not a fail. */
  plum: colors.area.teaching.fg,
  plumTint: "#FDF2FA",
  failBar: "#F97066",
} as const;

export type Tone = "act" | "wait" | "blue" | "indigo" | "fail" | "quiet" | "plum";

const toneFg: Record<Tone, string> = {
  act: colors.accentDeep,
  wait: colors.tone.caution.fg,
  blue: ink.blue,
  indigo: ink.indigo,
  fail: colors.tone.critical.fg,
  quiet: colors.tone.neutral.fg,
  plum: ink.plum,
};
const toneBg: Record<Tone, string> = {
  act: colors.accentTint,
  wait: colors.tone.caution.bg,
  blue: ink.blueTint,
  indigo: ink.indigoTint,
  fail: colors.tone.critical.bg,
  quiet: colors.tone.neutral.bg,
  plum: ink.plumTint,
};
const toneLine: Record<Tone, string> = {
  act: "rgba(15, 122, 68, 0.45)",
  wait: "rgba(181, 71, 8, 0.4)",
  blue: "rgba(29, 99, 199, 0.4)",
  indigo: "rgba(79, 70, 229, 0.4)",
  fail: "rgba(180, 35, 24, 0.4)",
  quiet: "rgba(16, 24, 40, 0.16)",
  plum: "rgba(158, 60, 142, 0.4)",
};
export const fgOf = (tone: Tone) => toneFg[tone];
export const bgOf = (tone: Tone) => toneBg[tone];

/** A 20-radius white card. */
export function XCard({
  children,
  style,
  pad = false,
  testID,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  pad?: boolean;
  testID?: string;
}) {
  return (
    <View style={[styles.card, pad ? styles.cardPad : null, style]} testID={testID}>
      {children}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Beads: the five stages
// ---------------------------------------------------------------------------

export type Bead = {
  kind: "done" | "now" | "nowIndigo" | "todo";
  /** 0..100, the current bead's ring. */
  pct?: number;
  icon: AppIconName;
  label: string;
};

function Ring({ pct, color, track }: { pct: number; color: string; track: string }) {
  const size = 38;
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(100, pct)) / 100;
  return (
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={color}
        strokeWidth={stroke}
        fill="none"
        strokeDasharray={`${c * filled} ${c}`}
        strokeLinecap="butt"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </Svg>
  );
}

export function Beads({ beads, testID }: { beads: Bead[]; testID?: string }) {
  return (
    <View style={styles.beads} testID={testID} accessibilityRole="progressbar">
      <View style={styles.track}>
        {beads.map((bead, index) => {
          const next = beads[index + 1];
          const done = bead.kind === "done";
          const line = !next
            ? null
            : done && next.kind === "done"
              ? colors.accent
              : done
                ? "half"
                : colors.grabber;
          return (
            <View key={bead.label + index} style={[styles.beadCell, next ? styles.beadCellGrow : null]}>
              <View
                style={[
                  styles.bead,
                  done ? styles.beadDone : bead.kind === "todo" ? styles.beadTodo : null,
                ]}
              >
                {bead.kind === "now" ? (
                  <Ring pct={bead.pct ?? 0} color={colors.accent} track={colors.accentTint} />
                ) : bead.kind === "nowIndigo" ? (
                  <Ring pct={bead.pct ?? 0} color={ink.indigo} track={ink.indigoTint} />
                ) : null}
                <AppIcon
                  name={done ? "check" : bead.icon}
                  size={16}
                  color={
                    done
                      ? colors.onAccent
                      : bead.kind === "now"
                        ? colors.accentDeep
                        : bead.kind === "nowIndigo"
                          ? ink.indigo
                          : colors.chevron
                  }
                />
              </View>
              {line ? (
                <View style={styles.lineWrap}>
                  {line === "half" ? (
                    <View style={styles.lineRow}>
                      <View style={[styles.line, { backgroundColor: colors.accent }]} />
                      <View style={[styles.line, { backgroundColor: colors.grabber }]} />
                    </View>
                  ) : (
                    <View style={[styles.line, { backgroundColor: line }]} />
                  )}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      <View style={styles.names}>
        {beads.map((bead, index) => (
          <ThemedText
            key={bead.label + index}
            style={[
              styles.beadName,
              bead.kind === "done" ? { color: colors.muted } : null,
              bead.kind === "now" ? styles.beadNameNow : null,
              bead.kind === "nowIndigo" ? [styles.beadNameNow, { color: ink.indigo }] : null,
            ]}
            numberOfLines={1}
          >
            {bead.label}
          </ThemedText>
        ))}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// The progress card at the top of a stage
// ---------------------------------------------------------------------------

export type Seg = { value: number; color: string };

export function MeterBar({
  segments,
  total,
  height = 5,
  style,
}: {
  segments: Seg[];
  total: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.meter, { height, borderRadius: height }, style]}>
      {segments.map((seg, index) =>
        seg.value > 0 && total > 0 ? (
          <View
            key={index}
            style={{ width: `${(seg.value / total) * 100}%`, backgroundColor: seg.color, height }}
          />
        ) : null,
      )}
    </View>
  );
}

export function NowCard({
  label,
  big,
  of,
  segments,
  total,
  keys,
  testID,
}: {
  label: string;
  big: string;
  of: string;
  segments: Seg[];
  total: number;
  keys?: { color: string; label: string }[];
  testID?: string;
}) {
  return (
    <XCard pad testID={testID}>
      <ThemedText style={styles.lbl}>{label}</ThemedText>
      <View style={styles.bigRow}>
        <ThemedText variant="hero" style={styles.big}>
          {big}
        </ThemedText>
        <ThemedText style={styles.bigOf}>{of}</ThemedText>
      </View>
      <MeterBar segments={segments} total={total} height={7} style={styles.nowMeter} />
      {keys && keys.length > 0 ? (
        <View style={styles.keys}>
          {keys.map((k) => (
            <View key={k.label} style={styles.key}>
              <View style={[styles.keyDot, { backgroundColor: k.color }]} />
              <ThemedText style={styles.keyText}>{k.label}</ThemedText>
            </View>
          ))}
        </View>
      ) : null}
    </XCard>
  );
}

// ---------------------------------------------------------------------------
// Section heads, rows, buttons and tags
// ---------------------------------------------------------------------------

export function SecHead({
  title,
  count,
  right,
  onRight,
}: {
  title: string;
  count?: number;
  right?: string;
  onRight?: () => void;
}) {
  return (
    <View style={styles.sec}>
      <ThemedText style={styles.secTitle}>{title}</ThemedText>
      {count !== undefined && count > 0 ? (
        <View style={styles.secCount}>
          <ThemedText style={styles.secCountText}>{count}</ThemedText>
        </View>
      ) : null}
      {right ? (
        <Pressable onPress={onRight} hitSlop={8} style={styles.secLink} accessibilityRole="button">
          <ThemedText style={styles.secLinkText}>{right}</ThemedText>
          <AppIcon name="chevronRight" size={14} color={colors.accentDeep} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** An outlined pill with a › — the look of "press me", never a tag's. */
export function Go({
  label,
  tone = "act",
  icon,
  onPress,
  chevron = true,
  testID,
}: {
  label: string;
  tone?: Tone;
  icon?: AppIconName;
  onPress?: () => void;
  chevron?: boolean;
  testID?: string;
}) {
  const fg = tone === "quiet" ? colors.ink : toneFg[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [
        styles.go,
        { borderColor: toneLine[tone] },
        pressed ? { backgroundColor: colors.field } : null,
      ]}
      testID={testID}
    >
      {icon ? <AppIcon name={icon} size={15} color={fg} /> : null}
      <ThemedText style={[styles.goText, { color: fg }]}>{label}</ThemedText>
      {chevron && !icon ? <AppIcon name="chevronRight" size={13} color={fg} /> : null}
    </Pressable>
  );
}

/** A state, not an action: small, square-cornered, tinted, no border. */
export function Tag({
  label,
  tone,
  width,
  style,
}: {
  label: string;
  tone: Tone;
  width?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.tag, { backgroundColor: toneBg[tone] }, width ? { width, justifyContent: "center" } : null, style]}>
      <ThemedText style={[styles.tagText, { color: toneFg[tone] }]} numberOfLines={1}>
        {label}
      </ThemedText>
    </View>
  );
}

export function IconTile({ icon, tone }: { icon: AppIconName; tone: Tone }) {
  return (
    <View style={[styles.tile, { backgroundColor: toneBg[tone] }]}>
      <AppIcon name={icon} size={19} color={toneFg[tone]} />
    </View>
  );
}

export function Row({
  icon,
  tone,
  title,
  meta,
  right,
  onPress,
  first,
  testID,
}: {
  icon?: AppIconName;
  tone?: Tone;
  title: ReactNode;
  meta?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  first?: boolean;
  testID?: string;
}) {
  const body = (
    <>
      {icon && tone ? <IconTile icon={icon} tone={tone} /> : null}
      <View style={styles.grow}>
        {typeof title === "string" ? (
          <ThemedText style={styles.rowTitle} numberOfLines={2}>
            {title}
          </ThemedText>
        ) : (
          title
        )}
        {meta ? (
          typeof meta === "string" ? (
            <ThemedText style={styles.rowMeta} numberOfLines={2}>
              {meta}
            </ThemedText>
          ) : (
            meta
          )
        ) : null}
      </View>
      {right}
    </>
  );
  if (!onPress) {
    return (
      <View style={[styles.row, first ? null : styles.rowRule]} testID={testID}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, first ? null : styles.rowRule, pressed ? styles.pressed : null]}
      testID={testID}
    >
      {body}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Pills and the section picker
// ---------------------------------------------------------------------------

export function Pills<T extends string>({
  options,
  value,
  onChange,
  style,
  testIDPrefix,
}: {
  options: { value: T; label: string; count?: string; tone?: "fail" }[];
  value: T;
  onChange: (next: T) => void;
  style?: StyleProp<ViewStyle>;
  testIDPrefix?: string;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={style}
      contentContainerStyle={styles.pills}
      accessibilityRole="tablist"
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(option.value)}
            style={[styles.pill, on ? styles.pillOn : null]}
            testID={testIDPrefix ? `${testIDPrefix}-${option.value}` : undefined}
          >
            <ThemedText style={[styles.pillText, on ? { color: colors.onAccent } : null]}>{option.label}</ThemedText>
            {option.count !== undefined ? (
              <ThemedText
                style={[
                  styles.pillCount,
                  on ? { color: "rgba(255,255,255,0.7)" } : option.tone === "fail" ? { color: colors.tone.critical.fg } : null,
                ]}
              >
                {option.count}
              </ThemedText>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Picker<T extends string>({
  options,
  value,
  onChange,
  testIDPrefix,
}: {
  options: { value: T; label: string; count?: string }[];
  value: T;
  onChange: (next: T) => void;
  testIDPrefix?: string;
}) {
  return (
    <View style={styles.seg} accessibilityRole="tablist">
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(option.value)}
            style={[styles.segItem, on ? styles.segOn : null]}
            testID={testIDPrefix ? `${testIDPrefix}-${option.value}` : undefined}
          >
            <ThemedText style={[styles.segText, on ? { color: colors.ink } : null]} numberOfLines={1}>
              {option.label}
            </ThemedText>
            {option.count ? <ThemedText style={styles.segCount}>{option.count}</ThemedText> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Notes, CTAs, the footer, sheets and toasts
// ---------------------------------------------------------------------------

export function Note({
  tone,
  icon = "info",
  title,
  body,
  children,
  plain = false,
  testID,
}: {
  tone: Tone | "white";
  icon?: AppIconName;
  title?: string;
  body?: string;
  children?: ReactNode;
  /** No fill: a quiet line on the page. */
  plain?: boolean;
  testID?: string;
}) {
  const fg = tone === "white" ? colors.tone.neutral.fg : toneFg[tone];
  const bg = plain ? "transparent" : tone === "white" ? colors.surface : toneBg[tone];
  return (
    <View style={[styles.note, { backgroundColor: bg }]} testID={testID}>
      <AppIcon name={icon} size={18} color={fg} />
      <View style={styles.grow}>
        {title ? <ThemedText style={[styles.noteTitle, { color: fg }]}>{title}</ThemedText> : null}
        {body ? <ThemedText style={[styles.noteBody, { color: fg }]}>{body}</ThemedText> : null}
        {children}
      </View>
    </View>
  );
}

export type CtaTone = "act" | "dark" | "off" | "blue" | "ghost" | "ghostFail";

export function Cta({
  title,
  tone = "act",
  icon,
  onPress,
  disabled,
  busy,
  style,
  testID,
}: {
  title: string;
  tone?: CtaTone;
  icon?: AppIconName;
  onPress?: () => void;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const off = disabled || tone === "off";
  const bg = off
    ? colors.grabber
    : tone === "dark"
      ? colors.ink
      : tone === "blue"
        ? ink.blue
        : tone === "ghost" || tone === "ghostFail"
          ? colors.surface
          : colors.accent;
  const fg = off
    ? colors.muted
    : tone === "ghost"
      ? colors.ink
      : tone === "ghostFail"
        ? colors.tone.critical.fg
        : colors.onAccent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off || busy }}
      disabled={off || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.cta,
        { backgroundColor: bg },
        tone === "ghost" || tone === "ghostFail" ? styles.ctaGhost : null,
        pressed && !off ? { opacity: 0.85 } : null,
        style,
      ]}
      testID={testID}
    >
      {icon ? <AppIcon name={icon} size={17} color={fg} /> : null}
      <ThemedText style={[styles.ctaText, { color: fg }]} numberOfLines={1}>
        {busy ? "…" : title}
      </ThemedText>
    </Pressable>
  );
}

/** What sits in a ScreenFrame footer: an optional hint over one or two CTAs. */
export function FootBar({ hint, children }: { hint?: string | null; children: ReactNode }) {
  return (
    <View style={styles.foot}>
      {hint ? <ThemedText style={styles.hint}>{hint}</ThemedText> : null}
      <View style={styles.footRow}>{children}</View>
    </View>
  );
}

export function ExamSheet({
  title,
  meta,
  children,
  buttons,
  onClose,
  testID,
}: {
  title: string;
  meta?: string | null;
  children?: ReactNode;
  buttons?: ReactNode;
  onClose: () => void;
  testID?: string;
}) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.sheetWrap} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
        <View style={styles.sheet} testID={testID}>
          <View style={styles.grabber} />
          <ScrollView bounces={false} style={styles.sheetScroll} contentContainerStyle={styles.sheetBody}>
            <ThemedText style={styles.sheetTitle}>{title}</ThemedText>
            {meta ? <ThemedText style={styles.sheetMeta}>{meta}</ThemedText> : null}
            {children}
          </ScrollView>
          {buttons ? <View style={styles.sheetButtons}>{buttons}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A grey rounded summary box (publish sheet, back to marks). */
export function SumBox({ rows }: { rows: { icon: AppIconName; tone: Tone | "muted"; label: string; value?: string; valueTone?: Tone }[] }) {
  return (
    <View style={styles.sum}>
      {rows.map((row, index) => (
        <View key={row.label} style={[styles.sumRow, index > 0 ? styles.rowRule : null]}>
          <AppIcon name={row.icon} size={16} color={row.tone === "muted" ? colors.muted : toneFg[row.tone]} />
          <ThemedText style={styles.sumText}>{row.label}</ThemedText>
          {row.value ? (
            <ThemedText style={[styles.sumValue, row.valueTone ? { color: toneFg[row.valueTone] } : null]}>{row.value}</ThemedText>
          ) : null}
        </View>
      ))}
    </View>
  );
}

export type ToastMsg = { text: string; action?: { label: string; onPress: () => void } };

/** One message at a time, gone after a few seconds (replaces banners that stayed). */
export function useToast() {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((next: ToastMsg | string) => {
    if (timer.current) clearTimeout(timer.current);
    setMsg(typeof next === "string" ? { text: next } : next);
    timer.current = setTimeout(() => setMsg(null), 3500);
  }, []);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const node = msg ? <Toast msg={msg} onDone={() => setMsg(null)} /> : null;
  return { show, node };
}

function Toast({ msg, onDone }: { msg: ToastMsg; onDone: () => void }) {
  return (
    <View style={styles.toast} accessibilityLiveRegion="polite" testID="exam-toast">
      <AppIcon name="check" size={16} color={colors.onAccent} />
      <ThemedText style={styles.toastText} numberOfLines={2}>
        {msg.text}
      </ThemedText>
      {msg.action ? (
        <Pressable
          onPress={() => {
            msg.action?.onPress();
            onDone();
          }}
          hitSlop={8}
        >
          <ThemedText style={styles.toastAction}>{msg.action.label}</ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  pressed: { backgroundColor: colors.field },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
    borderRadius: 20,
    overflow: "hidden",
    boxShadow: "0 1px 2px rgba(16, 24, 40, 0.05)",
  },
  cardPad: { padding: spacing.lg },

  beads: { paddingTop: 2, paddingBottom: spacing.md },
  track: { flexDirection: "row", alignItems: "center" },
  beadCell: { flexDirection: "row", alignItems: "center" },
  beadCellGrow: { flex: 1 },
  bead: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  beadDone: { backgroundColor: colors.accent },
  beadTodo: { borderWidth: 1.5, borderColor: colors.grabber },
  lineWrap: { flex: 1, marginHorizontal: 3, height: 2, justifyContent: "center" },
  lineRow: { flexDirection: "row", height: 2 },
  line: { height: 2, flexGrow: 1 },
  names: { flexDirection: "row", justifyContent: "space-between", marginTop: spacing.sm },
  beadName: {
    width: 62,
    marginHorizontal: -12,
    textAlign: "center",
    fontSize: fontSize.micro,
    fontFamily: fontFamily.medium,
    color: colors.chevron,
  },
  beadNameNow: { fontFamily: fontFamily.bold, color: colors.accentDeep },

  lbl: {
    fontSize: fontSize.micro,
    fontFamily: fontFamily.semibold,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: colors.muted,
  },
  bigRow: { flexDirection: "row", alignItems: "baseline", gap: 6, marginTop: 6 },
  big: { lineHeight: 36 },
  bigOf: { fontSize: fontSize.small, fontFamily: fontFamily.medium, color: colors.muted, flexShrink: 1 },
  meter: { flexDirection: "row", backgroundColor: colors.field, overflow: "hidden" },
  nowMeter: { marginTop: spacing.md },
  keys: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 10 },
  key: { flexDirection: "row", alignItems: "center", gap: 5 },
  keyDot: { width: 9, height: 9, borderRadius: 3 },
  keyText: { fontSize: fontSize.caption, fontFamily: fontFamily.regular, color: colors.muted },

  sec: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.lg, marginBottom: 2, paddingHorizontal: 4 },
  secTitle: { fontSize: fontSize.callout, fontFamily: fontFamily.bold, letterSpacing: -0.3, color: colors.ink },
  secCount: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: colors.tone.caution.fg,
    alignItems: "center",
    justifyContent: "center",
  },
  secCountText: { fontSize: fontSize.caption, fontFamily: fontFamily.bold, color: colors.onAccent },
  secLink: { marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 3 },
  secLinkText: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.accentDeep },

  go: {
    height: 34,
    paddingLeft: 14,
    paddingRight: 11,
    borderRadius: 999,
    borderWidth: 1.5,
    backgroundColor: colors.surface,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
  },
  goText: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold },
  tag: { height: 20, paddingHorizontal: 7, borderRadius: 6, alignItems: "center", flexDirection: "row", flexShrink: 0 },
  tagText: { fontSize: fontSize.micro, fontFamily: fontFamily.semibold, letterSpacing: 0.1 },
  tile: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", flexShrink: 0 },

  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 11, paddingHorizontal: 14, minHeight: 56 },
  rowRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  rowTitle: { fontSize: fontSize.body, fontFamily: fontFamily.semibold, letterSpacing: -0.1, color: colors.ink },
  rowMeta: { fontSize: fontSize.fine, fontFamily: fontFamily.regular, color: colors.muted, marginTop: 1 },

  pills: { gap: 6, paddingRight: spacing.lg },
  pill: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  pillOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  pillText: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.ink },
  pillCount: { fontSize: fontSize.caption, fontFamily: fontFamily.semibold, color: colors.muted },

  seg: { flexDirection: "row", backgroundColor: colors.field, borderRadius: 999, padding: 3, gap: 2 },
  segItem: { flex: 1, height: 34, borderRadius: 999, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 5 },
  segOn: { backgroundColor: colors.surface, boxShadow: "0 1px 2px rgba(16, 24, 40, 0.1)" },
  segText: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.muted },
  segCount: { fontSize: fontSize.caption, fontFamily: fontFamily.medium, color: colors.chevron },

  note: { flexDirection: "row", gap: 10, alignItems: "flex-start", paddingVertical: spacing.md, paddingHorizontal: 14, borderRadius: 16 },
  noteTitle: { fontSize: fontSize.small, fontFamily: fontFamily.semibold },
  noteBody: { fontSize: fontSize.fine, fontFamily: fontFamily.regular, lineHeight: 18 },

  cta: {
    height: 52,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: 18,
    flexGrow: 1,
  },
  ctaGhost: { borderWidth: 1, borderColor: "rgba(16, 24, 40, 0.16)" },
  ctaText: { fontSize: fontSize.body, fontFamily: fontFamily.semibold },
  foot: { gap: spacing.sm },
  footRow: { flexDirection: "row", gap: spacing.sm },
  hint: { fontSize: fontSize.fine, fontFamily: fontFamily.regular, color: colors.muted, textAlign: "center" },

  sheetWrap: { flex: 1, justifyContent: "flex-end" },
  scrim: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.scrim, outlineStyle: "solid", outlineWidth: 0 },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    maxHeight: "88%",
  },
  sheetScroll: { flexGrow: 0 },
  sheetBody: { paddingHorizontal: spacing.lg },
  grabber: { width: 40, height: 5, borderRadius: 3, backgroundColor: colors.grabber, alignSelf: "center", marginBottom: spacing.md },
  sheetTitle: { fontSize: fontSize.title, fontFamily: fontFamily.bold, letterSpacing: -0.4, color: colors.ink },
  sheetMeta: { fontSize: fontSize.fine, fontFamily: fontFamily.regular, color: colors.muted, marginTop: 3, lineHeight: 18 },
  sheetButtons: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.lg },

  sum: { marginTop: 14, borderRadius: 16, backgroundColor: colors.tone.neutral.bg, paddingHorizontal: 14, paddingVertical: 4 },
  sumRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9 },
  sumText: { flex: 1, fontSize: fontSize.small, fontFamily: fontFamily.regular, color: colors.ink },
  sumValue: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.ink, fontVariant: ["tabular-nums"] },

  toast: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    top: 52,
    zIndex: 10,
    backgroundColor: colors.ink,
    borderRadius: 16,
    paddingVertical: spacing.md,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    boxShadow: "0 10px 24px rgba(16, 24, 40, 0.25)",
  },
  toastText: { flex: 1, fontSize: fontSize.small, fontFamily: fontFamily.medium, color: colors.onAccent },
  toastAction: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: "#8FE0B5" },
});

/**
 * A failed action, said in full. Android's alert shows its title on one
 * line, so the server's sentence goes in the body under a short title.
 */
export function alertError(cause: unknown) {
  Alert.alert("That didn't go through", toFriendlyError(cause).message);
}
