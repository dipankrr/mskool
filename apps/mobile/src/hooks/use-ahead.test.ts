import { act, renderHook } from "@testing-library/react-native";

import { useAhead } from "./use-ahead";

const held = () => {
  let finish: () => void = () => undefined;
  const work = new Promise<void>((resolve) => (finish = resolve));
  return { work, finish };
};

describe("useAhead", () => {
  it("shows the pick while it saves, then the saved value", async () => {
    const { result, rerender } = await renderHook(({ saved }: { saved: { radius: number; way: string } }) => useAhead(saved), { initialProps: { saved: { radius: 150, way: "auto" } } });
    const { work, finish } = held();
    let done: Promise<unknown> = Promise.resolve();
    await act(async () => {
      done = result.current.showWhile({ radius: 300 }, work);
    });
    expect(result.current.shown).toEqual({ radius: 300, way: "auto" });
    await rerender({ saved: { radius: 300, way: "auto" } });
    await act(async () => {
      finish();
      await done;
    });
    expect(result.current.shown.radius).toBe(300);
  });

  it("goes back when the save didn't go through", async () => {
    const { result } = await renderHook(() => useAhead({ radius: 150 }));
    await act(async () => {
      await result.current.showWhile({ radius: 300 }, Promise.reject(new Error("no network"))).catch(() => undefined);
    });
    expect(result.current.shown.radius).toBe(150);
  });
});
