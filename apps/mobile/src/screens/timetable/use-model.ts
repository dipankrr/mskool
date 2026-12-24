import { useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";

import { lessonKey } from "@repo/contracts/timetable";
import { Board, type Doc } from "@repo/contracts/timetable-board";
import { SaveQueue, type SaveState } from "@repo/contracts/timetable-save";

import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { errorMessage, isConflict, isLostReply } from "../../lib/errors";
import { trpc } from "../../lib/trpc";
import type { TimetableGroup } from "@repo/contracts/timetable";

import { changesOf, newGroups, setupChanged, type Change } from "./logic";
import { wordsOf, type Bundle, type Words } from "./words";

/**
 * THE TIMETABLE ON THIS PHONE: what is on screen, its undo list and its saves.
 * The office edits the one shared draft, the same as on the computer, and each
 * edit is saved by itself; everyone else reads what is running.
 */
export type Model = {
  bundle: Bundle;
  board: Board;
  words: Words;
  canEdit: boolean;
  /** The office's view of what teachers see now, to count changes against. */
  base: Doc;
  /** Nothing has ever been published. */
  first: boolean;
  changes: Change[];
  /** Cells that differ from what is published. */
  changed: ReadonlySet<string>;
  /** School timings were changed on the computer. */
  timingsChanged: boolean;
  /** Classes put together on the computer. */
  together: TimetableGroup[];
  /** How many things there are to publish. */
  count: number;
  dirty: boolean;
  apply: (doc: Doc) => void;
  undo: () => void;
  save: { state: SaveState; message: string | null; revision: () => number; flush: () => Promise<boolean> };
  /** Saves, then reads the server's copy again. */
  reload: () => Promise<void>;
};

export const docOf = (b: Pick<Bundle, "setup" | "lessons">): Doc => ({ setup: b.setup, lessons: new Map(b.lessons.map((l) => [lessonKey(l), l])) });
export const clampTo = (date: string, s: { startDate: string; endDate: string }) => (date < s.startDate ? s.startDate : date > s.endDate ? s.endDate : date);

/** Saves still going out after the screen was left; opening it again waits for them. */
let leaving: Promise<unknown> = Promise.resolve();

export function useTimetableModel(today: string): { model: Model | null; error: unknown; retry: () => void; ids: { organizationId: string; schoolId: string; academicYearId: string } } {
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const { has } = usePermissions();
  const utils = trpc.useUtils();
  const ids = { organizationId: organizationId ?? "", schoolId: schoolId ?? "", academicYearId: academicYear?.id ?? "" };
  const [ready, setReady] = useState(false);
  useEffect(() => void leaving.then(() => setReady(true)), []);
  const enabled = ready && Boolean(organizationId && schoolId && academicYear) && has("timetable:read");
  // Read once per visit: from then on the screen is ahead of the server, not behind it.
  const once = { enabled, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, structuralSharing: false } as const;
  const main = trpc.timetable.get.useQuery({ ...ids, version: "draft" }, once);
  const published = trpc.timetable.get.useQuery({ ...ids, version: "published" }, { ...once, enabled: enabled && has("timetable:update") });
  const { mutateAsync } = trpc.timetable.save.useMutation({ retry: false });

  const bundle = main.data ?? null;
  const before = published.data ?? null;
  const [seen, setSeen] = useState<Bundle | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [past, setPast] = useState<Doc[]>([]);
  /** What the queue last said; null until it says something. */
  const [saving, setSaving] = useState<{ state: SaveQueue["state"]; dirty: boolean; message: string | null } | null>(null);
  if (bundle && bundle !== seen) {
    setSeen(bundle);
    setDoc(docOf(bundle));
    setPast([]);
    setSaving(null);
  }

  const queue = useRef<SaveQueue | null>(null);
  const send = useRef(mutateAsync);
  useEffect(() => {
    send.current = mutateAsync;
  }, [mutateAsync]);
  const target = `${ids.organizationId}|${ids.schoolId}|${ids.academicYearId}`;
  useEffect(() => {
    if (!bundle || bundle.mode !== "draft") return;
    const [org, school, year] = target.split("|") as [string, string, string];
    let message: string | null = null;
    const q: SaveQueue = new SaveQueue(
      docOf(bundle),
      bundle.revision,
      bundle.dirty,
      (input) => send.current({ organizationId: org, schoolId: school, academicYearId: year, ...input }),
      (error) => {
        message = errorMessage(error);
        const code = (error as { data?: { code?: string } | null }).data?.code;
        return isConflict(error) ? "conflict" : isLostReply(error) || code === "INTERNAL_SERVER_ERROR" || code === "TIMEOUT" ? "retry" : "refused";
      },
      () => {
        // The last save of the one before this says nothing here.
        if (queue.current === q) setSaving({ state: q.state, dirty: q.pending() || q.dirty, message });
      },
    );
    queue.current = q;
    // Android may stop the app any time after this.
    const away = AppState.addEventListener("change", (s) => {
      if (s !== "active" && q.pending()) void q.flush();
    });
    return () => {
      away.remove();
      leaving = q.flush().finally(() => q.dispose());
    };
  }, [bundle, target]);

  const words = useMemo(() => (bundle ? wordsOf(bundle) : null), [bundle]);
  const from = bundle ? clampTo(today, bundle.session) : today;
  const board = useMemo(() => (doc && bundle ? new Board(doc, bundle.sections.map((s) => s.id), from, bundle.session.endDate) : null), [doc, bundle, from]);
  const base = useMemo<Doc>(() => (before ? docOf(before) : { setup: { timings: [], sectionTimings: {}, exceptions: [], groups: [] }, lessons: new Map() }), [before]);
  const opened = useMemo(() => (bundle ? docOf(bundle) : null), [bundle]);
  const first = Boolean(bundle && !bundle.live && bundle.upcoming.length === 0);
  const canEdit = Boolean(bundle && bundle.mode === "draft" && before && today <= bundle.session.endDate);
  const changes = useMemo(() => (board && opened && canEdit && !first ? changesOf(board, base, opened) : []), [board, opened, canEdit, first, base]);

  const timingsChanged = Boolean(board && canEdit && !first && setupChanged(board.setup, base.setup));
  const together = board && canEdit && !first ? newGroups(board.setup, base.setup) : [];

  const model: Model | null =
    bundle && board && words && doc && (bundle.mode === "live" || before)
      ? {
          bundle,
          board,
          words,
          canEdit,
          base,
          first,
          changes,
          changed: new Set(changes.flatMap((c) => c.keys)),
          timingsChanged,
          together,
          count: changes.length + together.length + (timingsChanged ? 1 : 0),
          dirty: saving?.dirty ?? bundle.dirty,
          apply: (next) => {
            if (next === doc || !canEdit) return;
            setPast((p) => [...p.slice(-49), doc]);
            setDoc(next);
            queue.current?.push(next);
          },
          undo: () => {
            const last = past.at(-1);
            if (!last) return;
            setPast(past.slice(0, -1));
            setDoc(last);
            queue.current?.push(last);
          },
          save: { state: saving?.state ?? "saved", message: saving?.message ?? null, revision: () => queue.current?.revision ?? bundle.revision, flush: () => queue.current?.flush() ?? Promise.resolve(true) },
          reload: async () => {
            await queue.current?.flush();
            await utils.timetable.invalidate();
          },
        }
      : null;

  return {
    model,
    error: main.error ?? published.error ?? null,
    retry: () => {
      void main.refetch();
      if (published.error) void published.refetch();
    },
    ids,
  };
}
