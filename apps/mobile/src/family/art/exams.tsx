import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { useFamilyTheme } from "../theme";

/** Small drawings for the Exams screen. All decorative: the words beside them say the same. */

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

/** The mark sheet that stands for the total. */
export function TotalIcon({ size = 36 }: { size?: number }) {
  const { draw } = useFamilyTheme().sky.exams;
  return (
    <Svg width={size} height={size} viewBox="0 0 38 38" {...hidden}>
      <Defs>
        <LinearGradient id="total" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={draw.total[0]} />
          <Stop offset="1" stopColor={draw.total[1]} />
        </LinearGradient>
      </Defs>
      <Rect x="6" y="5" width="26" height="29" rx="6" fill="url(#total)" />
      <Rect x="13" y="2.5" width="12" height="6.5" rx="3" fill={draw.yellow[1]} />
      <Path d="M12 16h14M12 22h14M12 28h8" stroke={draw.white} strokeWidth="2.6" strokeLinecap="round" />
    </Svg>
  );
}

/** Beside a mark that is the highest in the class. */
export function TopStar({ size = 14 }: { size?: number }) {
  const { star } = useFamilyTheme().sky.exams;
  return (
    <Svg width={size} height={size} viewBox="0 0 16 16" {...hidden}>
      <Path d="m8 1.300 2 4.200 4.600.6-3.400 3.200.9 4.600L8 11.700l-4.100 2.200.9-4.600L1.400 6.100 6 5.500Z" fill={star} stroke={star} strokeWidth="1" strokeLinejoin="round" />
    </Svg>
  );
}

/** A paper that is over. */
export function DoneTick({ size = 40 }: { size?: number }) {
  const { sky } = useFamilyTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" {...hidden}>
      <Circle cx="20" cy="20" r="14" fill={sky.exams.tick} />
      <Path d="m13.800 20.400 4.200 4.200 8.200-8.800" stroke={sky.white} strokeWidth="2.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** A plain school badge, for a school that has not added its logo. */
export function Crest({ color, size = 38 }: { color: string; size?: number }) {
  const { sky } = useFamilyTheme();
  return (
    <Svg width={size} height={(size * 44) / 40} viewBox="0 0 40 44" {...hidden}>
      <Path d="M20 1.500 37 7v15q0 14-17 20.500Q3 36 3 22V7Z" fill={color} />
      <Path d="M20 15q-4.500-3.500-10-3v14q5.500-.5 10 3 4.500-3.500 10-3V12q-5.500-.5-10 3Z" fill={sky.white} />
      <Path d="M20 15v14" stroke={color} strokeWidth="1.6" />
    </Svg>
  );
}

/** Where a photo goes when the school has none. */
export function NoPhoto({ width = 84, height = 100 }: { width?: number; height?: number }) {
  const { paper } = useFamilyTheme().sky.exams;
  return (
    <Svg width={width} height={height} viewBox="0 0 84 100" {...hidden}>
      <Circle cx="42" cy="42" r="16" fill={paper.photoFg} />
      <Path d="M12 100q0-34 30-34t30 34Z" fill={paper.photoFg} />
    </Svg>
  );
}
