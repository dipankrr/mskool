import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from "react-native-svg";

import { useFamilyTheme } from "../theme";
import type { MedalColor } from "../theme";

/**
 * The new look's drawings. All decorative: the text beside each one, or the
 * label on its wrapper, says the same thing to a screen reader.
 */

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

/** Soft clouds along the foot of the sky; stretches to any width. */
export function Clouds({ height = 150 }: { height?: number }) {
  const { sky } = useFamilyTheme();
  return (
    <Svg width="100%" height={height} viewBox="0 0 393 150" preserveAspectRatio="none" {...hidden}>
      <Path d="M0 96Q26 60 66 74 86 34 132 48 176 22 206 66 250 48 272 84 318 58 344 88 372 78 393 92V150H0Z" fill={sky.cloud} />
      <Path d="M0 126Q50 92 96 112 140 84 186 112 240 90 282 116 334 96 393 122V150H0Z" fill={sky.cloud} />
    </Svg>
  );
}

/** A run of days, as a flame with the count inside. */
export function Flame({ count, width = 104 }: { /** Left out when the words beside it say it. */ count?: number; width?: number }) {
  const { sky, font } = useFamilyTheme();
  return (
    <Svg width={width} height={(width * 100) / 104} viewBox="7 0 104 100" {...hidden}>
      <Defs>
        <LinearGradient id="flameOuter" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={sky.flame.outer[0]} />
          <Stop offset="1" stopColor={sky.flame.outer[1]} />
        </LinearGradient>
        <LinearGradient id="flameInner" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={sky.flame.inner[0]} />
          <Stop offset="1" stopColor={sky.flame.inner[1]} />
        </LinearGradient>
      </Defs>
      <Path d="M62 2c5 18 33 30 33 61a36 36 0 0 1-72 0c0-15 7-25 15-34 2 8 7 12 12 12C55 27 51 14 62 2Z" fill="url(#flameOuter)" />
      <Path d="M59 96a26 26 0 0 1-26-26c0-14 14-20 21-33 13 10 31 17 31 33a26 26 0 0 1-26 26Z" fill="url(#flameInner)" />
      {count === undefined ? null : (
        <SvgText x="59" y="80" textAnchor="middle" fontFamily={font("skyBold")} fontSize={count > 99 ? 24 : 30} letterSpacing="-1.5" fill={sky.flame.number}>
          {String(count)}
        </SvgText>
      )}
    </Svg>
  );
}

const LEAVES = Array.from({ length: 6 }, (_, i) => {
  const deg = 106 + i * 22;
  const a = (deg * Math.PI) / 180;
  return { x: 59 + 42 * Math.cos(a), y: 50 + 42 * Math.sin(a), r: deg + 90 };
});

/** A laurel wreath; the rank is set as text inside it by the caller. */
export function Laurel({ width = 128 }: { width?: number }) {
  const { sky } = useFamilyTheme();
  const side = LEAVES.map((leaf) => (
    <G key={leaf.r} transform={`translate(${leaf.x.toFixed(1)} ${leaf.y.toFixed(1)}) rotate(${leaf.r})`}>
      <Path d="M0 0Q7-9 17-7 13 3 0 0Z" transform="rotate(-8)" />
      <Path d="M0 0Q5 10 15 11 14 1 0 0Z" transform="rotate(4)" opacity={0.9} />
    </G>
  ));
  return (
    <Svg width={width} height={(width * 104) / 118} viewBox="0 0 118 104" {...hidden}>
      <Defs>
        <LinearGradient id="laurel" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={sky.laurel[0]} />
          <Stop offset="1" stopColor={sky.laurel[1]} />
        </LinearGradient>
      </Defs>
      <G fill={sky.laurel[1]}>{side}</G>
      <G fill={sky.laurel[1]} transform="matrix(-1 0 0 1 118 0)">
        {side}
      </G>
    </Svg>
  );
}

/** A ribboned medal with a short mark in the middle ("20", "AUG"). */
export function Medal({ color, mark, size = 62 }: { color: MedalColor; mark: string; size?: number }) {
  const { sky, font } = useFamilyTheme();
  const [light, main, dark] = sky.medal[color];
  const id = `medal-${color}`;
  return (
    <Svg width={size} height={size} viewBox="0 0 76 76" {...hidden}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0.6" y2="1">
          <Stop offset="0" stopColor={light} />
          <Stop offset="1" stopColor={main} />
        </LinearGradient>
      </Defs>
      <Path d="M22 44 14 71l11-4 7 8 6-25ZM54 44l8 27-11-4-7 8-6-25Z" fill={dark} />
      <Circle cx="38" cy="32" r="29" fill={dark} />
      <Circle cx="38" cy="30.5" r="28" fill={`url(#${id})`} />
      <Circle cx="38" cy="30.5" r="21" fill="none" stroke={sky.medalShine} strokeWidth="2" />
      <Path d="M17 24a22 22 0 0 1 13-14" stroke={sky.medalShine} strokeWidth="3.5" strokeLinecap="round" fill="none" />
      <SvgText x="38" y={mark.length > 2 ? 36 : 38} textAnchor="middle" fontFamily={font("skyBold")} fontSize={mark.length > 2 ? 15 : 21} letterSpacing="-0.6" fill={sky.white}>
        {mark}
      </SvgText>
    </Svg>
  );
}

