import { z } from "zod";

/**
 * The public site content vocabulary (ADR-041).
 *
 * NOT derived from a Drizzle table: `org_public_sites` stores content as
 * jsonb, and this contract is the typed shape that jsonb must satisfy. The
 * editor validates writes against `publicSiteContentSchema`; the public
 * renderer validates reads with the same schema, so a bad row can never
 * reach a component as `any`.
 *
 * Design rules baked into the shapes:
 *  - Sections are a discriminated union on `key`. The renderer's registry
 *    maps key → component; the editor gets the union for free.
 *  - Cards are one generic shape (`siteCardSchema`) reused by programs,
 *    campuses, achievements, projects and resources — a "new section" is
 *    usually new content in an existing shape.
 *  - Everything is plain strings/URLs. Images are URLs (ADR-041 §6: static
 *    assets for v1), never object ids — the public path is anonymous.
 *
 * Zod 4: `z.email()`, not `z.string().email()`.
 */

// ── Links and images ────────────────────────────────────────────────────────
// Everything a school types here is shown to anonymous visitors on our own
// host, so a link may only be one of a few harmless kinds. `javascript:` and
// friends are refused at the boundary (audit CLI-01).

/** `#section`, `/page`, `https:`, `http:`, `mailto:` or `tel:`. */
export function isSafeSiteHref(value: string): boolean {
  if (/[\\\u0000-\u001f]/.test(value)) return false;
  return /^(#|\/(?!\/)|https?:\/\/|mailto:|tel:)/i.test(value);
}

/** An uploaded file, one of our own files, or an https address. */
export function isSafeSiteImage(value: string): boolean {
  if (/[\\\u0000-\u001f]/.test(value)) return false;
  return /^(\/(?!\/)|https?:\/\/|storage:)/i.test(value);
}

/** Only Google Maps may be framed: anything else is someone else's page inside ours. */
export function isSafeMapEmbed(value: string): boolean {
  return /^https:\/\/(www\.google\.com\/maps(\/embed)?\?|maps\.google\.com\/maps\?)/i.test(value);
}

const BAD_LINK = "Use a full web address, a phone number, an email, or a section of this site.";
const href = (max = 500) => z.string().min(1).max(max).refine(isSafeSiteHref, BAD_LINK);
const optionalHref = z
  .string()
  .max(500)
  .refine((v) => v === "" || isSafeSiteHref(v), BAD_LINK)
  .optional();
const imageUrl = z
  .string()
  .max(1000)
  .refine((v) => v === "" || isSafeSiteImage(v), "Upload a photo, or use a full https address.");

/** What a page's address may look like: `admissions`, `fee-structure`. */
export const sitePageSlugSchema = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use small letters, numbers and dashes only.");

/**
 * Addresses under mskool.in that can never be a school's: our own hosts, and
 * names we may need. Read when an organisation is created and by the host
 * routing in apps/web.
 */
export { RESERVED_SITE_SLUGS, isReservedSiteSlug } from "../site-hosts";

// ── Theme tokens ────────────────────────────────────────────────────────────
// CSS-variable values; the renderer maps them onto the site shell's style.
// Hex colors validated loosely (3/6/8-digit hex) so editors can paste brand
// colors without us re-implementing a color picker's grammar.

const hexColor = z.string().regex(/^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);

/** The five section styles. A template picks one; colours and fonts sit on top. */
export const siteLookSchema = z.enum(["playful", "classic", "modern", "grand", "paper"]);
export type SiteLook = z.infer<typeof siteLookSchema>;

export const siteThemeSchema = z.object({
  // Absent on sites made before looks existed: those are "playful".
  look: siteLookSchema.optional(),
  colorPrimary: hexColor, // the deep brand surface (nav, footer, hero wash)
  colorAccent: hexColor, // the single accent (CTAs, highlights)
  colorSurface: hexColor, // page background
  colorSurfaceAlt: hexColor, // alternating section background
  colorInk: hexColor, // body text
  colorOnPrimary: hexColor, // text on colorPrimary
  fontHeading: z.string().min(1).max(100),
  fontBody: z.string().min(1).max(100),
});
export type SiteTheme = z.infer<typeof siteThemeSchema>;

// ── Shared building blocks ──────────────────────────────────────────────────

export const siteLinkSchema = z.object({
  label: z.string().min(1).max(80),
  href: href(),
});
export type SiteLink = z.infer<typeof siteLinkSchema>;

export const siteCtaSchema = z.object({
  label: z.string().min(1).max(40),
  href: href(),
  style: z.enum(["primary", "secondary"]).default("primary"),
});
export type SiteCta = z.infer<typeof siteCtaSchema>;

export const siteImageSchema = z.object({
  url: imageUrl,
  alt: z.string().max(300).default(""),
});
export type SiteImage = z.infer<typeof siteImageSchema>;

/** The one card shape that powers programs, campuses, achievements, projects. */
export const siteCardSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  imageUrl: imageUrl.optional(),
  imageAlt: z.string().max(300).optional(),
  badge: z.string().max(60).optional(), // "AGES 3-5", "Completed", "Main Campus"
  bullets: z.array(z.string().min(1).max(200)).max(10).optional(),
  // Optional destination: a campus card has none, a resource card links out.
  href: optionalHref,
  // Optional YouTube id — the projects section embeds/links it.
  videoId: z.string().max(20).optional(),
});
export type SiteCard = z.infer<typeof siteCardSchema>;

