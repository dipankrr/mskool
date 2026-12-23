import type { PublicSiteContent, SectionKey } from "@repo/contracts";

import { siteCopy as t } from "./copy";

/**
 * What can be typed in each part of a site: one list per section kind, drawn
 * by `field-editor.tsx`. Names and limits follow the content schema in
 * public_site.contract.ts; `fields.test.ts` keeps the two in step.
 */
export type Field =
  | { k: "text"; name: string; label: string; max: number; required?: boolean; long?: boolean; hint?: string; placeholder?: string; type?: "email" | "tel" }
  | { k: "date" | "video" | "map"; name: string; label: string; hint?: string }
  | { k: "image"; name: string; label: string; hint?: string; logo?: boolean }
  | { k: "images"; name: string; label: string; max: number }
  | { k: "link"; name: string; label: string; required?: boolean }
  | { k: "select"; name: string; label: string; options: { value: string; label: string }[] }
  | { k: "strings"; name: string; label: string; item: string; max: number; itemMax: number; long?: boolean; type?: "tel" }
  | { k: "list"; name: string; label: string; item: string; max: number; min?: number; fields: Field[]; title: string; blank: Record<string, unknown>; staff?: boolean }
  | { k: "table" };

const f = t.f;
/** A stand-in for a new item. The publish check spots the brackets. */
const p = (words: string) => `[${words}]`;

const title: Field = { k: "text", name: "title", label: f.title, max: 200, required: true };
const subtitle: Field = { k: "text", name: "subtitle", label: f.subtitle, max: 400, long: true };
const buttons: Field = {
  k: "list", name: "ctas", label: f.buttons, item: f.buttonText, max: 2, title: "label",
  blank: { label: p(f.buttonText), href: "#top", style: "primary" },
  fields: [
    { k: "text", name: "label", label: f.buttonText, max: 40, required: true },
    { k: "link", name: "href", label: f.goesTo, required: true },
    { k: "select", name: "style", label: f.style, options: [{ value: "primary", label: f.styles.primary }, { value: "secondary", label: f.styles.secondary }] },
  ],
};

