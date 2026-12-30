/** Runs `job` for each item, `lanes` at a time, starting them in order. A job handles its own errors. */
export async function inLanes<T>(items: readonly T[], lanes: number, job: (item: T) => Promise<void>): Promise<void> {
  const left = [...items];
  const lane = async () => {
    for (let item = left.shift(); item !== undefined; item = left.shift()) await job(item);
  };
  await Promise.all(Array.from({ length: Math.min(lanes, items.length) }, lane));
}
