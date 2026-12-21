import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppIcon, type AppIconName } from "../../components/app-icon";
import { Switch } from "../../components/switch";
import { errorMessage } from "../../lib/errors";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";
import { RED, SLATE, WHITE, ACT, AMBER, AMBER_DOT, AMBER_LINE, AMBER_TINT, BAND, BAND_MUTED, BAND_WASH, FAINT, FLASH, LINE, PAGE, type Hue } from "./look";

/* --------------------------------- toast ---------------------------------- */

type Say = (message: string, bad?: boolean) => void;
const ToastContext = createContext<Say>(() => {});

/** "Saved" and failures, said at the foot of the screen (the mockup's toast). */
export function useSay(): Say {
  return useContext(ToastContext);
}

function ToastHost({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback<Say>((text, bad = false) => {
    if (timer.current) clearTimeout(timer.current);
    setMsg({ text, bad });
    timer.current = setTimeout(() => setMsg(null), bad ? 3600 : 2000);
  }, []);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return (
    <ToastContext.Provider value={say}>
      {children}
      {msg ? (
        <View pointerEvents="none" style={[styles.toast, { bottom: insets.bottom + spacing.xl }, msg.bad ? styles.toastBad : null]} testID="settings-toast">
          <AppIcon name={msg.bad ? "warningCircle" : "check"} size={16} color={WHITE} />
          <Text style={styles.toastText} numberOfLines={3}>
            {msg.text}
          </Text>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

/** Runs a save; says "Saved" or why it failed. Rethrows so a switch can fall back. */
export function useRun() {
  const say = useSay();
  return async <T,>(work: Promise<T>, branch?: string | null): Promise<T> => {
    try {
      const out = await work;
      say(branch ? `Saved for ${branch}` : "Saved");
      return out;
    } catch (cause) {
      say(errorMessage(cause), true);
      throw cause;
    }
  };
}

/* ---------------------------------- flash --------------------------------- */

type Reveal = { id: string | null; reveal: (node: View | null) => void };
const FlashContext = createContext<Reveal>({ id: null, reveal: () => {} });

/* --------------------------------- screen --------------------------------- */

/** The green band over a rounded page, as on Fees and Students. */
export function SettingsScreen({
  title,
  big,
  band,
  children,
  flashId = null,
  testID,
}: {
  title: string;
  /** A search result landing here: the row scrolls into view and lights up. */
  flashId?: string | null;
  big?: boolean;
  /** Under the title, inside the band. */
  band?: ReactNode;
  children: ReactNode;
  testID: string;
}) {
  const insets = useSafeAreaInsets();
  const scroller = useRef<ScrollView>(null);
  const content = useRef<View>(null);
  const reveal = useCallback((node: View | null) => {
    const host = content.current;
    if (!node || !host) return;
    node.measureLayout(host, (_x, y) => scroller.current?.scrollTo({ y: Math.max(0, y - 160), animated: true }), () => {});
  }, []);
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle("light");
      return () => setStatusBarStyle("dark");
    }, []),
  );
  return (
    <ToastHost>
      <FlashContext.Provider value={{ id: flashId, reveal }}>
      <View style={styles.screen} testID={testID}>
        <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + spacing.huge }}>
          <View ref={content} collapsable={false}>
          <View style={[styles.band, { paddingTop: insets.top + spacing.xs }]}>
            <View style={styles.above} pointerEvents="none" />
            <View style={styles.ttl}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                onPress={() => (router.canGoBack() ? router.back() : router.replace("/more"))}
                style={({ pressed }) => [styles.back, pressed ? styles.backOn : null]}
                testID="screen-back"
              >
                <AppIcon name="chevronLeft" size={24} color={WHITE} />
              </Pressable>
              <Text style={[styles.h1, big ? null : styles.h1sm]} numberOfLines={1}>
                {title}
              </Text>
            </View>
            {band}
          </View>
          <View style={styles.body}>{children}</View>
          </View>
        </ScrollView>
      </View>
      </FlashContext.Provider>
    </ToastHost>
  );
}

/* ------------------------------ groups, rows ------------------------------ */

export function GroupHead({ title }: { title?: string }) {
  if (!title) return <View style={styles.gap} />;
  return <Text style={styles.gh}>{title.toUpperCase()}</Text>;
}

