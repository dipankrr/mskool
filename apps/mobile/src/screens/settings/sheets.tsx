import { useState, type ReactNode } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppIcon } from "../../components/app-icon";
import { errorMessage } from "../../lib/errors";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";
import { ACT, LINE, PAGE, RED, TINT, WHITE } from "./look";

/* ---------------------------------- base ---------------------------------- */

/** The mockup's sheet: grabber, title and a short line, the body, then Save. */
export function Sheet({
  title,
  line,
  onClose,
  children,
  footer,
  testID,
}: {
  title: string;
  line?: string | null;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  testID: string;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
        <View style={styles.sheet} testID={testID}>
          <View style={styles.grab} />
          <View style={styles.shh}>
            <View style={styles.grow}>
              <Text style={styles.h3}>{title}</Text>
              {line ? <Text style={styles.line}>{line}</Text> : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={onClose} style={styles.x} testID={`${testID}-close`}>
              <AppIcon name="close" size={18} color={colors.muted} />
            </Pressable>
          </View>
          <ScrollView style={styles.shb} contentContainerStyle={styles.shbIn} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer ? <View style={[styles.shf, { paddingBottom: insets.bottom + 18 }]}>{footer}</View> : <View style={{ height: insets.bottom + 12 }} />}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SaveButton({ onPress, busy, disabled, label = "Save", tone = "go", testID }: { onPress: () => void; busy?: boolean; disabled?: boolean; label?: string; tone?: "go" | "red"; testID: string }) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [styles.cta, tone === "red" ? styles.ctaRed : null, off ? styles.off : null, pressed ? styles.press : null]}
      testID={testID}
    >
      {busy ? <ActivityIndicator color={tone === "red" ? RED : WHITE} /> : <Text style={[styles.ctaText, tone === "red" ? styles.ctaRedText : null]}>{label}</Text>}
    </Pressable>
  );
}

/** The plain sentence that says what the choice will do. */
export function Say({ children }: { children: ReactNode }) {
  return <Text style={styles.say}>{children}</Text>;
}

export function B({ children }: { children: ReactNode }) {
  return <Text style={styles.b}>{children}</Text>;
}

export function ErrorLine({ error }: { error: unknown }) {
  if (!error) return null;
  return <Text style={styles.err}>{errorMessage(error)}</Text>;
}

/** Saves, then closes; a failure stays in the sheet. */
export function useSave(onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onClose();
      return true;
    } catch (cause) {
      setError(cause);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/* --------------------------------- choice --------------------------------- */

export type Choice<T extends string> = { value: T; label: string; sub?: string };

function Opt({ on, label, sub, onPress, busy, testID }: { on: boolean; label: string; sub?: string; onPress: () => void; busy?: boolean; testID: string }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={onPress} style={({ pressed }) => [styles.opt, on ? styles.optOn : null, pressed ? styles.press : null]} testID={testID}>
      <View style={styles.grow}>
        <Text style={styles.optB}>{label}</Text>
        {sub ? <Text style={styles.optS}>{sub}</Text> : null}
      </View>
      {busy ? (
        <ActivityIndicator size="small" color={ACT} />
      ) : (
        <View style={[styles.rd, on ? styles.rdOn : null]}>{on ? <AppIcon name="check" size={13} color={WHITE} /> : null}</View>
      )}
    </Pressable>
  );
}

/** Picks one; saves on the tap, as the mockup's choice sheets do. */
export function ChoiceSheet<T extends string>({
  title,
  line,
  choices,
  current,
  onPick,
  onClose,
  testID,
}: {
  title: string;
  line?: string | null;
  choices: Choice<T>[];
  current: T;
  onPick: (value: T) => Promise<unknown>;
  onClose: () => void;
  testID: string;
}) {
  const save = useSave(onClose);
  const [picked, setPicked] = useState<T>(current);
  return (
    <Sheet title={title} line={line} onClose={onClose} testID={testID}>
      {choices.map((c) => (
        <Opt
          key={c.value}
          on={c.value === picked}
          label={c.label}
          sub={c.sub}
          busy={save.busy && c.value === picked}
          onPress={() => {
            if (save.busy) return;
            if (c.value === current) return onClose();
            setPicked(c.value);
            // Refused: the tick goes back to what is still in force.
            void save.run(() => onPick(c.value)).then((ok) => {
              if (!ok) setPicked(current);
            });
          }}
          testID={`${testID}-${c.value}`}
        />
      ))}
      <ErrorLine error={save.error} />
    </Sheet>
  );
}

