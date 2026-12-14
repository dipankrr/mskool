import { useRef } from "react";
import { Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";

/** Full-screen photos, one to a page, opened at `start`. The page it is on comes back through `onIndex`. */
export function PhotoPager({
  photos,
  start,
  onIndex,
}: {
  photos: { id: string; url: string }[];
  start: number;
  onIndex: (index: number) => void;
}) {
  const { width, height } = useWindowDimensions();
  const ref = useRef<ScrollView>(null);
  const placed = useRef(false);
  return (
    <ScrollView
      ref={ref}
      horizontal
      pagingEnabled
      contentOffset={{ x: start * width, y: 0 }}
      // A browser ignores `contentOffset`, and never says when a swipe has settled.
      onLayout={() => {
        if (Platform.OS !== "web" || placed.current) return;
        placed.current = true;
        ref.current?.scrollTo({ x: start * width, animated: false });
      }}
      onScroll={(e) => onIndex(Math.min(photos.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width))))}
      scrollEventThrottle={32}
      showsHorizontalScrollIndicator={false}
    >
      {photos.map((p) => (
        <View key={p.id} style={{ width, height }}>
          <Image source={{ uri: p.url }} cachePolicy="disk" recyclingKey={p.id} style={{ flex: 1 }} contentFit="contain" />
        </View>
      ))}
    </ScrollView>
  );
}