export const SECTION_FIELDS: Record<SectionKey, Field[]> = {
  hero: [
    title,
    subtitle,
    { k: "text", name: "ribbon", label: f.ribbon, max: 80 },
    { k: "images", name: "images", label: f.photos, max: 6 },
    { k: "select", name: "layout", label: f.layout, options: [{ value: "", label: f.layouts.auto }, { value: "collage", label: f.layouts.collage }, { value: "split", label: f.layouts.split }, { value: "cover", label: f.layouts.cover }] },
    buttons,
  ],
  stats: [
    { k: "list", name: "items", label: f.numbers, item: f.number, max: 6, min: 1, title: "label", blank: { value: "[0]", label: p(f.label) }, fields: [
      { k: "text", name: "value", label: f.number, max: 20, required: true },
      { k: "text", name: "label", label: f.label, max: 80, required: true },
    ] },
  ],
  about: [title, { k: "text", name: "body", label: f.body, max: 3000, long: true }, { k: "images", name: "images", label: f.photos, max: 4 }, buttons],
  cardGrid: [
    title,
    subtitle,
    { k: "list", name: "cards", label: f.cards, item: f.card, max: 24, min: 1, title: "title", blank: { title: p(f.cardTitle), description: "" }, fields: [
      { k: "text", name: "title", label: f.cardTitle, max: 200, required: true },
      { k: "text", name: "description", label: f.description, max: 2000, long: true },
      { k: "image", name: "imageUrl", label: f.photo },
      { k: "video", name: "videoId", label: f.video, hint: t.f.videoHint },
      { k: "text", name: "badge", label: f.badge, max: 60 },
      { k: "strings", name: "bullets", label: f.points, item: f.point, max: 10, itemMax: 200 },
      { k: "link", name: "href", label: f.goesTo },
    ] },
  ],
  message: [
    title,
    { k: "text", name: "body", label: f.body, max: 4000, long: true, required: true },
    { k: "text", name: "name", label: f.name, max: 120, required: true },
    { k: "text", name: "designation", label: f.designation, max: 120 },
    { k: "image", name: "imageUrl", label: f.photo },
  ],
  faculty: [
    title,
    subtitle,
    { k: "list", name: "members", label: f.teachers, item: f.teacher, max: 50, min: 1, title: "name", staff: true, blank: { name: p(f.name), designation: p(f.designation) }, fields: [
      { k: "text", name: "name", label: f.name, max: 120, required: true },
      { k: "text", name: "designation", label: f.designation, max: 120, required: true },
      { k: "text", name: "qualification", label: f.qualification, max: 200 },
      { k: "image", name: "imageUrl", label: f.photo },
    ] },
  ],
  steps: [
    title,
    subtitle,
    { k: "list", name: "items", label: f.steps, item: f.step, max: 8, min: 1, title: "title", blank: { title: p(f.step) }, fields: [
      { k: "text", name: "title", label: f.step, max: 120, required: true },
      { k: "text", name: "body", label: f.body, max: 600, long: true },
    ] },
    buttons,
  ],
  gallery: [title, subtitle, { k: "images", name: "images", label: f.photos, max: 200 }],
  testimonials: [
    title,
    subtitle,
    { k: "list", name: "items", label: f.quotes, item: f.parent, max: 12, min: 1, title: "name", blank: { quote: p(f.quote), name: p(f.parent) }, fields: [
      { k: "text", name: "quote", label: f.quote, max: 800, long: true, required: true },
      { k: "text", name: "name", label: f.name, max: 120, required: true },
      { k: "text", name: "relation", label: f.relation, max: 120 },
    ] },
  ],
  notices: [
    title,
    subtitle,
    { k: "list", name: "items", label: f.notices, item: f.notice, max: 30, min: 1, title: "title", blank: { title: p(f.notice) }, fields: [
      { k: "text", name: "title", label: f.notice, max: 200, required: true },
      { k: "date", name: "date", label: f.date },
      { k: "text", name: "body", label: f.body, max: 1500, long: true },
      { k: "link", name: "href", label: f.goesTo },
    ] },
  ],
  faq: [
    title,
    subtitle,
    { k: "list", name: "items", label: f.questions, item: f.question, max: 30, min: 1, title: "question", blank: { question: p(f.question), answer: p(f.answer) }, fields: [
      { k: "text", name: "question", label: f.question, max: 300, required: true },
      { k: "text", name: "answer", label: f.answer, max: 3000, long: true, required: true },
    ] },
  ],
  table: [title, subtitle, { k: "table" }, { k: "text", name: "note", label: f.note, max: 600, long: true }],
  ctaBanner: [title, subtitle, { k: "image", name: "imageUrl", label: f.photo }, buttons],
  enquiry: [
    title,
    subtitle,
    { k: "strings", name: "classes", label: f.classes, item: f.className, max: 30, itemMax: 60 },
    { k: "text", name: "buttonLabel", label: f.buttonText, max: 40 },
    { k: "text", name: "thanks", label: f.thanks, max: 300, long: true },
  ],
  contact: [
    title,
    subtitle,
    { k: "text", name: "address", label: f.address, max: 400, long: true },
    { k: "map", name: "mapEmbedUrl", label: f.map, hint: f.mapHint },
    { k: "strings", name: "phones", label: f.phones, item: f.phone, max: 3, itemMax: 20, type: "tel" },
    { k: "text", name: "email", label: f.email, max: 200, type: "email" },
    { k: "text", name: "hours", label: f.hours, max: 200, long: true },
  ],
};

/** Texts the schema wants present even when empty: cleared to "", not removed. */
export const KEEP_EMPTY = new Set(["body", "address", "hours", "email", "alt"]);

