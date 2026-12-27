/** Rows newest first, put together by the day they came. */
export function byDay<T>(items: readonly T[], dayOf: (item: T) => string): { day: string; rows: T[] }[] {
  const days: { day: string; rows: T[] }[] = [];
  for (const item of items) {
    const day = dayOf(item);
    const last = days.at(-1);
    if (last?.day === day) last.rows.push(item);
    else days.push({ day, rows: [item] });
  }
  return days;
}

/** Came after the inbox was last opened. */
export function isNewer(updatedAt: string, seenAt: string | null): boolean {
  if (!seenAt) return true;
  return new Date(updatedAt).getTime() > new Date(seenAt).getTime();
}
