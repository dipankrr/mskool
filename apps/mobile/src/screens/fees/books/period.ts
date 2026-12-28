/** Which days Payments and the Ledger show: one day, one month ("2026-12"), or the session. */
export type Period = "today" | "session" | (string & {});

type Session = { startDate: string; endDate: string };

/** The session's months up to now, newest first: a month still to come has nothing in it. */
export function monthsOf(session: Session, today: string): string[] {
  const last = (today < session.endDate ? today : session.endDate).slice(0, 7);
  const months: string[] = [];
  let [year, month] = session.startDate.split("-").map(Number) as [number, number];
  for (let i = 0; i < 24; i += 1) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    if (key > last) break;
    months.unshift(key);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/** This month while the session runs; a finished one opens whole. */
export const firstPeriod = (session: Session, today: string): Period =>
  today >= session.startDate && today <= session.endDate ? today.slice(0, 7) : "session";

/** The first and last day to ask the server for. */
export function rangeOf(period: Period, today: string): { from?: string; to?: string } {
  if (period === "session") return {};
  if (period === "today") return { from: today, to: today };
  const [year, month] = period.split("-").map(Number) as [number, number];
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${period}-01`, to: `${period}-${String(days).padStart(2, "0")}` };
}