/** One card of rows, with its heading and the line under it. */
export function Group({ title, foot, branch, children }: { title?: string; foot?: string; branch?: string | null; children: ReactNode }) {
  const kids = (Array.isArray(children) ? children : [children]).flat().filter(Boolean);
  if (kids.length === 0) return null;
  return (
    <View>
      <GroupHead title={title} />
      <View style={styles.card}>
        {kids.map((kid, i) => (
          <View key={i} style={i > 0 ? styles.rule : null}>
            {kid}
          </View>
        ))}
      </View>
      {branch || foot ? (
        <View style={styles.foot}>
          {branch ? <AppIcon name="branches" size={15} color={FAINT} /> : null}
          <Text style={styles.footText}>
            {branch ? (
              <>
                {"Changes for "}
                <Text style={styles.footBold}>{branch}</Text>
                {" only."}
                {foot ? ` ${foot}` : ""}
              </>
            ) : (
              foot
            )}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function Tile({ icon, hue, small }: { icon: AppIconName; hue: Hue; small?: boolean }) {
  return (
    <View style={[small ? styles.tileSm : styles.tile, { backgroundColor: hue.bg }]}>
      <AppIcon name={icon} size={small ? 16 : 20} color={hue.fg} />
    </View>
  );
}

type RowBase = {
  id: string;
  icon?: AppIconName;
  label: string;
  sub?: string | null;
  value?: string | null;
  warn?: boolean;
  /** Lit up after a search lands here. */
  flash?: boolean;
};

export type RowProps =
  | (RowBase & { kind: "toggle"; on: boolean; onToggle?: (next: boolean) => Promise<unknown> })
  | (RowBase & { kind: "sheet"; onPress?: () => void })
  | (RowBase & { kind: "page"; onPress: () => void })
  | (RowBase & { kind: "area"; area: string; hue: Hue; onPress: () => void })
  | (RowBase & { kind: "web" })
  | (RowBase & { kind: "fixed" });

export function Row(props: RowProps) {
  const { id, icon, label, sub, value, warn } = props;
  const say = useSay();
  const lights = useContext(FlashContext);
  const flash = props.flash ?? lights.id === id;
  const self = useRef<View>(null);
  const [busy, setBusy] = useState(false);
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [lit] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!flash) return;
    lit.setValue(1);
    const t = setTimeout(() => lights.reveal(self.current), 250);
    Animated.timing(lit, { toValue: 0, duration: 1800, delay: 700, useNativeDriver: false }).start();
    return () => clearTimeout(t);
    // Once per landing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flash]);
  const bg = lit.interpolate({ inputRange: [0, 1], outputRange: [WHITE, FLASH] });

  // An away or web row says where it goes; its value moves under the name.
  const away = props.kind === "area" || props.kind === "web";
  const second = away ? (value ?? sub) : sub;
  const head = (
    <>
      {icon ? <AppIcon name={icon} size={19} color={colors.muted} /> : null}
      <View style={styles.grow}>
        <Text style={styles.n}>{label}</Text>
        {second ? <Text style={styles.s}>{second}</Text> : null}
      </View>
      {value && !away && props.kind !== "toggle" ? (
        <View style={styles.vWrap}>
          {warn ? <View style={styles.dot} /> : null}
          <Text style={[styles.v, warn ? styles.vWarn : null]} numberOfLines={2}>
            {value}
          </Text>
        </View>
      ) : null}
    </>
  );
  const testID = `settings-row-${id}`;

  if (props.kind === "toggle") {
    const toggle = props.onToggle;
    return (
      <Animated.View ref={self} collapsable={false} style={[styles.r, { backgroundColor: bg }]} testID={testID}>
        {head}
        {busy ? <ActivityIndicator size="small" color={colors.muted} /> : null}
        <Switch
          value={wanted ?? props.on}
          disabled={!toggle || busy}
          accessibilityLabel={label}
          onValueChange={async (next) => {
            if (!toggle) return;
            setWanted(next);
            setBusy(true);
            try {
              await toggle(next);
            } catch {
              // useRun already said why.
            } finally {
              setBusy(false);
              setWanted(null);
            }
          }}
          testID={`${testID}-switch`}
        />
      </Animated.View>
    );
  }
  if (props.kind === "fixed") {
    return (
      <Animated.View ref={self} collapsable={false} style={[styles.r, { backgroundColor: bg }]} testID={testID}>
        {head}
      </Animated.View>
    );
  }
  const onPress =
    props.kind === "web"
      ? () => say("This one is changed on the web desk.")
      : props.kind === "sheet"
        ? props.onPress
        : props.onPress;
  const trail =
    props.kind === "area" ? (
      <View style={[styles.ap, { backgroundColor: props.hue.bg }]}>
        <Text style={[styles.apText, { color: props.hue.fg }]}>{props.area}</Text>
        <AppIcon name="openOut" size={13} color={props.hue.fg} />
      </View>
    ) : props.kind === "web" ? (
      <View style={styles.wp}>
        <AppIcon name="computer" size={13} color={SLATE} />
        <Text style={styles.wpText}>On web</Text>
      </View>
    ) : onPress ? (
      <AppIcon name="chevronRight" size={18} color={FAINT} />
    ) : (
      <AppIcon name="lock" size={15} color={FAINT} />
    );
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => (pressed ? styles.pressed : null)}
      testID={testID}
    >
      <Animated.View ref={self} collapsable={false} style={[styles.r, { backgroundColor: bg }]}>
        {head}
        {trail}
      </Animated.View>
    </Pressable>
  );
}

/* ------------------------------- home parts ------------------------------- */

export type Need = { id: string; label: string; value: string; onPress: () => void };

export function NeedCard({ needs }: { needs: Need[] }) {
  if (needs.length === 0) return null;
  const many = needs.length > 1;
  return (
    <View style={styles.need} testID="settings-needs">
      <View style={styles.nh}>
        <View style={styles.nIc}>
          <AppIcon name="warning" size={16} color={AMBER} />
        </View>
        <View style={styles.grow}>
          <Text style={styles.nTitle}>{`${needs.length} thing${many ? "s" : ""} need${many ? "" : "s"} a look`}</Text>
          <Text style={styles.nSub}>They show on receipts and staff check-in.</Text>
        </View>
      </View>
      {needs.map((n) => (
        <Pressable key={n.id} accessibilityRole="button" onPress={n.onPress} style={({ pressed }) => [styles.nr, pressed ? styles.pressed : null]} testID={`settings-need-${n.id}`}>
          <Text style={[styles.grow, styles.nrText]}>{n.label}</Text>
          <Text style={styles.nrVal}>{n.value}</Text>
          <AppIcon name="chevronRight" size={16} color="#D6A24C" />
        </Pressable>
      ))}
    </View>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export function Dot() {
  return <View style={styles.dot} />;
}

export const settingsStyles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  rule: { borderTopWidth: 1, borderTopColor: LINE },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: PAGE },
  band: { backgroundColor: BAND, paddingHorizontal: spacing.lg, paddingBottom: 30 },
  above: { position: "absolute", left: 0, right: 0, top: -600, height: 600, backgroundColor: BAND },
  ttl: { height: 48, flexDirection: "row", alignItems: "center", gap: spacing.xs },
  back: { width: 40, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  backOn: { backgroundColor: "rgba(255,255,255,0.12)" },
  h1: { flex: 1, color: WHITE, fontFamily: fontFamily.bold, fontSize: 24, letterSpacing: -0.4 },
  h1sm: { fontSize: 22 },
  body: { marginTop: -18, backgroundColor: PAGE, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 6, minHeight: 400 },
  gap: { height: 14 },
  gh: { fontFamily: fontFamily.semibold, fontSize: fontSize.caption, letterSpacing: 0.8, color: colors.muted, paddingHorizontal: 22, paddingTop: 16, paddingBottom: 7 },
  card: { backgroundColor: WHITE, borderRadius: 16, marginHorizontal: spacing.lg, overflow: "hidden" },
  rule: { borderTopWidth: 1, borderTopColor: LINE },
  foot: { flexDirection: "row", gap: 6, paddingHorizontal: 22, paddingTop: 7 },
  footText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted, lineHeight: 18 },
  footBold: { fontFamily: fontFamily.semibold, color: colors.ink },
  r: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 9, paddingLeft: spacing.lg, paddingRight: 12 },
  pressed: { opacity: 0.7 },
  grow: { flex: 1, minWidth: 0 },
  n: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: colors.ink, lineHeight: 19 },
  s: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted, lineHeight: 17, marginTop: 1 },
  vWrap: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "46%" },
  v: { fontFamily: fontFamily.regular, fontSize: fontSize.small, color: colors.muted, textAlign: "right", lineHeight: 18 },
  vWarn: { color: AMBER, fontFamily: fontFamily.semibold },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: AMBER_DOT },
  tile: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  tileSm: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  ap: { flexDirection: "row", alignItems: "center", gap: 4, height: 28, paddingLeft: 10, paddingRight: 9, borderRadius: 99 },
  apText: { fontFamily: fontFamily.semibold, fontSize: fontSize.fine },
  wp: { flexDirection: "row", alignItems: "center", gap: 5, height: 28, paddingHorizontal: 10, borderRadius: 99, backgroundColor: "#F2F4F7" },
  wpText: { fontFamily: fontFamily.semibold, fontSize: fontSize.fine, color: SLATE },
  need: { backgroundColor: AMBER_TINT, borderWidth: 1, borderColor: AMBER_LINE, borderRadius: 16, marginHorizontal: spacing.lg, marginTop: 12, overflow: "hidden" },
  nh: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 6 },
  nIc: { width: 30, height: 30, borderRadius: 9, backgroundColor: "#FEF0C7", alignItems: "center", justifyContent: "center" },
  nTitle: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: colors.ink },
  nSub: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: "#93370D" },
  nr: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46, paddingVertical: 6, paddingLeft: spacing.lg, paddingRight: 12, borderTopWidth: 1, borderTopColor: "#FCEBB6" },
  nrText: { fontFamily: fontFamily.medium, fontSize: fontSize.body, color: colors.ink },
  nrVal: { fontFamily: fontFamily.semibold, fontSize: fontSize.fine, color: AMBER },
  toast: { position: "absolute", left: spacing.xl, right: spacing.xl, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 14, backgroundColor: "rgba(16,24,40,0.92)" },
  toastBad: { backgroundColor: RED },
  toastText: { flex: 1, color: WHITE, fontFamily: fontFamily.medium, fontSize: fontSize.small },
});

export const bandStyles = StyleSheet.create({
  wash: { backgroundColor: BAND_WASH },
  muted: { color: BAND_MUTED },
  act: { color: ACT },
});
