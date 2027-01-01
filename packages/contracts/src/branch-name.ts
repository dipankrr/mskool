/**
 * TELLING BRANCHES APART. A trust often runs several branches under one name,
 * and that is allowed. Wherever staff pick or see the branch they work in, one
 * that shares its name also says where it is: its city, or its code when the
 * city is missing or shared too (codes are unique in a trust). A name nobody
 * else has gets nothing extra. What parents read and what prints keeps the
 * plain name.
 */
export type NamedBranch = { id: string; name: string; code?: string | null; city?: string | null };

const plain = (text: string | null | undefined) => (text ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** What tells this branch from others of the same name. Null when its name is its own. */
export function branchPlace(branches: readonly NamedBranch[], id: string | null | undefined): string | null {
  const own = branches.find((b) => b.id === id);
  if (!own) return null;
  const twins = branches.filter((b) => b.id !== id && plain(b.name) === plain(own.name));
  if (twins.length === 0) return null;
  const city = own.city?.trim();
  if (city && !twins.some((b) => plain(b.city) === plain(city))) return city;
  return own.code?.trim() || city || null;
}

/** The branch on one line: "Ramkrishna School", or "Ramkrishna School, Barasat" when another shares the name. */
export function branchTitle(branches: readonly NamedBranch[], id: string | null | undefined): string {
  const name = branches.find((b) => b.id === id)?.name ?? "";
  const place = branchPlace(branches, id);
  return place ? `${name}, ${place}` : name;
}

/** Another branch already called this, for the hint on the form. */
export function branchNamed<T extends NamedBranch>(branches: readonly T[], name: string, exceptId?: string | null): T | null {
  return plain(name) ? (branches.find((b) => b.id !== exceptId && plain(b.name) === plain(name)) ?? null) : null;
}

/**
 * A new branch's registered name while nobody has typed one: the same as its
 * name, except that "Ramkrishna School, Salt Lake" beside a "Ramkrishna School"
 * is the same registered school with its area added.
 */
export function registeredNameFor(branches: readonly (NamedBranch & { legalName: string })[], name: string): string {
  const typed = plain(name);
  const base = branches
    .filter((b) => plain(b.name) && (typed === plain(b.name) || (typed.startsWith(plain(b.name)) && /^\s*[,(\-–·]/.test(typed.slice(plain(b.name).length)))))
    .sort((a, b) => plain(b.name).length - plain(a.name).length)[0];
  return base ? base.legalName : name;
}
