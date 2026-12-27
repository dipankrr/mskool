import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import { useIsFocused } from "expo-router";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from "react-native-reanimated";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from "react-native-svg";

import { useFamilyTheme } from "../theme";
import { SubjectIcon } from "./subjects";

/** Home's drawings. Decorative: the words beside them say the same. */

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

const STARS = [[178, 50, 1.8], [206, 6, 1.4], [224, -26, 1.8], [382, -12, 1.6], [196, 78, 1.2]] as const;
const WINDOWS = [[36, 105, 7], [50, 105, 7], [91, 95, 6], [105, 107, 6], [145, 110, 7]] as const;
const CLOUD = "M8 40a15 15 0 0 1 2-30A24 24 0 0 1 55 4a19 19 0 0 1 30 12 12.500 12.500 0 0 1 3 24Z";

/** Hills and a small town along the foot of the sky; lamps and stars after dark. */
export function Town({ night, sunk = 0 }: { night: boolean; /** Lowered, so the houses stay clear of the words when no card covers its foot. */ sunk?: number }) {
  const { land } = useFamilyTheme().sky.home;
  return (
    <Svg width="100%" height={180} viewBox="0 -30 393 180" preserveAspectRatio="none" style={{ marginBottom: -sunk }} {...hidden}>
      {night
        ? STARS.map(([x, y, r]) => <Circle key={x} cx={x} cy={y} r={r} fill={land.star} />)
        : [
            <Path key="near" d={CLOUD} fill={land.cloud} transform="translate(212 2) scale(0.42)" />,
            <Path key="far" d={CLOUD} fill={land.cloud} transform="translate(352 -22) scale(0.3)" />,
          ]}
      <Path d="M0 104Q60 78 130 96T270 86T393 92V150H0Z" fill={land.hill} />
      <Path d="M24 131V99l22-16 22 16v32ZM84 131V87h34v44ZM132 131V105l17-13 17 13v26Z" fill={land.town} />
      {night ? WINDOWS.map(([x, y, w]) => <Rect key={x} x={x} y={y} width={w} height={8} rx={1.5} fill={land.window} />) : null}
    </Svg>
  );
}

// ---- Bookie on the edge of the first card

/** The scene is drawn on 190 by 156. */
const WIDTH = 192;
const K = WIDTH / 190;
const HEIGHT = 156 * K;
/** Where Bookie sits: everything below this line is legs, over the card. */
export const SCENE = { width: WIDTH, height: HEIGHT, overhang: 17 } as const;

/** Bookie's own drawing is 744 by 680 with its corner at 140, 300. */
const BODY = { x: 74, y: 60, scale: 0.145 };
const onBody = `translate(${BODY.x} ${BODY.y}) scale(${BODY.scale}) translate(-140 -300)`;

const ARMS_UP = ["M224 660c-84-6-138-64-148-142-4-46 54-54 68-12 12 46 40 62 90 64Z", "M800 660c84-6 138-64 148-142 4-46-54-54-68-12-12 46-40 62-90 64Z"];
const ARMS_DOWN = ["M224 640q-70 40-62 130 6 40 44 30 30-10 24-60 4-30 34-40Z", "M800 640q70 40 62 130-6 40-44 30-30-10-24-60-4-30-34-40Z"];
const CONFETTI = [[40, 26, 0, 20], [52, 8, 1, 50], [86, 4, 2, 15], [176, 14, 0, 70], [186, 60, 1, 30], [66, 34, 3, 10]] as const;

function Layer({ children }: { children: ReactNode }) {
  return (
    <Svg width={WIDTH} height={HEIGHT} viewBox="0 0 190 156" style={StyleSheet.absoluteFill}>
      {children}
    </Svg>
  );
}

/**
 * Bookie sitting on the first card, with one thing at its side. It breathes
 * slowly while the screen is open; the thing hops when `hop` changes.
 */
