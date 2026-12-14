import { useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";

import { stuckAt, type Block } from "../roster-logic";

/**
 * Keeps a block's label on screen while its rows scroll under it. FlatList can't
 * stretch one cell over many rows, so this lies over the list at the line the rows
 * disappear under, and the next block's label pushes it out.
 */
export function StuckLabel<Row>({
  blocks,
  scroll,
  from,
  top,
  left,
  right,
  height,
  children,
}: {
  blocks: readonly Block<Row>[];
  scroll: SharedValue<number>;
  /** The scroll at which the first row meets the line. */
  from: number;
  top: number;
  left: number;
  right?: number;
  height: number;
  children: (row: Row) => ReactNode;
}) {
  const [index, setIndex] = useState<number | null>(null);
  // Only the numbers cross to the UI thread, not the students.
  const spans = blocks.map((block) => ({ top: block.top, bottom: block.bottom }));

  useAnimatedReaction(
    () => stuckAt(spans, scroll.get() - from, height)?.index ?? null,
    (now, before) => {
      if (now !== before) runOnJS(setIndex)(now);
    },
    [blocks, from, height],
  );
  const slide = useAnimatedStyle(() => {
    const at = stuckAt(spans, scroll.get() - from, height);
    return { opacity: at ? 1 : 0, transform: [{ translateY: at?.push ?? 0 }] };
  }, [blocks, from, height]);

  const block = index === null ? undefined : blocks[index];
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.label, { top, left, right, height }, slide]}
    >
      {block ? children(block.row) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  label: { position: "absolute", overflow: "hidden" },
});
