import type { PublicSiteContent, SectionKey, SiteFacts, SiteLanguage, SiteSection, SiteTheme } from "@repo/contracts";

/**
 * THE TEMPLATES (ADR-101). A template is data: a look, colours, fonts, a
 * language and which sections it opens with. The words come from what the
 * school already told mskool (its name, branches, classes), so a new site
 * says true things from the first minute.
 *
 * What we can't know is written as a prompt in [square brackets] and its
 * section starts HIDDEN. `check.ts` finds any prompt left in a visible
 * section before publishing. A template never reads another school's site.
 */

export interface SiteTemplate {
  /** Stored in `org_public_sites.preset`; never rename one. */
  id: string;
  version: number;
  language: SiteLanguage;
  theme: SiteTheme;
  sections: SectionKey[];
}

type Palette = Pick<SiteTheme, "colorPrimary" | "colorAccent" | "colorSurface" | "colorSurfaceAlt" | "colorInk" | "colorOnPrimary">;
const palette = (colorPrimary: string, colorAccent: string, colorSurface: string, colorSurfaceAlt: string, colorInk: string, colorOnPrimary = "#FFFFFF"): Palette => ({
  colorPrimary, colorAccent, colorSurface, colorSurfaceAlt, colorInk, colorOnPrimary,
});

/** Ready colour sets. Each was checked for readable text on every surface. */
export const PALETTES = {
  forest: palette("#155E4B", "#E8542F", "#FBF6DC", "#FDFBF0", "#1E3A34", "#FDFBF0"),
  sky: palette("#14608A", "#E4527A", "#EEF8FD", "#FFFFFF", "#17303F"),
  navy: palette("#1F3354", "#C99A3B", "#FFFFFF", "#F4F5F8", "#1B2333"),
  brick: palette("#7A2318", "#E0A526", "#FFFFFF", "#FAF4EC", "#33201C"),
  cobalt: palette("#1D3FBB", "#FF7A45", "#FFFFFF", "#F1F4FC", "#131A2E"),
  leaf: palette("#1E6B4A", "#F2B705", "#FFFFFF", "#F1F6F1", "#17261F"),
  plum: palette("#5A2A63", "#EE8A3C", "#FFFFFF", "#F8F3F8", "#2A1B2D"),
  slate: palette("#27343D", "#2F9C95", "#FFFFFF", "#F2F5F6", "#1A2328"),
  coral: palette("#17181C", "#FF6B42", "#FFFFFF", "#F3F2EF", "#17181C"),
  mustard: palette("#C8166A", "#F0BE3C", "#FFFFFF", "#FFF7E0", "#1D1B1A"),
} satisfies Record<string, Palette>;
export type PaletteName = keyof typeof PALETTES;

const FULL: SectionKey[] = ["hero", "stats", "about", "cardGrid", "message", "faculty", "steps", "gallery", "testimonials", "notices", "faq", "ctaBanner", "enquiry", "contact"];

