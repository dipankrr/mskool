import { useCallback, useEffect, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

/** `seen` is the time of the newest notice that was there when the board was last open. */
export type Visits = { seen: string | null; opened: readonly string[] };

const NONE: Visits = { seen: null, opened: [] };
/** Before any notice: an empty board was visited, so the first one ever still drops in. */
export const EMPTY_BOARD = new Date(0).toISOString();
/** Only Home asks, and only about the last few days. */
const KEEP = 20;

const storageKey = (studentId: string) => `family.notices.${studentId}`;
const known = new Map<string, Visits>();
const loading = new Set<string>();
const listeners = new Set<() => void>();

function put(studentId: string, visits: Visits, keep = true) {
  known.set(studentId, visits);
  for (const listener of listeners) listener();
  if (keep) void AsyncStorage.setItem(storageKey(studentId), JSON.stringify(visits)).catch(() => undefined);
}

function read(raw: string | null): Visits {
  const saved = (raw ? JSON.parse(raw) : {}) as Partial<Visits>;
  return { seen: typeof saved.seen === "string" ? saved.seen : null, opened: Array.isArray(saved.opened) ? saved.opened.filter((id) => typeof id === "string") : [] };
}

async function load(studentId: string) {
  if (known.has(studentId) || loading.has(studentId)) return;
  loading.add(studentId);
  const visits = await AsyncStorage.getItem(storageKey(studentId))
    .then(read)
    .catch(() => NONE);
  loading.delete(studentId);
  if (!known.has(studentId)) put(studentId, visits, false);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** What this phone has seen of one child's notices. Null until it is read. */
export function useNoticeVisits(studentId: string) {
  const visits = useSyncExternalStore(subscribe, () => known.get(studentId) ?? null);
  useEffect(() => {
    if (studentId) void load(studentId);
  }, [studentId]);

  const markBoard = useCallback(
    (at: string) => {
      const now = known.get(studentId);
      if (now && (now.seen === null || at > now.seen)) put(studentId, { ...now, seen: at });
    },
    [studentId],
  );
  const markOpened = useCallback(
    (id: string) => {
      const now = known.get(studentId);
      if (now && !now.opened.includes(id)) put(studentId, { ...now, opened: [...now.opened, id].slice(-KEEP) });
    },
    [studentId],
  );
  return { visits, markBoard, markOpened };
}
