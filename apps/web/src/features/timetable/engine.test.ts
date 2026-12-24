import { EMPTY_SETUP, lessonKey, type TimetableDay, type TimetableLesson, type TimetableSetup } from "@repo/contracts/timetable";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Board, keyOf, type Doc } from "@repo/contracts/timetable-board";
import * as edit from "@repo/contracts/timetable-edits";
import { SaveQueue, changedCells } from "@repo/contracts/timetable-save";

const day = (n: number, start = 480): TimetableDay => ({ start, rows: Array.from({ length: n }, () => ({ k: "P" as const, min: 40 })) });
const setup: TimetableSetup = { ...EMPTY_SETUP, timings: [{ id: "t", name: "Senior", days: [...Array(6).fill(day(4)), null] }], sectionTimings: { a: "t", b: "t", c: "t" } };
const L = (ownerId: string, weekday: number, period: number, staffId: string | null, subjectId = "maths", jointId: string | null = null): TimetableLesson => ({ ownerId, weekday, period, staffId, subjectId, label: null, staff2Id: null, jointId });
const doc = (lessons: TimetableLesson[], s = setup): Doc => ({ setup: s, lessons: new Map(lessons.map((l) => [lessonKey(l), l])) });
const board = (d: Doc) => new Board(d, ["a", "b", "c"], "2027-01-04");
const next = (b: Board, d: Doc) => b.with(d);

describe("moving lessons", () => {
  it("swaps two lessons, and refuses when the other teacher is busy", () => {
    const b = board(doc([L("a", 0, 0, "T"), L("a", 0, 1, "U", "art"), L("b", 0, 0, "U", "art")]));
    const held = { ...b.lesson("a|0|0")!, fromKey: "a|0|0" };
    expect(b.fit(held, "a", 0, 1)).toMatchObject({ ok: null, why: "swap_busy", busy: { staffId: "U" } });
    expect(b.fit(held, "a", 0, 2)).toEqual({ ok: "put" });
    const c = board(doc([L("a", 0, 0, "T"), L("a", 0, 1, "U", "art")]));
    const out = next(c, edit.place(c, held, "a", 0, 1));
    expect([out.lesson("a|0|0")?.staffId, out.lesson("a|0|1")?.staffId]).toEqual(["U", "T"]);
  });
  it("a joint lesson moves in both sections, and won't trade with half of another", () => {
    const b = board(doc([L("a", 0, 0, "T", "pe", "J"), L("b", 0, 0, "T", "pe", "J"), L("a", 1, 1, "X"), L("c", 2, 2, "Y", "art", "K"), L("a", 2, 2, "Y", "art", "K")]));
    expect(b.clashes()).toEqual([]);
    const held = { ...b.lesson("a|0|0")!, fromKey: "a|0|0" };
    expect(b.fit(held, "a", 2, 2)).toEqual({ ok: null, why: "shared" });
    const out = next(b, edit.place(b, held, "a", 1, 1));
    expect([out.lesson("a|1|1")?.staffId, out.lesson("b|1|1")?.staffId, out.lesson("a|0|0")?.staffId, out.lesson("b|0|0")]).toEqual(["T", "T", "X", null]);
  });
  it("every fix it offers really ends that clash and makes no other", () => {
    const b = board(doc([L("a", 0, 0, "T"), L("b", 0, 0, "T"), L("a", 0, 1, "U", "art"), L("b", 0, 1, "V", "art"), L("c", 0, 1, "T")]));
    const clash = b.clashes()[0]!;
    const fixes = b.fixes(clash);
    expect(fixes.map((f) => f.kind)).toContain("join");
    for (const f of fixes) expect(next(b, edit.applyFix(b, f)).clashes()).toEqual([]);
  });
});

describe("together", () => {
  const days = { from: "2027-01-04", to: "2027-03-31" };
  it("shares a copy, leaves the sections' own grids alone, and gives them back", () => {
    const b = board(doc([L("a", 0, 0, "T"), L("b", 0, 0, "U")]));
    const { doc: d, id } = edit.putTogether(b, { sectionIds: ["a", "b"], ...days, copyFrom: "a", teachers: { maths: "U" } });
    const g = next(b, d);
    expect(g.owners("2027-02-01")).toEqual([id, "c"]);
    expect(g.lesson(keyOf(id, 0, 0))?.staffId).toBe("U");
    expect(g.clashes()).toEqual([]);
    const back = next(g, edit.separate(g, id));
    expect([...back.doc.lessons.keys()].sort()).toEqual(["a|0|0", "b|0|0"]);
    const kept = next(g, edit.separate(g, id, ["a", "b"]));
    expect(kept.lesson("a|0|0")).toMatchObject({ staffId: "U" });
    expect(kept.lesson("a|0|0")?.jointId).toBe(kept.lesson("b|0|0")?.jointId);
    expect(kept.clashes()).toEqual([]);
  });
  it("a teacher used in the own grid is busy for the dates after", () => {
    const b = board(doc([L("a", 0, 0, "T")]));
    const { doc: d } = edit.putTogether(b, { sectionIds: ["a", "b"], ...days, copyFrom: "b", teachers: {} });
    expect(next(b, d).busy(["T"], "c", 0, 0)).toMatchObject({ staffId: "T", from: "2027-04-01" });
  });
});

