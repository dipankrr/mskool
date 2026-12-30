/**
 * Runs a list in groups, each group all or none. A group that fails is tried in
 * halves, down to the one item it stops at, which goes to `failed` with its
 * reason. Groups run one after another in the list's own order.
 */
export async function inHalves<T>(
  items: T[],
  size: number,
  run: (group: T[]) => Promise<void>,
  failed: (item: T, error: unknown) => void,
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
