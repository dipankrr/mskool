import { Image, StyleSheet } from "react-native";
import Svg, { Circle, Ellipse, G, Path, Rect } from "react-native-svg";

import type { NoticeTag } from "../lib/notices";
import { useFamilyTheme } from "../theme";

/** The notice board's drawings. Decorative: the words beside them say the same. */

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

/** Fine fibres over the felt: one small tile, repeated by the phone. */
export function Fibres() {
  return <Image source={require("./felt.png")} resizeMode="repeat" style={[StyleSheet.absoluteFill, styles.fill]} {...hidden} />;
}

/** A pin seen from the front, in the colour of what the notice is about. */
export function Pin({ tag, size = 24 }: { tag: NoticeTag; size?: number }) {
  const { notices } = useFamilyTheme().sky;
  const c = notices.pin[tag];
  return (
    <Svg width={size} height={(size * 28) / 24} viewBox="0 0 24 28" {...hidden}>
      <Ellipse cx={14} cy={17.500} rx={9} ry={8} fill={notices.pinShade} />
      <Circle cx={12} cy={12} r={9.500} fill={c.dark} />
      <Circle cx={11.700} cy={11.300} r={8.700} fill={c.main} />
      <Circle cx={11.200} cy={10.300} r={5.400} fill={c.dark} opacity={0.35} />
      <Circle cx={11} cy={9.800} r={5} fill={c.main} />
      <Path d="M7.400 9.600a3.800 3.800 0 0 1 3.200-3.500" stroke={c.light} strokeWidth={1.900} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

/** A pinned paper, for a notice in a list of other things. */
export function PinnedPaper({ tag = "exams", size = 42 }: { tag?: NoticeTag; size?: number }) {
  const { sky } = useFamilyTheme();
  const c = sky.notices;
  return (
    <Svg width={size} height={size} viewBox="0 0 42 42" {...hidden}>
      <Rect x={2} y={2} width={38} height={38} rx={11} fill={c.felt.bg} />
      <G transform="rotate(-3 21 22)">
        <Rect x={10} y={10} width={23} height={25} rx={3} fill={c.pinShade} />
        <Rect x={9.500} y={9} width={23} height={25} rx={3} fill={c.paper.bg} />
        <Path d="M14 20h14M14 24.500h14M14 29h8" stroke={sky.calendarPage.edge} strokeWidth={2.200} strokeLinecap="round" />
      </G>
      <Circle cx={21} cy={11} r={4.600} fill={c.pin[tag].dark} />
      <Circle cx={20.800} cy={10.600} r={3.900} fill={c.pin[tag].main} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%" },
});