export const TEMPLATES: SiteTemplate[] = [
  { id: "ujjwal-kids", version: 2, language: "en", theme: { look: "playful", ...PALETTES.forest, fontHeading: "Baloo 2", fontBody: "Nunito" }, sections: FULL },
  { id: "heritage", version: 1, language: "en", theme: { look: "classic", ...PALETTES.navy, fontHeading: "Lora", fontBody: "Source Sans 3" }, sections: ["hero", "stats", "message", "about", "cardGrid", "notices", "faculty", "gallery", "testimonials", "steps", "faq", "ctaBanner", "enquiry", "contact"] },
  { id: "horizon", version: 1, language: "en", theme: { look: "modern", ...PALETTES.cobalt, fontHeading: "Bricolage Grotesque", fontBody: "Figtree" }, sections: ["hero", "stats", "cardGrid", "about", "gallery", "steps", "testimonials", "faculty", "message", "notices", "faq", "ctaBanner", "enquiry", "contact"] },
  { id: "skyline", version: 1, language: "en", theme: { look: "grand", ...PALETTES.coral, fontHeading: "Instrument Sans", fontBody: "Instrument Sans" }, sections: ["hero", "stats", "about", "cardGrid", "message", "gallery", "faculty", "steps", "testimonials", "notices", "faq", "ctaBanner", "enquiry", "contact"] },
  { id: "copybook", version: 1, language: "en", theme: { look: "paper", ...PALETTES.mustard, fontHeading: "Zilla Slab", fontBody: "Montserrat" }, sections: ["hero", "about", "cardGrid", "stats", "message", "steps", "faculty", "gallery", "testimonials", "notices", "faq", "ctaBanner", "enquiry", "contact"] },
  { id: "pathshala", version: 1, language: "bn", theme: { look: "classic", ...PALETTES.brick, fontHeading: "Noto Serif Bengali", fontBody: "Hind Siliguri" }, sections: ["hero", "stats", "about", "message", "cardGrid", "notices", "faculty", "gallery", "steps", "testimonials", "faq", "ctaBanner", "enquiry", "contact"] },
  { id: "junior", version: 1, language: "en", theme: { look: "playful", ...PALETTES.sky, fontHeading: "Baloo 2", fontBody: "Nunito" }, sections: ["hero", "about", "cardGrid", "gallery", "stats", "faculty", "testimonials", "steps", "message", "notices", "faq", "ctaBanner", "enquiry", "contact"] },
  { id: "one-page", version: 1, language: "en", theme: { look: "modern", ...PALETTES.leaf, fontHeading: "Figtree", fontBody: "Figtree" }, sections: ["hero", "about", "notices", "table", "enquiry", "contact"] },
];

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);

/** Fonts that have Bangla letters of their own, for a site switched to Bangla. */
export const BANGLA_FONTS: Record<NonNullable<SiteTheme["look"]>, Pick<SiteTheme, "fontHeading" | "fontBody">> = {
  playful: { fontHeading: "Baloo Da 2", fontBody: "Hind Siliguri" },
  classic: { fontHeading: "Noto Serif Bengali", fontBody: "Hind Siliguri" },
  modern: { fontHeading: "Hind Siliguri", fontBody: "Hind Siliguri" },
  grand: { fontHeading: "Anek Bangla", fontBody: "Hind Siliguri" },
  paper: { fontHeading: "Noto Serif Bengali", fontBody: "Hind Siliguri" },
};

type PicNo = 1 | 2 | 3 | 4 | 5 | 6;
/** The sample pictures. The grand look has its own set: sunlit school buildings, rendered for us. */
const picture = (look: SiteTheme["look"]) => (n: PicNo) => `/site-templates/${look === "grand" ? `skyline-${n}.webp` : `placeholder-${n}.svg`}`;

const BOARD_EN: Record<string, string> = { cbse: "CBSE", icse: "ICSE", ib: "IB", state: "the state board" };
const BOARD_BN: Record<string, string> = { cbse: "CBSE", icse: "ICSE", ib: "IB", state: "রাজ্য বোর্ড" };

/** What the words are built from. */
function read(facts: SiteFacts) {
  const main = facts.schools[0];
  const phones = [...new Set([facts.phone, ...facts.schools.map((s) => s.phone)].filter((p): p is string => Boolean(p && p.length >= 6 && p.length <= 20)))].slice(0, 3);
  const email = facts.email ?? facts.schools.map((s) => s.email).find(Boolean) ?? "";
  return {
    name: facts.orgName.trim().slice(0, 200) || "Our School",
    main,
    phones,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "",
    address: main?.address ?? "",
    first: facts.classes[0],
    last: facts.classes[facts.classes.length - 1],
    classes: facts.classes,
    branches: facts.schools,
    year: main?.establishedYear ?? null,
    board: main?.board ?? "",
    principal: main?.principalName ?? "",
  };
}
type Known = ReturnType<typeof read>;