export const siteStatSchema = z.object({
  value: z.string().min(1).max(20), // "10,000+", "4.9/5"
  label: z.string().min(1).max(80),
});
export type SiteStat = z.infer<typeof siteStatSchema>;

// ── Sections ────────────────────────────────────────────────────────────────

export const heroSectionSchema = z.object({
  badge: z.string().max(60).optional(), // "Award Winning"
  ribbon: z.string().max(80).optional(), // "Admissions Open for 2026-2027"
  title: z.string().min(1).max(200),
  subtitle: z.string().max(600).optional(),
  // How the photos sit. Absent = the look's own choice.
  layout: z.enum(["collage", "split", "cover"]).optional(),
  images: z.array(siteImageSchema).max(6).default([]),
  ctas: z.array(siteCtaSchema).max(2).default([]),
});
export type HeroSection = z.infer<typeof heroSectionSchema>;

export const statsSectionSchema = z.object({
  items: z.array(siteStatSchema).min(1).max(6),
});
export type StatsSection = z.infer<typeof statsSectionSchema>;

/** Split "about" block: text one side, image collage the other. */
export const aboutSectionSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().max(3000),
  images: z.array(siteImageSchema).max(4).default([]),
  ctas: z.array(siteCtaSchema).max(2).default([]),
});
export type AboutSection = z.infer<typeof aboutSectionSchema>;

export const cardGridSectionSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(600).optional(),
  cards: z.array(siteCardSchema).min(1).max(24),
});
export type CardGridSection = z.infer<typeof cardGridSectionSchema>;

export const gallerySectionSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(600).optional(),
  images: z.array(siteImageSchema).min(1).max(200),
});
export type GallerySection = z.infer<typeof gallerySectionSchema>;

export const facultySectionSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(600).optional(),
  members: z
    .array(
      z.object({
        name: z.string().min(1).max(120),
        designation: z.string().min(1).max(120),
        qualification: z.string().max(200).optional(),
        imageUrl: imageUrl.optional(),
      }),
    )
    .min(1)
    .max(50),
});
export type FacultySection = z.infer<typeof facultySectionSchema>;

export const faqSectionSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(600).optional(),
  items: z
    .array(z.object({ question: z.string().min(1).max(300), answer: z.string().min(1).max(3000) }))
    .min(1)
    .max(30),
});
export type FaqSection = z.infer<typeof faqSectionSchema>;

export const contactSectionSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(600).optional(),
  address: z.string().max(400),
  // Many schools have no email, and some no office phone.
  email: z.union([z.literal(""), z.email()]),
  phones: z.array(z.string().min(6).max(20)).max(3),
  hours: z.string().max(200),
  mapEmbedUrl: z
    .string()
    .max(1000)
    .refine((v) => v === "" || isSafeMapEmbed(v), "Only a Google Maps link can be shown here.")
    .optional(),
});
export type ContactSection = z.infer<typeof contactSectionSchema>;

/** The big pre-footer call-to-action banner. */
export const ctaBannerSectionSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(400).optional(),
  imageUrl: imageUrl.optional(),
  ctas: z.array(siteCtaSchema).max(2).default([]),
});
export type CtaBannerSection = z.infer<typeof ctaBannerSectionSchema>;

/** Notices and events, newest first as the school orders them. */
export const noticesSectionSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(600).optional(),
  items: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        date: z.union([z.literal(""), z.iso.date()]).optional(),
        body: z.string().max(1500).optional(),
        href: optionalHref,
      }),
    )
    .min(1)
    .max(30),
});
export type NoticesSection = z.infer<typeof noticesSectionSchema>;

