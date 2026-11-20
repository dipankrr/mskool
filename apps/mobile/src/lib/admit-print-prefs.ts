import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

import type { DuesDayChoice } from "./admit-print";

/**
 * The last Print-sheet choices on this phone, per branch, so the office sets them
 * once (a school that never prints the timetable switches it off once). A phone
 * convenience like id-card-prefs.ts: nothing here changes what the server stores.
 */
const KEY = "mskool.admitCards.prefs";

export type AdmitDuesChoice = "card_notice" | "amount" | "card" | "notice" | "hold";
export type AdmitPrefs = {
  layout: "two" | "one";
  timetable: boolean;
  dues: AdmitDuesChoice;
  alsoNotices: boolean;
  /** Per exam id: which day dues are counted to. */
  duesDay: Record<string, DuesDayChoice>;
};

const DEFAULTS: AdmitPrefs = {
  layout: "two",
  timetable: true,
  dues: "card_notice",
  alsoNotices: true,
  duesDay: {},
};

let store: Record<string, AdmitPrefs> = {};
let loaded = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function load() {
  if (loaded) return;
  loaded = true;
  AsyncStorage.getItem(KEY)
    .then((stored) => {
      if (!stored) return;
      store = JSON.parse(stored) as Record<string, AdmitPrefs>;
      emit();
    })
    .catch(() => {
      // Unreadable storage keeps the defaults for this session.
    });
}

function subscribe(listener: () => void) {
  load();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setAdmitPrefs(schoolId: string, next: Partial<AdmitPrefs>) {
  store = { ...store, [schoolId]: { ...DEFAULTS, ...store[schoolId], ...next } };
  emit();
  void AsyncStorage.setItem(KEY, JSON.stringify(store)).catch(() => undefined);
}

export function useAdmitPrefs(schoolId: string | null): AdmitPrefs {
  const all = useSyncExternalStore(subscribe, () => store);
  return { ...DEFAULTS, ...(schoolId ? all[schoolId] : undefined) };
}
