import { StyleSheet, View } from "react-native";

/** The small square that ties a figure to its colour in the ring and the bars. */
export function Dot({ color }: { color: string }) {
  return <View style={[styles.dot, { backgroundColor: color }]} />;
}

const styles = StyleSheet.create({
  dot: { width: 9, height: 9, borderRadius: 3 },
});
