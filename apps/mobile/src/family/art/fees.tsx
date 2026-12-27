import type { ReactNode } from "react";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from "react-native-svg";

import type { HeadIcon, ModeKey } from "../lib/fees";
import { useFamilyTheme } from "../theme";

/**
 * The Fees screen's drawings: what a fee is for, how it was paid, and the
 * stamps. All decorative; the row or the wrapper around each says it in words.
 */

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

type Paint = ReturnType<typeof useFamilyTheme>["sky"]["fees"]["draw"];

const HEADS: Record<HeadIcon | "old", (c: Paint) => ReactNode> = {
  tuition: (c) => (
    <>
      <Path d="M22 12C17 8.500 11 8 5 9.500v24c6-1.500 12-1 17 2.500 5-3.500 11-4 17-2.500v-24C33 8 27 8.500 22 12Z" fill={c.blue} />
      <Path d="M22 11.500C17.500 8.500 12.500 8 7.500 8.800v22c5-.8 10 0 14.500 3Z" fill={c.white} stroke={c.blueEdge} strokeWidth={0.8} />
      <Path d="M22 11.500c4.500-3 9.500-3.500 14.500-2.700v22c-5-.8-10 0-14.500 3Z" fill={c.bluePale} stroke={c.blueEdge} strokeWidth={0.8} />
      <Path d="M11 14.500q4-.3 7.500 1.300M11 19q4-.3 7.500 1.300M11 23.500q4-.3 7.500 1.300M25.500 15.800q3.500-1.600 7.500-1.300M25.500 20.300q3.500-1.600 7.500-1.300" stroke={c.blueLine} strokeWidth={1.8} fill="none" strokeLinecap="round" />
    </>
  ),
  bus: (c) => (
    <>
      <Rect x={6} y={8} width={32} height={25} rx={6.5} fill={c.yellow} />
      <Path d="M6 25h32v3H6Z" fill={c.amber} />
      <Rect x={9.5} y={12} width={11.5} height={9.5} rx={2.5} fill={c.glass} />
      <Rect x={23} y={12} width={11.5} height={9.5} rx={2.5} fill={c.glass} />
      <Path d="M10.500 19.500 16 13M24 19.500l5.500-6.500" stroke={c.white} strokeWidth={1.6} strokeLinecap="round" />
      <Circle cx={14} cy={33} r={4.8} fill={c.greyDark} />
      <Circle cx={30} cy={33} r={4.8} fill={c.greyDark} />
      <Circle cx={14} cy={33} r={1.9} fill={c.grey} />
      <Circle cx={30} cy={33} r={1.9} fill={c.grey} />
      <Circle cx={35} cy={28.5} r={1.5} fill={c.white} />
    </>
  ),
  discount: (c) => (
    <>
      <Path d="M8 11.500A4.500 4.500 0 0 1 12.500 7h9.800a5 5 0 0 1 3.500 1.500l11 11a5 5 0 0 1 0 7L26.500 36.800a5 5 0 0 1-7 0l-10-10A5 5 0 0 1 8 23.300Z" fill={c.green} />
      <Path d="M8 11.500A4.500 4.500 0 0 1 12.500 7h9.800a5 5 0 0 1 3.500 1.500l3 3L10.800 28 9.500 26.800A5 5 0 0 1 8 23.300Z" fill={c.greenLight} />
      <Circle cx={15} cy={14} r={2.7} fill={c.white} />
      <Path d="M19.500 27.500 28 22" stroke={c.white} strokeWidth={2.2} strokeLinecap="round" />
      <Circle cx={20.5} cy={21.5} r={1.9} fill={c.white} />
      <Circle cx={27} cy={28} r={1.9} fill={c.white} />
    </>
  ),
  school: (c) => (
    <>
      <Path d="M22 5 33 14H11Z" fill={c.red} />
      <Rect x={6} y={19} width={32} height={18} rx={2.5} fill={c.wall} />
      <Rect x={14} y={13} width={16} height={24} fill={c.wallLight} />
      <Path d="M19 37v-7a3 3 0 0 1 6 0v7Z" fill={c.wood} />
      <Circle cx={22} cy={20} r={3.2} fill={c.blue} />
      <Path d="M8.500 24h3v4h-3ZM32.500 24h3v4h-3Z" fill={c.pane} />
    </>
  ),
  exam: (c) => (
    <>
      <Rect x={9} y={6} width={26} height={33} rx={5} fill={c.violet} />
      <Rect x={12} y={9} width={20} height={27} rx={3} fill={c.white} />
      <Path d="m16 16 2 2 3.500-4M16 25l2 2 3.500-4" stroke={c.green} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M25 16h3M25 25h3" stroke={c.grey} strokeWidth={2.2} strokeLinecap="round" />
    </>
  ),
  late: (c) => (
    <>
      <Circle cx={22} cy={22} r={15.5} fill={c.orange} />
      <Circle cx={22} cy={22} r={11.5} fill={c.white} />
      <Path d="M22 15v7l4.500 3" stroke={c.ink} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  old: (c) => (
    <>
      <Path d="M6 13a4 4 0 0 1 4-4h7l4 4h13a4 4 0 0 1 4 4v15a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4Z" fill={c.amber} />
      <Rect x={10} y={14} width={24} height={12} rx={2} fill={c.white} />
      <Path d="M6 20h32v12a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4Z" fill={c.yellow} />
    </>
  ),
  library: (c) => (
    <>
      <Rect x={7} y={9} width={8.5} height={26} rx={2.2} fill={c.red} />
      <Rect x={16.5} y={12} width={8} height={23} rx={2.2} fill={c.yellow} />
      <Rect x={26} y={9.5} width={8.5} height={26} rx={2.2} fill={c.blue} transform="rotate(-10 30 35)" />
      <Path d="M7 14.500h8.500M7 29h8.500M16.500 17h8M16.500 30h8" stroke={c.white} strokeWidth={1.8} />
      <Path d="m27 15.200 8.300-1.500M29.300 29l8.300-1.500" stroke={c.white} strokeWidth={1.8} />
      <Rect x={4.5} y={34.5} width={35} height={3.6} rx={1.8} fill={c.wood} />
    </>
  ),
  books: (c) => (
    <>
      <Rect x={8} y={27.5} width={29} height={9} rx={3} fill={c.blue} />
      <Rect x={12} y={29.7} width={25} height={4.6} rx={1.4} fill={c.white} />
      <Rect x={6} y={18.5} width={28} height={9} rx={3} fill={c.red} />
      <Rect x={10} y={20.7} width={24} height={4.6} rx={1.4} fill={c.white} />
      <Rect x={10} y={9.5} width={27} height={9} rx={3} fill={c.yellow} />
      <Rect x={14} y={11.7} width={23} height={4.6} rx={1.4} fill={c.white} />
    </>
  ),
  computer: (c) => (
    <>
      <Path d="M18 30h8l1.500 6h-11Z" fill={c.blueShade} />
      <Rect x={13} y={35} width={18} height={3.4} rx={1.7} fill={c.blueDark} />
      <Rect x={5} y={8} width={34} height={23.5} rx={4.5} fill={c.blueDark} />
      <Rect x={8} y={11} width={28} height={17.5} rx={2.2} fill={c.bluePale} />
      <Path d="m17 16-3.500 3.700L17 23.500M27 16l3.500 3.700-3.500 3.800M23.500 15l-3 9.500" stroke={c.blue} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  lab: (c) => (
    <>
      <Path d="M18 8v10L9 32.500Q7 37.500 12 37.500h20q5 0 3-5L26 18V8Z" fill={c.bluePale} stroke={c.blueEdge} strokeWidth={1.2} />
      <Path d="M14.600 24h14.800l5.400 9q1.600 4-2.600 4H11.800q-4.200 0-2.600-4Z" fill={c.greenLight} />
      <Rect x={15.500} y={5.500} width={13} height={4.200} rx={2.1} fill={c.blueShade} />
      <Circle cx={18} cy={31} r={2.2} fill={c.white} />
      <Circle cx={25} cy={28} r={1.5} fill={c.white} />
    </>
  ),
  sports: (c) => (
    <>
      <Circle cx={22} cy={22} r={15.5} fill={c.orange} />
      <Path d="M22 6.500v31M6.500 22h31M11.500 11c6 6.500 6 15.500 0 22M32.500 11c-6 6.500-6 15.500 0 22" stroke={c.wood} strokeWidth={1.8} fill="none" />
      <Ellipse cx={15.5} cy={13.5} rx={4} ry={2.4} fill={c.white} opacity={0.45} transform="rotate(-38 15.500 13.500)" />
    </>
  ),
  hostel: (c) => (
    <>
      <Path d="M6 10v26M38 24v12" stroke={c.wood} strokeWidth={3.4} strokeLinecap="round" />
      <Rect x={6} y={25} width={32} height={7} rx={2} fill={c.wood} />
      <Path d="M8 25v-4q0-3 3-3h22q5 0 5 5v2Z" fill={c.blue} />
      <Rect x={9} y={16} width={11} height={8} rx={3} fill={c.white} stroke={c.blueEdge} strokeWidth={1.2} />
    </>
  ),
  uniform: (c) => (
    <>
      <Path d="M16 8 6.500 13.500 10 22l4-1.800V35q0 2 2 2h12q2 0 2-2V20.200L34 22l3.500-8.500L28 8q-6 5-12 0Z" fill={c.bluePale} stroke={c.blueLine} strokeWidth={1.5} strokeLinejoin="round" />
      <Path d="m16 8 6 7 6-7-2.500-1.500h-7Z" fill={c.white} stroke={c.blueLine} strokeWidth={1.3} strokeLinejoin="round" />
      <Path d="M20.300 15h3.400l-.7 2.600 2 10.400-3 3.500-3-3.500 2-10.400Z" fill={c.red} />
    </>
  ),
  meal: (c) => (
    <>
      <Path d="M15 12q-2.500-2.500 0-5M22 12q-2.500-2.500 0-5M29 12q-2.500-2.500 0-5" stroke={c.grey} strokeWidth={2.2} fill="none" strokeLinecap="round" />
      <Path d="M9 21q3-6 13-6t13 6Z" fill={c.wall} />
      <Path d="M5 20.500h34q0 13-11.500 15.500h-11Q5 33.500 5 20.500Z" fill={c.green} />
      <Path d="M5 20.500h34q0 1.800-.3 3.500H5.300Q5 22.300 5 20.500Z" fill={c.greenDark} />
    </>
  ),
  event: (c) => (
    <>
      <Path d="M10 7v31" stroke={c.wood} strokeWidth={3} strokeLinecap="round" />
      <Path d="M11 8.500q7-3.500 13 0t13 0v16q-7 3.500-13 0t-13 0Z" fill={c.violet} />
      <Path d="m24 11 1.900 3.800 4.200.6-3 3 .7 4.200-3.800-2-3.800 2 .7-4.200-3-3 4.200-.6Z" fill={c.yellow} />
    </>
  ),
  other: (c) => (
    <>
      <Path d="M10 6h24v32l-4-2.600-4 2.600-4-2.600-4 2.600-4-2.600-4 2.600Z" fill={c.bluePale} stroke={c.blueEdge} strokeWidth={1.2} strokeLinejoin="round" />
      <Rect x={10} y={6} width={24} height={6} fill={c.blue} />
      <Path d="M15 18h14M15 23.500h14M15 29h7" stroke={c.blueLine} strokeWidth={2.2} strokeLinecap="round" />
    </>
  ),
};

function Tile({ size, children }: { size: number; children: ReactNode }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44" {...hidden}>
      {children}
    </Svg>
  );
}

/** What a fee is for. */
export function FeeIcon({ name, size = 38 }: { name: HeadIcon | "old"; size?: number }) {
  const { sky } = useFamilyTheme();
  return <Tile size={size}>{HEADS[name](sky.fees.draw)}</Tile>;
}

/** How a payment was made. */
export function MethodIcon({ mode, size = 38 }: { mode: ModeKey; size?: number }) {
  const { sky } = useFamilyTheme();
  const c = sky.fees.draw;
  return (
    <Tile size={size}>
      {mode === "upi" || mode === "online" ? (
        <>
          <Rect x={11} y={4} width={22} height={36} rx={6} fill={c.blueDark} />
          <Rect x={13.5} y={7} width={17} height={30} rx={3.5} fill={c.bluePale} />
          <Circle cx={22} cy={19} r={6.5} fill={c.blue} />
          <Path d="m19 19.200 2.200 2.200 4-4.400" stroke={c.white} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <Path d="M18 31h8" stroke={c.blueShade} strokeWidth={2.4} strokeLinecap="round" />
        </>
      ) : mode === "cheque" || mode === "dd" ? (
        <>
          <Rect x={4} y={12} width={36} height={21} rx={4} fill={c.blueShade} />
          <Rect x={4} y={10} width={36} height={21} rx={4} fill={c.bluePale} stroke={c.blueEdge} strokeWidth={1} />
          <Path d="M8 16h12M8 21h17" stroke={c.blueLine} strokeWidth={2} strokeLinecap="round" />
          <Path d="M24 27q2-4 3.500-1t3-1.500 4 1" stroke={c.blueDark} strokeWidth={1.6} fill="none" strokeLinecap="round" />
          <Rect x={29} y={14} width={7.5} height={5} rx={1.5} fill={c.yellow} />
        </>
      ) : mode === "card" ? (
        <>
          <Rect x={4} y={10} width={36} height={25} rx={5} fill={c.violet} />
          <Path d="M4 16h36v5H4Z" fill={c.blueDark} />
          <Rect x={8} y={25} width={8} height={5.5} rx={1.6} fill={c.yellow} />
          <Path d="M27 28h9" stroke={c.violetPale} strokeWidth={2.2} strokeLinecap="round" />
        </>
      ) : mode === "neft_rtgs" ? (
        <>
          <Path d="M22 6 38 15.500H6Z" fill={c.blue} />
          <Path d="M11 18v13M18.300 18v13M25.700 18v13M33 18v13" stroke={c.blueShade} strokeWidth={4} />
          <Rect x={6} y={15.5} width={32} height={3} fill={c.blueDark} />
          <Rect x={5} y={31} width={34} height={5.500} rx={1.8} fill={c.blue} />
          <Circle cx={22} cy={11.8} r={1.9} fill={c.white} />
        </>
      ) : mode === "cash" ? (
        <>
          <Rect x={6} y={15} width={34} height={20} rx={4} fill={c.greenDark} />
          <Rect x={4} y={10} width={34} height={20} rx={4} fill={c.note} />
          <Circle cx={21} cy={20} r={6} fill={c.greenPale} />
          <Path d="M18.300 17h5.400M18.300 19.300h5.400M18.300 17h1.500q2.400 0 2.400 2.100t-2.400 2.100h-1.300l3.500 3" stroke={c.greenDark} strokeWidth={1.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <Path d="M8 14v2M34 24v2" stroke={c.noteEdge} strokeWidth={2} strokeLinecap="round" />
        </>
      ) : (
        HEADS.other(c)
      )}
    </Tile>
  );
}

/** A small calendar page with a month's short name. */
export function MonthIcon({ label, late = false, size = 38 }: { label: string; late?: boolean; size?: number }) {
  const { sky, font } = useFamilyTheme();
  const c = sky.fees.month[late ? "late" : "calm"];
  return (
    <Tile size={size}>
      <Rect x={6} y={7} width={32} height={32} rx={8} fill={c.back} />
      <Rect x={6} y={5} width={32} height={32} rx={8} fill={c.paper} />
      <Path d="M6 15v-2a8 8 0 0 1 8-8h16a8 8 0 0 1 8 8v2Z" fill={c.head} />
      <SvgText x={22} y={30} textAnchor="middle" fontFamily={font("skyBold")} fontSize={12.5} letterSpacing="-0.3" fill={sky.ink}>
        {label}
      </SvgText>
    </Tile>
  );
}

/** The round tick a paid month is stamped with. */
export function TickStamp({ size = 40, turn = 0 }: { size?: number; turn?: number }) {
  const { tick } = useFamilyTheme().sky.fees;
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" {...hidden}>
      <G transform={`rotate(${turn} 20 20)`}>
        <Circle cx={20} cy={20} r={18.5} fill={tick.fill} stroke={tick.ring} strokeWidth={2} />
        <Circle cx={20} cy={20} r={14.5} fill="none" stroke={tick.ring} strokeWidth={1} strokeDasharray="1.500 2.500" />
        <Path d="m13.500 20.500 4.500 4.500 9-10" stroke={tick.mark} strokeWidth={3.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </G>
    </Svg>
  );
}

/** The big rubber stamp, with its word. */
export function WordStamp({ word, size = 100 }: { word: string; size?: number }) {
  const { sky, font } = useFamilyTheme();
  const { paper, ink } = sky.fees.paid;
  return (
    <Svg width={size} height={size} viewBox="0 0 112 112" {...hidden}>
      <G transform="rotate(-12 56 56)">
        <Circle cx={56} cy={56} r={49} fill={paper} />
        <Circle cx={56} cy={56} r={42} fill="none" stroke={ink} strokeWidth={3} />
        <Circle cx={56} cy={56} r={36} fill="none" stroke={ink} strokeWidth={1.2} strokeDasharray="2 3.500" />
        <SvgText x={56} y={65} textAnchor="middle" fontFamily={font("skyBold")} fontSize={word.length > 5 ? 18 : 25} letterSpacing="0.5" fill={ink}>
          {word}
        </SvgText>
      </G>
    </Svg>
  );
}

/** The cheque beside the headline and on its receipt. */
export function ChequeArt({ width = 112 }: { width?: number }) {
  const { fees } = useFamilyTheme().sky;
  const c = fees.draw;
  return (
    <Svg width={width} height={(width * 100) / 120} viewBox="0 0 120 100" {...hidden}>
      <G transform="rotate(-7 60 50)">
        <Rect x={6} y={24} width={108} height={62} rx={12} fill={fees.page.shade} />
        <Rect x={4} y={16} width={108} height={62} rx={12} fill={c.white} />
        <Path d="M4 28A12 12 0 0 1 16 16h84a12 12 0 0 1 12 12v2H4Z" fill={c.yellow} />
        <Path d="M15 42h38M15 52h52" stroke={c.grey} strokeWidth={5} strokeLinecap="round" />
        <Path d="M66 68q5-11 9-3t8-4 11 3" stroke={c.ink} strokeWidth={2.6} fill="none" strokeLinecap="round" />
        <Rect x={82} y={38} width={22} height={13} rx={4} fill={c.glass} />
      </G>
    </Svg>
  );
}

const MARKS = { late: "M86 83.500v7.500M86 96v.1", missed: "m81.500 85.500 9 9m0-9-9 9", good: "m80.500 90.500 4 4 7.500-8" } as const;

/** The day to pay by, torn from a calendar. `mark` pins a round one on it: the day has gone, was missed, or went well. */
export function DuePage({ month, day, mark, width = 100 }: { month: string; day: string; mark?: "late" | "missed" | "good"; width?: number }) {
  const { sky, font } = useFamilyTheme();
  const c = sky.fees.page;
  return (
    <Svg width={width} height={(width * 108) / 104} viewBox="0 0 104 108" {...hidden}>
      <Defs>
        <LinearGradient id="duePaper" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.paper[0]} />
          <Stop offset="1" stopColor={c.paper[1]} />
        </LinearGradient>
      </Defs>
      <Rect x={11} y={16} width={84} height={86} rx={22} fill={c.shade} />
      <Rect x={7} y={10} width={84} height={86} rx={22} fill="url(#duePaper)" />
      <Path d="M7 38V32A22 22 0 0 1 29 10h40a22 22 0 0 1 22 22v6Z" fill={c.head} />
      <SvgText x={49} y={30} textAnchor="middle" fontFamily={font("skyBold")} fontSize={14} fill={c.headInk}>
        {month}
      </SvgText>
      <SvgText x={49} y={78} textAnchor="middle" fontFamily={font("skyBold")} fontSize={38} letterSpacing="-2" fill={sky.ink}>
        {day}
      </SvgText>
      {mark ? (
        <>
          <Circle cx={86} cy={90} r={16} fill={sky.white} />
          <Circle cx={86} cy={90} r={12.5} fill={mark === "good" ? c.good : c.alert} />
          <Path d={MARKS[mark]} stroke={sky.white} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </>
      ) : null}
    </Svg>
  );
}
