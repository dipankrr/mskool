import type { AcademicYear, Me } from "@/lib/trpc/types";

/**
 * WHO I AM AND WHICH SESSIONS THERE ARE, FROM THE LAST VISIT. The page opens
 * with these while fresh ones are fetched, instead of waiting on two requests
 * before it can ask for anything else. Only hints: the server checks every call.
 *
 * It belongs to one person, so it is dropped at sign-in and sign-out
 * (lib/session-boundary.ts), and to one build, whose shapes it was saved in.
 */
export const REMEMBERED_KEY = "mskool.remembered.v1";

export type Remembered = {
  build: string;
  me: Me;
  organizationId: string;
  schoolId: string;
  sessions: AcademicYear[];
};

const BUILD = process.env.NEXT_PUBLIC_BUILD ?? "";

export function recall(): Remembered | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(REMEMBERED_KEY) ?? "null") as Remembered | null;
    return saved?.build === BUILD ? saved : null;
  } catch {
    return null;
  }
}

export function remember(what: Omit<Remembered, "build">): void {
  try {
    window.localStorage.setItem(REMEMBERED_KEY, JSON.stringify({ ...what, build: BUILD }));
  } catch {
    // No storage: the next visit waits for the server, as it did before.
  }
}

export function forget(): void {
  try {
    window.localStorage.removeItem(REMEMBERED_KEY);
  } catch {
    // Nothing was saved either.
  }
}
