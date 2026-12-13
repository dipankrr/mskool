"use client";

import { useSyncExternalStore } from "react";

/**
 * Which setup step the admin is in the middle of, so the page it opened can
 * offer the way back and the next step. Per browser tab, and per school: a
 * guide started in one branch never shows in another.
 */
const KEY = "mskool.setup-guide";
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function read(): string | null {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function startGuide(schoolId: string | null, step: string) {
  try {
    window.sessionStorage.setItem(KEY, `${schoolId ?? ""}|${step}`);
  } catch {
    // No storage: the page still opens, only the way-back bar is missing.
  }
  emit();
}

export function endGuide() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
  emit();
}

/**
 * "Finish later" on the first questions: for the rest of this visit the hub
 * opens instead of sending this school back to them.
 */
const laterKey = (schoolId: string | null) => `mskool.setup-later.${schoolId ?? ""}`;

export function finishLater(schoolId: string | null) {
  try {
    window.sessionStorage.setItem(laterKey(schoolId), "1");
  } catch {
    // No storage: the hub would ask again, so remember nothing.
  }
}

export function isFinishingLater(schoolId: string | null): boolean {
  try {
    return window.sessionStorage.getItem(laterKey(schoolId)) === "1";
  } catch {
    // Can't remember the choice, so never send anyone round in a circle.
    return true;
  }
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useGuideStep(schoolId: string | null): string | null {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  if (!raw) return null;
  const [school, step] = raw.split("|");
  return school === (schoolId ?? "") ? (step ?? null) : null;
}