/** Classes in two to four groups, for the "What we teach" cards. */
function groups(classes: string[]): string[][] {
  if (classes.length <= 4) return classes.map((c) => [c]);
  const size = Math.ceil(classes.length / Math.min(4, Math.ceil(classes.length / 3)));
  return Array.from({ length: Math.ceil(classes.length / size) }, (_, i) => classes.slice(i * size, (i + 1) * size));
}
const span = (g: string[], to: string) => (g.length === 1 ? g[0]! : `${g[0]} ${to} ${g[g.length - 1]}`);

function wordsEn(k: Known) {
  const board = BOARD_EN[k.board];
  const range = k.first && k.last && k.first !== k.last ? `${k.first} to ${k.last}` : k.first;
  return {
    hero: { title: k.name, subtitle: [range ? `Classes from ${range}` : "A school for your child", board ? `, following ${board}` : "", "."].join("") },
    apply: "Ask about admission",
    callUs: "Call the school",
    stats: [["[00]", "Students"], ["[00]", "Teachers"], ["[00]", "Classrooms"], [k.year ? String(k.year) : "[Year]", "Started in"]],
    about: { title: `About ${k.name}`, body: [`${k.name} is a school${k.address ? ` at ${k.address}` : ""}.`, range ? `We teach ${range}.` : "", k.year ? `The school started in ${k.year}.` : "", k.branches.length > 1 ? `We have ${k.branches.length} branches.` : ""].filter(Boolean).join(" ") },
    teach: { title: "Classes we teach", to: "to", card: (g: string[]) => ({ title: span(g, "to"), description: "[What children learn in these classes]" }), blank: ["[Pre-primary]", "[Primary]", "[Secondary]"] },
    branches: "Our branches",
    message: { title: "From the principal", body: "[A few lines from the principal to parents]", name: k.principal || "[Principal's name]", designation: "Principal" },
    faculty: { title: "Our teachers", name: "[Teacher's name]", role: "[Subject or post]" },
    steps: { title: "How to take admission", items: [["Send an enquiry", "Fill the form on this page or call the school."], ["Visit the school", "Come and see the classrooms and meet us."], ["Bring the papers", "[Which papers parents should bring]"], ["Finish admission", "Fill the admission form at the school office."]] },
    gallery: "Photos from school",
    quotes: { title: "What parents say", quote: "[A parent's own words]", name: "[Parent's name]", relation: "[Child's class]" },
    notices: { title: "Notices", item: "[Notice or event]" },
    faq: { title: "Questions parents ask", items: [["How do I take admission?", "Send the enquiry form on this page or call the school office."], ["What are the school timings?", "[School start and end time]"], ["Is there a school bus?", "[Yes or no, and which areas]"]] },
    table: { title: "Fees", columns: ["Class", "Admission fee", "Monthly fee"], cell: "[Amount]" },
    banner: { title: "Admissions are open", subtitle: "Send your number and the school will call you." },
    enquiry: { title: "Ask about admission", subtitle: "Leave your name and number. The school will call you back." },
    contact: { title: "Contact us", hours: "[Office days and hours]" },
    nav: { about: "About", classes: "Classes", admission: "Admission", contact: "Contact", home: "Home" },
    footer: { links: "On this site" },
    alt: "Sample picture",
  };
}
type Words = ReturnType<typeof wordsEn>;

