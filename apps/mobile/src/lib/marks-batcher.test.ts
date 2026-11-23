import { CellRefused, createMarksBatcher } from "./marks-batcher";
import type { BatchCell, BatchResponse } from "./marks-batcher";

const cell = (studentId: string, marks: string): BatchCell => ({
  studentId,
  componentId: "c1",
  marks,
  grade: null,
  isAbsent: false,
  isExempted: false,
  isMedical: false,
  remark: null,
  exemptionType: null,
});

const row = (c: BatchCell) => ({
  id: `row-${c.studentId}`,
  studentId: c.studentId,
  componentId: c.componentId,
  resultStatus: "entered",
  marksObtained: c.marks,
  gradeObtained: null,
  isAbsent: false,
  isExempted: false,
  updatedAt: "2026-11-23T10:00:00.000Z",
});

describe("marks batcher", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("sends the cells typed within the window as one call", async () => {
    const send = jest.fn(async (cells: BatchCell[]): Promise<BatchResponse> => ({ saved: cells.map(row), failed: [] }));
    const b = createMarksBatcher(send, { waitMs: 200 });
    const all = Promise.all([b.save(cell("a", "10")), b.save(cell("b", "20")), b.save(cell("c", "30"))]);
    expect(send).not.toHaveBeenCalled();
    jest.advanceTimersByTime(200);
    const rows = await all;
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toHaveLength(3);
    expect(rows.map((r) => r.marksObtained)).toEqual(["10", "20", "30"]);
  });

  it("settles each cell on its own: a refused cell fails with its reason, the rest save", async () => {
    const send = jest.fn(async (cells: BatchCell[]): Promise<BatchResponse> => ({
      saved: cells.filter((c) => c.studentId !== "b").map(row),
      failed: [{ studentId: "b", componentId: "c1", reason: "More than the full marks." }],
    }));
    const b = createMarksBatcher(send);
    const pa = b.save(cell("a", "10"));
    const pb = b.save(cell("b", "99"));
    jest.runAllTimers();
    await expect(pa).resolves.toMatchObject({ marksObtained: "10" });
    const err = await pb.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CellRefused);
    expect((err as CellRefused).message).toBe("More than the full marks.");
    expect((err as CellRefused).conflict).toBe(false);
  });

  it("a stale or checked cell is a conflict, so the screen re-reads", () => {
    expect(new CellRefused("Someone else changed this mark. Refresh and type it again.").conflict).toBe(true);
    expect(new CellRefused("This mark is checked. Uncheck it to change it.").conflict).toBe(true);
  });

  it("a failed call fails every cell in it with the cause, and a later batch still goes", async () => {
    let fail = true;
    const send = jest.fn(async (cells: BatchCell[]): Promise<BatchResponse> => {
      if (fail) throw new Error("offline");
      return { saved: cells.map(row), failed: [] };
    });
    const b = createMarksBatcher(send);
    const first = [b.save(cell("a", "1")), b.save(cell("b", "2"))];
    jest.runAllTimers();
    for (const p of first) await expect(p).rejects.toThrow("offline");
    fail = false;
    const again = b.save(cell("a", "1"));
    jest.runAllTimers();
    await expect(again).resolves.toMatchObject({ studentId: "a" });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("sends at once when the batch is full", () => {
    const send = jest.fn(async (cells: BatchCell[]): Promise<BatchResponse> => ({ saved: cells.map(row), failed: [] }));
    const b = createMarksBatcher(send, { maxCells: 2, waitMs: 10_000 });
    void b.save(cell("a", "1"));
    void b.save(cell("b", "2"));
    expect(send).toHaveBeenCalledTimes(1);
    void b.save(cell("c", "3"));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("the same cell twice in one window is sent once, and both callers get the row", async () => {
    const send = jest.fn(async (cells: BatchCell[]): Promise<BatchResponse> => ({ saved: cells.map(row), failed: [] }));
    const b = createMarksBatcher(send);
    const p1 = b.save(cell("a", "1"));
    const p2 = b.save(cell("a", "2"));
    jest.runAllTimers();
    expect(send.mock.calls[0]![0]).toEqual([expect.objectContaining({ marks: "2" })]);
    await expect(p1).resolves.toMatchObject({ marksObtained: "2" });
    await expect(p2).resolves.toMatchObject({ marksObtained: "2" });
  });
});
