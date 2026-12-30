/**
 * Runs a list in groups, each group all or none. A group that fails is tried in
 * halves, down to the one item it stops at, which goes to `failed` with its
 * reason. Groups run one after another in the list's own order.
 */
export async function inHalves<T>(
  items: T[],
  size: number,
  run: (group: T[]) => Promise<void>,
  failed: (item: T, error: unknown) => unknown,
): Promise<void> {
  const queue: T[][] = [];
  for (let i = 0; i < items.length; i += size) queue.push(items.slice(i, i + size));
  for (let group = queue.shift(); group; group = queue.shift()) {
    try {
      await run(group);
    } catch (error) {
      const [only] = group;
      if (group.length === 1 && only !== undefined) {
        failed(only, error);
        continue;
      }
      const half = Math.ceil(group.length / 2);
      queue.unshift(group.slice(0, half), group.slice(half));
    }
  }
}

/** A place in the list that was not saved, and why. The API words the reason. */
export type NotSaved = { index: number; error: unknown };

/**
 * The same for saves that have a one-by-one form too: groups go through
 * `together`, and what is left alone goes through `one`. So `together` may refuse
 * anything out of the ordinary, and the one-by-one save gives the answer and the words.
 * Returns the places in the list that failed, with why.
 */
export async function togetherOrOne<T>(
  items: readonly T[],
  size: number,
  together: (group: T[]) => Promise<void>,
  one: (item: T) => Promise<unknown>,
): Promise<NotSaved[]> {
  const failed: NotSaved[] = [];
  await inHalves(
    items.map((item, index) => ({ item, index })),
    size,
    async (group) => {
      if (group.length === 1) await one(group[0]!.item);
      else await together(group.map((g) => g.item));
    },
    ({ index }, error) => failed.push({ index, error }),
  );
  return failed.sort((a, b) => a.index - b.index);
}