/** A letter from the principal or founder. */
export const messageSectionSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(4000),
  name: z.string().min(1).max(120),
  designation: z.string().max(120).optional(),
  imageUrl: imageUrl.optional(),
});
export type MessageSection = z.infer<typeof messageSectionSchema>;

/** What parents say. */
export const testimonialsSectionSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(600).optional(),
  items: z
    .array(
      z.object({
        quote: z.string().min(1).max(800),
        name: z.string().min(1).max(120),
        relation: z.string().max(120).optional(),
      }),
    )
    .min(1)
    .max(12),
});
export type TestimonialsSection = z.infer<typeof testimonialsSectionSchema>;

/** Numbered steps: how admission works. */
export const stepsSectionSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(600).optional(),
  items: z
    .array(z.object({ title: z.string().min(1).max(120), body: z.string().max(600).optional() }))
    .min(1)
    .max(8),
  ctas: z.array(siteCtaSchema).max(2).default([]),
});
export type StepsSection = z.infer<typeof stepsSectionSchema>;

/** A plain table: fees, timings, the board's public disclosure. */
export const tableSectionSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(600).optional(),
  columns: z.array(z.string().max(80)).min(1).max(6),
  rows: z.array(z.array(z.string().max(300)).max(6)).min(1).max(60),
  note: z.string().max(600).optional(),
});
export type TableSection = z.infer<typeof tableSectionSchema>;

/** The admission enquiry form. Answers land in the desk's Enquiries list. */
export const enquirySectionSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(600).optional(),
  classes: z.array(z.string().max(60)).max(30).default([]),
  buttonLabel: z.string().max(40).optional(),
  thanks: z.string().max(300).optional(),
});
export type EnquirySection = z.infer<typeof enquirySectionSchema>;

export const sectionKeySchema = z.enum([
  "hero",
  "stats",
  "about",
  "cardGrid",
  "gallery",
  "faculty",
  "faq",
  "contact",
  "ctaBanner",
  "notices",
  "message",
  "testimonials",
  "steps",
  "table",
  "enquiry",
]);
export type SectionKey = z.infer<typeof sectionKeySchema>;

/**
 * Each key pairs with exactly one content schema. Writing this as an explicit
 * record (not a z.union over wrappers) gives the editor a key→schema lookup
 * and keeps the renderer's registry honest about the same pairing.
 */
export const SECTION_SCHEMAS = {
  hero: heroSectionSchema,
  stats: statsSectionSchema,
  about: aboutSectionSchema,
  cardGrid: cardGridSectionSchema,
  gallery: gallerySectionSchema,
  faculty: facultySectionSchema,
  faq: faqSectionSchema,
  contact: contactSectionSchema,
  ctaBanner: ctaBannerSectionSchema,
  notices: noticesSectionSchema,
  message: messageSectionSchema,
  testimonials: testimonialsSectionSchema,
  steps: stepsSectionSchema,
  table: tableSectionSchema,
  enquiry: enquirySectionSchema,
} as const satisfies Record<SectionKey, z.ZodType>;

export const siteSectionSchema = z
  .object({
    key: sectionKeySchema,
    // Optional anchor for the site nav (#programs etc.).
    id: z.string().max(40).regex(/^[a-z0-9-]*$/).optional(),
    // Kept in the draft, left out of what visitors get (the public read strips
    // hidden sections, so the words never reach a browser).
    hidden: z.boolean().optional(),
    content: z.unknown(),
  })
  // The content must match its key's schema. Issues keep their own path, so
  // the editor can point at the exact field.
  .superRefine((section, ctx) => {
    const parsed = SECTION_SCHEMAS[section.key].safeParse(section.content);
    if (parsed.success) return;
    for (const issue of parsed.error.issues) {
      ctx.addIssue({ code: "custom", message: issue.message, path: ["content", ...issue.path] });
    }
  });
export type SiteSection = { key: SectionKey; id?: string; hidden?: boolean; content: unknown };

/** A page besides the home page, at `/{slug}`. */
export const sitePageSchema = z.object({
  slug: sitePageSlugSchema,
  title: z.string().min(1).max(80),
  hidden: z.boolean().optional(),
  sections: z.array(siteSectionSchema).max(24),
});
export type SitePage = { slug: string; title: string; hidden?: boolean; sections: SiteSection[] };

/** How the site looks in Google and when its link is shared. */
export const siteSeoSchema = z.object({
  title: z.string().max(120).optional(),
  description: z.string().max(300).optional(),
  imageUrl: imageUrl.optional(),
});
export type SiteSeo = z.infer<typeof siteSeoSchema>;

