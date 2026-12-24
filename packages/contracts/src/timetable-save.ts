import type { SaveTimetableInput, TimetableCell } from "./contracts/timetable.contract";
import type { TimetableLesson } from "./timetable";

import type { Doc } from "./timetable-board";
import { newId } from "./timetable-edits";

/**
 * AUTOSAVE. Edits land on screen at once; this sends what changed since the
 * last save the server confirmed, one request at a time. A save whose reply is
 * lost is sent again unchanged with the same id, which the server counts once.
 * When someone else saved first, it stops and says so rather than overwrite.
 */
export type SaveState = "saved" | "saving" | "offline" | "conflict" | "refused";

type Send = (input: Omit<SaveTimetableInput, "academicYearId">) => Promise<{ revision: number; dirty: boolean }>;
/** `retry` for a lost connection, `conflict` for somebody else's save, `refused` for a server "no". */
export type SaveFailure = "retry" | "conflict" | "refused";

const sameLesson = (a: TimetableLesson | undefined, b: TimetableLesson | undefined) =>
  a === b ||
  (!!a && !!b && a.subjectId === b.subjectId && a.label === b.label && a.staffId === b.staffId && a.staff2Id === b.staff2Id && a.jointId === b.jointId);

export function changedCells(before: Doc, after: Doc): TimetableCell[] {
  const cells: TimetableCell[] = [];
  if (before.lessons === after.lessons) return cells;
  for (const [k, l] of after.lessons) {
    if (sameLesson(before.lessons.get(k), l)) continue;
    const { ownerId, weekday, period, ...lesson } = l;
    cells.push({ ownerId, weekday, period, lesson });
  }
  for (const [k, l] of before.lessons) {
    if (!after.lessons.has(k)) cells.push({ ownerId: l.ownerId, weekday: l.weekday, period: l.period, lesson: null });
  }
  return cells;
}

const DELAY = 600;
const RETRY = 4000;

export class SaveQueue {
  private saved: Doc;
  private wanted: Doc;
  private inFlight: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  state: SaveState = "saved";

  constructor(
    doc: Doc,
    public revision: number,
    public dirty: boolean,
    private readonly send: Send,
    private readonly judge: (error: unknown) => SaveFailure,
    private readonly changed: () => void,
  ) {
    this.saved = doc;
    this.wanted = doc;
  }

  push(doc: Doc) {
    this.wanted = doc;
    if (this.stopped) return;
    this.schedule(DELAY);
    if (this.state !== "offline") this.set("saving");
  }

  /** Sends now and resolves once everything on screen is saved; false when it couldn't be. */
  async flush(): Promise<boolean> {
    while (!this.stopped && (this.inFlight || this.pending())) {
      await (this.inFlight ?? this.run());
      if (this.state === "offline") return false;
    }
    return !this.stopped;
  }

  pending() {
    return this.saved !== this.wanted;
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.stopped = true;
  }

  private schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void (this.inFlight ?? this.run()), ms);
  }

  private set(state: SaveState) {
    this.state = state;
    this.changed();
  }

  private lost: { doc: Doc; input: Parameters<Send>[0] } | null = null;

  private run(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    const job = this.once().finally(() => {
      this.inFlight = null;
      if (!this.stopped && this.pending()) this.schedule(this.state === "offline" ? RETRY : 0);
    });
    this.inFlight = job;
    return job;
  }

  private async once() {
    // A save that may have arrived goes again exactly as it was, before anything newer.
    let job = this.lost;
    if (!job) {
      const doc = this.wanted;
      const cells = changedCells(this.saved, doc);
      const setup = JSON.stringify(this.saved.setup) === JSON.stringify(doc.setup) ? undefined : doc.setup;
      if (cells.length === 0 && !setup) {
        this.saved = doc;
        return this.set("saved");
      }
      job = { doc, input: { saveId: newId(), baseRevision: this.revision, cells, setup } };
    }
    if (this.state !== "offline") this.set("saving");
    try {
      const out = await this.send(job.input);
      this.lost = null;
      this.saved = job.doc;
      this.revision = out.revision;
      this.dirty = out.dirty;
      this.set(this.pending() ? "saving" : "saved");
    } catch (error) {
      const why = this.judge(error);
      if (why === "retry") {
        this.lost = job;
        return this.set("offline");
      }
      this.stopped = true;
      this.set(why);
    }
  }
}
