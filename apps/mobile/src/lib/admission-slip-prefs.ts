import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * The last admission-slip choices on this phone, per branch (ADR-083): the paper
 * what the fee table shows, and the
 * Print screen's date range. A phone convenience like admit-print-prefs.ts:
 * nothing here changes what the server stores.
 */
const KEY = "mskool.admissionSlip.prefs";

export type SlipLayout = "two" | "one";
export type SlipFees = "admission" | "instalments" | "none";
/** The Print screen list's admission dates: a quick pick, never typed dates. */
export type SlipRange = "today" | "week" | "month" | "session";
export type SlipPrefs = { layout: SlipLayout; fees: SlipFees; range: SlipRange };

const DEFAULTS: SlipPrefs = { layout: "two", fees: "admission", range: "week" };

let store: Record<string, SlipPrefs> = {};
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
      store = JSON.parse(stored) as Record<string, SlipPrefs>;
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

export function setSlipPrefs(schoolId: string, next: Partial<SlipPrefs>) {
  store = { ...store, [schoolId]: { ...DEFAULTS, ...store[schoolId], ...next } };
  emit();
  void AsyncStorage.setItem(KEY, JSON.stringify(store)).catch(() => undefined);
}

export function useSlipPrefs(schoolId: string | null): SlipPrefs {
  const all = useSyncExternalStore(subscribe, () => store);
  return { ...DEFAULTS, ...(schoolId ? all[schoolId] : undefined) };
}
