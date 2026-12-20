"use client";

import { useCallback, useEffect, useState } from "react";

import { useActiveContextState } from "@/features/session/active-context";

/**
 * What the sidebar remembers for each person in this browser: which areas are
 * open and which pages are pinned to the top (owner, 2026-12-20). Kept per
 * signed-in user, so two people sharing an office computer each get their own.
 */
type Saved = { open: string[]; pins: string[] };

const keyOf = (userId: string) => `desk.sidebar.v2.${userId}`;

function read(userId: string): Saved | null {
  try {
    const raw = window.localStorage.getItem(keyOf(userId));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Saved>;
    return { open: Array.isArray(value.open) ? value.open : [], pins: Array.isArray(value.pins) ? value.pins : [] };
  } catch {
    return null;
  }
}

export function useSidebarMemory() {
  const state = useActiveContextState();
  const userId = state.status === "ready" ? state.value.me.user.id : null;
  const [saved, setSaved] = useState<Saved>({ open: [], pins: [] });
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  useEffect(() => {
    if (!userId || loadedFor === userId) return;
    const value = read(userId);
    if (value) setSaved(value);
    setLoadedFor(userId);
  }, [userId, loadedFor]);

  const update = useCallback(
    (fn: (s: Saved) => Saved) => {
      setSaved((s) => {
        const next = fn(s);
        if (userId) {
          try {
            window.localStorage.setItem(keyOf(userId), JSON.stringify(next));
          } catch {
            // Storage full or blocked: the sidebar still works, it just forgets.
          }
        }
        return next;
      });
    },
    [userId],
  );

  return { saved, loaded: loadedFor !== null && loadedFor === userId, update };
}