function wordsBn(k: Known): Words {
  const board = BOARD_BN[k.board];
  const range = k.first && k.last && k.first !== k.last ? `${k.first} থেকে ${k.last}` : k.first;
  return {
    hero: { title: k.name, subtitle: [range ? `${range} পর্যন্ত পড়ানো হয়` : "আপনার সন্তানের স্কুল", board ? `, বোর্ড: ${board}` : "", "।"].join("") },
    apply: "ভর্তির খোঁজ নিন",
    callUs: "স্কুলে ফোন করুন",
    stats: [["[00]", "ছাত্রছাত্রী"], ["[00]", "শিক্ষক-শিক্ষিকা"], ["[00]", "ক্লাসরুম"], [k.year ? String(k.year) : "[সাল]", "শুরু"]],
    about: { title: "আমাদের স্কুল", body: [`${k.name}${k.address ? `, ${k.address}` : ""}।`, range ? `এখানে ${range} পর্যন্ত পড়ানো হয়।` : "", k.year ? `স্কুল শুরু হয় ${k.year} সালে।` : "", k.branches.length > 1 ? `আমাদের ${k.branches.length} টি শাখা আছে।` : ""].filter(Boolean).join(" ") },
    teach: { title: "কোন কোন ক্লাস আছে", to: "থেকে", card: (g) => ({ title: span(g, "থেকে"), description: "[এই ক্লাসগুলোয় কী শেখানো হয়]" }), blank: ["[প্রি-প্রাইমারি]", "[প্রাইমারি]", "[হাই স্কুল]"] },
    branches: "আমাদের শাখা",
    message: { title: "প্রধান শিক্ষকের কথা", body: "[অভিভাবকদের জন্য কয়েক লাইন]", name: k.principal || "[প্রধান শিক্ষকের নাম]", designation: "প্রধান শিক্ষক" },
    faculty: { title: "আমাদের শিক্ষক-শিক্ষিকা", name: "[নাম]", role: "[বিষয় বা পদ]" },
    steps: { title: "কীভাবে ভর্তি হবেন", items: [["খোঁজ নিন", "এই পাতার ফর্ম ভরুন, বা স্কুলে ফোন করুন।"], ["স্কুলে আসুন", "ক্লাসরুম দেখুন, আমাদের সঙ্গে কথা বলুন।"], ["কাগজপত্র আনুন", "[কী কী কাগজ লাগবে]"], ["ভর্তি শেষ করুন", "স্কুল অফিসে ভর্তির ফর্ম ভরুন।"]] },
    gallery: "স্কুলের ছবি",
    quotes: { title: "অভিভাবকরা কী বলেন", quote: "[একজন অভিভাবকের নিজের কথা]", name: "[অভিভাবকের নাম]", relation: "[বাচ্চার ক্লাস]" },
    notices: { title: "নোটিস", item: "[নোটিস বা অনুষ্ঠান]" },
    faq: { title: "অভিভাবকরা যা জানতে চান", items: [["কীভাবে ভর্তি হব?", "এই পাতার ফর্ম ভরে পাঠান, বা স্কুল অফিসে ফোন করুন।"], ["স্কুল কটা থেকে কটা?", "[স্কুল শুরু আর ছুটির সময়]"], ["স্কুল বাস আছে?", "[আছে কি না, কোন কোন এলাকায়]"]] },
    table: { title: "ফি", columns: ["ক্লাস", "ভর্তির ফি", "মাসের ফি"], cell: "[টাকা]" },
    banner: { title: "ভর্তি চলছে", subtitle: "নম্বর দিয়ে রাখুন, স্কুল থেকে ফোন করা হবে।" },
    enquiry: { title: "ভর্তির খোঁজ নিন", subtitle: "নাম আর ফোন নম্বর দিন। স্কুল থেকে আপনাকে ফোন করা হবে।" },
    contact: { title: "যোগাযোগ", hours: "[অফিস কবে, কখন খোলা]" },
    nav: { about: "স্কুল", classes: "ক্লাস", admission: "ভর্তি", contact: "যোগাযোগ", home: "প্রথম পাতা" },
    footer: { links: "এই সাইটে" },
    alt: "নমুনা ছবি",
  };
}

/** The map picture of an address, drawn by Google with no key. */
export function mapFor(address: string): string {
  return address.trim() ? `https://www.google.com/maps?q=${encodeURIComponent(address.trim().replace(/\s+/g, " ").slice(0, 200))}&output=embed` : "";
}

