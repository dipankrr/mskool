import { publicSiteContentSchema, SECTION_SCHEMAS, siteSectionSchema, type PublicSiteContent, type SectionKey, type SiteFacts } from "@repo/contracts";
import { describe, expect, it } from "vitest";

import { siteHref } from "@/components/sites/context";
import { contrast, textOn } from "@/components/sites/theme";

import { siteIssues } from "./check";
import { fieldLabel, SECTION_FIELDS, type Field } from "./fields";
import { linkKind, linkValue, videoId, webAddress } from "./links";
import { freeId, move, renamePage, same, setAt, slugify, withoutPage } from "./model";
import { BLANK_FACTS, buildSite, hasPrompt, PALETTES, sectionStarter, TEMPLATES } from "./templates";

const FACTS: SiteFacts = {
  orgName: "Green Valley School",
  slug: "green-valley",
  email: null,
  phone: "9800012345",
  classes: ["Nursery", "LKG", "UKG", "Class 1", "Class 2", "Class 3", "Class 4"],
  schools: [
    { id: "a", name: "Main Branch", board: "cbse", address: "12 Lake Road, Malda", phone: "9800012345", email: null, principalName: "Anita Roy", establishedYear: 1998, hasLogo: true },
    { id: "b", name: "Station Branch", board: "cbse", address: "Station Road, Malda", phone: null, email: null, principalName: null, establishedYear: null, hasLogo: false },
  ] as SiteFacts["schools"],
};
const KEYS = Object.keys(SECTION_SCHEMAS) as SectionKey[];

