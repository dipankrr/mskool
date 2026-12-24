"use client";

import { lessonKey } from "@repo/contracts/timetable";
import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";

import { useAcademicsBase } from "@/features/academics/desk/data";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { Board, type Doc } from "@repo/contracts/timetable-board";
import { SaveQueue, type SaveState } from "@repo/contracts/timetable-save";

/**
 * THE TIMETABLE BEING EDITED: the board on screen, its undo list and its saves.
 * One provider at the top of the page; every view reads it with `useTimetable`.
 */

/** As it arrives: dates are strings on the wire. */
export type TimetableBundle = inferRouterOutputs<AppRouter>["timetable"]["get"];
type Section = TimetableBundle["sections"][number];
type Subject = TimetableBundle["subjects"][number];
type Teacher = TimetableBundle["teachers"][number];

export type TimetableModel = {
  bundle: TimetableBundle;
  canEdit: boolean;
  board: Board;
  /** The date on screen: which grids are running (sections, or groups sitting together). */
  date: string;
  setDate: (date: string) => void;
  /** Applies an edit from `edits.ts`. The same document back means nothing changed. */
  apply: (doc: Doc) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  save: { state: SaveState; message: string | null; revision: number; dirty: boolean; flush: () => Promise<boolean> };
  /** Throws away what is on screen and reads the server's copy again. */
  reload: () => Promise<void>;
  section: (id: string) => Section | undefined;
  subject: (id: string) => Subject | undefined;
  teacher: (id: string) => Teacher | undefined;
  /** "6 A", or "6 A + 6 B" for sections sitting together. */
  ownerName: (ownerId: string) => string;
  /** The subjects on the class's list, in its order. */
  subjectsOf: (ownerId: string) => Subject[];
  /** Everyone assigned to a subject in a grid's sections, first assigned first. */
  assigned: (ownerId: string, subjectId: string) => string[];
  /** Who can be put in without asking: the assigned, then anyone this grid already has for the subject. */
  teachersFor: (ownerId: string, subjectId: string) => string[];
};

const Ctx = createContext<TimetableModel | null>(null);
export const TimetableProvider = Ctx.Provider;

export function useTimetable(): TimetableModel {
  const model = useContext(Ctx);
  if (!model) throw new Error("useTimetable needs TimetableProvider");
  return model;
}

const docOf = (b: TimetableBundle): Doc => ({ setup: b.setup, lessons: new Map(b.lessons.map((l) => [lessonKey(l), l])) });

/** Today in this browser, as a plain date. */
export const todayLocal = () => new Date().toLocaleDateString("en-CA");

type Send = ConstructorParameters<typeof SaveQueue>[3];

/** Saves still going out after the page was left; coming back waits for them. */
let leaving: Promise<unknown> = Promise.resolve();

/** The page's data: `null` model while loading or after an error. */
export function useTimetableModel(): { model: TimetableModel | null; error: string | null; retry: () => void } {
  const { yearArgs, yearId, has } = useAcademicsBase();
  const utils = trpc.useUtils();
  const [ready, setReady] = useState(false);
  useEffect(() => void leaving.then(() => setReady(true)), []);
  // Read once per visit: from then on the screen is ahead of the server, not behind it.
  const query = trpc.timetable.get.useQuery(yearArgs, {
    enabled: ready && Boolean(yearId) && Boolean(yearArgs.schoolId) && has("timetable:read"),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // A reload must start over even when the server's copy hasn't changed.
    structuralSharing: false,
  });
  const { mutateAsync } = trpc.timetable.save.useMutation({ retry: false });
  const bundle = query.data ?? null;
  const send: Send = (input) => mutateAsync({ ...yearArgs, ...input } as Parameters<typeof mutateAsync>[0]);
  const model = useBoardModel(bundle, send, () => utils.timetable.get.invalidate());
  return { model, error: query.error ? errorMessage(query.error) : null, retry: () => void query.refetch() };
}

