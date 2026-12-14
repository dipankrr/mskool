import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";

import { stuckAt, type SideLabel } from "../roster-logic";
import { CLASS_WIDTH, SECTION_WIDTH, SideCell, SideText } from "./row";

/** One class or section: where its rows are, its name, and the room the name takes. */
export type LabelBlock = {
  key: string;
  top: number;
  bottom: number;
  name: SideLabel;
  label: number;
};

type Side = { kind: "class" | "section"; left: number; blocks: readonly LabelBlock[] };

/**
 * The names printed on the side columns, over as many rows as they need. They lie
 * inside the list, so they scroll exactly with the rows.
 */
export function SideNames({ kind, left, blocks }: Side) {
  const width = kind === "class" ? CLASS_WIDTH : SECTION_WIDTH;
  return (
    <>
      {blocks.map((block) => (
        <View
          key={block.key}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.name, { top: block.top, left, width, height: block.label }]}
        >
          <SideText kind={kind} label={block.name} height={block.label} />
        </View>
      ))}
    </>
  );
}

/**
 * Keeps a block's name on screen while its rows scroll under it: the same cell, held
 * at the line the rows disappear under, until the next block pushes it out.
 */
export function StuckName({
  kind,
  left,
  blocks,
  scroll,
  from,
  top,
}: Side & {
  scroll: SharedValue<number>;
  /** The scroll at which the first row meets the line. */
  from: number;
  top: number;
}) {
  const [index, setIndex] = useState<number | null>(null);
  // Only the numbers cross to the UI thread.
  const spans = blocks.map((block) => ({
    top: block.top,
    bottom: block.bottom,
    label: block.label,
  }));

  useAnimatedReaction(
    () => stuckAt(spans, scroll.get() - from)?.index ?? null,
    (now, before) => {
      if (now !== before) runOnJS(setIndex)(now);
    },
    [blocks, from],
  );
  const slide = useAnimatedStyle(() => {
    const at = stuckAt(spans, scroll.get() - from);
    return { opacity: at ? 1 : 0, transform: [{ translateY: at?.push ?? 0 }] };
  }, [blocks, from]);

  const block = index === null ? undefined : blocks[index];
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.stuck, { top, left }, slide]}
    >
      {block ? <SideCell kind={kind} label={block.name} height={block.label} /> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  name: { position: "absolute", alignItems: "center", justifyContent: "center" },
  stuck: { position: "absolute", overflow: "hidden" },
});