/* --------------------------------- stepper -------------------------------- */

export function StepperSheet({
  title,
  line,
  value,
  min,
  max,
  step,
  quick,
  unit,
  say,
  onSave,
  onClose,
  testID,
}: {
  title: string;
  line?: string | null;
  value: number;
  min: number;
  max: number;
  step: number;
  quick: number[];
  unit: string;
  say: (n: number) => ReactNode;
  onSave: (n: number) => Promise<unknown>;
  onClose: () => void;
  testID: string;
}) {
  const [n, setN] = useState(value);
  const save = useSave(onClose);
  const clamp = (x: number) => Math.min(max, Math.max(min, x));
  return (
    <Sheet
      title={title}
      line={line}
      onClose={onClose}
      testID={testID}
      footer={<SaveButton busy={save.busy} disabled={n === value} onPress={() => void save.run(() => onSave(n))} testID={`${testID}-save`} />}
    >
      <View style={styles.stp}>
        <Pressable accessibilityRole="button" accessibilityLabel="Less" onPress={() => setN((x) => clamp(x - step))} style={styles.stpB} testID={`${testID}-less`}>
          <AppIcon name="remove" size={24} color={colors.ink} />
        </Pressable>
        <View style={styles.big}>
          <Text style={styles.bigN}>{n}</Text>
          <Text style={styles.bigU}>{unit}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={() => setN((x) => clamp(x + step))} style={styles.stpB} testID={`${testID}-more`}>
          <AppIcon name="add" size={24} color={colors.ink} />
        </Pressable>
      </View>
      <View style={styles.qk}>
        {quick.map((q) => (
          <Pressable key={q} accessibilityRole="button" onPress={() => setN(q)} style={[styles.qkB, q === n ? styles.qkOn : null]} testID={`${testID}-q${q}`}>
            <Text style={[styles.qkT, q === n ? styles.qkTOn : null]}>{q}</Text>
          </Pressable>
        ))}
      </View>
      <Say>{say(n)}</Say>
      <ErrorLine error={save.error} />
    </Sheet>
  );
}

/* ----------------------------------- day ---------------------------------- */

export function DaySheet({
  title,
  line,
  value,
  max = 28,
  say,
  onSave,
  onClose,
  testID,
}: {
  title: string;
  line?: string | null;
  value: number;
  max?: number;
  say: (n: number) => ReactNode;
  onSave: (n: number) => Promise<unknown>;
  onClose: () => void;
  testID: string;
}) {
  const [n, setN] = useState(value);
  const save = useSave(onClose);
  return (
    <Sheet
      title={title}
      line={line}
      onClose={onClose}
      testID={testID}
      footer={<SaveButton busy={save.busy} disabled={n === value} onPress={() => void save.run(() => onSave(n))} testID={`${testID}-save`} />}
    >
      <View style={styles.grid}>
        {Array.from({ length: max }, (_, i) => i + 1).map((d) => (
          <Pressable key={d} accessibilityRole="button" onPress={() => setN(d)} style={[styles.cell, d === n ? styles.qkOn : null]} testID={`${testID}-d${d}`}>
            <Text style={[styles.qkT, d === n ? styles.qkTOn : null]}>{d}</Text>
          </Pressable>
        ))}
      </View>
      <Say>{say(n)}</Say>
      <ErrorLine error={save.error} />
    </Sheet>
  );
}

/* --------------------------------- fields --------------------------------- */

export function Field({ label, value, onChange, testID, prefix }: { label: string; value: string; onChange: (v: string) => void; testID: string; prefix?: string }) {
  return (
    <View style={styles.grow}>
      <Text style={styles.lbl}>{label}</Text>
      <View style={styles.fiWrap}>
        {prefix ? <Text style={styles.fiPre}>{prefix}</Text> : null}
        <TextInput value={value} onChangeText={onChange} keyboardType="numeric" style={styles.fi} testID={testID} />
      </View>
    </View>
  );
}