/** One section's first content. Also what "Add a section" inserts. */
export function sectionStarter(key: SectionKey, facts: SiteFacts, lang: SiteLanguage, look?: SiteTheme["look"]): unknown {
  const PIC = picture(look);
  const k = read(facts);
  const w = lang === "bn" ? wordsBn(k) : wordsEn(k);
  const pic = (n: PicNo) => ({ url: PIC(n), alt: "" });
  // The copybook look draws its own pictures where a photo is missing.
  const drawn = look === "paper";
  switch (key) {
    case "hero":
      return {
        ...w.hero,
        images: drawn ? [] : [pic(1), pic(2)],
        ctas: [{ label: w.apply, href: "#enquiry", style: "primary" }, k.phones[0] ? { label: w.callUs, href: `tel:${k.phones[0].replace(/[^\d+]/g, "")}`, style: "secondary" } : { label: w.nav.contact, href: "#contact", style: "secondary" }],
      };
    case "stats":
      return { items: w.stats.map(([value, label]) => ({ value, label })) };
    case "about":
      return { ...w.about, images: drawn ? [] : [pic(look === "grand" ? 5 : 2)], ctas: [] };
    case "cardGrid": {
      const g = groups(k.classes);
      return {
        title: w.teach.title,
        cards: g.length > 0 ? g.map((c, i) => ({ ...w.teach.card(c), imageUrl: drawn ? "" : PIC(([2, 4, 5, 3] as const)[i % 4]!) })) : w.teach.blank.map((title) => ({ title, description: "" })),
      };
    }
    case "message":
      return { ...w.message, imageUrl: drawn ? "" : PIC(6) };
    case "faculty":
      return { title: w.faculty.title, members: [0, 1, 2, 3].map(() => ({ name: w.faculty.name, designation: w.faculty.role, qualification: "", imageUrl: "" })) };
    case "steps":
      return { title: w.steps.title, items: w.steps.items.map(([title, body]) => ({ title, body })), ctas: [] };
    case "gallery":
      return { title: w.gallery, images: [pic(1), pic(3), pic(4), pic(2), pic(5), pic(3)] };
    case "testimonials":
      return { title: w.quotes.title, items: [0, 1, 2].map(() => ({ quote: w.quotes.quote, name: w.quotes.name, relation: w.quotes.relation })) };
    case "notices":
      return { title: w.notices.title, items: [0, 1].map(() => ({ title: w.notices.item, date: "", body: "" })) };
    case "faq":
      return { title: w.faq.title, items: w.faq.items.map(([question, answer]) => ({ question, answer })) };
    case "table":
      return { title: w.table.title, columns: w.table.columns, rows: (k.classes.length > 0 ? k.classes : ["[Class]"]).map((c) => [c, w.table.cell, w.table.cell]) };
    case "ctaBanner":
      return { ...w.banner, ...(look === "grand" ? { imageUrl: PIC(3) } : {}), ctas: [{ label: w.apply, href: "#enquiry", style: "primary" }] };
    case "enquiry":
      return { ...w.enquiry, classes: k.classes.map((c) => c.slice(0, 60)) };
    case "contact":
      return { title: w.contact.title, address: k.address.slice(0, 400), email: k.email, phones: k.phones, hours: w.contact.hours, mapEmbedUrl: mapFor(k.address) };
  }
}

const ANCHOR: Partial<Record<SectionKey, string>> = {
  about: "about", cardGrid: "classes", message: "message", faculty: "teachers", steps: "admission", gallery: "gallery",
  testimonials: "parents", notices: "notices", faq: "questions", table: "fees", enquiry: "enquiry", contact: "contact",
};
export const anchorFor = (key: SectionKey) => ANCHOR[key];

const PROMPT = /\[[^\]]+\]/;
/** Does any text here still hold a [prompt]? */
export function hasPrompt(node: unknown): boolean {
  if (typeof node === "string") return PROMPT.test(node);
  if (node && typeof node === "object") return Object.values(node).some(hasPrompt);
  return false;
}

