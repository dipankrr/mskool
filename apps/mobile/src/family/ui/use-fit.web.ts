import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import type { Text } from "react-native";

/** Sets one line smaller until it fits, down to `floor` of its size. */
function fit(node: HTMLElement, size: number, floor: number) {
  node.style.fontSize = `${size}px`;
  let next = size;
  // Letter spacing doesn't shrink with the size, so the first try can miss by a little.
  for (let i = 0; i < 3 && node.scrollWidth > node.clientWidth && next > size * floor; i++) {
    next = Math.max(size * floor, Math.floor((next * node.clientWidth) / node.scrollWidth));
    node.style.fontSize = `${next}px`;
  }
}

/** `adjustsFontSizeToFit` for the browser, which has none and would cut the word short. */
export function useFit(on: boolean, size: number, floor: number): RefObject<Text | null> | undefined {
  const ref = useRef<Text | null>(null);
  // After every render: the words, the size or the room may have changed.
  useLayoutEffect(() => {
    if (on && ref.current) fit(ref.current as unknown as HTMLElement, size, floor);
  });
  useEffect(() => {
    const room = (ref.current as unknown as HTMLElement | null)?.parentElement;
    if (!on || !room) return;
    const again = () => ref.current && fit(ref.current as unknown as HTMLElement, size, floor);
    const watch = new ResizeObserver(again);
    watch.observe(room);
    void document.fonts.ready.then(again);
    return () => watch.disconnect();
  }, [on, size, floor]);
  return on ? ref : undefined;
}