export { Opt };

export const sheetStyles = StyleSheet.create({
  two: { flexDirection: "row", gap: 10 },
});

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: "flex-end" },
  scrim: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.scrim },
  sheet: { maxHeight: "90%", backgroundColor: WHITE, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  grab: { width: 40, height: 5, borderRadius: 9, backgroundColor: colors.grabber, alignSelf: "center", marginTop: 8 },
  shh: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingTop: 12, paddingBottom: 10, paddingLeft: 20, paddingRight: 16 },
  grow: { flex: 1, minWidth: 0 },
  h3: { fontFamily: fontFamily.semibold, fontSize: fontSize.title, color: colors.ink, letterSpacing: -0.3 },
  line: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted, marginTop: 3, lineHeight: 18 },
  x: { width: 36, height: 36, borderRadius: 18, backgroundColor: PAGE, alignItems: "center", justifyContent: "center" },
  shb: { flexGrow: 0 },
  shbIn: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 16 },
  shf: { paddingTop: 10, paddingHorizontal: spacing.lg, borderTopWidth: 1, borderTopColor: LINE },
  cta: { height: 52, borderRadius: 16, backgroundColor: ACT, alignItems: "center", justifyContent: "center" },
  ctaRed: { backgroundColor: WHITE, borderWidth: 1, borderColor: "#F4C7C3" },
  ctaText: { color: WHITE, fontFamily: fontFamily.semibold, fontSize: fontSize.callout },
  ctaRedText: { color: RED },
  off: { opacity: 0.45 },
  press: { opacity: 0.75 },
  say: { marginTop: 16, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, backgroundColor: PAGE, fontFamily: fontFamily.regular, fontSize: fontSize.small, lineHeight: 20, color: "#344054" },
  b: { fontFamily: fontFamily.semibold, color: colors.ink },
  err: { marginTop: 12, fontFamily: fontFamily.medium, fontSize: fontSize.fine, color: RED },
  opt: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 58, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: LINE, marginBottom: 8 },
  optOn: { backgroundColor: TINT, borderColor: ACT, borderWidth: 1.5 },
  optB: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: colors.ink },
  optS: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted, marginTop: 1, lineHeight: 17 },
  rd: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: "#C8CED8", alignItems: "center", justifyContent: "center" },
  rdOn: { backgroundColor: ACT, borderColor: ACT },
  stp: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 22, paddingTop: 10, paddingBottom: 4 },
  stpB: { width: 54, height: 54, borderRadius: 27, backgroundColor: PAGE, alignItems: "center", justifyContent: "center" },
  big: { minWidth: 120, alignItems: "center" },
  bigN: { fontFamily: fontFamily.semibold, fontSize: 44, color: colors.ink, letterSpacing: -1, lineHeight: 48 },
  bigU: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.muted, marginTop: 4 },
  qk: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 12 },
  qkB: { height: 40, paddingHorizontal: 14, borderRadius: 12, backgroundColor: PAGE, alignItems: "center", justifyContent: "center" },
  qkOn: { backgroundColor: ACT },
  qkT: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: "#344054" },
  qkTOn: { color: WHITE },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  cell: { width: "12.6%", height: 40, borderRadius: 12, backgroundColor: PAGE, alignItems: "center", justifyContent: "center" },
  lbl: { fontFamily: fontFamily.semibold, fontSize: fontSize.fine, color: colors.muted, marginTop: 14, marginBottom: 6 },
  fiWrap: { flexDirection: "row", alignItems: "center", height: 48, borderRadius: 12, backgroundColor: colors.field, paddingHorizontal: 14 },
  fiPre: { fontFamily: fontFamily.medium, fontSize: fontSize.callout, color: colors.muted, marginRight: 4 },
  fi: { flex: 1, height: 48, outlineStyle: "solid", outlineWidth: 0, fontFamily: fontFamily.medium, fontSize: fontSize.callout, color: colors.ink },
});