/** A podium column: a lit lid, and a body that fades out at its foot. */
export function Column({ place, width, height }: { place: 0 | 1 | 2; width: number; height: number }) {
  const { sky } = useFamilyTheme();
  const paint = sky.podium[place];
  const rx = width / 2;
  const ry = width * 0.18;
  const id = `column-${place}`;
  return (
    <Svg width={width} height={height} {...hidden}>
      <Defs>
        <LinearGradient id={`${id}-body`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={paint.body} />
          <Stop offset="0.35" stopColor={paint.body} stopOpacity={0.82} />
          <Stop offset="1" stopColor={paint.body} stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id={`${id}-lid`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={paint.top} />
          <Stop offset="1" stopColor={paint.lid} />
        </LinearGradient>
      </Defs>
      <Path d={`M0 ${ry}A${rx} ${ry} 0 0 0 ${width} ${ry}V${height}H0Z`} fill={`url(#${id}-body)`} />
      <Ellipse cx={rx} cy={ry} rx={rx - 0.5} ry={ry - 0.5} fill={`url(#${id}-lid)`} stroke={sky.podiumEdge} strokeWidth={1} />
    </Svg>
  );
}

/** A page from a wall calendar: the one date that matters. Read it out on the caller. */
export function CalendarPage({ month, day, color = "red", size = 96 }: { month: string; day: string; color?: "red" | "yellow"; size?: number }) {
  const { sky, font } = useFamilyTheme();
  const paint = sky.calendarPage;
  return (
    <Svg width={size} height={(size * 100) / 96} viewBox="0 0 96 100" {...hidden}>
      <Defs>
        <LinearGradient id={`page-${color}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={paint[color][0]} />
          <Stop offset="1" stopColor={paint[color][1]} />
        </LinearGradient>
        <LinearGradient id="page-paper" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={paint.paper[0]} />
          <Stop offset="1" stopColor={paint.paper[1]} />
        </LinearGradient>
      </Defs>
      <Rect x="6" y="14" width="84" height="84" rx="20" fill={paint.edge} />
      <Rect x="6" y="10" width="84" height="84" rx="20" fill="url(#page-paper)" />
      <Path d="M6 36V30A20 20 0 0 1 26 10H70A20 20 0 0 1 90 30V36Z" fill={`url(#page-${color})`} />
      <Rect x="26" y="3" width="6" height="14" rx="3" fill={paint.ring} />
      <Rect x="64" y="3" width="6" height="14" rx="3" fill={paint.ring} />
      <SvgText x="48" y="30" textAnchor="middle" fontFamily={font("skyBold")} fontSize="14" letterSpacing="0.5" fill={color === "red" ? sky.white : paint.yellowInk}>
        {month}
      </SvgText>
      <SvgText x="48" y="78" textAnchor="middle" fontFamily={font("skyBold")} fontSize="38" letterSpacing="-1.8" fill={sky.ink}>
        {day}
      </SvgText>
    </Svg>
  );
}

const TAB_PATHS = {
  home: ["M4 10.8 12 4l8 6.800V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z", "M9.500 20v-5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v5"],
  homework: ["M12 6.500C10 5 7 4.500 3.500 4.700v13.600c3.500-.2 6.500.3 8.500 1.700 2-1.400 5-1.900 8.500-1.700V4.700C17 4.500 14 5 12 6.500Z", "M12 6.500V20"],
  attendance: ["M7 5h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z", "M8 3v4M16 3v4", "m8.800 13.300 2.200 2.200 4.200-4.500"],
  exams: ["M7.500 4h9v5.500a4.500 4.500 0 0 1-9 0Z", "M7.500 6H4.300c0 3 1.200 4.700 3.500 5M16.500 6h3.200c0 3-1.200 4.700-3.500 5", "M12 14v3.500M8.500 20h7M9.800 20c0-1.600.8-2.500 2.200-2.500s2.200.9 2.200 2.500"],
  fees: ["M5.500 6H17a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7.500A1.500 1.500 0 0 1 5.500 6Z", "M20 11h-4a2 2 0 0 0 0 4h4", "M4.200 7C4.600 5 5.800 4 7.500 4H16"],
} as const;

export type TabIconName = keyof typeof TAB_PATHS;

/** The tab bar's line icons. */
export function TabIcon({ name, color, size = 25 }: { name: TabIconName; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      {TAB_PATHS[name].map((d) => (
        <Path key={d} d={d} />
      ))}
    </Svg>
  );
}

const GLYPHS = {
  down: "m6 9.500 6 6 6-6",
  left: "m14.500 6-6 6 6 6",
  right: "m9.500 6 6 6-6 6",
  info: "M12 11.500v5M12 7.600v.01M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Z",
  download: "M12 4v11m-4.500-4.200L12 15.300l4.500-4.500M5 19.500h14",
  share: "M12 15V4m-4 3.800L12 4l4 3.800M6 11.500v6a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-6",
  tick: "m5.500 12.500 4.500 4.500 9-10",
  close: "M6.500 6.500l11 11M17.500 6.500l-11 11",
  up: "M12 19V5.500M6.500 11 12 5.500l5.500 5.500",
  camera: "M4 9.500A2.500 2.500 0 0 1 6.500 7h1.700l1.600-2.500h4.400L15.800 7h1.700A2.500 2.500 0 0 1 20 9.500v7a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 16.500ZM12 9.500a3.300 3.300 0 1 1 0 6.600 3.300 3.300 0 0 1 0-6.600Z",
  picture: "M7.500 4.500h9a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4v-7a4 4 0 0 1 4-4ZM8.800 8.100a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3ZM4.500 17 9 13l3 2.600 3.500-3.600 4.500 4.500",
  type: "M5 6.500V6h14v.5M12 6v13M9 19h6",
  chat: "M7.500 4.500h9A2.500 2.500 0 0 1 19 7v6a2.500 2.500 0 0 1-2.500 2.500H11l-4 4v-4A2 2 0 0 1 5 13.500V7a2.500 2.500 0 0 1 2.500-2.500Z",
  bell: "M18 10a6 6 0 0 0-12 0c0 5.500-2 7-2 7h16s-2-1.500-2-7M10 20.500a2.200 2.200 0 0 0 4 0",
  call: "M6.500 4.500h2.300l1.500 4-1.900 1.400a11 11 0 0 0 5.200 5.200l1.400-1.900 4 1.500V17a2.500 2.500 0 0 1-2.700 2.500A14.500 14.500 0 0 1 4 7.200 2.500 2.500 0 0 1 6.500 4.500Z",
  pin: "M12 21s7-6.200 7-11.500a7 7 0 0 0-14 0C5 14.800 12 21 12 21ZM12 7a2.600 2.600 0 1 1 0 5.200A2.600 2.600 0 0 1 12 7Z",
  plus: "M12 5v14M5 12h14",
  out: "M14 4.500H8a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h6M11 12h9.500m-3.500-3.500 3.500 3.500-3.500 3.500",
  shield: "M12 3.500 19 6v5.500c0 4.500-3 7.500-7 9-4-1.500-7-4.500-7-9V6Zm-3 8.700 2.200 2.200 4-4.300",
  bin: "M5 7h14M9.500 7V4.500h5V7M7 7l.8 12h8.400L17 7M10.300 10.500v5M13.700 10.500v5",
  eye: "M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12ZM12 9.200a2.800 2.800 0 1 1 0 5.600 2.800 2.800 0 0 1 0-5.600Z",
  eyeOff: "M4 4l16 16M9.500 5.900A9.500 9.500 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-3 3.700M6.300 7.700A16 16 0 0 0 2.500 12S6 18.500 12 18.500a9.500 9.500 0 0 0 4-.9M10 10.100a2.800 2.800 0 0 0 3.900 3.900",
  notice: "M7.500 5h9A2.500 2.500 0 0 1 19 7.500v10a2.500 2.500 0 0 1-2.500 2.500h-9A2.500 2.500 0 0 1 5 17.500v-10A2.500 2.500 0 0 1 7.500 5ZM12 3.200a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600ZM8.700 11h6.600M8.700 15h4",
  file: "M7.500 3.500h6L19 9v9a2.500 2.500 0 0 1-2.500 2.500h-9A2.500 2.500 0 0 1 5 18V6a2.500 2.500 0 0 1 2.500-2.500ZM13.500 3.500V9H19M8.800 13h6.400M8.800 16.500h4",
  retry: "M19 12a7 7 0 1 1-2.100-5M19 4v3.500h-3.500",
} as const;

export type GlyphName = keyof typeof GLYPHS;

export function Glyph({ name, color, size = 22, weight = 2.8 }: { name: GlyphName; color: string; size?: number; weight?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d={GLYPHS[name]} />
    </Svg>
  );
}
