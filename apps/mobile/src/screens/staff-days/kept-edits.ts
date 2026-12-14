import { useCallback, useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

import type { Edits } from "./logic";

/**
 * Marks that aren't saved yet, kept on the phone (A11): no network, a call in
 * the middle, or the app closing never loses them. One entry per branch and
 * day, removed when the day is saved. Only ids and marks are kept, no names.
 */
const PREFIX = "mskool.staff-day.";
const KEEP_DAYS = 14;
type Kept = { at: number; edits: Edits };

export function useKeptEdits(schoolId: string, date: string) {
  const key = `${PREFIX}${schoolId}.${date}`;
  const [edits, setState] = useState<Edits>({});
  const [loaded, setLoaded] = useState(false);
  const current = useRef<Edits>({});

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(key)
      .then((raw) => {
        const kept = raw ? (JSON.parse(raw) as Kept) : null;
        // Something tapped before the read came back wins over it.
        if (live && kept && Date.now() - kept.at < KEEP_DAYS * 86_400_000) {
          current.current = { ...kept.edits, ...current.current };
          setState(current.current);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (live) setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [key]);

  const setEdits = useCallback(
    (change: (was: Edits) => Edits) => {
      const next = change(current.current);
      current.current = next;
      setState(next);
      const write = Object.keys(next).length ? AsyncStorage.setItem(key, JSON.stringify({ at: Date.now(), edits: next } satisfies Kept)) : AsyncStorage.removeItem(key);
      write.catch(() => undefined);
    },
    [key],
  );

  return { edits, setEdits, loaded };
}
