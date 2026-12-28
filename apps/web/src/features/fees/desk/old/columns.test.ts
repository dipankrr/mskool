import { describe, expect, it } from "vitest";

import { nextMonthOf, shownColumns, type Column } from "./columns";

const col = (key: string, month: string | null, dueDate: string, ahead: boolean): Column => ({ key, headId: key, head: key, month, ahead, dueDate });
const keys = (list: Column[]) => list.map((c) => c.key);

describe("columns on the already-paid sheet", () => {
  // 25 March, session from 1 April: nothing is due yet.
  const march = [
    col("admission", null, "2027-04-01", true),
    col("apr", "2027-04", "2027-04-10", true),
    col("may", "2027-05", "2027-05-10", true),
    col("exam2", null, "2027-10-01", true),
    col("oct", "2027-10", "2027-10-10", true),
  ];

  it("before the session starts, shows its first month with the admission fee", () => {
    const shown = shownColumns(march, new Set(), []);
    expect(keys(shown)).toEqual(["admission", "apr"]);
    expect(nextMonthOf(march, shown)).toBe("2027-05");
  });

  it("adding a month brings the term fee that falls due in it", () => {
    const shown = shownColumns(march, new Set(), ["2027-10"]);
    expect(keys(shown)).toEqual(["admission", "apr", "may", "exam2", "oct"]);
    expect(nextMonthOf(march, shown)).toBeNull();
  });

  it("mid-session, only what is due shows until a month is asked for", () => {
    const now = march.map((c) => ({ ...c, ahead: c.dueDate > "2027-05-31" }));
    expect(keys(shownColumns(now, new Set(), []))).toEqual(["admission", "apr", "may"]);
    expect(keys(shownColumns(now, new Set(["exam2"]), []))).toEqual(["admission", "apr", "may", "exam2"]);
  });
});
