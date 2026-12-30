import { useState } from "react";
import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Pattern, Rect, Stop } from "react-native-svg";

import { AppIcon } from "../../components/app-icon";
import type { AppIconName } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { hueOf, initialsOf } from "../../lib/admit-print";
import { formatMoney } from "../../lib/money";
import { printCopy as c } from "../../lib/print-copy";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, shadow, spacing } from "../../theme/tokens";

/**
 * The Print screen's pieces, drawn to the approved mockup
 * (docs/design/mobile/prototype/print-admit-cards.html). Sizes snap to the
 * token scale where the mockup sits between two steps.
 */

export const ink = colors.ink;
const exHue = colors.area.exams;
const amb = colors.tone.caution;

// ---- header: back · Print · [document ⌄] ----------------------------------

export function PrintHeader({ docName, onBack, onDoc }: { docName: string; onBack: () => void; onDoc: () => void }) {
  return (
    <View style={styles.hd}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={c.back}
        onPress={onBack}
        hitSlop={4}
        style={({ pressed }) => [styles.back, pressed ? styles.pressedRound : null]}
        testID="print-back"
      >
        <AppIcon name="chevronLeft" size={24} color={ink} />
      </Pressable>
      <ThemedText style={styles.hk} maxFontSizeMultiplier={1.2}>
        {c.title}
      </ThemedText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={c.docs.pick(docName)}
        onPress={onDoc}
        style={({ pressed }) => [styles.dpk, pressed ? styles.pressedFill : null]}
        testID="print-doc"
      >
        <ThemedText style={styles.dpkText} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {docName}
        </ThemedText>
        <AppIcon name="chevronDown" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

// ---- the picker bar: exam | class | section (ID cards: class | section) ------

export function ContextBar({
  examName,
  onExam,
  className,
  sectionName,
  locked,
  onClass,
  onSection,
  meta,
  metaWarn,
}: {
  /** Left out for documents not tied to an exam: the bar is class | section. */
  examName?: string;
  onExam?: () => void;
  className: string;
  sectionName: string;
  locked: boolean;
  onClass: () => void;
  onSection: () => void;
  meta: string;
  metaWarn?: string | null;
}) {
  // Without an exam the class cell leads the bar and takes the room.
  const first = examName === undefined;
  return (
    <View>
      <View style={styles.ctx}>
        {examName !== undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${c.ctx.exam}: ${examName}`}
          onPress={onExam}
          style={({ pressed }) => [styles.cs, styles.csExam, pressed ? styles.pressedFill : null]}
          testID="print-exam"
        >
          <View style={styles.fi}>
            <AppIcon name="calendar" size={17} color={exHue.fg} />
          </View>
          <ThemedText style={styles.csText} numberOfLines={1} maxFontSizeMultiplier={1.2}>
            {examName}
          </ThemedText>
        </Pressable>
        ) : null}
        {locked ? (
          <View style={[styles.cs, first ? styles.csWide : styles.csRule]} accessibilityLabel={`${c.ctx.klass} ${className} ${sectionName}`}>
            <ThemedText style={styles.csSmall} maxFontSizeMultiplier={1.2}>
              {c.ctx.yourClass}
            </ThemedText>
            <ThemedText style={styles.csText} maxFontSizeMultiplier={1.2}>
              {`${className} ${sectionName}`}
            </ThemedText>
            <AppIcon name="lock" size={13} color={colors.muted} />
          </View>
        ) : (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${c.ctx.klass} ${className}`}
              onPress={onClass}
              style={({ pressed }) => [styles.cs, first ? styles.csWide : styles.csRule, pressed ? styles.pressedFill : null]}
              testID="print-class"
            >
              <ThemedText style={styles.csSmall} maxFontSizeMultiplier={1.2}>
                {c.ctx.klass}
              </ThemedText>
              <ThemedText style={styles.csText} maxFontSizeMultiplier={1.2}>
                {className}
              </ThemedText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${c.ctx.sec} ${sectionName}`}
              onPress={onSection}
              style={({ pressed }) => [styles.cs, styles.csRule, styles.csLast, pressed ? styles.pressedFill : null]}
              testID="print-section"
            >
              <ThemedText style={styles.csSmall} maxFontSizeMultiplier={1.2}>
                {c.ctx.sec}
              </ThemedText>
              <ThemedText style={styles.csText} maxFontSizeMultiplier={1.2}>
                {sectionName}
              </ThemedText>
            </Pressable>
          </>
        )}
      </View>
      <ThemedText style={styles.ctxm} numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {meta}
        {metaWarn ? <ThemedText style={[styles.ctxm, { color: amb.fg }]}>{` · ${metaWarn}`}</ThemedText> : null}
      </ThemedText>
    </View>
  );
}

// ---- the filter chips and the split bar under them --------------------------

export type FilterChip = { key: string; label: string; count: number; dot?: "clear" | "dues"; amount?: string | null };

export function FilterChips({
  chips,
  value,
  onChange,
  split,
}: {
  chips: FilterChip[];
  value: string;
  onChange: (key: string) => void;
  /** Clear and dues counts for the bar; null hides it. */
  split: { clear: number; dues: number } | null;
}) {
  return (
    <View>
      <View style={styles.fseg} accessibilityRole="tablist">
        {chips.map((chip) => {
          const on = chip.key === value;
          const dues = chip.dot === "dues";
          return (
            <Pressable
              key={chip.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${chip.label} ${chip.count}${chip.amount ? `, ${formatMoney(chip.amount)}` : ""}`}
              onPress={() => onChange(chip.key)}
              style={[styles.chip, on ? (dues ? styles.chipOnDues : styles.chipOn) : null]}
              testID={`print-filter-${chip.key}`}
            >
              {chip.dot ? <View style={[styles.dot, dues ? { backgroundColor: amb.fg } : null]} /> : null}
              <ThemedText
                style={[styles.chipText, on ? { color: dues ? amb.fg : colors.onAccent } : null]}
                maxFontSizeMultiplier={1.2}
              >
                {chip.label}{" "}
                <ThemedText style={[styles.chipCount, on ? { color: dues ? amb.fg : "rgba(255,255,255,0.7)" } : null]}>
                  {chip.count}
                </ThemedText>
                {chip.amount ? (
                  <ThemedText style={[styles.chipText, { color: amb.fg }]}>{` · ${formatMoney(chip.amount)}`}</ThemedText>
                ) : null}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
      {split && split.clear + split.dues > 0 ? (
        <View style={styles.fbar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {split.clear > 0 ? (
            <View style={[styles.fbarClear, { flex: split.clear }, value === "dues" ? styles.faded : null]} />
          ) : null}
          {split.dues > 0 ? (
            <View style={{ flex: split.dues, height: 6, borderRadius: 3, overflow: "hidden" }}>
              <Stripes />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Amber stripes: the dues half of the bar and the Hold picture. */
export function Stripes({ color = amb.fg, light = "#D97A2B" }: { color?: string; light?: string }) {
  return (
    <Svg width="100%" height="100%">
      <Defs>
        <Pattern id="stripes" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
          <Rect width="3" height="6" fill={color} />
          <Rect x="3" width="3" height="6" fill={light} />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#stripes)" />
    </Svg>
  );
}

// ---- tick boxes and rows -----------------------------------------------------

export function TickBox({ state }: { state: "off" | "on" | "part" }) {
  return (
    <View style={[styles.box, state !== "off" ? styles.boxOn : null]}>
      {state === "on" ? <AppIcon name="check" size={14} color={colors.onAccent} /> : null}
      {state === "part" ? <AppIcon name="remove" size={14} color={colors.onAccent} /> : null}
    </View>
  );
}

export function ListBar({
  left,
  tick,
  onTick,
  right,
}: {
  left: string;
  tick: "off" | "on" | "part";
  onTick: () => void;
  right: ReactNode;
}) {
  return (
    <View style={styles.bar2}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: tick === "on" ? true : tick === "part" ? "mixed" : false }} onPress={onTick} style={styles.sa} hitSlop={6} testID="print-select-all">
        <TickBox state={tick} />
        <ThemedText style={styles.saText} maxFontSizeMultiplier={1.2}>
          {left}
        </ThemedText>
      </Pressable>
      {right}
    </View>
  );
}

export function Avatar({ name, photo, roll, size = 34 }: { name: string; photo: { id: string; url: string } | null; roll: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={{ width: size, height: size }}>
      {/* The initials sit underneath, so a slow or broken photo link never leaves a hole. */}
      <View style={[styles.av, { width: size, height: size, borderRadius: size / 2, backgroundColor: hueOf(name) }]}>
        <ThemedText style={styles.avText} allowFontScaling={false}>
          {initialsOf(name)}
        </ThemedText>
      </View>
      {photo && !failed ? (
        <Image
          source={{ uri: photo.url, cacheKey: photo.id }}
          cachePolicy="disk"
          recyclingKey={photo.id}
          contentFit="cover"
          onError={() => setFailed(true)}
          style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]}
          accessibilityIgnoresInvertColors
        />
      ) : null}
      {roll ? (
        <View style={styles.rn}>
          <ThemedText style={styles.rnText} allowFontScaling={false} numberOfLines={1}>
            {roll}
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

export function DuePill({ label, clear = false }: { label: string; clear?: boolean }) {
  return (
    <View style={[styles.due, clear ? styles.dueClear : null]}>
      <ThemedText style={[styles.dueText, clear ? styles.dueClearText : null]} maxFontSizeMultiplier={1.2} numberOfLines={1}>
        {label}
      </ThemedText>
    </View>
  );
}

export function StudentRow({
  name,
  meta,
  photo,
  roll,
  due,
  selected,
  first,
  onTick,
  onPrint,
  printLabel,
  dueClear,
  testID,
}: {
  name: string;
  meta: string;
  photo: { id: string; url: string } | null;
  roll: string | null;
  due: string | null;
  selected: boolean;
  first: boolean;
  onTick: () => void;
  onPrint: () => void;
  /** The print icon's label; the admit card's by default. */
  printLabel?: string;
  /** The pill is good news (paid up), not dues. */
  dueClear?: boolean;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${name}, ${meta}${due ? `, ${due}` : ""}`}
      onPress={onTick}
      style={({ pressed }) => [styles.st, first ? null : styles.stRule, selected ? styles.stSel : null, pressed ? styles.pressedFill : null]}
      testID={testID}
    >
      <TickBox state={selected ? "on" : "off"} />
      <Avatar name={name} photo={photo} roll={roll} />
      <View style={styles.grow}>
        <ThemedText style={styles.nm} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {name}
        </ThemedText>
        <ThemedText style={styles.m} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {meta}
        </ThemedText>
      </View>
      {due ? <DuePill label={due} clear={dueClear} /> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={printLabel ?? c.list.printOne(name)}
        onPress={onPrint}
        hitSlop={4}
        style={({ pressed }) => [styles.pb, selected ? styles.pbSel : null, pressed ? styles.pressedDark : null]}
        testID={`${testID}-print`}
      >
        <AppIcon name="print" size={17} color={ink} />
      </Pressable>
    </Pressable>
  );
}

// ---- the footer: a fade, an optional selection line, the button --------------

export function PrintFooter({
  label,
  onPress,
  disabled,
  tone = "ink",
  icon = "print",
  selection,
  bottomInset,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: "ink" | "accent";
  icon?: AppIconName;
  selection?: { count: number; dues: number | null; onClear: () => void } | null;
  bottomInset: number;
}) {
  return (
    <View style={[styles.foot, selection ? styles.footSolid : null, { paddingBottom: spacing.lg + bottomInset }]} pointerEvents="box-none">
      {selection ? null : (
        <View style={styles.fade} pointerEvents="none">
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.canvas} stopOpacity="0" />
                <Stop offset="1" stopColor={colors.canvas} stopOpacity="1" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#fade)" />
          </Svg>
        </View>
      )}
      {selection ? (
        <View style={styles.selbar}>
          <ThemedText style={styles.selStrong}>{c.list.selected(selection.count)}</ThemedText>
          {selection.dues ? <ThemedText style={styles.selMuted}>{` · ${c.footer.hasDues(selection.dues)}`}</ThemedText> : null}
          <Pressable accessibilityRole="button" onPress={selection.onClear} hitSlop={8} style={styles.selClear} testID="print-clear-selection">
            <ThemedText style={styles.selClearText}>{c.footer.clear}</ThemedText>
          </Pressable>
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: Boolean(disabled) }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.cta,
          tone === "accent" ? styles.ctaAccent : null,
          disabled ? styles.ctaOff : null,
          pressed ? styles.ctaPressed : null,
        ]}
        testID="print-cta"
      >
        <AppIcon name={icon} size={20} color={colors.onAccent} />
        <ThemedText style={styles.ctaText} maxFontSizeMultiplier={1.2}>
          {label}
        </ThemedText>
      </Pressable>
    </View>
  );
}

// ---- the bottom sheet shell ----------------------------------------------------

/** `footer` stays in view under a long sheet: the print button must never need a scroll. */
export function Sheet({ onClose, children, footer, testID }: { onClose: () => void; children: ReactNode; footer?: ReactNode; testID: string }) {
  const { height } = useWindowDimensions();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.sheetWrap}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={c.back} testID={`${testID}-scrim`} />
        <View style={[styles.sheet, { maxHeight: height * 0.92 }]} testID={testID}>
          <View style={styles.grab} />
          <ScrollView bounces={false} contentContainerStyle={[styles.sheetBody, footer ? styles.sheetBodyFooted : null]} showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
          {footer ? <View style={styles.sheetFoot}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

export function SheetTitle({ title, sub }: { title: string; sub?: string | null }) {
  return (
    <View>
      <ThemedText style={styles.h4} maxFontSizeMultiplier={1.2}>
        {title}
      </ThemedText>
      {sub ? (
        <ThemedText style={styles.sm} maxFontSizeMultiplier={1.3}>
          {sub}
        </ThemedText>
      ) : null}
    </View>
  );
}

export function SheetLabel({ text, em }: { text: string; em?: string }) {
  return (
    <ThemedText style={styles.slbl} maxFontSizeMultiplier={1.2}>
      {text}
      {em ? <ThemedText style={[styles.slbl, { color: amb.fg }]}>{` ${em}`}</ThemedText> : null}
    </ThemedText>
  );
}

export const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  pressedFill: { backgroundColor: colors.field },
  pressedRound: { backgroundColor: colors.field },
  pressedDark: { opacity: 0.7 },
  faded: { opacity: 0.25 },

  hd: { flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingTop: spacing.sm, paddingBottom: spacing.md, paddingLeft: spacing.sm, paddingRight: spacing.lg },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  hk: { fontFamily: fontFamily.bold, fontSize: fontSize.title, letterSpacing: -0.5, color: ink, marginRight: spacing.sm },
  dpk: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 38,
    paddingLeft: 14,
    paddingRight: 12,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
    boxShadow: "0 1px 2px rgba(16, 24, 40, 0.05)",
    flexShrink: 1,
  },
  dpkText: { fontFamily: fontFamily.semibold, fontSize: fontSize.callout, letterSpacing: -0.2, color: ink, flexShrink: 1 },

  ctx: {
    marginHorizontal: spacing.lg,
    height: 46,
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
    boxShadow: "0 1px 2px rgba(16, 24, 40, 0.05)",
    overflow: "hidden",
  },
  cs: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 11 },
  csExam: { flex: 1, minWidth: 0, paddingLeft: 6, gap: spacing.sm },
  csRule: { borderLeftWidth: 1, borderLeftColor: "rgba(16, 24, 40, 0.16)", marginVertical: 0 },
  csLast: {},
  csWide: { flex: 1, minWidth: 0, paddingLeft: 14 },
  fi: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: exHue.bg },
  csText: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: ink, flexShrink: 1 },
  csSmall: { fontFamily: fontFamily.medium, fontSize: fontSize.caption, color: colors.muted },
  ctxm: { paddingTop: 6, paddingHorizontal: spacing.xl, fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted },

  fseg: { flexDirection: "row", gap: 6, marginTop: spacing.md, marginHorizontal: spacing.lg },
  chip: {
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chipOn: { backgroundColor: ink, borderColor: ink },
  chipOnDues: { backgroundColor: amb.bg, borderColor: amb.fg, borderWidth: 1.5 },
  chipText: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: ink },
  chipCount: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.muted },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent },
  fbar: { flexDirection: "row", gap: 3, height: 6, marginTop: 10, marginHorizontal: 18 },
  fbarClear: { height: 6, borderRadius: 3, backgroundColor: colors.accent },

  bar2: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: spacing.md, paddingBottom: 7, paddingHorizontal: 18 },
  sa: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  saText: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: ink },

  box: { width: 20, height: 20, borderRadius: 7, borderWidth: 2, borderColor: "rgba(16, 24, 40, 0.16)", alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },

  list: { marginHorizontal: spacing.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine, borderRadius: 20, overflow: "hidden", boxShadow: "0 1px 2px rgba(16, 24, 40, 0.05)" },
  st: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 50, paddingVertical: 6, paddingLeft: spacing.md, paddingRight: 6 },
  stRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  stSel: { backgroundColor: "#F3FAF6" },
  av: { alignItems: "center", justifyContent: "center" },
  avText: { fontFamily: fontFamily.semibold, fontSize: fontSize.caption, color: colors.onAccent },
  rn: {
    position: "absolute",
    right: -5,
    bottom: -4,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 8,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: `0 0 0 1.5px ${colors.canvas}, 0 1px 2px rgba(16, 24, 40, 0.15)`,
  },
  rnText: { fontFamily: fontFamily.bold, fontSize: 9.5, color: ink },
  nm: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, letterSpacing: -0.2, color: ink },
  m: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.muted },
  due: { height: 24, paddingHorizontal: spacing.sm, borderRadius: radius.full, backgroundColor: amb.bg, borderWidth: 1, borderColor: "rgba(181, 71, 8, 0.22)", justifyContent: "center" },
  dueClear: { backgroundColor: colors.tone.positive.bg, borderColor: "rgba(6, 118, 71, 0.22)" },
  dueClearText: { color: colors.tone.positive.fg },
  dueText: { fontFamily: fontFamily.semibold, fontSize: fontSize.caption, color: amb.fg, fontVariant: ["tabular-nums"] },
  pb: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.canvas },
  pbSel: { backgroundColor: colors.surface },

  foot: { position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 22, paddingHorizontal: spacing.lg },
  footSolid: { backgroundColor: colors.canvas, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  fade: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
  selbar: { flexDirection: "row", alignItems: "center", marginBottom: 10, paddingHorizontal: spacing.xs },
  selStrong: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: ink },
  selMuted: { fontFamily: fontFamily.regular, fontSize: fontSize.small, color: colors.muted },
  selClear: { marginLeft: "auto" },
  selClearText: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.accentDeep },
  cta: { height: 54, borderRadius: radius.full, backgroundColor: ink, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, boxShadow: "0 8px 20px rgba(16, 24, 40, 0.22)" },
  ctaAccent: { backgroundColor: colors.accent },
  ctaOff: { backgroundColor: "#C9CED8", boxShadow: "none" },
  ctaPressed: { opacity: 0.88 },
  ctaText: { fontFamily: fontFamily.semibold, fontSize: fontSize.callout, color: colors.onAccent },

  sheetWrap: { flex: 1, justifyContent: "flex-end" },
  scrim: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.scrim, outlineStyle: "solid", outlineWidth: 0 },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, boxShadow: shadow.sheet },
  sheetBodyFooted: { paddingBottom: spacing.md },
  sheetFoot: { paddingTop: spacing.xs, paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  grab: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: colors.grabber, marginTop: spacing.sm, marginBottom: 14 },
  sheetBody: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  h4: { fontFamily: fontFamily.bold, fontSize: fontSize.title, letterSpacing: -0.5, color: ink },
  sm: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted, marginTop: 3 },
  slbl: { fontFamily: fontFamily.semibold, fontSize: fontSize.caption, letterSpacing: 0.6, textTransform: "uppercase", color: colors.muted, marginTop: 14, marginBottom: spacing.sm },
});