/** Everything but the network: a bundle on screen, its edits, and where to send them. */
export function useBoardModel(bundle: TimetableBundle | null, send: Send, refetch: () => Promise<unknown>): TimetableModel | null {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [past, setPast] = useState<Doc[]>([]);
  const [future, setFuture] = useState<Doc[]>([]);
  const [date, setDate] = useState<string | null>(null);
  const [, bump] = useState(0);
  const queue = useRef<SaveQueue | null>(null);
  const message = useRef<string | null>(null);

  const [seen, setSeen] = useState<TimetableBundle | null>(null);
  if (bundle && bundle !== seen) {
    setSeen(bundle);
    setDoc(docOf(bundle));
    setPast([]);
    setFuture([]);
    setDate(null);
  }

  useEffect(() => {
    if (!bundle) return;
    const q = new SaveQueue(
      docOf(bundle),
      bundle.revision,
      bundle.dirty,
      send,
      (error) => {
        const code = (error as { data?: { code?: string } | null }).data?.code;
        message.current = errorMessage(error);
        return !code || code === "INTERNAL_SERVER_ERROR" || code === "TIMEOUT" ? "retry" : code === "CONFLICT" ? "conflict" : "refused";
      },
      () => bump((n) => n + 1),
    );
    queue.current = q;
    bump((n) => n + 1);
    const leave = (e: BeforeUnloadEvent) => {
      if (q.pending()) e.preventDefault();
    };
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("beforeunload", leave);
      // Leaving the page inside the app: what is on screen still gets saved.
      leaving = q.flush().finally(() => q.dispose());
    };
    // One queue per copy read from the server.
  }, [bundle]);

  const from = useMemo(() => {
    const today = todayLocal();
    if (!bundle) return today;
    return today < bundle.session.startDate ? bundle.session.startDate : today > bundle.session.endDate ? bundle.session.endDate : today;
  }, [bundle]);
  const board = useMemo(() => (doc && bundle ? new Board(doc, bundle.sections.map((s) => s.id), from, bundle.session.endDate) : null), [doc, bundle, from]);

  const lookups = useMemo(() => {
    if (!bundle) return null;
    const sections = new Map(bundle.sections.map((s) => [s.id, s]));
    const subjects = new Map(bundle.subjects.map((s) => [s.subjectId, s]));
    const teachers = new Map(bundle.teachers.map((t) => [t.staffId, t]));
    const assigned = new Map<string, string[]>();
    for (const a of bundle.assignments) {
      const k = `${a.sectionId}|${a.subjectId}`;
      assigned.set(k, [...(assigned.get(k) ?? []), a.staffId]);
    }
    return { sections, subjects, teachers, assigned };
  }, [bundle]);

  const model = useMemo<TimetableModel | null>(() => {
    if (!bundle || !board || !lookups || !doc) return null;
    const q = queue.current;
    const show = (next: Doc) => {
      setDoc(next);
      queue.current?.push(next);
    };
    const assigned = (ownerId: string, subjectId: string) => [...new Set(board.sections(ownerId).flatMap((id) => lookups.assigned.get(`${id}|${subjectId}`) ?? []))];
    return {
      bundle,
      canEdit: bundle.mode === "draft",
      board,
      date: date && board.dates.includes(date) ? date : board.dates[0]!,
      setDate,
      apply: (next) => {
        if (next === doc || bundle.mode !== "draft") return;
        setPast((p) => [...p.slice(-99), doc]);
        setFuture([]);
        show(next);
      },
      undo: () => {
        const last = past.at(-1);
        if (!last) return;
        setPast(past.slice(0, -1));
        setFuture((f) => [...f, doc]);
        show(last);
      },
      redo: () => {
        const last = future.at(-1);
        if (!last) return;
        setFuture(future.slice(0, -1));
        setPast((p) => [...p, doc]);
        show(last);
      },
      canUndo: past.length > 0,
      canRedo: future.length > 0,
      save: {
        state: q?.state ?? "saved",
        message: message.current,
        revision: q?.revision ?? bundle.revision,
        dirty: q?.pending() || (q?.dirty ?? bundle.dirty),
        flush: () => queue.current?.flush() ?? Promise.resolve(true),
      },
      reload: async () => {
        queue.current?.dispose();
        await refetch();
      },
      section: (id) => lookups.sections.get(id),
      subject: (id) => lookups.subjects.get(id),
      teacher: (id) => lookups.teachers.get(id),
      ownerName: (ownerId) =>
        board.sections(ownerId).map((id) => {
          const s = lookups.sections.get(id);
          return s ? `${s.className} ${s.name}` : "";
        }).join(" + "),
      subjectsOf: (ownerId) => {
        const classId = lookups.sections.get(board.sections(ownerId)[0]!)?.classId;
        return bundle.subjects.filter((s) => s.classId === classId);
      },
      assigned,
      teachersFor: (ownerId, subjectId) => [...new Set([...assigned(ownerId, subjectId), ...board.lessonsOf(ownerId).flatMap((l) => (l.subjectId === subjectId && l.staffId ? [l.staffId] : []))])],
    };
    // The queue is a ref: its state changes re-render through `bump`, read here fresh each time.
  }, [bundle, board, lookups, doc, date, past, future, queue.current?.state, queue.current?.revision, queue.current?.dirty]);

  return model;
}
