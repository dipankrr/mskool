import { beforeAll, describe, expect, it } from "vitest";

/**
 * THE SCHOOL WEBSITE (ADR-041, ADR-101), against real Postgres through the
 * router: who may do what, two people editing at once, what a visitor gets,
 * and the enquiry form with its limits and its notification.
 *
 * Runs in the shared world's two organisations and never runs the
 * notification tick.
 */

import type { PublicSiteContent } from "@repo/contracts";
import { db } from "@repo/db";
import { notificationEvents, notifications, organizations, orgPublicSites, siteEnquiries, staff } from "@repo/db/schema";
import { notificationService } from "@repo/services";
import { and, eq, inArray } from "drizzle-orm";

import { appRouter } from "../router";
import { buildWorld, type IntegrationWorld } from "./world";

type Call = (path: string, input?: unknown) => Promise<any>;
function makeCaller(userId: string | null): Call {
  const inner = (appRouter as unknown as { createCaller: (ctx: unknown) => Record<string, unknown> }).createCaller({
    db,
    session: userId ? { user: { id: userId } } : null,
    req: { headers: {} },
    res: {},
  });
  return (path, input) => path.split(".").reduce<any>((acc, key) => acc?.[key], inner)(input);
}
async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return (error as { code?: string }).code ?? "UNKNOWN";
  }
}

const theme = {
  colorPrimary: "#1F3354", colorAccent: "#C99A3B", colorSurface: "#FFFFFF", colorSurfaceAlt: "#F4F5F8",
  colorInk: "#1B2333", colorOnPrimary: "#FFFFFF", fontHeading: "Lora", fontBody: "Source Sans 3",
};
const site = (title: string): PublicSiteContent => ({
  chrome: { orgName: "Test School" },
  nav: [{ label: "Fees", href: "/fees" }],
  theme,
  sections: [
    { key: "hero", content: { title, images: [], ctas: [] } },
    { key: "about", hidden: true, content: { title: "Secret draft words", body: "", images: [], ctas: [] } },
  ],
  pages: [
    { slug: "fees", title: "Fees", sections: [] },
    { slug: "later", title: "Not ready", hidden: true, sections: [] },
  ],
  footer: { columns: [], social: [] },
});