export const siteChromeSchema = z.object({
  orgName: z.string().min(1).max(200),
  logoUrl: imageUrl.optional(),
  tagline: z.string().max(200).optional(),
  // A line across the top of every page ("Admissions open for 2027-28").
  announcement: z
    .object({ text: z.string().max(160), href: optionalHref })
    .optional(),
  // Shows a WhatsApp button that floats on every page.
  whatsapp: z.string().max(20).optional(),
  topbar: z
    .object({
      phone: z.string().max(20).optional(),
      email: z.email().optional(),
      hours: z.string().max(120).optional(),
    })
    .optional(),
});
export type SiteChrome = z.infer<typeof siteChromeSchema>;

export const siteFooterSchema = z.object({
  blurb: z.string().max(600).optional(),
  tagline: z.string().max(100).optional(),
  columns: z.array(z.object({ heading: z.string().max(80), links: z.array(siteLinkSchema).max(8) })).max(4).default([]),
  social: z.array(z.object({ label: z.string().max(40), href: href() })).max(6).default([]),
  copyright: z.string().max(200).optional(),
});
export type SiteFooter = z.infer<typeof siteFooterSchema>;

export const siteLanguageSchema = z.enum(["en", "bn"]);
export type SiteLanguage = z.infer<typeof siteLanguageSchema>;

export const publicSiteContentSchema = z.object({
  // The language of the words we add ourselves (form labels, "Call us").
  language: siteLanguageSchema.optional(),
  chrome: siteChromeSchema,
  nav: z.array(siteLinkSchema).max(10),
  theme: siteThemeSchema,
  sections: z.array(siteSectionSchema).max(24),
  pages: z
    .array(sitePageSchema)
    .max(10)
    .refine((pages) => new Set(pages.map((p) => p.slug)).size === pages.length, {
      message: "Two pages have the same address.",
    })
    .optional(),
  footer: siteFooterSchema,
  seo: siteSeoSchema.optional(),
});
export type PublicSiteContent = z.infer<typeof publicSiteContentSchema>;

/** Input shape for the staff editor: draft only, publish is a separate act. */
export const publicSiteContentInputSchema = publicSiteContentSchema;
export type PublicSiteContentInput = z.infer<typeof publicSiteContentInputSchema>;

/** Public read shape: what `{slug}.mskool.in` is allowed to receive. */
export const publicSitePayloadSchema = z.object({
  orgName: z.string(),
  preset: z.string(),
  content: publicSiteContentSchema,
  publishedAt: z.iso.datetime().nullable(),
});
export type PublicSitePayload = z.infer<typeof publicSitePayloadSchema>;

// ── Admission enquiries ─────────────────────────────────────────────────────

/** A ten-digit Indian mobile, however it was typed. Null when it is not one. */
export function enquiryPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "").replace(/^(?:0|91)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export const submitEnquiryInput = z.object({
  slug: z.string().min(2).max(100),
  parentName: z.string().trim().min(2).max(120),
  phone: z.string().max(20).refine((v) => enquiryPhone(v) !== null, "Enter a 10-digit mobile number."),
  childName: z.string().trim().max(120).optional(),
  className: z.string().trim().max(60).optional(),
  message: z.string().trim().max(1000).optional(),
  // A field people never see. Anything in it came from a bot.
  website: z.string().max(200).optional(),
});
export type SubmitEnquiryInput = z.infer<typeof submitEnquiryInput>;

export const enquiryStatusSchema = z.enum(["new", "contacted", "visited", "admitted", "closed"]);
export type EnquiryStatus = z.infer<typeof enquiryStatusSchema>;

export const enquirySchema = z.object({
  id: z.uuid(),
  parentName: z.string(),
  phone: z.string(),
  childName: z.string().nullable(),
  className: z.string().nullable(),
  message: z.string().nullable(),
  status: enquiryStatusSchema,
  note: z.string().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type Enquiry = z.infer<typeof enquirySchema>;

/** What the school already told us, so a new site starts with real facts. */
export const siteFactsSchema = z.object({
  orgName: z.string(),
  slug: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  classes: z.array(z.string()),
  schools: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      board: z.string(),
      address: z.string(),
      phone: z.string().nullable(),
      email: z.string().nullable(),
      principalName: z.string().nullable(),
      establishedYear: z.number().nullable(),
      hasLogo: z.boolean(),
    }),
  ),
});
export type SiteFacts = z.infer<typeof siteFactsSchema>;