/** Prompts a visitor could live without: the section can open with them dropped. */
function dropPrompts(key: SectionKey, content: unknown): unknown {
  if (key === "cardGrid") {
    const c = content as { cards: Record<string, unknown>[] };
    if (c.cards.some((card) => hasPrompt(card.title))) return content;
    return { ...c, cards: c.cards.map((card) => ({ ...card, description: "", imageUrl: "" })) };
  }
  if (key === "steps" || key === "faq") {
    const c = content as { items: unknown[] };
    return { ...c, items: c.items.filter((item) => !hasPrompt(item)) };
  }
  if (key === "contact") {
    const c = content as { hours: string };
    return { ...c, hours: "" };
  }
  return content;
}

/** The picker's picture shows the prompts as plain words. */
function unbracket(node: unknown): unknown {
  if (typeof node === "string") return node.replace(/^\[([^\]]+)\]$/, "$1");
  if (Array.isArray(node)) return node.map(unbracket);
  if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, unbracket(v)]));
  return node;
}

/** Sections that are only photos have nothing true to show until the school adds some. */
const NEEDS_PHOTOS: SectionKey[] = ["gallery"];

/**
 * A whole new site. `showcase` keeps every section visible with its prompts:
 * that is the picture in the template picker, never what is created.
 */
export function buildSite(template: SiteTemplate, facts: SiteFacts, name = facts.orgName, showcase = false): PublicSiteContent {
  const named = { ...facts, orgName: name.trim() || facts.orgName };
  const k = read(named);
  const w = template.language === "bn" ? wordsBn(k) : wordsEn(k);
  // Its picture in the picker leaves out the photo wall, which would be sample pictures only.
  const keys = template.sections.filter((key) => !(showcase && template.theme.look === "paper" && NEEDS_PHOTOS.includes(key)));
  const sections: SiteSection[] = keys.map((key) => {
    const starter = sectionStarter(key, named, template.language, template.theme.look);
    const content = showcase ? unbracket(starter) : dropPrompts(key, starter);
    const hidden = !showcase && (NEEDS_PHOTOS.includes(key) || (key !== "contact" && hasPrompt(content)));
    return { key, ...(anchorFor(key) ? { id: anchorFor(key) } : {}), ...(hidden ? { hidden: true } : {}), content };
  });
  if (!showcase && k.branches.length > 1) {
    const at = sections.findIndex((s) => s.key === "enquiry");
    sections.splice(at < 0 ? sections.length : at, 0, {
      key: "cardGrid",
      id: "branches",
      content: { title: w.branches, cards: k.branches.slice(0, 24).map((b) => ({ title: b.name.slice(0, 200), description: [b.address, b.phone].filter(Boolean).join("\n") })) },
    });
  }
  const link = (label: string, id: string) => (sections.some((s) => s.id === id && !s.hidden) ? [{ label, href: `#${id}` }] : []);
  const nav = [...link(w.nav.about, "about"), ...link(w.nav.classes, "classes"), ...link(w.nav.admission, template.sections.includes("steps") ? "admission" : "enquiry"), ...link(w.nav.contact, "contact")];
  return {
    language: template.language,
    chrome: {
      orgName: k.name,
      topbar: { ...(k.phones[0] ? { phone: k.phones[0] } : {}), ...(k.email ? { email: k.email } : {}) },
    },
    nav,
    theme: { ...template.theme },
    sections,
    footer: {
      columns: [{ heading: w.footer.links, links: nav }],
      social: [],
      copyright: `© ${new Date().getFullYear()} ${k.name}`.slice(0, 200),
    },
  };
}

/** A made-up school for the picker, used only when the real facts are still loading. */
export const BLANK_FACTS: SiteFacts = { orgName: "Your School", slug: "", email: null, phone: null, classes: [], schools: [] };