export const HEADER_FIELDS: Field[] = [
  { k: "text", name: "chrome.orgName", label: f.orgName, max: 200, required: true },
  { k: "image", name: "chrome.logoUrl", label: f.logo, logo: true },
  { k: "text", name: "chrome.tagline", label: f.tagline, max: 200 },
  { k: "text", name: "chrome.announcement.text", label: f.announcement, max: 160, hint: f.announcementHint },
  { k: "link", name: "chrome.announcement.href", label: f.announcementLink },
  { k: "text", name: "chrome.whatsapp", label: f.whatsapp, max: 20, type: "tel", hint: f.whatsappHint },
  { k: "text", name: "chrome.topbar.phone", label: f.topPhone, max: 20, type: "tel" },
  { k: "text", name: "chrome.topbar.email", label: f.topEmail, max: 200, type: "email" },
  { k: "text", name: "chrome.topbar.hours", label: f.topHours, max: 120 },
];

const linkFields: Field[] = [
  { k: "text", name: "label", label: f.menuText, max: 80, required: true },
  { k: "link", name: "href", label: f.goesTo, required: true },
];
const newLink = { label: p(f.menuItem), href: "#top" };

export const NAV_FIELDS: Field[] = [
  { k: "list", name: "nav", label: f.menu, item: f.menuItem, max: 10, title: "label", blank: newLink, fields: linkFields },
];

export const FOOTER_FIELDS: Field[] = [
  { k: "text", name: "footer.blurb", label: f.blurb, max: 600, long: true },
  { k: "text", name: "footer.tagline", label: f.tagline, max: 100 },
  { k: "list", name: "footer.columns", label: f.columns, item: f.column, max: 4, title: "heading", blank: { heading: p(f.column), links: [] }, fields: [
    { k: "text", name: "heading", label: f.title, max: 80, required: true },
    { k: "list", name: "links", label: f.links, item: f.menuItem, max: 8, title: "label", blank: newLink, fields: linkFields },
  ] },
  { k: "list", name: "footer.social", label: f.social, item: f.socialItem, max: 6, title: "label", blank: { label: "Facebook", href: "https://facebook.com/" }, fields: [
    { k: "text", name: "label", label: f.name, max: 40, required: true },
    { k: "link", name: "href", label: f.goesTo, required: true },
  ] },
  { k: "text", name: "footer.copyright", label: f.copyright, max: 200 },
];

export const SEO_FIELDS: Field[] = [
  { k: "text", name: "seo.title", label: f.seoTitle, max: 120 },
  { k: "text", name: "seo.description", label: f.seoDescription, max: 300, long: true },
  { k: "image", name: "seo.imageUrl", label: f.seoImage, hint: f.seoImageHint },
];

/** The words for a field path, for "Not saved: check Heading". */
export function fieldLabel(content: PublicSiteContent, path: (string | number)[]): string {
  const inside = path.indexOf("content");
  const sectionAt = path.slice(0, inside);
  let fields: Field[] = [...HEADER_FIELDS, ...NAV_FIELDS, ...FOOTER_FIELDS, ...SEO_FIELDS];
  let rest = path;
  if (inside > 0) {
    const section = sectionAt.reduce<unknown>((n, k) => (n as Record<string | number, unknown>)?.[k], content) as { key: SectionKey };
    fields = SECTION_FIELDS[section.key];
    rest = path.slice(inside + 1);
  }
  let label = inside > 0 ? "" : t.title;
  while (rest.length > 0) {
    const text = rest.join(".");
    const hit = fields.find((x) => "name" in x && (text === x.name || text.startsWith(`${x.name}.`)));
    if (!hit || !("name" in hit)) break;
    label = hit.label;
    rest = rest.slice(hit.name.split(".").length);
    if (hit.k !== "list") break;
    label = hit.item;
    fields = hit.fields;
    rest = rest.slice(1);
  }
  return label || t.title;
}