describe("templates", () => {
  for (const tpl of TEMPLATES) {
    it(`${tpl.id} makes a valid site from full facts, none, and as a showcase`, () => {
      for (const site of [buildSite(tpl, FACTS), buildSite(tpl, BLANK_FACTS), buildSite(tpl, FACTS, undefined, true), buildSite(tpl, BLANK_FACTS, "", true)]) {
        const parsed = publicSiteContentSchema.safeParse(site);
        expect(parsed.error?.issues ?? []).toEqual([]);
      }
    });
    it(`${tpl.id} never shows visitors a prompt on day one`, () => {
      const kinds = siteIssues(buildSite(tpl, FACTS)).map((i) => i.kind);
      expect(kinds).not.toContain("sampleText");
      expect(kinds).not.toContain("deadLink");
      expect(kinds).not.toContain("contact");
    });
  }
  it("uses the school's own facts", () => {
    const text = JSON.stringify(buildSite(TEMPLATES[1]!, FACTS));
    for (const fact of ["Green Valley School", "12 Lake Road, Malda", "9800012345", "Station Branch", "1998"]) expect(text).toContain(fact);
  });
  it("has readable colours in every set", () => {
    for (const [name, p] of Object.entries(PALETTES)) {
      for (const bg of [p.colorSurface, p.colorSurfaceAlt]) {
        expect(contrast(p.colorInk, bg), `${name} ink`).toBeGreaterThanOrEqual(7);
        expect(contrast(p.colorPrimary, bg), `${name} primary`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(p.colorOnPrimary, p.colorPrimary), `${name} on primary`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(textOn(p.colorAccent), p.colorAccent), `${name} button`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("editor fields", () => {
  const blankOf = (fields: Field[]) => fields.filter((f): f is Extract<Field, { k: "list" }> => f.k === "list");
  for (const key of KEYS) {
    it(`${key}: names every field the site can hold, and new rows are valid`, () => {
      const shape = Object.keys((SECTION_SCHEMAS[key] as unknown as { shape: object }).shape).filter((n) => n !== "badge" || key !== "hero");
      const names = SECTION_FIELDS[key].flatMap((f) => (f.k === "table" ? ["columns", "rows"] : [f.name]));
      expect(names.sort()).toEqual(shape.sort());
      for (const lang of ["en", "bn"] as const) {
        const starter = sectionStarter(key, FACTS, lang) as Record<string, unknown>;
        for (const list of blankOf(SECTION_FIELDS[key])) {
          const content = { ...starter, [list.name]: [list.blank] };
          expect(siteSectionSchema.safeParse({ key, content }).error?.issues ?? []).toEqual([]);
        }
      }
    });
  }
  it("names the field a save tripped on", () => {
    const site = buildSite(TEMPLATES[0]!, FACTS);
    expect(fieldLabel(site, ["sections", 0, "content", "title"])).toBe("Heading");
    expect(fieldLabel(site, ["sections", 0, "content", "ctas", 0, "label"])).toBe("Button text");
    expect(fieldLabel(site, ["chrome", "topbar", "email"])).toBe("Email at the top");
    expect(fieldLabel(site, ["footer", "columns", 0, "links", 0, "href"])).toBe("Opens");
  });
});

describe("publish check", () => {
  const clean = buildSite(TEMPLATES[1]!, FACTS);
  const only = (c: PublicSiteContent) => siteIssues(c).map((i) => i.kind);
  it("finds prompts, the old sample words, sample pictures and dead links", () => {
    expect(only(setAt(clean, ["chrome", "tagline"], "[Tagline]"))).toContain("sampleText");
    expect(only(setAt(clean, ["chrome", "tagline"], "Sample subtitle — replace with yours"))).toContain("sampleText");
    expect(only(clean)).toContain("samplePicture");
    expect(only(setAt(clean, ["nav", 0, "href"], "#gone"))).toContain("deadLink");
    expect(only(setAt(clean, ["nav", 0, "href"], "/gone"))).toContain("deadLink");
  });
  it("skips hidden sections, and flags links into them", () => {
    const i = clean.sections.findIndex((s) => s.id === "contact");
    expect(only(setAt(clean, ["sections", i, "hidden"], true))).toContain("deadLink");
    const prompt = setAt(setAt(clean, ["sections", 0, "content", "title"], "[Name]"), ["sections", 0, "hidden"], true);
    expect(only(prompt)).not.toContain("sampleText");
  });
  it("leaves ordinary words with 'sample' in them alone", () => {
    expect(only(setAt(clean, ["chrome", "tagline"], "We sample soil in science class"))).not.toContain("sampleText");
    expect(hasPrompt("Fees (2026)")).toBe(false);
  });
});

describe("links", () => {
  it("turns what people type into safe links and back", () => {
    expect(linkValue("web", "www.school.com")).toBe("https://www.school.com");
    expect(linkValue("web", "javascript:alert(1)")).toBe("https://alert(1)");
    expect(linkValue("phone", "98000 12345")).toBe("tel:9800012345");
    expect(linkValue("whatsapp", "+91 98000 12345")).toMatch(/^https:\/\/wa\.me\/919800012345/);
    expect(linkKind("https://wa.me/919800012345")).toBe("whatsapp");
    expect(webAddress("whatsapp", "https://wa.me/919800012345")).toBe("9800012345");
    expect(linkKind("#contact")).toBe("inside");
  });
  it("points at the right page wherever the site is shown", () => {
    const home = { base: "", anchors: new Set(["fees"]), isHome: true };
    const sub = { base: "/sites/x", anchors: new Set(["fees"]), isHome: false };
    expect(siteHref(home, "#contact")).toBe("#contact");
    expect(siteHref(sub, "#contact")).toBe("/sites/x/#contact");
    expect(siteHref(sub, "#fees")).toBe("#fees");
    expect(siteHref(sub, "/admission")).toBe("/sites/x/admission");
    expect(siteHref(home, "/admission")).toBe("/admission");
  });
  it("reads a video from any YouTube link", () => {
    for (const v of ["https://youtu.be/dQw4w9WgXcQ?t=1", "https://www.youtube.com/watch?feature=x&v=dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"]) expect(videoId(v)).toBe("dQw4w9WgXcQ");
    expect(videoId("https://vimeo.com/1")).toBeNull();
  });
});

describe("model", () => {
  const site = buildSite(TEMPLATES[0]!, FACTS);
  it("compares content whatever the key order", () => {
    expect(same({ a: 1, b: [{ c: 2 }], d: undefined }, { b: [{ c: 2 }], a: 1 })).toBe(true);
    expect(same([1, 2], [2, 1])).toBe(false);
    expect(same({ a: [] }, { a: {} })).toBe(false);
  });
  it("changes a copy, never the original", () => {
    const before = JSON.stringify(site);
    const next = setAt(site, ["sections", 0, "content", "title"], "New");
    expect(JSON.stringify(site)).toBe(before);
    expect((next.sections[0]!.content as { title: string }).title).toBe("New");
    expect(next.sections[1]).toBe(site.sections[1]);
  });
  it("moves, names and slugs", () => {
    expect(move(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(freeId([{ key: "about", id: "about", content: {} }], "about")).toBe("about-2");
    expect(slugify("Fees & Admission 2027!")).toBe("fees-admission-2027");
    expect(slugify("ভর্তি")).toBe("");
  });
  it("carries links along when a page is renamed or deleted", () => {
    const paged = { ...site, pages: [{ slug: "fees", title: "Fees", sections: [] }], nav: [{ label: "Fees", href: "/fees" }, { label: "x", href: "/fees-old" }] };
    const renamed = renamePage(paged, "fees", "fee-list");
    expect(renamed.nav.map((l) => l.href)).toEqual(["/fee-list", "/fees-old"]);
    expect(renamed.pages![0]!.slug).toBe("fee-list");
    const gone = withoutPage(paged, "fees");
    expect(gone.pages).toEqual([]);
    expect(gone.nav).toHaveLength(1);
  });
});
