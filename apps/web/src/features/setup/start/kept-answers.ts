import type { SessionDates, StartAnswers } from "./logic";

/**
 * The first questions as typed so far, kept in this tab only. Switching language
 * reloads the page, and nothing is saved on the server until Save and continue, so
 * without this the switch would empty the form. Gone once saved or the tab closes.
 */
export type KeptAnswers = {
  answers: StartAnswers;
  draft: SessionDates & { name: string };
  picked: boolean;
  firstDay: string;
};

const key = (schoolId: string | null, sessionId: string | null) => `mskool.setup-start.v1.${schoolId ?? "-"}.${sessionId ?? "new"}`;

export function loadKept(schoolId: string | null, sessionId: string | null): KeptAnswers | null {
  try {
    const raw = window.sessionStorage.getItem(key(schoolId, sessionId));
    const kept = raw ? (JSON.parse(raw) as KeptAnswers) : null;
    return kept?.answers && kept.draft?.startDate && kept.firstDay ? kept : null;
  } catch {
    return null;
  }
}

export function keep(schoolId: string | null, sessionId: string | null, kept: KeptAnswers): void {
  try {
    window.sessionStorage.setItem(key(schoolId, sessionId), JSON.stringify(kept));
  } catch {
    // No storage: the form still works, it just empties on a reload.
  }
}

export function forgetKept(schoolId: string | null, sessionId: string | null): void {
  try {
    window.sessionStorage.removeItem(key(schoolId, sessionId));
  } catch {
    // Nothing was stored.
  }
}