describe("school website", () => {
  let w: IntegrationWorld;
  let admin: Call;
  let slug: string;
  const visitor = makeCaller(null);
  let at: { organizationId: string };

  beforeAll(async () => {
    w = await buildWorld();
    admin = makeCaller(w.users.adminA);
    at = { organizationId: w.orgAId };
    const [org] = await db.select({ slug: organizations.slug }).from(organizations).where(eq(organizations.id, w.orgAId));
    slug = org!.slug;
    await db.delete(siteEnquiries).where(eq(siteEnquiries.organizationId, w.orgAId));
    await db.delete(orgPublicSites).where(eq(orgPublicSites.organizationId, w.orgAId));
  });

  it("is made once, and only by someone allowed to edit it", async () => {
    const input = { ...at, preset: "heritage", content: site("First") };
    expect(await code(makeCaller(w.users.teacherC6)("publicSite.create", input))).toBe("FORBIDDEN");
    expect(await code(visitor("publicSite.create", input))).toBe("UNAUTHORIZED");
    expect(await code(admin("publicSite.create", input))).toBe("OK");
    expect(await code(admin("publicSite.create", input))).toBe("CONFLICT");
    // Nobody can see it yet.
    expect(await visitor("publicSite.bySlug", { slug })).toBeNull();
  });

  it("tells the second of two editors instead of overwriting the first", async () => {
    const { updatedAt } = await admin("publicSite.draft", at);
    const saved = await admin("publicSite.saveDraft", { ...at, content: site("Mine"), baseUpdatedAt: updatedAt });
    expect(await code(admin("publicSite.saveDraft", { ...at, content: site("Theirs"), baseUpdatedAt: updatedAt }))).toBe("CONFLICT");
    expect(await code(admin("publicSite.saveDraft", { ...at, content: site("Mine again"), baseUpdatedAt: saved.updatedAt }))).toBe("OK");
    expect((await admin("publicSite.draft", at)).draftContent.sections[0].content.title).toBe("Mine again");
  });

  it("never publishes a colleague's newer words unseen, and publishing is not an edit", async () => {
    const seen = await admin("publicSite.draft", at);
    const theirs = await admin("publicSite.saveDraft", { ...at, content: site("Newer words"), baseUpdatedAt: seen.updatedAt });
    expect(await code(admin("publicSite.publish", { ...at, baseUpdatedAt: seen.updatedAt }))).toBe("CONFLICT");
    expect(await visitor("publicSite.bySlug", { slug })).toBeNull();
    await admin("publicSite.publish", { ...at, baseUpdatedAt: theirs.updatedAt });
    await admin("publicSite.unpublish", at);
    // Someone still typing keeps their place through both.
    expect(await code(admin("publicSite.saveDraft", { ...at, content: site("Mine again"), baseUpdatedAt: theirs.updatedAt }))).toBe("OK");
  });

  it("refuses a link that runs code", async () => {
    const bad = { ...site("x"), nav: [{ label: "x", href: "javascript:alert(1)" }] };
    expect(await code(admin("publicSite.saveDraft", { ...at, content: bad }))).toBe("BAD_REQUEST");
  });

  it("gives visitors the published words only, never the hidden ones", async () => {
    await admin("publicSite.publish", at);
    await admin("publicSite.saveDraft", { ...at, content: site("Unpublished change") });
    const seen = await visitor("publicSite.bySlug", { slug });
    expect(seen.content.sections[0].content.title).toBe("Mine again");
    const text = JSON.stringify(seen);
    expect(text).not.toContain("Secret draft words");
    expect(text).not.toContain("Not ready");
    expect(seen.content.pages).toHaveLength(1);
  });

  it("takes enquiries: checks the number, drops bots, stops one phone at three a day", async () => {
    const send = (extra: object) => visitor("publicSite.submitEnquiry", { slug, parentName: "Rina Das", phone: "+91 98000 11111", ...extra });
    expect(await code(send({ phone: "12345" }))).toBe("BAD_REQUEST");
    expect(await code(send({ slug: "no-such-school" }))).toBe("NOT_FOUND");
    // The trap field is filled: it looks sent, and nothing is kept.
    expect(await code(send({ website: "http://spam" }))).toBe("OK");
    expect((await admin("publicSite.enquiries", at)).items).toHaveLength(0);
    await Promise.all([1, 2, 3, 4, 5].map(() => send({ className: "Nursery" })));
    const { items } = await admin("publicSite.enquiries", at);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ phone: "9800011111", status: "new", className: "Nursery" });
  });

  it("tells the staff who can open the website, and no other school", async () => {
    const events = await db.select().from(notificationEvents).where(and(eq(notificationEvents.kind, "site.enquiry"), eq(notificationEvents.organizationId, w.orgAId)));
    const { items } = await admin("publicSite.enquiries", at);
    const mine = events.filter((e) => items.some((i: { id: string }) => i.id === e.sourceId));
    expect(mine).toHaveLength(3);
    const undo = new Error("undo");
    await db
      .transaction(async (tx) => {
        // Notices go to people with a staff profile; the world's admin has none.
        const [someone] = await tx.select({ id: staff.id }).from(staff).where(eq(staff.organizationId, w.orgAId)).limit(1);
        await tx.update(staff).set({ userId: w.users.adminA, status: "active" }).where(eq(staff.id, someone!.id));
        await notificationService.fanOut(tx as never, mine[0]!);
        const told = await tx.select().from(notifications).where(and(eq(notifications.kind, "site.enquiry"), eq(notifications.organizationId, w.orgAId)));
        const who = told.map((n) => n.userId);
        expect(who).toContain(w.users.adminA);
        expect(who).not.toContain(w.users.teacherC6);
        throw undo;
      })
      .catch((e) => {
        if (e !== undo) throw e;
      });
    await db.delete(notificationEvents).where(inArray(notificationEvents.id, mine.map((e) => e.id)));
  });

  it("moves an enquiry along, and keeps it inside its own school", async () => {
    const [first] = (await admin("publicSite.enquiries", at)).items;
    await admin("publicSite.updateEnquiry", { ...at, enquiryId: first.id, status: "contacted", note: "Call on Monday" });
    expect(await admin("publicSite.enquiryCounts", at)).toMatchObject({ new: 2, contacted: 1 });
    expect((await admin("publicSite.enquiries", { ...at, status: "contacted" })).items[0].note).toBe("Call on Monday");
    expect(await admin("publicSite.enquiry", { ...at, enquiryId: first.id })).toMatchObject({ parentName: "Rina Das", phone: "9800011111" });
    expect(await code(makeCaller(w.users.adminB)("publicSite.enquiry", { organizationId: w.orgBId, enquiryId: first.id }))).toBe("NOT_FOUND");
    expect(await code(makeCaller(w.users.teacherC6)("publicSite.enquiries", at))).toBe("FORBIDDEN");
    // Another organisation's admin: not with our address, and not with theirs.
    const other = makeCaller(w.users.adminB);
    expect(await code(other("publicSite.enquiries", at))).not.toBe("OK");
    expect(await code(other("publicSite.updateEnquiry", { organizationId: w.orgBId, enquiryId: first.id, status: "closed" }))).toBe("NOT_FOUND");
  });

  it("offers staff without private details", async () => {
    const staff = await admin("publicSite.staffToShow", at);
    for (const s of staff) expect(Object.keys(s).sort()).toEqual(["designation", "hasPhoto", "id", "name", "qualification"]);
    const facts = await admin("publicSite.facts", at);
    expect(facts.slug).toBe(slug);
  });

  it("goes offline at once, form included", async () => {
    await admin("publicSite.unpublish", at);
    expect(await visitor("publicSite.bySlug", { slug })).toBeNull();
    expect(await code(visitor("publicSite.submitEnquiry", { slug, parentName: "Asha", phone: "9800022222" }))).toBe("NOT_FOUND");
    await db.delete(siteEnquiries).where(eq(siteEnquiries.organizationId, w.orgAId));
    await db.delete(orgPublicSites).where(eq(orgPublicSites.organizationId, w.orgAId));
  });
});
