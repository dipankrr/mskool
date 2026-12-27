import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { useFamilyTheme } from "../theme";

/** Homework's drawings. Decorative: the words beside each one say the same. */

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;
const WIDTHS = [32, 26, 30, 24];

/** The day's exercise book: a line for each homework, ticked when it is done. */
export function Notebook({ total, done, width = 104 }: { total: number; done: number; width?: number }) {
  const { sky } = useFamilyTheme();
  const c = sky.homework.notebook;
  const lines = Math.min(4, Math.max(1, total));
  // Past four, the lines stand for the whole: all ticked only when all is done.
  const ticks = total <= 4 ? done : done >= total ? 4 : Math.min(3, Math.floor((done / total) * 4));
  const gap = 60 / lines;
  return (
    <Svg width={width} height={(width * 112) / 104} viewBox="0 0 104 112" {...hidden}>
      <Defs>
        <LinearGradient id="notebook-paper" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.paper[0]} />
          <Stop offset="1" stopColor={c.paper[1]} />
        </LinearGradient>
      </Defs>
      <Rect x="16" y="14" width="80" height="92" rx="16" fill={c.shade} />
      <Rect x="12" y="8" width="80" height="94" rx="16" fill={c.cover} />
      <Rect x="17" y="8" width="75" height="94" rx="14" fill="url(#notebook-paper)" />
      {[24, 41, 58, 75].map((y) => (
        <Rect key={y} x="5" y={y} width="16" height="6" rx="3" fill={c.ring} />
      ))}
      {Array.from({ length: lines }, (_, i) => {
        const y = 25 + gap * i + gap / 2;
        const ticked = i < ticks;
        return [
          <Circle key={`c${i}`} cx="37" cy={y} r="6.5" fill={ticked ? c.tick : c.empty} />,
          ticked ? <Path key={`t${i}`} d={`m33.800 ${y + 0.2} 2.300 2.300 4.300-4.700`} stroke={sky.white} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null,
          <Rect key={`l${i}`} x="50" y={y - 3} width={WIDTHS[i]} height="6" rx="3" fill={ticked ? c.lineDone : c.line} />,
        ];
      })}
    </Svg>
  );
}

/** For a quiz that went well. */
export function Trophy({ size = 128 }: { size?: number }) {
  const { sky } = useFamilyTheme();
  const c = sky.homework.trophy;
  return (
    <Svg width={size} height={size} viewBox="8 14 122 106" {...hidden}>
      <Defs>
        <LinearGradient id="trophy-gold" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={c.gold[0]} />
          <Stop offset="0.5" stopColor={c.gold[1]} />
          <Stop offset="1" stopColor={c.gold[2]} />
        </LinearGradient>
        <LinearGradient id="trophy-dark" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.dark[0]} />
          <Stop offset="1" stopColor={c.dark[1]} />
        </LinearGradient>
        <LinearGradient id="trophy-base" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={c.base[0]} />
          <Stop offset="1" stopColor={c.base[1]} />
        </LinearGradient>
      </Defs>
      <Path d="M46 41H34q-3 26 19 30M98 41h12q3 26-19 30" fill="none" stroke="url(#trophy-dark)" strokeWidth={7} strokeLinecap="round" />
      <Path d="M66 78h12l3 18H63Z" fill="url(#trophy-dark)" />
      <Path d="M53 104q0-9 9-9h20q9 0 9 9v7H53Z" fill="url(#trophy-base)" />
      <Rect x="50" y="107" width="44" height="7" rx="3.5" fill={c.foot} />
      <Path d="M43 32h58v18q0 34-29 34T43 50Z" fill="url(#trophy-gold)" />
      <Path d="M84 32h17v18q0 34-29 34 14-12 12-52Z" fill={c.dark[1]} opacity={0.22} />
      <Ellipse cx="72" cy="32" rx="29" ry="7" fill={c.rim} />
      <Ellipse cx="72" cy="33" rx="23" ry="4.3" fill={c.inside} />
      <Path d="M50 43q0 18 8 27" stroke={c.white} strokeWidth={4.5} strokeLinecap="round" fill="none" opacity={0.75} />
      <Path d="m73 45 3.700 7.600 8.300 1.200-6 5.800 1.400 8.300-7.400-3.900-7.400 3.900 1.400-8.300-6-5.800 8.300-1.200Z" fill={c.white} />
      <Path d="m25 27 2.400 6.600L34 36l-6.600 2.400L25 45l-2.400-6.600L16 36l6.600-2.400ZM116 88l1.900 5.100L123 95l-5.100 1.900L116 102l-1.900-5.100L109 95l5.100-1.900Z" fill={c.bits[0]} />
      <Circle cx="116" cy="24" r="4" fill={c.bits[1]} />
      <Circle cx="31" cy="92" r="3.5" fill={c.bits[2]} />
    </Svg>
  );
}
