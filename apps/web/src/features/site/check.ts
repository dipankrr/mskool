import type { ContactSection, PublicSiteContent, SitePage, SiteSection } from "@repo/contracts";

import { hasPrompt } from "./templates";

/** Where in the site something is: which page, which section. */
export type Place = { page: string; index: number };
export type SiteIssue = {
  kind: "sampleText" | "samplePicture" | "contact" | "deadLink";
  /** Null: the menu, header or footer. */
  place: Place | null;
  /** The field to open, as the editor's path. */
  path?: string;
  /** The words or link that need a look. */
  detail: string;
};

/** Wording of the first template (2026-10), before prompts had brackets. */
const OLD_SAMPLE = /— replace\b|, replace with real staff|^Sample (subtitle|stat|event|activity|celebration|program|tag|card|skill|strength|resource|link|campus|achiever|class|project|entry|answer|line|highlight|facility|photo|Teacher|Member)\b|^SAMPLE CONTENT/i;
const PICTURE = /^\/(site-templates|sites\/placeholders)\//;

function texts(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  if (!node || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([key, value]) => texts(value, path ? `${path}.${key}` : key));
}

/**
 * What a visitor would notice is unfinished. Hidden sections and pages are
 * skipped: nobody sees them. One line per section and kind, so the list stays
 * short enough to act on.
 */
export function siteIssues(content: PublicSiteContent): SiteIssue[] {
  const issues: SiteIssue[] = [];
  const pages = ((content.pages as SitePage[] | undefined) ?? []).filter((p) => !p.hidden);
  const all: { page: string; sections: SiteSection[] }[] = [
    { page: "", sections: content.sections as SiteSection[] },
    ...pages.map((p) => ({ page: p.slug, sections: p.sections })),
  ];
  const home = new Set(all[0]!.sections.flatMap((s) => (s.id && !s.hidden ? [s.id] : [])));
  const slugs = new Set(pages.map((p) => p.slug));

  const dead = (href: string, here: Set<string>): boolean => {
    if (href === "#") return true;
    if (href === "#top" || href === "/") return false;
    if (href.startsWith("/#")) return !home.has(href.slice(2));
    if (href.startsWith("#")) return !here.has(href.slice(1)) && !home.has(href.slice(1));
    if (href.startsWith("/")) return !slugs.has(href.slice(1).split(/[/#?]/)[0]!);
    return false;
  };

  const look = (node: unknown, place: Place | null, here: Set<string>, prefix = "") => {
    const seen = new Set<string>();
    const add = (kind: SiteIssue["kind"], path: string, detail: string) => {
      const key = kind === "deadLink" ? kind + path : kind;
      if (seen.has(key)) return;
      seen.add(key);
      issues.push({ kind, place, path, detail });
    };
    for (const [path, value] of texts(node, prefix)) {
      if (!value) continue;
      if (PICTURE.test(value)) add("samplePicture", path, "");
      else if (/(^|\.)href$/.test(path)) {
        if (dead(value, here)) add("deadLink", path, value);
      } else if (hasPrompt(value) || OLD_SAMPLE.test(value)) add("sampleText", path, value.slice(0, 60));
    }
  };

  look(content.chrome, null, home, "chrome");
  look(content.nav, null, home, "nav");
  look({ ...content.footer, social: [] }, null, home, "footer");
  for (const { page, sections } of all) {
    const here = new Set(sections.flatMap((s) => (s.id && !s.hidden ? [s.id] : [])));
    sections.forEach((section, index) => {
      if (section.hidden) return;
      look(section.content, { page, index }, here);
      if (section.key === "contact") {
        const c = section.content as ContactSection;
        if (c.email.endsWith("@example.com")) issues.push({ kind: "contact", place: { page, index }, path: "email", detail: c.email });
        else if (c.phones.length === 0 || c.phones.some((p) => /90000 ?00000/.test(p))) issues.push({ kind: "contact", place: { page, index }, path: "phones", detail: c.phones[0] ?? "" });
      }
    });
  }
  return issues;
}
