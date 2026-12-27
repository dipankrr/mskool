import { useCallback, useEffect, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

const EMPTY: ReadonlySet<string> = new Set();
/** Old ticks fall off the end; a child never has this many open at once. */
const KEEP = 200;

function storageKey(studentId: string): string {
  return `family.home.ticks.${studentId}`;
}

/** One copy for the whole app, so a tick on a homework's page shows on Home and the list at once. */
const store = new Map<string, ReadonlySet<string>>();
const reading = new Set<string>();
const listeners = new Set<() => void>();

function put(studentId: string, ticks: ReadonlySet<string>) {
  store.set(studentId, ticks);
  for (const tell of listeners) tell();
}

function read(studentId: string) {
  if (!studentId || store.has(studentId) || reading.has(studentId)) return;
  reading.add(studentId);
  AsyncStorage.getItem(storageKey(studentId))
    .then((raw) => {
      const list: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : [];
    })
    .catch(() => [])
    .then((ids) => {
      reading.delete(studentId);
      // A tick made while this was loading stays.
      put(studentId, new Set([...ids, ...(store.get(studentId) ?? [])]));
    });
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
}

/**
 * Ticks that live on this phone only: bag items, and homework that sends
 * nothing back to the teacher. They are a reminder for the family, so they
 * never reach the server. Kept per child.
 */
export function useLocalTicks(studentId: string): {
  ticks: ReadonlySet<string>;
  toggle: (id: string) => void;
} {
  useEffect(() => read(studentId), [studentId]);
  const get = () => store.get(studentId) ?? EMPTY;
  const ticks = useSyncExternalStore(subscribe, get, get);

  const toggle = useCallback(
    (id: string) => {
      if (!studentId) return;
      const next = new Set(store.get(studentId) ?? EMPTY);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      const ids = [...next].slice(-KEEP);
      put(studentId, new Set(ids));
      void AsyncStorage.setItem(storageKey(studentId), JSON.stringify(ids)).catch(() => undefined);
    },
    [studentId],
  );

  return { ticks, toggle };
}
