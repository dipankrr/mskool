import type { PublicSiteContent, SectionKey, SitePage, SiteSection } from "@repo/contracts";

/** Pure helpers for changing a site's content. Every one returns a new object. */

export type Path = (string | number)[];

export function getAt(node: unknown, path: Path): unknown {
  return path.reduce<unknown>((at, key) => (at && typeof at === "object" ? (at as Record<string | number, unknown>)[key] : undefined), node);
}

export function setAt<T>(node: T, path: Path, value: unknown): T {
  const [key, ...rest] = path;
  if (key === undefined) return value as T;
  const child = getAt(node, [key]);
  if (typeof key === "number" || Array.isArray(node)) {
    const copy = [...((node as unknown[] | undefined) ?? [])];
    copy[Number(key)] = setAt(child, rest, value);
    return copy as T;
  }
  return { ...(node as object), [key]: setAt(child, rest, value) } as T;
}

export function move<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  if (item !== undefined) copy.splice(to, 0, item);
  return copy;
}

/** Same content, whatever order the keys are in (the database reorders them). */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (!same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  return true;
}

export const pagesOf = (c: PublicSiteContent) => (c.pages as SitePage[] | undefined) ?? [];

/** Where a page's sections live. "" is the home page. */
export function sectionsPath(c: PublicSiteContent, page: string): Path {
  if (!page) return ["sections"];
  return ["pages", pagesOf(c).findIndex((p) => p.slug === page), "sections"];
}
export const sectionsOf = (c: PublicSiteContent, page: string) => (getAt(c, sectionsPath(c, page)) as SiteSection[] | undefined) ?? [];

export const withSections = (c: PublicSiteContent, page: string, change: (list: SiteSection[]) => SiteSection[]) =>
  setAt(c, sectionsPath(c, page), change(sectionsOf(c, page)));

/** A section id nothing on the page uses yet: `classes`, `classes-2`. */
export function freeId(sections: SiteSection[], wanted = "section"): string {
  const used = new Set(sections.map((s) => s.id));
  if (!used.has(wanted)) return wanted;
  let n = 2;
  while (used.has(`${wanted}-${n}`)) n++;
  return `${wanted}-${n}`;
}

export function sectionName(section: SiteSection, names: Record<SectionKey, readonly string[]>): string {
  const title = (section.content as { title?: unknown } | null)?.title;
  const kind = names[section.key][0]!;
  return section.key !== "hero" && typeof title === "string" && title.trim() ? title : kind;
}

/** An address from a page's name. Empty when it has no English letters to use. */
export function slugify(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}

/** Takes a page out along with the menu and footer links that opened it. */
export function withoutPage(c: PublicSiteContent, slug: string): PublicSiteContent {
  const opens = (href: string) => href === `/${slug}` || href.startsWith(`/${slug}#`);
  return {
    ...c,
    pages: pagesOf(c).filter((p) => p.slug !== slug),
    nav: c.nav.filter((l) => !opens(l.href)),
    footer: { ...c.footer, columns: (c.footer.columns ?? []).map((col) => ({ ...col, links: col.links.filter((l) => !opens(l.href)) })) },
  };
}

/** A page's new address, followed by every link that used the old one. */
export function renamePage(c: PublicSiteContent, from: string, to: string): PublicSiteContent {
  const fix = (node: unknown, key = ""): unknown => {
    if (typeof node === "string") return key === "href" && (node === `/${from}` || node.startsWith(`/${from}#`)) ? `/${to}${node.slice(from.length + 1)}` : node;
    if (Array.isArray(node)) return node.map((n) => fix(n));
    if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, fix(v, k)]));
    return node;
  };
  const next = fix(c) as PublicSiteContent;
  return { ...next, pages: pagesOf(next).map((p) => (p.slug === from ? { ...p, slug: to } : p)) };
}
