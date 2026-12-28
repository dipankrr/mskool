/** Which fees are columns on the already-paid sheet. */
export type Column = { key: string; headId: string; head: string; month: string | null; ahead: boolean; dueDate: string };

/** The month a fee belongs to: a one-time or term fee goes with the month it falls due. */
const monthOf = (c: Column) => c.month ?? c.dueDate.slice(0, 7);

/**
 * The columns on the sheet: everything due by now, and the months ahead that were
 * asked for or paid, with the one-time and term fees that fall due by then. Before a
 * session starts nothing is due yet, so its first month shows: admission fees are
 * often taken in March.
 */
export function shownColumns(every: Column[], marked: Set<string>, extra: string[]): Column[] {
  const first = every.length > 0 && every.every((c) => c.ahead) ? every.map(monthOf).sort()[0]! : "";
  const last = every.reduce((far, c) => (c.ahead && c.month && marked.has(c.key) && c.month > far ? c.month : far), [first, ...extra].sort().at(-1)!);
  return every.filter((c) => !c.ahead || monthOf(c) <= last || marked.has(c.key));
}

/** The next month that has a fee not on the sheet yet. */
export function nextMonthOf(every: Column[], shown: Column[]): string | null {
  return every.filter((c) => !shown.includes(c)).map(monthOf).sort()[0] ?? null;
}