export function BookieScene({
  night,
  up = false,
  shades = false,
  confetti = false,
  hop,
  children,
}: {
  night: boolean;
  /** Arms in the air. */
  up?: boolean;
  shades?: boolean;
  confetti?: boolean;
  hop?: string | number;
  /** What stands beside Bookie, about 74 points square. */
  children?: ReactNode;
}) {
  const { home } = useFamilyTheme().sky;
  const b = home.bookie;
  const reduced = useReducedMotion();
  const focused = useIsFocused();

  const breath = useSharedValue(1);
  useEffect(() => {
    if (reduced || !focused) return;
    breath.set(withRepeat(withTiming(0.975, { duration: 1800, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => {
      cancelAnimation(breath);
      breath.set(1);
    };
  }, [reduced, focused, breath]);
  const breathing = useAnimatedStyle(() => ({ transform: [{ scaleY: breath.value }] }));

  const lift = useSharedValue(0);
  const last = useRef(hop);
  useEffect(() => {
    if (last.current === hop) return;
    last.current = hop;
    if (!reduced) lift.set(withSequence(withTiming(1, { duration: 150, easing: Easing.out(Easing.quad) }), withSpring(0, { damping: 9, stiffness: 190 })));
  }, [hop, reduced, lift]);
  const hopping = useAnimatedStyle(() => ({ transform: [{ translateY: lift.value * -9 }, { rotate: `${lift.value * -5}deg` }] }));

  const limb = (
    <Defs>
      <LinearGradient id="limb" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={b.limb[0]} />
        <Stop offset="1" stopColor={b.limb[1]} />
      </LinearGradient>
    </Defs>
  );

  return (
    <View pointerEvents="none" style={styles.scene} {...hidden}>
      <Layer>
        {night ? (
          <>
            <Circle cx={126} cy={70} r={57} fill={home.moon.face} />
            <Circle cx={98} cy={42} r={8} fill={home.moon.mark} />
            <Circle cx={160} cy={52} r={5.5} fill={home.moon.mark} />
            <Circle cx={118} cy={26} r={4} fill={home.moon.mark} />
          </>
        ) : (
          <>
            <Circle cx={126} cy={70} r={63} fill={home.sun.halo} />
            <Circle cx={126} cy={70} r={54} fill={home.sun.face} />
          </>
        )}
      </Layer>

      <Animated.View style={[StyleSheet.absoluteFill, styles.seat, breathing]}>
        <Layer>
          {limb}
          <G transform={onBody}>
            {(up ? ARMS_UP : ARMS_DOWN).map((d) => (
              <Path key={d} d={d} fill="url(#limb)" />
            ))}
          </G>
        </Layer>
        <Image source={require("../../../assets/images/bookie.png")} style={styles.body} />
        <Layer>
          <G transform={onBody}>
            <Path d="M482 640q30 34 60 0" stroke={b.line} strokeWidth={15} strokeLinecap="round" fill="none" />
            <Ellipse cx={288} cy={650} rx={36} ry={21} fill={b.blush} />
            <Ellipse cx={736} cy={650} rx={36} ry={21} fill={b.blush} />
            {shades ? (
              <>
                <Path d="M232 520h240q14 0 12 16-10 110-120 110T240 536q-4-16-8-16ZM552 520h240q-4 0-8 16-14 110-124 110T540 536q-2-16 12-16Z" fill={b.shades} />
                <Path d="M470 530q42-20 84 0" stroke={b.shades} strokeWidth={22} fill="none" />
                <Path d="M280 545l50 70M600 545l50 70" stroke={b.shine} strokeWidth={16} strokeLinecap="round" />
              </>
            ) : null}
          </G>
        </Layer>
      </Animated.View>

      <Layer>
        {limb}
        <G fill="url(#limb)">
          <Rect x={107} y={126} width={13} height={27} rx={6.5} />
          <Rect x={133} y={126} width={13} height={27} rx={6.5} />
          <Rect x={101} y={145} width={20} height={10} rx={5} />
          <Rect x={132} y={145} width={20} height={10} rx={5} />
        </G>
        {confetti
          ? CONFETTI.map(([x, y, color, turn]) => <Rect key={`${x}-${y}`} x={x} y={y} width={6} height={10} rx={2} fill={home.confetti[color]} transform={`rotate(${turn} ${x} ${y})`} />)
          : null}
      </Layer>

      <Animated.View style={[styles.prop, hopping]}>{children}</Animated.View>
    </View>
  );
}

const BAG = 74;
/** Where the things in the bag stand: one, two or three of them, on 104. */
const PLACES = [[], [[35, 2]], [[20, 2], [50, -4]], [[12, 2], [35, -4], [58, 4]]] as const;

/** The school bag: up to three of the day's subjects look out of it. `full` puts a tick on it. */
export function SchoolBag({ subjects, full = false }: { subjects: readonly string[]; full?: boolean }) {
  const { home, white } = useFamilyTheme().sky;
  const c = home.bag;
  const k = BAG / 104;
  const inside = subjects.slice(0, 3);
  return (
    <View style={styles.bag}>
      {inside.map((name, i) => {
        const [x, y] = PLACES[inside.length]![i]!;
        return (
          <View key={`${name}-${i}`} style={[styles.inBag, { left: x * k, top: y * k }]}>
            <SubjectIcon name={name} size={34 * k} />
          </View>
        );
      })}
      <Svg width={BAG} height={BAG} viewBox="0 0 104 104" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="bag" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={c.body[0]} />
            <Stop offset="0.5" stopColor={c.body[1]} />
            <Stop offset="1" stopColor={c.body[2]} />
          </LinearGradient>
        </Defs>
        <G transform="translate(-3 4) scale(1.1)">
          <Path d="M41 24v-3q0-6 9-6t9 6v3" fill="none" stroke={c.handle} strokeWidth={5} />
          <Rect x={11} y={54} width={11} height={26} rx={5.5} fill={c.strap} />
          <Rect x={78} y={54} width={11} height={26} rx={5.5} fill={c.strap} />
          <Path d="M18 46q0-25 32-25t32 25v32q0 12-12 12H30q-12 0-12-12Z" fill="url(#bag)" />
          <Path d="M19 42q3-21 31-21t31 21q-31 14-62 0Z" fill={c.shine} />
          <Rect x={28} y={59} width={44} height={25} rx={8} fill={c.pocket} />
          <Path d="M28 67q0-8 8-8h28q8 0 8 8v3H28Z" fill={c.flap} />
          <Rect x={46.5} y={66} width={7} height={10} rx={3.5} fill={white} />
        </G>
        {full ? (
          <>
            <Circle cx={86} cy={86} r={17} fill={white} />
            <Circle cx={86} cy={86} r={13.5} fill={home.tick} />
            <Path d="m79.500 86.500 4.500 4.500 9-9.500" stroke={white} strokeWidth={3.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : null}
      </Svg>
    </View>
  );
}

/** A letter with news in it. */
export function Envelope({ width = 74 }: { width?: number }) {
  const { envelope: c, shade } = useFamilyTheme().sky.home;
  return (
    <Svg width={width} height={(width * 100) / 112} viewBox="0 0 112 100" {...hidden}>
      <Rect x={8} y={22} width={98} height={70} rx={15} fill={shade} />
      <Rect x={18} y={4} width={76} height={62} rx={10} fill={c.paper} />
      <Path d="M30 18h30M30 28h46" stroke={c.line} strokeWidth={5} strokeLinecap="round" />
      <Path d="M4 34q0-9 8-5l36 21q8 4 16 0l36-21q8-4 8 5v38a15 15 0 0 1-15 15H19A15 15 0 0 1 4 72Z" fill={c.front} />
      <Path d="M7 82 44 50M105 82 68 50" stroke={c.fold} strokeWidth={2.5} strokeLinecap="round" />
      <Circle cx={56} cy={62} r={14} fill={c.seal} />
      <Path d="m56 54 2.500 5 5.500.7-4 3.900 1 5.400-5-2.600-5 2.600 1-5.400-4-3.900 5.500-.7Z" fill={c.paper} />
    </Svg>
  );
}

/** The card worn on a ribbon, with the new class on it: "8A". */
export function ClassCard({ text, width = 72 }: { text: string; width?: number }) {
  const { sky, font } = useFamilyTheme();
  const { classCard: c, shade } = sky.home;
  return (
    <Svg width={width} height={(width * 108) / 104} viewBox="0 0 104 108" {...hidden}>
      <Path d="M30 0h16l10 34H38ZM74 0H58L48 34h18Z" fill={c.ribbon} />
      <Rect x={11} y={30} width={84} height={74} rx={20} fill={shade} />
      <Rect x={8} y={25} width={88} height={74} rx={20} fill={c.card} />
      <Rect x={42} y={31} width={20} height={6} rx={3} fill={c.slot} />
      <SvgText x={52} y={79} textAnchor="middle" fontFamily={font("skyBold")} fontSize={text.length > 3 ? 24 : 34} letterSpacing="-1.5" fill={sky.ink}>
        {text}
      </SvgText>
    </Svg>
  );
}

const styles = StyleSheet.create({
  scene: { width: WIDTH, height: HEIGHT },
  seat: { transformOrigin: [WIDTH / 2, 134 * K, 0] },
  body: { position: "absolute", left: BODY.x * K, top: BODY.y * K, width: 744 * BODY.scale * K, height: 680 * BODY.scale * K },
  prop: { position: "absolute", left: 0, bottom: 156 * K - 140 * K, width: 76, minHeight: 74, justifyContent: "flex-end", transformOrigin: "bottom" },
  bag: { width: BAG, height: BAG },
  inBag: { position: "absolute" },
});
