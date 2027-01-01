import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * The last admission-slip choices on this phone, per branch (ADR-083): the paper
 * what the fee table shows, whether a family app code prints, and the Print
 * screen's date range. A phone convenience like admit-print-prefs.ts:
 * nothing here changes what the server stores.
 */
const KEY = "mskool.admissionSlip.prefs";

export type SlipLayout = "two" | "one" | "thermal_58" | "thermal_80";
export type SlipFees = "admission_only" | "admission" | "instalments" | "none";
/** The Print screen list's admission dates: a quick pick, never typed dates. */
export type SlipRange = "today" | "week" | "month" | "session";
/** Whether the slip carries the family app's joining code (ADR-100). */
export type SlipCode = "new" | "none";
export type SlipPrefs = { layout: SlipLayout; fees: SlipFees; firstMonth: boolean; code: SlipCode; range: SlipRange };

const DEFAULTS: SlipPrefs = { layout: "two", fees: "admission", firstMonth: false, code: "new", range: "week" };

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

/**
 * Codes made since the app opened, by phone number: Print then Share, or a
 * second try after a paper jam, sends them back and gets the same code on the
 * paper. In memory only; the server keeps no readable copy either.
 */
const made = new Map<string, string>();

export function rememberSlipCodes(codes: readonly { phone: string; code: string }[]) {
  for (const row of codes) {
    made.delete(row.phone);
    made.set(row.phone, row.code);
  }
}

export function rememberedSlipCodes(limit = 200) {
  return [...made].slice(-limit).map(([phone, code]) => ({ phone, code }));
}
