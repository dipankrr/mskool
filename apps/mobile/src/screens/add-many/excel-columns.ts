import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Column matches remembered per school on this phone (ADR-084, mockup D4):
 * the next file from the same old software matches itself. A header maps to
 * one of ours, or "skip".
 */
const KEY = "mskool.addMany.columns";

type Store = Record<string, Record<string, string>>;

/** "Student's Name:" and "student name" are the same header. Keys never leave the phone. */
const plainHeader = (header: string) =>
  header
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

async function read(): Promise<Store> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Store) : {};
  } catch {
    return {};
  }
}

export async function rememberedColumns(schoolId: string): Promise<Record<string, string>> {
  return (await read())[schoolId] ?? {};
}

export async function rememberColumns(schoolId: string, headers: string[], targets: (string | null)[]) {
  const all = await read();
  const mine = { ...all[schoolId] };
  headers.forEach((h, i) => {
    const key = plainHeader(h);
    if (key) mine[key] = targets[i] ?? "skip";
  });
  await AsyncStorage.setItem(KEY, JSON.stringify({ ...all, [schoolId]: mine })).catch(() => undefined);
}

/** The server's guesses, with what this school matched before winning. Each of ours once. */
export function withRemembered(
  headers: string[],
  guesses: (string | null)[],
  remembered: Record<string, string>,
): (string | null)[] {
  const mine = headers.map((h) => remembered[plainHeader(h)]);
  const used = new Set(mine.filter((t): t is string => Boolean(t) && t !== "skip"));
  return headers.map((_, i) => {
    const r = mine[i];
    if (r !== undefined) return r === "skip" ? null : r;
    const g = guesses[i] ?? null;
    if (!g || used.has(g)) return null;
    used.add(g);
    return g;
  });
}
