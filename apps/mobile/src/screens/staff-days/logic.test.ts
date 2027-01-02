import { hereWords } from "./here-card";
import type { DayPerson, Due, LeaveType, MyDay } from "./data";
import { draftOf, dueFrom, dueText, firstDraft, firstType, isChange, otherDays, plusMinutes, readDays, sharedStarts, sortCheckIns, tally, weekText } from "./logic";

jest.mock("./use-check-in", () => ({ useCheckIn: jest.fn() }));
jest.mock("../../lib/auth", () => ({ authClient: {} }));
jest.mock("../../lib/trpc", () => ({ trpc: {} }));
jest.mock("@react-native-async-storage/async-storage", () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"));

const type = (id: string, over: Partial<LeaveType> = {}): LeaveType => ({ id, name: id, kind: "normal", daysPerYear: 10, halfDays: true, everyDay: false, carryLimit: 0, archived: false, ...over });

describe("marking a day", () => {
  it("starts with everyone present, except someone whose record says they are away", () => {
    expect(firstDraft({ state: { kind: "unmarked" }, recordSaysAway: false })).toEqual({ kind: "present" });
    expect(firstDraft({ state: { kind: "unmarked" }, recordSaysAway: true })).toBeNull();
  });
  it("saves only what is different", () => {
    expect(isChange({ kind: "present" }, { kind: "present" })).toBe(false);
    expect(isChange({ kind: "unmarked" }, { kind: "present" })).toBe(true);
    expect(isChange({ kind: "late", minutes: 10 }, { kind: "late", minutes: 20 })).toBe(true);
    expect(draftOf({ kind: "off" })).toBeNull();
  });
  it("picks a leave type with enough days, so nobody goes unpaid by a default", () => {
    const types = [type("Casual"), type("Sick")];
    expect(firstType(types, [{ typeId: "Casual", days: 0 }, { typeId: "Sick", days: 3 }], false)).toBe("Sick");
    expect(firstType(types, [{ typeId: "Casual", days: 0.5 }, { typeId: "Sick", days: 3 }], true)).toBe("Casual");
  });
  it("counts who is in and out", () => {
    const n = tally([{ kind: "present" }, { kind: "late", minutes: null }, { kind: "on_duty" }, { kind: "absent" }, null]);
    expect([n.in, n.out, n.none]).toEqual([3, 1, 1]);
  });
  it("reads whole and half days, and nothing else", () => {
    expect([readDays("2"), readDays("1½"), readDays(""), readDays("1.3"), readDays("x")]).toEqual([2, 1.5, "", null, null]);
  });
  it("says a working week in words", () => {
    expect(weekText([false, true, true, true, true, true, true])).toBe("Mon to Sat");
  });
});

describe("a day staff check in on their phones", () => {
  it("puts everyone in one list only", () => {
    const p = (kind: string, state?: string, reasons: string[] = []) => ({ state: { kind }, checkIn: state ? { state, reasons } : null }) as unknown as DayPerson;
    const s = sortCheckIns([p("unmarked", "waiting", ["far"]), p("unmarked", "waiting"), p("unmarked", "refused"), p("present", "counted"), p("absent"), p("leave")]);
    expect([s.odd, s.right, s.notIn, s.in, s.out].map((x) => x.length)).toEqual([1, 1, 1, 1, 2]);
  });
});

describe("the card on their own Home", () => {
  const checkIn = { way: "auto", startsAt: "09:00", startsFrom: "group", spareMinutes: 10 } as const;
  const day = (over: Partial<MyDay>) => ({ state: { kind: "unmarked" }, latest: null, checkIn, leaveName: null, off: { off: false, name: null }, ...over }) as MyDay;
  const tap = (state: string, refusal: string | null = null) => ({ id: "x", at: "2026-12-14T03:12:00Z", state, refusal, distance: 20, reasons: [], note: null }) as unknown as MyDay["latest"];

  it("asks while nothing is marked, and turns late after the spare minutes", () => {
    expect(hereWords(day({}), "09:10")).toMatchObject({ look: "ask", button: expect.any(String) });
    expect(hereWords(day({}), "09:11")).toMatchObject({ look: "late", button: expect.any(String) });
  });
  it("says why when the time isn't the one everyone has", () => {
    const sub = (startsFrom: "group" | "own" | "timetable", now: string) => hereWords(day({ checkIn: { ...checkIn, startsFrom } }), now).sub;
    expect(sub("group", "08:30")).toBe("The day starts at 9:00 am");
    expect(sub("timetable", "08:30")).toBe("Starts 9:00 am, from the timetable");
    expect(sub("own", "08:30")).toBe("Starts 9:00 am, your own time");
    expect(sub("own", "09:30")).toBe("Started 9:00 am, your own time");
  });
  it("says when a late person was due, when that was kept", () => {
    const late = { state: { kind: "late", minutes: 12 } } as const;
    const latest = tap("counted")!;
    expect(hereWords(day({ ...late, latest: { ...latest, due: { at: "08:30", from: "group" } } }), "09:30").sub).toBe("12 minutes late, due 8:30 am. Checked in at 8:42 am");
    expect(hereWords(day({ ...late, latest: { ...latest, due: null } }), "09:30").sub).toBe("12 minutes late. Checked in at 8:42 am");
  });
  it("shows an answer with no button once the day is settled", () => {
    expect(hereWords(day({ state: { kind: "present" }, latest: tap("counted") }), "09:30").button).toBeNull();
    expect(hereWords(day({ latest: tap("waiting") }), "09:30")).toMatchObject({ look: "wait", button: null });
    expect(hereWords(day({ state: { kind: "absent" } }), "09:30").button).toBeNull();
  });
  it("lets someone the office said no to try again, and says why", () => {
    const w = hereWords(day({ latest: tap("refused", "Not at school") }), "09:30");
    expect(w.look).toBe("bad");
    expect(w.sub).toContain("Not at school");
    expect(w.button).toBeTruthy();
  });
  it("still lets them check in on leave or a day off", () => {
    expect(hereWords(day({ state: { kind: "leave" }, leaveName: "Casual" }), "09:30").button).toBeTruthy();
    expect(hereWords(day({ state: { kind: "off" }, off: { off: true, name: "Diwali" } }), "09:30").button).toBeTruthy();
  });
  it("adds minutes to a time", () => {
    expect(plusMinutes("09:55", 10)).toBe("10:05");
  });
});

describe("start times", () => {
  /** Sunday first. */
  const week = (...xs: (string | null)[]) => xs.map((x): Due | null => (x ? { at: x.slice(1), from: ({ o: "own", t: "timetable", g: "group" } as const)[x[0] as "o" | "t" | "g"] } : null));

  it("says the days that differ from the usual time", () => {
    expect(otherDays([null, null, null, null, null, null, null], "09:00")).toBe("Same every day");
    expect(otherDays([null, "09:00", null, null, null, null, "07:30"], "09:00")).toBe("Sat 7:30 am");
    expect(otherDays(["08:00", null, "10:30", "10:30", null, null, "07:30"], "09:00")).toBe("Tue and Wed 10:30 am, Sat 7:30 am, Sun 8:00 am");
  });
  it("says someone's week in one line, and where it comes from", () => {
    const shift = week(null, "t06:30", "t06:30", "t06:30", "t06:30", "t06:30", "t06:30");
    expect([dueText(shift), dueFrom(shift)]).toEqual(["6:30 am", "From the timetable"]);
    const mixed = week(null, "t06:30", "o10:30", "o10:30", "t06:30", "t06:30", "t06:30");
    expect([dueText(mixed), dueFrom(mixed)]).toEqual(["6:30 am, Tue and Wed 10:30 am", "Own time and timetable"]);
    const three = week("g09:00", "t06:30", "o10:30", null, null, null, null);
    expect(dueFrom(three)).toBe("Own time, timetable and school's time");
    expect([dueText(week(null, null, null, null, null, null, null)), dueFrom(week(null))]).toEqual(["No working days", null]);
  });
  it("fills the sheet only with times everyone ticked already has", () => {
    const own = [null, "09:45", null, null, null, null, null];
    expect(sharedStarts([{ starts: own }, { starts: [...own] }])).toEqual(own);
    expect(sharedStarts([{ starts: own }, { starts: null }])).toBeNull();
    expect(sharedStarts([{ starts: null }])).toBeNull();
  });
});
