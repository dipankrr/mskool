import AsyncStorage from "@react-native-async-storage/async-storage";
import type { QueryClient, QueryKey } from "@tanstack/react-query";

/*
 * The last Home, kept on the phone, so opening the app again shows it at once
 * and the server's answer replaces it when it lands. Only a family login's
 * own reads are kept, for that login alone, and signing out deletes them.
 */
const STORAGE_KEY = "family.saved";
const VERSION = 1;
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

type Entry = { key: QueryKey; data: unknown; at: number };
type Saved = { version: number; userId: string; month: string; entries: Entry[] };

const pathOf = (key: QueryKey) => (Array.isArray(key[0]) ? key[0].join(".") : "");
const monthOf = (now: Date) => `${now.getFullYear()}-${now.getMonth() + 1}`;
const isKept = (key: QueryKey) => WHO.includes(pathOf(key)) || HOME.includes(pathOf(key));

/** A family login: it has children and no staff access. */
function isFamily(me: unknown): boolean {
  const { portal, memberships } = (me ?? {}) as { portal?: { studentIds?: unknown[] } | null; memberships?: unknown[] };
  return (portal?.studentIds?.length ?? 0) > 0 && (memberships?.length ?? 0) === 0;
}

/** What there is to keep, or null when this is not a family login. */
export function snapshot(client: QueryClient, userId: string, now: Date): Saved | null {
  const entries = client
    .getQueryCache()
    .getAll()
    .filter((q) => q.state.data !== undefined && isKept(q.queryKey))
    .map((q) => ({ key: q.queryKey, data: q.state.data, at: q.state.dataUpdatedAt }));
  const me = entries.find((e) => pathOf(e.key) === "me.get")?.data;
  if (!isFamily(me) || (me as { user?: { id?: string } }).user?.id !== userId) return null;
  return { version: VERSION, userId, month: monthOf(now), entries };
}

/** Puts a kept Home back. False when it is not this login's, or can't be read. */
export function putBack(client: QueryClient, raw: string, userId: string, now: Date): boolean {
  let saved: Partial<Saved> | null;
  try {
    saved = JSON.parse(raw) as Partial<Saved> | null;
  } catch {
    return false;
  }
  if (saved?.version !== VERSION || saved.userId !== userId || !Array.isArray(saved.entries)) return false;
  const paths = saved.month === monthOf(now) ? [...HOME, ...WHO] : WHO;
  // `me.get` opens the family app, so it goes in after everything Home reads.
  const order = (e: Entry) => (pathOf(e.key) === "me.get" ? 1 : 0);
  for (const e of [...saved.entries].sort((a, b) => order(a) - order(b))) {
    // An answer that has already come from the server is newer.
    if (paths.includes(pathOf(e.key)) && client.getQueryData(e.key) === undefined) client.setQueryData(e.key, e.data, { updatedAt: e.at });
  }
  return true;
}

/** Whose Home is being kept now; null while nobody's is. */
let owner: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function settle() {
  if (timer) clearTimeout(timer);
  timer = null;
}

/** Shows this login's last Home and keeps the next ones. Returns the stop. */
export function keepHome(client: QueryClient, userId: string): () => void {
  let stopped = false;
  let unsubscribe: (() => void) | null = null;
  owner = userId;

  const save = () => {
    timer = null;
    if (owner !== userId) return;
    const saved = snapshot(client, userId, new Date());
    if (saved) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved)).catch(() => undefined);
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

/** Signed out: nothing of this login's Home stays on the phone. */
export async function forgetHome(): Promise<void> {
  owner = null;
  settle();
  await AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
}
