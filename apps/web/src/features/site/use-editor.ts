"use client";

import { publicSiteContentSchema, type PublicSiteContent } from "@repo/contracts";
import { useCallback, useEffect, useRef, useState } from "react";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { same, type Path } from "./model";
import { useSiteArgs } from "./use-site";

export type SaveState =
  | { kind: "saved" }
  | { kind: "unsaved" }
  | { kind: "saving" }
  | { kind: "invalid"; path: Path; message: string }
  | { kind: "conflict" }
  | { kind: "error"; message: string };

const SAVE_AFTER_MS = 1200;
const RETRY_MS = 8000;
const KEEP = 100;

/**
 * The draft being edited: undo, redo, and saving by itself. One save runs at
 * a time, and each names the version it started from, so two people editing
 * at once are told instead of overwriting each other.
 */
export function useEditor(initial: PublicSiteContent, updatedAt: Date, canEdit: boolean) {
  const args = useSiteArgs();
  const [content, setContent] = useState(initial);
  const [state, setState] = useState<SaveState>({ kind: "saved" });
  const [past, setPast] = useState<PublicSiteContent[]>([]);
  const [future, setFuture] = useState<PublicSiteContent[]>([]);
  const latest = useRef(initial);
  const savedContent = useRef(initial);
  const base = useRef(updatedAt);
  const running = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const typing = useRef({ tag: "", at: 0 });
  const stopped = useRef(false);
  const save = trpc.publicSite.saveDraft.useMutation();
  const send = save.mutateAsync;
  const organizationId = args.organizationId;

  /** Saves now. True when everything typed so far is on the server. */
  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    // Several calls can wait for one save; only one of them may start the next.
    while (running.current) await running.current;
    if (same(latest.current, savedContent.current)) {
      setState((s) => (s.kind === "conflict" ? s : { kind: "saved" }));
      return !stopped.current;
    }
    if (stopped.current) return false;
    const sending = latest.current;
    const checked = publicSiteContentSchema.safeParse(sending);
    if (!checked.success) {
      const issue = checked.error.issues[0]!;
      setState({ kind: "invalid", path: issue.path as Path, message: issue.message });
      return false;
    }
    setState({ kind: "saving" });
    const job = (async () => {
      try {
        const done = await send({ organizationId, content: sending, baseUpdatedAt: base.current });
        base.current = new Date(done.updatedAt);
        savedContent.current = sending;
        setState(same(latest.current, sending) ? { kind: "saved" } : { kind: "unsaved" });
        return true;
      } catch (error) {
        const code = (error as { data?: { code?: string } }).data?.code;
        if (code === "CONFLICT") {
          stopped.current = true;
          setState({ kind: "conflict" });
        } else {
          setState({ kind: "error", message: errorMessage(error) });
          // The internet went away for a moment: try again by itself.
          if (!code) timer.current = setTimeout(() => void flushRef.current(), RETRY_MS);
        }
        return false;
      }
    })();
    running.current = job;
    const ok = await job;
    running.current = null;
    if (ok && !same(latest.current, sending)) return flushRef.current();
    return ok;
  }, [organizationId, send]);
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const apply = useCallback(
    (next: PublicSiteContent) => {
      latest.current = next;
      setContent(next);
      if (!canEdit || stopped.current) return;
      setState({ kind: "unsaved" });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flushRef.current(), SAVE_AFTER_MS);
    },
    [canEdit],
  );

  /** `tag` names the field: typing in one field is one undo step. */
  const change = useCallback(
    (fn: (c: PublicSiteContent) => PublicSiteContent, tag = "") => {
      const before = latest.current;
      const next = fn(before);
      if (next === before) return;
      const now = Date.now();
      const sameField = tag !== "" && typing.current.tag === tag && now - typing.current.at < 1500;
      typing.current = { tag, at: now };
      if (!sameField) setPast((p) => [...p.slice(1 - KEEP), before]);
      setFuture([]);
      apply(next);
    },
    [apply],
  );

  /** Both return the content they went to, or null when there is nowhere to go. */
  const undo = useCallback(() => {
    const to = past[past.length - 1];
    if (!to) return null;
    typing.current = { tag: "", at: 0 };
    setPast(past.slice(0, -1));
    setFuture([latest.current, ...future]);
    apply(to);
    return to;
  }, [apply, future, past]);
  const redo = useCallback(() => {
    const to = future[0];
    if (!to) return null;
    typing.current = { tag: "", at: 0 };
    setFuture(future.slice(1));
    setPast([...past, latest.current]);
    apply(to);
    return to;
  }, [apply, future, past]);

  // Leaving the page inside the desk saves what is waiting; closing the tab warns.
  useEffect(() => () => void flushRef.current(), []);
  // A conflict asks for a reload, so it must not warn about one.
  const waiting = state.kind !== "saved" && state.kind !== "conflict";
  useEffect(() => {
    if (!waiting) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [waiting]);

  /** Publishing touches the same row, so the next save must start from it. */
  const rebase = useCallback((at: Date) => {
    base.current = at;
  }, []);

  return { content, change, state, flush, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0, rebase };
}
export type Editor = ReturnType<typeof useEditor>;
