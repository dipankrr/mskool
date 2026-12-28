import type { NoticesSection, SectionKey, SiteLanguage, SiteLook } from "@repo/contracts";

/**
 * What every section needs to know about the site it sits in. A plain object
 * passed down, not React context: the sections are server components.
 */
export interface SiteCtx {
  look: SiteLook;
  lang: SiteLanguage;
  /** What `/page` links start with: "" on the school's own address, `/sites/{slug}` on ours. */
  base: string;
  /** The org slug the enquiry form sends to. Absent in the editor: the form stays off. */
  slug?: string;
  /** Section ids on the page being shown, so `#contact` works from any page. */
  anchors: ReadonlySet<string>;
  isHome: boolean;
  /** The page's notices, for an opening that pins the newest. `href` is their section. */
  notices?: { items: NoticesSection["items"]; href: string };
}

export interface SectionProps<T> {
  content: T;
  site: SiteCtx;
  /** Position on the page, for alternating backgrounds. */
  index: number;
  /** The section above, for looks that overlap the two. */
  prev?: SectionKey;
}

/**
 * A saved link, for the page it is shown on. `/admissions` gains the base, and
 * `#fees` on a page without that section goes to the home page's.
 */
export function siteHref(site: Pick<SiteCtx, "base" | "anchors" | "isHome">, href: string): string {
  if (href === "#" || href === "#top") return href;
  if (href.startsWith("#")) {
    if (site.isHome || site.anchors.has(href.slice(1))) return href;
    return `${site.base || ""}/${href}`;
  }
  if (href.startsWith("/")) return `${site.base}${href}`.replace(/(.)\/$/, "$1");
  return href;
}

/** Other people's sites open in a new tab; ours do not. */
export function linkProps(site: Pick<SiteCtx, "base" | "anchors" | "isHome">, href: string) {
  const outside = /^https?:/i.test(href);
  return {
    href: siteHref(site, href),
    ...(outside ? { target: "_blank", rel: "noopener noreferrer" } : {}),
  };
}

const EN = {
  skip: "Skip to content",
  mainMenu: "Main menu",
  openMenu: "Open menu",
  closeMenu: "Close menu",
  visit: "Visit us",
  call: "Call us",
  hours: "Office hours",
  directions: "Get directions",
  map: "Map to the school",
  learnMore: "Learn more",
  watch: (title: string) => `Watch: ${title}`,
  photo: (i: number, n: number) => `Open photo ${i} of ${n}`,
  viewer: "Photo viewer",
  close: "Close",
  previous: "Previous photo",
  next: "Next photo",
  showAll: (n: number) => `Show all ${n} photos`,
  whatsapp: "Message us on WhatsApp",
  whatsappHello: (name: string) => `Hello ${name}, I found you on your website.`,
  notFound: "This page isn't here",
  notFoundBody: "It may have moved.",
  home: "Go to the home page",
  form: {
    parent: "Your name",
    phone: "Mobile number",
    child: "Child's name",
    className: "Class",
    anyClass: "Choose a class",
    message: "Anything you want to ask?",
    optional: "optional",
    send: "Send enquiry",
    sending: "Sending…",
    thanks: "Thank you. The school will call you soon.",
    badName: "Write your name.",
    badPhone: "Enter a 10-digit mobile number.",
    failed: "It didn't send. Check your internet and try again, or call the school.",
    preview: "The form works on the published website.",
  },
};

export type SiteWords = typeof EN;

const BN: SiteWords = {
  skip: "মূল লেখায় যান",
  mainMenu: "মেনু",
  openMenu: "মেনু খুলুন",
  closeMenu: "মেনু বন্ধ করুন",
  visit: "স্কুলের ঠিকানা",
  call: "ফোন করুন",
  hours: "অফিসের সময়",
  directions: "কীভাবে যাবেন",
  map: "স্কুলের ম্যাপ",
  learnMore: "আরও জানুন",
  watch: (title) => `ভিডিও দেখুন: ${title}`,
  photo: (i, n) => `ছবি ${i} / ${n}`,
  viewer: "ছবি",
  close: "বন্ধ করুন",
  previous: "আগের ছবি",
  next: "পরের ছবি",
  showAll: (n) => `সব ছবি দেখুন (${n})`,
  whatsapp: "হোয়াটসঅ্যাপে লিখুন",
  whatsappHello: (name) => `নমস্কার ${name}, আপনাদের ওয়েবসাইট দেখে লিখছি।`,
  notFound: "এই পাতাটা নেই",
  notFoundBody: "হয়তো সরানো হয়েছে।",
  home: "প্রথম পাতায় যান",
  form: {
    parent: "আপনার নাম",
    phone: "মোবাইল নম্বর",
    child: "বাচ্চার নাম",
    className: "ক্লাস",
    anyClass: "ক্লাস বেছে নিন",
    message: "কিছু জানতে চান?",
    optional: "না দিলেও চলবে",
    send: "পাঠিয়ে দিন",
    sending: "পাঠানো হচ্ছে…",
    thanks: "ধন্যবাদ। স্কুল থেকে আপনাকে ফোন করা হবে।",
    badName: "আপনার নাম লিখুন।",
    badPhone: "10 সংখ্যার মোবাইল নম্বর লিখুন।",
    failed: "পাঠানো গেল না। ইন্টারনেট দেখে আবার চেষ্টা করুন, বা স্কুলে ফোন করুন।",
    preview: "পাবলিশ করা ওয়েবসাইটে ফর্মটা কাজ করবে।",
  },
};

/** The words we add around the school's own, in the site's language. */
export function siteWords(lang: SiteLanguage): SiteWords {
  return lang === "bn" ? BN : EN;
}
