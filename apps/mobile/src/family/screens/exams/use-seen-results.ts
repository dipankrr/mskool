import { useCallback, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

const NONE: ReadonlySet<string> = new Set();
/** Old cards fall off the end; they are too old to be news by then. */
const KEEP = 100;

const storageKey = (studentId: string) => `family.exams.seen.${studentId}`;

/**
 * Which report cards have been opened on this phone, so "Result is out" shows
 * once per card. A corrected card has a new id, so it is new again.
 */
export function useSeenResults(studentId: string): { seen: ReadonlySet<string>; ready: boolean; markSeen: (cardId: string) => void } {
  const [state, setState] = useState<{ studentId: string; seen: ReadonlySet<string> } | null>(null);

  useEffect(() => {
    if (!studentId) return;
    let alive = true;
    AsyncStorage.getItem(storageKey(studentId))
      .then((raw) => {
        const list: unknown = raw ? JSON.parse(raw) : [];
        const ids = Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : [];
        if (alive) setState({ studentId, seen: new Set(ids) });
      })
      .catch(() => {
        if (alive) setState({ studentId, seen: NONE });
      });
    return () => {
      alive = false;
    };
  }, [studentId]);

  const ready = state !== null && state.studentId === studentId;
  const seen = ready ? state.seen : NONE;
  const markSeen = useCallback(
    (cardId: string) => {
      const ids = [...new Set([...seen, cardId])].slice(-KEEP);
      setState({ studentId, seen: new Set(ids) });
      void AsyncStorage.setItem(storageKey(studentId), JSON.stringify(ids)).catch(() => undefined);
    },
    [seen, studentId],
  );
  return { seen, ready, markSeen };
}
