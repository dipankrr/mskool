import { describe, expect, it } from "vitest";

import { datesBetween } from "./calendar-tools";
import { PersonDays, dayRule, fingerprint, leaveDays, prorated, totalsOf, type Calendar, type Leave, type LeaveType, type Mark, type Person } from "./staff-attendance-maths";

/** The sample school of docs/design/staff-pay-rules.md: November 2026, today Thu 3 Dec. */
const SIX = [false, true, true, true, true, true, true];
const holidays = new Map<string, string | null>([
  ...datesBetween("2026-11-09", "2026-11-14").map((d) => [d, "Diwali break"] as const),
  ["2026-11-24", "Guru Nanak Jayanti"],
]);
const changes = new Map([
  ...["2026-11-12", "2026-11-13", "2026-11-14"].map((d) => [`${d}|office`, { working: true, name: null }] as const),
]);
const cal: Calendar = {
  startsOn: "2026-11-01",
  today: "2026-12-03",
  holidays,
  changes,
  weeks: { teaching: [{ from: "2000-01-01", weekdays: SIX }], office: [{ from: "2000-01-01", weekdays: SIX }] },
};
const casual: LeaveType = { id: "casual", name: "Casual", kind: "normal", daysPerYear: 10, halfDays: true, everyDay: false, carryLimit: 0 };
const sick: LeaveType = { ...casual, id: "sick", name: "Sick", daysPerYear: 8 };
const long: LeaveType = { ...casual, id: "maternity", name: "Maternity", daysPerYear: 182, halfDays: false, everyDay: true };
const comp: LeaveType = { ...casual, id: "comp", name: "Day off earned", kind: "earned", daysPerYear: null };
const unpaid: LeaveType = { ...casual, id: "unpaid", name: "Unpaid", kind: "unpaid", daysPerYear: null };
const TYPES = [casual, sick, long, comp, unpaid];

const leave = (typeId: string, from: string, to = from, over: Partial<Leave> = {}): Leave => ({ id: `${typeId}-${from}`, typeId, from, to, half: null, daysOff: "none", ...over });
const person = (over: Partial<Person> = {}, marks: Record<string, Mark> = {}): Person => ({
  staffId: "p", joinedOn: "2021-06-01", leftOn: null, teaches: true, profiles: [], leaves: [], balances: [], ...over,
  marks: new Map(Object.entries(marks)),
});
const days = (p: Person, c = cal, types = TYPES) => new PersonDays(c, p, types);
const november = datesBetween("2026-11-01", "2026-11-30");
/** Present on every working day, then the exceptions. */
const allIn = (over: Partial<Person> = {}, extra: Record<string, Mark> = {}) => {
  const p = person(over);
  const marks = Object.fromEntries(november.filter((d) => ["unmarked"].includes(days(p).state(d).kind)).map((d) => [d, { status: "present" } as Mark]));
  return person(over, { ...marks, ...extra });
};

describe("which days are working days", () => {
  it("teaching staff had 18 working days less the training Saturday, office staff 21", () => {
    const open = (g: "teaching" | "office") => november.filter((d) => !dayRule(cal, g, d).off).length;
    expect([open("teaching"), open("office")]).toEqual([18, 21]);
  });
  it("a staff change beats a holiday, a holiday beats their own week, their own week beats the group's (C11)", () => {
    const guard = [true, true, true, false, true, true, true];
    expect(dayRule(cal, "office", "2026-11-12")).toMatchObject({ off: false, why: "change", name: "Diwali break" });
    expect(dayRule(cal, "teaching", "2026-11-12", guard)).toMatchObject({ off: true, why: "holiday" });
    expect(dayRule(cal, "office", "2026-11-18", guard)).toMatchObject({ off: true, why: "own_week" });
    expect(dayRule(cal, "office", "2026-11-15", guard)).toMatchObject({ off: false, why: "own_week" });
    expect(dayRule(cal, "office", "2026-11-15")).toMatchObject({ off: true, why: "group_week" });
  });
  it("a new working week leaves the days before it alone", () => {
    const five = [false, true, true, true, true, true, false];
    const c = { ...cal, weeks: { ...cal.weeks, office: [{ from: "2026-12-01", weekdays: five }, ...cal.weeks.office] } };
    expect([dayRule(c, "office", "2026-11-21").off, dayRule(c, "office", "2026-12-05").off]).toEqual([false, true]);
  });
});

