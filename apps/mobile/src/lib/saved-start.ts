import AsyncStorage from "@react-native-async-storage/async-storage";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import * as Updates from "expo-updates";

/*
 * What the app needs to open, kept on the phone, so opening it again never
 * waits on the server; the server's answer replaces it when it lands. Kept
 * for that login alone, and signing out deletes it.
 *
 * A family login keeps its last Home. A staff login keeps only who they are,
 * what they may do and their branch's sessions: the shell opens at once and
 * every number on it still comes fresh. Permissions here are a hint for what
 * to draw; the server checks every request.
 */
const STORAGE_KEY = "family.saved";
const VERSION = 2;
/** The running code. Another build may expect answers of another shape. */
const BUILD = Updates.updateId ?? Updates.runtimeVersion ?? "";
/** Several answers land together: one write for all of them. */
const SETTLE_MS = 1_000;

/** Who is signed in and which children: good whatever the date. */
const WHO = ["me.get", "portal.children.list"];
/** What Home shows. It counts days of this month, so it is not reused in the next. */
const HOME = [
  "portalHomework.list",
  "portalAttendance.session",
  "portalAttendance.month",
  "portalTimetable.days",
  "portalExam.schedule.list",
  "portalExam.schedule.detail",
  "portalExam.results.session",
  "portalFees.summary",
];

/** What the staff shell opens on. */
const STAFF = ["me.get", "academic.year.list"];

type Entry = { key: QueryKey; data: unknown; at: number };
type Saved = { version: number; build: string; userId: string; month: string; entries: Entry[] };

const pathOf = (key: QueryKey) => (Array.isArray(key[0]) ? key[0].join(".") : "");
const monthOf = (now: Date) => `${now.getFullYear()}-${now.getMonth() + 1}`;
const isKept = (key: QueryKey) => WHO.includes(pathOf(key)) || HOME.includes(pathOf(key)) || STAFF.includes(pathOf(key));

type Me = {
  user?: { id?: string; mustChangePassword?: boolean };
  portal?: { studentIds?: unknown[] } | null;
  memberships?: unknown[];
};

/** What this login keeps. Null when it opens neither app, or must first set a password. */
function keptFor(me: Me): string[] | null {
  if (me.user?.mustChangePassword) return null;
  // The same order as the index route: any staff access opens the staff app.
  if ((me.memberships?.length ?? 0) > 0) return STAFF;
  if ((me.portal?.studentIds?.length ?? 0) > 0) return [...WHO, ...HOME];
  return null;
}

/** What there is to keep, or null when there is nothing this login may open on. */
export function snapshot(client: QueryClient, userId: string, now: Date): Saved | null {
  const entries = client
    .getQueryCache()
    .getAll()
    .filter((q) => q.state.data !== undefined && isKept(q.queryKey))
    .map((q) => ({ key: q.queryKey, data: q.state.data, at: q.state.dataUpdatedAt }));
  const me = entries.find((e) => pathOf(e.key) === "me.get")?.data as Me | undefined;
  const kept = me?.user?.id === userId ? keptFor(me) : null;
  if (!kept) return null;
  return {
    version: VERSION,
    build: BUILD,
    userId,
    month: monthOf(now),
    entries: entries.filter((e) => kept.includes(pathOf(e.key))),
  };
}

/** Puts a kept start back. False when it is not this login's, or can't be read. */
export function putBack(client: QueryClient, raw: string, userId: string, now: Date): boolean {
  let saved: Partial<Saved> | null;
  try {
    saved = JSON.parse(raw) as Partial<Saved> | null;
  } catch {
    return false;
  }
  if (saved?.version !== VERSION || saved.build !== BUILD || saved.userId !== userId || !Array.isArray(saved.entries)) return false;
  const paths = saved.month === monthOf(now) ? [...HOME, ...WHO, ...STAFF] : [...WHO, ...STAFF];
  // `me.get` opens the app, so it goes in after everything the first screen reads.
  const order = (e: Entry) => (pathOf(e.key) === "me.get" ? 1 : 0);
  for (const e of [...saved.entries].sort((a, b) => order(a) - order(b))) {
    // An answer that has already come from the server is newer.
    if (paths.includes(pathOf(e.key)) && client.getQueryData(e.key) === undefined) client.setQueryData(e.key, e.data, { updatedAt: e.at });
  }
  return true;
}

/** Whose start is being kept now; null while nobody's is. */
let owner: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function settle() {
  if (timer) clearTimeout(timer);
  timer = null;
}

/** Opens on this login's last start and keeps the next ones. Returns the stop. */
export function keepStart(client: QueryClient, userId: string): () => void {
  let stopped = false;
  let unsubscribe: (() => void) | null = null;
  owner = userId;

  const save = () => {
    timer = null;
    if (owner !== userId) return;
    const saved = snapshot(client, userId, new Date());
    // Nothing to open on any more (access taken away, a password to set): the
    // old copy must go too, or every launch would open on it first.
    if (saved) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved)).catch(() => undefined);
    else void AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
  };

  void AsyncStorage.getItem(STORAGE_KEY)
    .catch(() => null)
    .then((raw) => {
      if (stopped || owner !== userId) return;
      if (raw && !putBack(client, raw, userId, new Date())) void AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
      unsubscribe = client.getQueryCache().subscribe((event) => {
        if (event.type !== "updated" || event.action.type !== "success" || !isKept(event.query.queryKey)) return;
        settle();
        timer = setTimeout(save, SETTLE_MS);
      });
    });

  return () => {
    stopped = true;
    unsubscribe?.();
    if (owner === userId) {
      owner = null;
      settle();
    }
  };
}

/** Signed out: nothing of this login's start stays on the phone. */
export async function forgetStart(): Promise<void> {
  owner = null;
  settle();
  await AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
}