describe("timings", () => {
  it("taking out a middle period moves the later lessons up", () => {
    const b = board(doc([L("a", 0, 1, "T"), L("a", 0, 2, "U"), L("a", 1, 2, "V")]));
    const out = next(b, edit.removePeriod(b, { timingId: "t" }, [0], 1));
    expect(out.lesson("a|0|1")?.staffId).toBe("U");
    expect(out.lesson("a|0|2")).toBeNull();
    expect(out.lesson("a|1|2")?.staffId).toBe("V");
    expect(out.slots("a", 0)).toHaveLength(3);
  });
  it("one section's own day: others don't change, and matching the timing again clears it", () => {
    const b = board(doc([]));
    const own = next(b, edit.setOwnDay(b, ["a"], 2, edit.endAfter(day(4), 3)));
    expect([own.slots("a", 2).length, own.slots("b", 2).length, own.hasOwnDay("a", 2)]).toEqual([3, 4, true]);
    const cut = next(own, edit.removePeriod(own, { timingId: "t" }, [2], 0));
    expect([cut.slots("a", 2).length, cut.slots("b", 2).length]).toEqual([3, 3]);
    expect(next(own, edit.setOwnDay(own, ["a"], 2, day(4))).hasOwnDay("a", 2)).toBe(false);
  });
});

describe("saving", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const start = doc([]);
  const one = doc([L("a", 0, 0, "T")]);
  const two = doc([L("a", 0, 0, "T"), L("a", 0, 1, "U")]);

  it("sends only what changed, one at a time", async () => {
    expect(changedCells(one, start)).toEqual([{ ownerId: "a", weekday: 0, period: 0, lesson: null }]);
    let answer: (v: { revision: number; dirty: boolean }) => void = () => {};
    const send = vi.fn((_: unknown) => new Promise<{ revision: number; dirty: boolean }>((r) => (answer = r)));
    const q = new SaveQueue(start, 0, false, send, () => "retry", () => {});
    q.push(one);
    await vi.advanceTimersByTimeAsync(700);
    q.push(two);
    await vi.advanceTimersByTimeAsync(700);
    expect(send).toHaveBeenCalledTimes(1);
    answer({ revision: 1, dirty: true });
    await vi.advanceTimersByTimeAsync(10);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![0]).toMatchObject({ baseRevision: 1, cells: [{ period: 1 }] });
    answer({ revision: 2, dirty: true });
    await vi.advanceTimersByTimeAsync(10);
    expect([q.state, q.pending()]).toEqual(["saved", false]);
  });
  it("a lost reply is retried with the same id before anything newer", async () => {
    const send = vi.fn(async (_: { saveId: string }) => ({ revision: 1, dirty: true }));
    send.mockRejectedValueOnce(new Error("network"));
    const q = new SaveQueue(start, 0, false, send as never, () => "retry", () => {});
    q.push(one);
    await vi.advanceTimersByTimeAsync(700);
    expect(q.state).toBe("offline");
    q.push(two);
    await vi.advanceTimersByTimeAsync(5000);
    expect(send.mock.calls[1]![0].saveId).toBe(send.mock.calls[0]![0].saveId);
    expect(send).toHaveBeenCalledTimes(3);
    expect(q.state).toBe("saved");
  });
  it("stops on a conflict instead of overwriting", async () => {
    const send = vi.fn(async () => Promise.reject(new Error("x")));
    const q = new SaveQueue(start, 0, false, send as never, () => "conflict", () => {});
    q.push(one);
    await vi.advanceTimersByTimeAsync(700);
    q.push(two);
    await vi.advanceTimersByTimeAsync(9000);
    expect([send.mock.calls.length, q.state, await q.flush()]).toEqual([1, "conflict", false]);
  });
});