describe("one day", () => {
  it("is blank before joining, after leaving and before attendance began, never absent", () => {
    const p = days(person({ joinedOn: "2026-11-16", leftOn: "2026-11-20" }));
    expect(["2026-10-30", "2026-11-05", "2026-11-18", "2026-11-23"].map((d) => p.state(d).kind)).toEqual(["out", "out", "unmarked", "out"]);
  });
  it("a holiday added after marking hides the mark, and taking it away brings it back (C8, C9)", () => {
    const p = person({}, { "2026-11-25": { status: "absent" } });
    const late = { ...cal, holidays: new Map([...holidays, ["2026-11-25", "Rain"]]) };
    expect([days(p).state("2026-11-25").kind, days(p, late).state("2026-11-25").kind]).toEqual(["absent", "off"]);
    expect(days(person(), cal).state("2026-11-25").kind).toBe("unmarked");
  });
  it("someone who turns up on leave gets the day back (A4)", () => {
    const l = leave("casual", "2026-11-25", "2026-11-27");
    const p = days(person({ leaves: [l] }, { "2026-11-26": { status: "present" } }));
    expect(p.state("2026-11-26").kind).toBe("present");
    expect(p.balance("casual", 2026)).toMatchObject({ used: 2, left: 8 });
  });
  it("work on a day off only counts on a day off, and is plain work if the day becomes a working one", () => {
    const p = person({ teaches: false }, { "2026-11-15": { status: "worked_off", choice: "off" } });
    expect(days(p).state("2026-11-15")).toEqual({ kind: "worked_off", choice: "off" });
    const open = { ...cal, changes: new Map([...changes, ["2026-11-15|office", { working: true, name: null }]]) };
    expect(days(p, open).state("2026-11-15").kind).toBe("present");
    expect(days(p).balance("comp", 2026).left).toBe(1);
    expect(days(p, open).balance("comp", 2026).left).toBe(0);
  });
  it("two screens can tell whether they saw the same day", () => {
    expect(fingerprint({ kind: "late", minutes: 10 })).not.toBe(fingerprint({ kind: "late", minutes: 20 }));
    expect(fingerprint({ kind: "leave", typeId: "a", paid: 1 })).toBe(fingerprint({ kind: "leave", typeId: "a", paid: 0 }));
  });
});

describe("leave", () => {
  it("uses the paid days first, oldest day first (L2)", () => {
    const l = leave("sick", "2026-11-23", "2026-11-26");
    const p = days(person({ leaves: [l], balances: [{ typeId: "sick", year: 2026, takenBefore: 6, allowance: null }] }));
    // The 24th was a holiday, so it is three days: two paid, one not.
    expect(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26"].map((d) => [p.state(d).kind, p.state(d).paid])).toEqual([["leave", 1], ["off", undefined], ["leave", 1], ["leave", 0]]);
    expect(p.balance("sick", 2026)).toEqual({ total: 8, used: 8, left: 0, unpaid: 1 });
  });
  it("splits a day when only half a paid day is left", () => {
    const p = days(person({ leaves: [leave("sick", "2026-11-23")], balances: [{ typeId: "sick", year: 2026, takenBefore: 7.5, allowance: null }] }));
    expect(p.state("2026-11-23")).toMatchObject({ days: 1, paid: 0.5 });
  });
  it("skips days off, or counts the ones inside, or counts them all (L3, L9)", () => {
    const p = person();
    const n = (daysOff: Leave["daysOff"], from: string, to: string) => leaveDays(cal, p, { from, to, half: null, daysOff }).length;
    expect([n("none", "2026-11-21", "2026-11-23"), n("inside", "2026-11-21", "2026-11-23"), n("inside", "2026-11-20", "2026-11-22")]).toEqual([2, 3, 2]);
    expect(n("all", "2026-11-20", "2026-11-22")).toBe(3);
  });
  it("a leave across April uses each year's own days (L5)", () => {
    const c = { ...cal, today: "2027-04-30" };
    const p = days(person({ leaves: [leave("casual", "2027-03-30", "2027-04-02")], balances: [{ typeId: "casual", year: 2026, takenBefore: 9, allowance: null }] }), c);
    expect(p.balance("casual", 2026)).toMatchObject({ left: 0, unpaid: 1 });
    expect(p.balance("casual", 2027)).toMatchObject({ used: 2, left: 8 });
  });
  it("carries unused days up to the limit (L12)", () => {
    const carry = { ...casual, carryLimit: 5 };
    const p = days(person({ balances: [{ typeId: "casual", year: 2026, takenBefore: 7, allowance: null }] }), { ...cal, today: "2027-05-01" }, [carry]);
    expect(p.balance("casual", 2027)).toMatchObject({ total: 13, left: 13 });
  });
  it("gives fewer days to someone who joins part-way, to a half day (L6)", () => {
    expect([prorated(10, "2026-11-16", 2026), prorated(8, "2026-11-16", 2026), prorated(10, "2021-06-01", 2026), prorated(12, "2027-03-05", 2026)]).toEqual([4, 3.5, 10, 1]);
  });
  it("a half day is half a day worked", () => {
    const p = days(person({ leaves: [leave("unpaid", "2026-11-19", "2026-11-19", { half: "second" })] }));
    expect(p.state("2026-11-19")).toMatchObject({ kind: "half", half: "second", days: 0.5, paid: 0 });
    expect(totalsOf([p.state("2026-11-19")])).toMatchObject({ worked: 0.5, leave: 0, unpaid: 0.5 });
  });
});

it("the sample month adds up", () => {
  const month = (p: Person) => totalsOf(november.map((d) => days(p).state(d)));
  expect(month(allIn())).toEqual({ worked: 18, leave: 0, unpaid: 0, late: 0, unmarked: 0 });
  const arjun = allIn({}, { "2026-11-17": { status: "absent" }, "2026-11-18": { status: "absent" }, "2026-11-03": { status: "late", minutes: 15 } });
  expect(month(arjun)).toEqual({ worked: 16, leave: 0, unpaid: 2, late: 1, unmarked: 0 });
  const bimal = allIn({ teaches: false }, { "2026-11-09": { status: "worked_off", choice: "pay" }, "2026-11-15": { status: "worked_off", choice: "pay" } });
  expect(month(bimal).worked).toBe(23);
  expect(month(allIn({ joinedOn: "2026-11-16" })).worked).toBe(12);
  expect(month(allIn({ leftOn: "2026-11-20" })).worked).toBe(11);
});
