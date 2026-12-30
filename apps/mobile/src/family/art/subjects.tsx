import { useId, type ReactNode } from "react";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from "react-native-svg";

import { subjectColorIndex, subjectLook } from "../lib/subjects";
import type { SubjectKind } from "../lib/subjects";
import { useFamilyTheme } from "../theme";

/**
 * A small drawing for each school subject, and the colours that go with it.
 * Decorative: the subject's name is always beside it.
 */

type Sky = ReturnType<typeof useFamilyTheme>["sky"];
type Draw = Sky["exams"]["draw"];
export type SubjectColors = { main: string; top: string; pale: string; track: string; edge: string; tile: string };

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

/** This subject's colours, the same on every screen. */
export function subjectColors(sky: Sky, name: string): SubjectColors {
  const { kind } = subjectLook(name);
  const { subject, otherSubject } = sky.exams;
  return kind ? subject[kind] : otherSubject[subjectColorIndex(name, otherSubject.length)]!;
}

/** `g` turns a colour pair's name into its gradient. */
type Paint = { d: Draw; g: (name: GradientName) => string; letter: string };
type GradientName = { [K in keyof Draw]: Draw[K] extends string ? never : K }[keyof Draw];

const PICTURES: Record<SubjectKind, (p: Paint) => ReactNode> = {
  maths: ({ d, g }) => (
    <>
      <Rect x="9" y="22" width="17" height="17" rx="4.500" fill={g("blue")} />
      <Path d="M17.500 26.500v8M13.500 30.500h8" stroke={d.white} strokeWidth="2.600" strokeLinecap="round" />
      <Rect x="24" y="11" width="17" height="17" rx="4.500" transform="rotate(9 32 19)" fill={g("yellow")} />
      <Path d="m28.500 18.500 8 1.200" stroke={d.white} strokeWidth="2.600" strokeLinecap="round" />
      <Circle cx="34.500" cy="35" r="5.500" fill={g("red")} />
    </>
  ),
  science: ({ d, g }) => (
    <>
      <Path d="M21 11v10.500L12.500 35.500Q10.500 40 15.500 40h19q5 0 3-4.500L29 21.500V11Z" fill={d.glassLine} />
      <Path d="M18.300 26h13.400l5.800 9.500q2 4.500-3 4.500h-19q-5 0-3-4.500Z" fill={g("green")} />
      <Path d="M29 21.500 37.500 35.500q2 4.500-3 4.500H28q6-6 1-18.500Z" fill={d.greenDark} opacity="0.16" />
      <Rect x="18.500" y="8.500" width="13" height="4.600" rx="2.300" fill={d.glass} />
      <Circle cx="21.500" cy="33.500" r="2.200" fill={d.white} opacity="0.85" />
      <Circle cx="27" cy="30" r="1.400" fill={d.white} opacity="0.85" />
    </>
  ),
  physics: ({ d, g }) => (
    <>
      {[0, 60, 120].map((turn) => (
        <Ellipse key={turn} cx="25" cy="25" rx="16" ry="6.500" transform={`rotate(${turn} 25 25)`} fill="none" stroke={d.blue[0]} strokeWidth="2.600" />
      ))}
      <Circle cx="25" cy="25" r="4.800" fill={g("blue")} />
      <Circle cx="41" cy="25" r="2.700" fill={g("red")} />
      <Circle cx="17" cy="11.200" r="2.700" fill={g("yellow")} />
      <Circle cx="17" cy="38.800" r="2.700" fill={g("green")} />
    </>
  ),
  chemistry: ({ d, g }) => (
    <>
      <G transform="rotate(24 25 25)">
        <Path d="M19 10h12v24a6 6 0 0 1-12 0Z" fill={d.glassLine} />
        <Path d="M19 23h12v11a6 6 0 0 1-12 0Z" fill={g("violet")} />
        <Rect x="16.500" y="8" width="17" height="4.500" rx="2.250" fill={d.glass} />
        <Circle cx="23" cy="31" r="1.900" fill={d.white} opacity="0.85" />
        <Circle cx="27" cy="27" r="1.300" fill={d.white} opacity="0.85" />
      </G>
      <Circle cx="35.500" cy="13" r="2.600" fill={g("violet")} />
      <Circle cx="40" cy="19" r="1.700" fill={d.violet[0]} />
    </>
  ),
  biology: ({ d, g }) => (
    <>
      <Path d="M39.500 10.500C22 9 11 16 11 28q0 4.500 3.500 8c4 2.500 9 2.500 13 .5 9-4.500 13-14 12-26Z" fill={g("leaf")} />
      <Path d="M39.500 10.500c-5 11-14 19-25 25.500 4 2.500 9 2.500 13 .5 9-4.500 13-14 12-26Z" fill={d.greenDark} opacity="0.18" />
      <Path d="M10.500 40.500C16 31 23 24 32 18M20.500 28.500l-1.500-7M26 23.500l7.500 1" stroke={d.white} strokeWidth="2.200" strokeLinecap="round" fill="none" />
    </>
  ),
  english: ({ d, g }) => (
    <G transform="rotate(42 25 25)">
      <Rect x="20" y="8" width="10" height="6" rx="2.500" fill={d.pink} />
      <Rect x="20" y="13" width="10" height="3" fill={d.metal} />
      <Path d="M20 16h10v19H20Z" fill={g("yellow")} />
      <Path d="M26.700 16H30v19h-3.300Z" fill={d.amber} opacity="0.5" />
      <Path d="M20 35h10l-5 8.500Z" fill={d.wood} />
      <Path d="m23.300 40.500 1.700 3 1.700-3Z" fill={d.ink} />
    </G>
  ),
  language: ({ d, g, letter }) => (
    <G transform="rotate(-7 25 25)">
      <Path d="M14 13q0-3.500 3.500-3.500H36v28H17q-3 0-3 3Z" fill={d.redDark} />
      <Path d="M15.500 38.500q0-2.600 2.600-2.600H36v5H18.100q-2.600 0-2.600-2.400Z" fill={d.white} />
      <Path d="M17.500 9.500H34q2.500 0 2.500 2.500v24H18q-2.500 0-3.500 1.500V12.500q0-3 3-3Z" fill={g("red")} />
      <Path d="M18.300 9.500v26" stroke={d.redDark} strokeOpacity="0.35" strokeWidth="1.500" />
      {/* The phone's own font: Inter has no Bangla or Hindi letters. */}
      <SvgText x="27.500" y="28.500" textAnchor="middle" fontSize="16" fontWeight="700" fill={d.white}>
        {letter}
      </SvgText>
    </G>
  ),
  history: ({ d, g }) => (
    <>
      <Path d="m9.500 15 10-3.500v24l-10 3.500Z" fill={d.map} />
      <Path d="m19.500 11.500 11 3.500v24l-11-3.500Z" fill={d.mapLight} />
      <Path d="m30.500 15 10-3.500v24l-10 3.500Z" fill={d.map} />
      <Path d="M12 32c5-1 4-8 9-9s6 5 11 3 3-7 6-9" fill="none" stroke={d.river} strokeWidth="2.600" strokeLinecap="round" />
      <Path d="M27 13.500q0-5 5-5t5 5q0 3.500-5 8.500-5-5-5-8.500Z" fill={g("red")} />
      <Circle cx="32" cy="13.600" r="1.900" fill={d.white} />
    </>
  ),
  geography: ({ d, g }) => (
    <>
      <Path d="M35.500 10.500a17 17 0 0 1-21 25.500" fill="none" stroke={d.amber} strokeWidth="2.800" strokeLinecap="round" />
      <Path d="M22.500 37.500h4v4h-4Z" fill={d.amber} />
      <Rect x="16" y="39.500" width="17" height="3.600" rx="1.800" fill={d.amber} />
      <Circle cx="23.500" cy="21.500" r="13" fill={g("blue")} />
      <Path d="M14 13c4-3.500 8-4.300 11.500-3.300 1 3.300-2 4.300-3.500 6.300s1 4-2 5.500-3.500 3.500-6 1.500-2.500-6 0-10ZM27 20c3-2 6.500-1.500 9 .5 0 5-2.500 9-6 11.300-2.500-1.300-1.500-4-3-6s-2-4.300 0-5.800Z" fill={g("green")} />
    </>
  ),
  social: ({ d, g }) => (
    <>
      <Circle cx="14.500" cy="20" r="4.700" fill={g("green")} />
      <Path d="M7 36q0-9 7.500-9T22 36Z" fill={g("green")} />
      <Circle cx="35.500" cy="20" r="4.700" fill={g("blue")} />
      <Path d="M28 36q0-9 7.500-9T43 36Z" fill={g("blue")} />
      <Circle cx="25" cy="17" r="6" fill={g("yellow")} />
      <Path d="M15 39.500Q15 26 25 26t10 13.500Z" fill={g("clay")} />
      <Path d="M21 26.600 25 31l4-4.400" fill="none" stroke={d.white} strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  civics: ({ d, g }) => (
    <>
      <Path d="M25 9.500 41 19H9Z" fill={g("blue")} />
      <Circle cx="25" cy="15.300" r="1.900" fill={d.white} />
      <Path d="M12.500 21h4.500v13h-4.500ZM22.800 21h4.500v13h-4.500ZM33 21h4.500v13H33Z" fill={d.glass} />
      <Rect x="10.500" y="33.500" width="29" height="3.200" rx="1" fill={d.blue[0]} />
      <Rect x="8.500" y="36.700" width="33" height="3.800" rx="1.400" fill={d.blueDark} />
    </>
  ),
  computer: ({ d, g }) => (
    <>
      <Path d="M21 33h8l1.500 6h-11Z" fill={d.glass} />
      <Rect x="15" y="37.700" width="20" height="3.600" rx="1.800" fill={d.metal} />
      <Rect x="8.500" y="10.500" width="33" height="24" rx="4.500" fill={d.slate} />
      <Rect x="11.500" y="13.500" width="27" height="18" rx="2.200" fill={g("teal")} />
      <Path d="m17 18.500 4 4-4 4M24.500 27H31" fill="none" stroke={d.white} strokeWidth="2.600" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  art: ({ d, g }) => (
    <>
      <Path d="M25 9C15 9 8 16 8 25s7 16 16 16c3 0 4-2 3-4-1-3 1-5 4-5h4c4 0 7-3 7-7 0-9-7-16-17-16Z" fill={g("teal")} />
      <Circle cx="17" cy="20" r="3" fill={d.white} />
      <Circle cx="26" cy="16" r="3" fill={d.yellow[0]} />
      <Circle cx="34" cy="21" r="3" fill={d.red[0]} />
      <Circle cx="16" cy="29" r="3" fill={d.violet[1]} />
    </>
  ),
  music: ({ d, g }) => (
    <>
      <Path d="M19 14.500 37 10v20.500h-3.600V17.300l-10.800 2.700v14.500H19Z" fill={g("violet")} />
      <Path d="M19 14.500 37 10v5.500L19 20Z" fill={d.violetDark} />
      <Ellipse cx="17.500" cy="35" rx="5.800" ry="4.700" transform="rotate(-18 17.500 35)" fill={g("red")} />
      <Ellipse cx="32" cy="31" rx="5.800" ry="4.700" transform="rotate(-18 32 31)" fill={g("red")} />
    </>
  ),
  sport: ({ d, g }) => (
    <>
      <Circle cx="25" cy="25" r="15.500" fill={g("clay")} />
      <Path d="M25 9.500v31M9.500 25h31M14 14.200q8 10.800 0 21.600M36 14.200q-8 10.800 0 21.600" fill="none" stroke={d.redDark} strokeOpacity="0.7" strokeWidth="1.900" />
      <Path d="M15 17q3-4 7.500-5.200" fill="none" stroke={d.white} strokeOpacity="0.6" strokeWidth="2.400" strokeLinecap="round" />
    </>
  ),
  moral: ({ d, g }) => (
    <>
      <Path d="M25 40C14 32 9.500 26.500 9.500 20a8 8 0 0 1 15.500-2.800A8 8 0 0 1 40.500 20c0 6.500-4.500 12-15.500 20Z" fill={g("red")} />
      <Path d="M14 20.500q0-4 4-4.800" fill="none" stroke={d.white} strokeOpacity="0.75" strokeWidth="2.600" strokeLinecap="round" />
    </>
  ),
  gk: ({ d, g }) => (
    <>
      <Path d="M25 8.500a12 12 0 0 1 7.500 21.300q-2 1.700-2 4.200h-11q0-2.500-2-4.200A12 12 0 0 1 25 8.500Z" fill={g("yellow")} />
      <Path d="M22 34v-9l3 2.500 3-2.500v9" fill="none" stroke={d.amber} strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" />
      <Rect x="19.500" y="34.500" width="11" height="3.300" rx="1.650" fill={d.glass} />
      <Rect x="21" y="38.500" width="8" height="3.300" rx="1.650" fill={d.slate} />
      <Path d="M17.500 19q.8-5 5.500-6.500" fill="none" stroke={d.white} strokeOpacity="0.8" strokeWidth="2.400" strokeLinecap="round" />
    </>
  ),
  evs: ({ d, g }) => (
    <>
      <Path d="M25 30V17" stroke={d.greenDark} strokeWidth="2.600" strokeLinecap="round" />
      <Path d="M25 21C15 21 11 16 11 9.500c8 0 14 3.500 14 11.500Z" fill={g("leaf")} />
      <Path d="M25 25c0-8 5-12.500 14-12.500C39 20.500 34 25 25 25Z" fill={g("green")} />
      <Path d="M14.500 30h21l-2.200 9q-.5 2.500-3.300 2.500H20q-2.800 0-3.300-2.500Z" fill={g("clay")} />
      <Rect x="12.500" y="27.500" width="25" height="5" rx="2" fill={d.clay[1]} />
    </>
  ),
  commerce: ({ d, g }) => (
    <>
      <Rect x="12" y="8.500" width="26" height="33" rx="5" fill={g("green")} />
      <Rect x="16" y="12.500" width="18" height="7.500" rx="2" fill={d.white} />
      {[25, 31, 37].flatMap((y) => [18.300, 25, 31.700].map((x) => <Circle key={`${x}-${y}`} cx={x} cy={y - 0.500} r="2.100" fill={x > 30 && y > 30 ? d.yellow[0] : d.white} />))}
    </>
  ),
  economics: ({ d, g }) => (
    <>
      <Rect x="10.500" y="29" width="7.500" height="11" rx="2.200" fill={g("teal")} />
      <Rect x="21.200" y="23.500" width="7.500" height="16.500" rx="2.200" fill={g("yellow")} />
      <Rect x="32" y="18" width="7.500" height="22" rx="2.200" fill={g("green")} />
      <Path d="M11 21.500 20.500 14l5 3.500L36 9.500M30.500 9.500H36.200V15" fill="none" stroke={d.red[1]} strokeWidth="2.600" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
};

const GRADIENTS = ["green", "leaf", "red", "blue", "yellow", "violet", "teal", "clay", "total"] as const satisfies readonly GradientName[];

function Gradients({ draw, id }: { draw: Draw; id: string }) {
  return (
    <Defs>
      {GRADIENTS.map((name) => (
        <LinearGradient key={name} id={`${id}-${name}`} x1="0" y1="0" x2="0.6" y2="1">
          <Stop offset="0" stopColor={draw[name][0]} />
          <Stop offset="1" stopColor={draw[name][1]} />
        </LinearGradient>
      ))}
    </Defs>
  );
}

/** One subject, by the name the school typed. An unknown one is its first letter on a tile. */
export function SubjectIcon({ name, size = 36 }: { name: string; size?: number }) {
  const { sky, font } = useFamilyTheme();
  const { kind, letter } = subjectLook(name);
  const { draw } = sky.exams;
  // One per drawing: in a browser, two icons sharing a name go blank when the first one's screen is hidden.
  const id = `subject${useId().replace(/\W/g, "")}`;
  return (
    <Svg width={size} height={size} viewBox="6 6 38 38" {...hidden}>
      {kind ? (
        <>
          <Gradients draw={draw} id={id} />
          {PICTURES[kind]({ d: draw, g: (pair) => `url(#${id}-${pair})`, letter })}
        </>
      ) : (
        <>
          <Rect x="9" y="9" width="32" height="32" rx="10" fill={subjectColors(sky, name).main} />
          <SvgText x="25" y="32" textAnchor="middle" fontFamily={font("skyBold")} fontSize="19" fill={draw.white}>
            {letter}
          </SvgText>
        </>
      )}
    </Svg>
  );
}
