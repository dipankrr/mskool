import type { SaveInput, SaveResult } from "./exam-draft";

/**
 * BATCHED MARKS SAVES (ADR-079, rules page §15). The draft store still saves
 * one cell at a time and keeps each cell's own state (saving, saved, failed
 * with its reason); this sits under its `save` and gathers the cells typed in
 * the last moment into ONE `exam.marks.saveBatch` call. Each cell's promise
 * settles with its own row or its own reason, so a refused cell never takes
 * the rest of the batch down and the store's retry works exactly as before.
 *
 * A batch is addressed to one paper and one section. The screen rebinds the
 * store whenever its section changes, and a batcher is made per binding, so
 * cells queued for another section are never sent under the new one.
 */

export type BatchCell = SaveInput;

export type BatchResponse = {
  saved: (SaveResult & { studentId: string; componentId: string })[];
  failed: { studentId: string; componentId: string; reason: string }[];
};

/** A cell the server refused, with its reason in words. */
export class CellRefused extends Error {
  readonly conflict: boolean;
  constructor(reason: string) {
    super(reason);
    this.name = "CellRefused";
    // The server knows something the screen doesn't: the screen re-reads.
    this.conflict = /changed this mark|checked|published|Refresh/i.test(reason);
  }
}

type Waiter = {
  cell: BatchCell;
  resolve: (row: SaveResult) => void;
  reject: (cause: unknown) => void;
};

export type BatcherOptions = {
  /** How long to gather after the first cell before sending. */
  waitMs?: number;
  /** Sent at once when this many cells are waiting (the server takes 300). */
  maxCells?: number;
};

const keyOf = (c: { studentId: string; componentId: string }) => `${c.studentId}|${c.componentId}`;

export function createMarksBatcher(
  send: (cells: BatchCell[]) => Promise<BatchResponse>,
  { waitMs = 250, maxCells = 100 }: BatcherOptions = {},
) {
  let queue: Waiter[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const batch = queue;
    queue = [];
    if (batch.length === 0) return;
    // The store keeps one save per cell in flight, but a defensive last-wins
    // keeps a duplicate from settling against the wrong row.
    const latest = new Map<string, Waiter>();
    const stale: Waiter[] = [];
    for (const w of batch) {
      const prev = latest.get(keyOf(w.cell));
      if (prev) stale.push(prev);
      latest.set(keyOf(w.cell), w);
    }
    const waiters = [...latest.values()];
    send(waiters.map((w) => w.cell)).then(
      (res) => {
        const saved = new Map(res.saved.map((r) => [keyOf(r), r]));
        const failed = new Map(res.failed.map((f) => [keyOf(f), f.reason]));
        for (const w of waiters) {
          const row = saved.get(keyOf(w.cell));
          if (row) w.resolve(row);
          else w.reject(new CellRefused(failed.get(keyOf(w.cell)) ?? "This mark wasn't saved. Try again."));
        }
        for (const w of stale) {
          const row = saved.get(keyOf(w.cell));
          if (row) w.resolve(row);
          else w.reject(new CellRefused(failed.get(keyOf(w.cell)) ?? "This mark wasn't saved. Try again."));
        }
      },
      // The whole call failed (offline, timeout, server down): every cell in it
      // fails with that cause and keeps what was typed for its retry.
      (cause) => {
        for (const w of [...waiters, ...stale]) w.reject(cause);
      },
    );
  };

  const save = (cell: BatchCell): Promise<SaveResult> =>
    new Promise<SaveResult>((resolve, reject) => {
      queue.push({ cell, resolve, reject });
      if (queue.length >= maxCells) flush();
      else if (!timer) timer = setTimeout(flush, waitMs);
    });

  return { save, flush };
}
