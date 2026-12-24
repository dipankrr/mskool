import type { DataScope } from "@repo/authz";
import { scopeWhere } from "@repo/authz";
import type {
  Enquiry,
  EnquiryStatus,
  PublicSiteContent,
  PublicSiteContentInput,
  SiteFacts,
  SitePage,
  SiteSection,
  SubmitEnquiryInput,
  UploadRequest,
  UploadTicket,
} from "@repo/contracts";
import {
  enquiryPhone,
  isSafeMapEmbed,
  isSafeSiteHref,
  isSafeSiteImage,
  publicSiteContentSchema,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  classes,
  organizations,
  orgPublicSites,
  publicSiteMedia,
  schools,
  siteEnquiries,
  staff,
  staffPhotos,
} from "@repo/db/schema";
import { and, asc, count, desc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { notificationService } from "./notify";
import { schoolLogoIds } from "./school-logo";
import { refuse } from "./service-error";
import { storageService } from "./storage.service";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * SITE IMAGES (ADR-063). Content keeps an uploaded image as the token
 * `storage:{objectId}`, never a URL, so moving to another bucket provider or
 * CDN changes no saved content. Reads swap each token for the file's public
 * link; saves swap our own public links back to tokens, so the editor can
 * keep working with plain URLs. Anything else (a pasted outside URL) is kept
 * as typed.
 */
const TOKEN = /^storage:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const OUR_LINK = /\/site_media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[^/]+$/i;

function mapStrings(node: unknown, fn: (value: string) => string): unknown {
  if (typeof node === "string") return fn(node);
  if (Array.isArray(node)) return node.map((child) => mapStrings(child, fn));
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node).map(([key, value]) => [key, mapStrings(value, fn)]),
    );
  }
  return node;
}

/** Every file a content document uses, by its token. */
function mediaIds(content: unknown): string[] {
  const ids = new Set<string>();
  mapStrings(content, (value) => {
    const id = TOKEN.exec(value)?.[1];
    if (id) ids.add(id.toLowerCase());
    return value;
  });
  return [...ids];
}

/** Our own public links back to tokens, for saving. */
function toStoredContent<T>(content: T): T {
  return mapStrings(content, (value) => {
    if (!/^https?:\/\//.test(value)) return value;
    const id = OUR_LINK.exec(value)?.[1];
    return id ? `storage:${id.toLowerCase()}` : value;
  }) as T;
}

/** Tokens to public links, for reading. A file that is gone reads as empty. */
async function toDisplayContent<T>(organizationId: string, content: T): Promise<T> {
  const ids = mediaIds(content);
  if (ids.length === 0) return content;
  const refs = await storageService.imageRefs(organizationId, ids);
  return mapStrings(content, (value) => {
    const id = TOKEN.exec(value)?.[1];
    return id ? (refs.get(id.toLowerCase())?.url ?? "") : value;
  }) as T;
}

/**
 * Content saved before links were checked (ADR-101) may hold one the contract
 * now refuses. Reading it must not fail the whole site, so a bad link becomes
 * "#" and a bad picture or map becomes empty.
 */
export function cleanSiteLinks<T>(node: T): T {
  if (Array.isArray(node)) return node.map((child) => cleanSiteLinks(child)) as T;
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => {
      if (typeof value !== "string") return [key, cleanSiteLinks(value)];
      if (value === "") return [key, value];
      if (key === "href") return [key, isSafeSiteHref(value) ? value : "#"];
      if (key === "mapEmbedUrl") return [key, isSafeMapEmbed(value) ? value : ""];
      if (key === "url" || key === "imageUrl" || key === "logoUrl") {
        return [key, isSafeSiteImage(value) ? value : ""];
      }
      return [key, value];
    }),
  ) as T;
}

/** What visitors get: hidden sections and pages never leave the server. */
export function visibleContent(content: PublicSiteContent): PublicSiteContent {
  const shown = (sections: SiteSection[]) => sections.filter((s) => !s.hidden);
  const pages = (content.pages as SitePage[] | undefined)?.filter((p) => !p.hidden);
  return {
    ...content,
    sections: shown(content.sections as SiteSection[]),
    ...(pages ? { pages: pages.map((p) => ({ ...p, sections: shown(p.sections) })) } : {}),
  };
}

const CHANGED_BY_SOMEONE =
  "Someone else changed this website while you were editing. Reload to see their changes.";

/** How many enquiries one phone, and one school, can receive in a day. */
const ENQUIRIES_PER_PHONE = 3;
const ENQUIRIES_PER_SITE = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Keeps `public_site_media` in step with what the draft and the published
 * site use (ADR-063): files either still uses stay; files neither uses are
 * let go for the storage sweeper. A file used again after being let go (Undo,
 * or a save that crossed an upload) is taken back.
 */
async function syncSiteMedia(
  tx: Tx,
  site: { id: string; organizationId: string; draftContent: unknown; publishedContent: unknown },
) {
  const used = new Set([...mediaIds(site.draftContent), ...mediaIds(site.publishedContent)]);
  const back = await storageService.restore(tx, {
    organizationId: site.organizationId,
    purpose: "site_media",
    parentId: site.id,
    objectIds: [...used],
  });
  if (back.length > 0) {
    await tx
      .insert(publicSiteMedia)
      .values(back.map((objectId) => ({ siteId: site.id, objectId, organizationId: site.organizationId })))
      .onConflictDoNothing();
  }
  const linked = await tx
    .select({ objectId: publicSiteMedia.objectId })
    .from(publicSiteMedia)
    .where(eq(publicSiteMedia.siteId, site.id));
  const dropped = linked.map((row) => row.objectId).filter((id) => !used.has(id));
  if (dropped.length === 0) return;
  await tx
    .delete(publicSiteMedia)
    .where(and(eq(publicSiteMedia.siteId, site.id), inArray(publicSiteMedia.objectId, dropped)));
  await storageService.markDeleted(tx, site.organizationId, dropped);
}

/**
 * The site is ORG-level: the only scope column the table expresses is
 * organizationId. A scope narrowed below the org cannot address a site, and
 * scopeWhere() throws on it rather than silently widening — same contract as
 * SCHOOL_SCOPE_COLUMNS in organization.service.
 */
const ORG_SCOPE_COLUMNS = { organizationId: orgPublicSites.organizationId };

/**
 * PUBLIC SITES — the org's website at `{slug}.mskool.in` (ADR-041).
 *
 * Two readers, hard-separated:
 *  - the STAFF editor track takes a DataScope as a required argument (hard
 *    rule 1) and touches draft_content;
 *  - the PUBLIC track is anonymous and reads published_content ONLY, through
 *    `getPublishedBySlug`, which never returns anything but the published
 *    snapshot — and never joins toward staff/student/operational tables.
 *    An unknown slug and an unpublished/inactive one are the same null.
 */
export class PublicSiteService {
  // ── Staff editor track ───────────────────────────────────────────────────

  /** The org's site row for the editor; null if none provisioned yet. */
  async getForOrg(scope: DataScope, organizationId: string) {
    const [site] = await db
      .select()
      .from(orgPublicSites)
      .where(
        and(
          eq(orgPublicSites.organizationId, organizationId),
          scopeWhere(scope, ORG_SCOPE_COLUMNS),
        ),
      )
      .limit(1);
    if (!site) return null;
    // A row provisioned without real content reads as no draft at all, so the
    // editor offers the templates instead of failing.
    const readable = async (stored: unknown): Promise<PublicSiteContent | null> => {
      if (!stored) return null;
      const content = cleanSiteLinks(await toDisplayContent(organizationId, stored));
      const parsed = publicSiteContentSchema.safeParse(content);
      return parsed.success ? parsed.data : null;
    };
    return {
      ...site,
      draftContent: await readable(site.draftContent),
      publishedContent: await readable(site.publishedContent),
    };
  }

  /**
   * A link to PUT a site image to (ADR-063). The editor then calls
   * `imageReady` to have it checked and linked, and writes the returned link
   * into the draft.
   */
  async imageUpload(
    scope: DataScope,
    organizationId: string,
    file: UploadRequest,
    userId: string,
  ): Promise<UploadTicket> {
    const site = await this.getForOrg(scope, organizationId);
    if (!site) throw refuse("NOT_FOUND", "No site provisioned yet.");
    const [ticket] = await storageService.createUploads({
      organizationId,
      schoolId: null,
      purpose: "site_media",
      parentId: site.id,
      uploadedBy: userId,
      files: [file],
    });
    if (!ticket) throw new Error("No upload link was created.");
    return ticket;
  }

  /**
   * Checks an uploaded site image and links it to the site, answering its
   * public link for the draft. Saving a draft that no longer uses it lets it
   * go.
   */
  async imageReady(
    scope: DataScope,
    organizationId: string,
    objectId: string,
    userId: string,
  ): Promise<{ url: string }> {
    const [site] = await db
      .select({ id: orgPublicSites.id })
      .from(orgPublicSites)
      .where(
        and(
          eq(orgPublicSites.organizationId, organizationId),
          scopeWhere(scope, ORG_SCOPE_COLUMNS),
        ),
      )
      .limit(1);
    if (!site) throw refuse("NOT_FOUND", "No site provisioned yet.");

    await storageService.ensureReady(userId, [objectId]);
    await db.transaction(async (tx) => {
      await storageService.attach(tx, {
        organizationId,
        purpose: "site_media",
        parentId: site.id,
        userId,
        objectIds: [objectId],
      });
      await tx
        .insert(publicSiteMedia)
        .values({ siteId: site.id, objectId, organizationId })
        .onConflictDoNothing();
    });
    const ref = (await storageService.imageRefs(organizationId, [objectId])).get(objectId);
    if (!ref) throw refuse("NOT_FOUND", "That image isn't available. Upload it again.");
    return { url: ref.url };
  }

  /**
   * Links files a server-side seed stored for this site and re-syncs what the
   * site uses. Seeds and scripts only: files must have been stored with no
   * uploader.
   */
  async linkSeededMedia(organizationId: string, objectIds: string[]) {
    await db.transaction(async (tx) => {
      const [site] = await tx
        .select()
        .from(orgPublicSites)
        .where(eq(orgPublicSites.organizationId, organizationId))
        .limit(1);
      if (!site) throw new Error("No site to link media to.");
      await storageService.attach(tx, {
        organizationId,
        purpose: "site_media",
        parentId: site.id,
        userId: null,
        objectIds,
      });
      if (objectIds.length > 0) {
        await tx
          .insert(publicSiteMedia)
          .values(objectIds.map((objectId) => ({ siteId: site.id, objectId, organizationId })))
          .onConflictDoNothing();
      }
      await syncSiteMedia(tx, site);
    });
  }

  /**
   * Provisions the org's site row if missing, returning the existing row
   * either way. Seeds and scripts go through here.
   */
  async ensureForOrg(
    organizationId: string,
    preset = "ujjwal-kids",
    draftContent?: PublicSiteContentInput,
    presetVersion = 1,
  ) {
    const existing = await db.query.orgPublicSites.findFirst({
      where: eq(orgPublicSites.organizationId, organizationId),
    });
    if (existing) return existing;

    const [created] = await db
      .insert(orgPublicSites)
      .values({
        organizationId,
        preset,
        presetVersion,
        draftContent: draftContent ? toStoredContent(draftContent) : { sections: [] },
      })
      .onConflictDoNothing({ target: orgPublicSites.organizationId })
      .returning();

    if (created) return created;
    return db.query.orgPublicSites.findFirst({
      where: eq(orgPublicSites.organizationId, organizationId),
    });
  }

  /**
   * Makes the site from a template. A site that already has a readable draft
   * is refused: starting again would throw the school's words away.
   */
  async create(input: {
    scope: DataScope;
    organizationId: string;
    preset: string;
    presetVersion: number;
    content: PublicSiteContentInput;
  }): Promise<void> {
    const existing = await this.getForOrg(input.scope, input.organizationId);
    if (existing?.draftContent) {
      throw refuse("CONFLICT", "This school already has a website. Reload the page to open it.");
    }
    const values = {
      preset: input.preset,
      presetVersion: input.presetVersion,
      draftContent: toStoredContent(input.content),
    };
    await db
      .insert(orgPublicSites)
      .values({ organizationId: input.organizationId, ...values })
      .onConflictDoUpdate({
        target: orgPublicSites.organizationId,
        set: { ...values, updatedAt: new Date() },
      });
  }

  /**
   * Replaces the draft wholesale. `baseUpdatedAt` is the version the editor
   * started from: the editor saves by itself, so two people editing at once
   * must be told instead of quietly overwriting each other.
   */
  async saveDraft(input: {
    scope: DataScope;
    organizationId: string;
    preset?: string;
    content: PublicSiteContentInput;
    baseUpdatedAt?: Date;
  }) {
    return db.transaction(async (tx) => {
      const where = and(
        eq(orgPublicSites.organizationId, input.organizationId),
        scopeWhere(input.scope, ORG_SCOPE_COLUMNS),
      );
      const [current] = await tx
        .select({ updatedAt: orgPublicSites.updatedAt })
        .from(orgPublicSites)
        .where(where)
        .for("update");
      if (!current) return null;
      if (input.baseUpdatedAt && current.updatedAt.getTime() !== input.baseUpdatedAt.getTime()) {
        throw refuse("CONFLICT", CHANGED_BY_SOMEONE);
      }
      const [updated] = await tx
        .update(orgPublicSites)
        .set({
          draftContent: toStoredContent(input.content),
          ...(input.preset ? { preset: input.preset } : {}),
        })
        .where(where)
        .returning();
      if (updated) await syncSiteMedia(tx, updated);
      return updated ?? null;
    });
  }

  /**
   * Draft → published, wholesale, in one transaction (ADR-041 §2). The
   * public side never sees a partial copy because the UPDATE is atomic.
   * `baseUpdatedAt` is the draft the person was looking at: a colleague's
   * newer words must not go live unseen. The draft itself doesn't change, so
   * `updatedAt` stays and nobody editing is told of a clash.
   */
  async publish(input: { scope: DataScope; organizationId: string; baseUpdatedAt?: Date }) {
    return db.transaction(async (tx) => {
      const where = and(
        eq(orgPublicSites.organizationId, input.organizationId),
        scopeWhere(input.scope, ORG_SCOPE_COLUMNS),
      );
      const [site] = await tx.select().from(orgPublicSites).where(where).for("update");
      const ready = site && publicSiteContentSchema.safeParse(cleanSiteLinks(site.draftContent));
      if (!site || !ready?.success) {
        throw refuse("CONFLICT", "There is nothing to publish yet. Save the website first.");
      }
      if (input.baseUpdatedAt && site.updatedAt.getTime() !== input.baseUpdatedAt.getTime()) {
        throw refuse("CONFLICT", CHANGED_BY_SOMEONE);
      }

      const [published] = await tx
        .update(orgPublicSites)
        .set({
          publishedContent: ready.data,
          publishedAt: new Date(),
          // A publish after an unpublish must go live again.
          isActive: true,
          updatedAt: site.updatedAt,
        })
        .where(where)
        .returning();
      if (published) await syncSiteMedia(tx, published);
      return published!;
    });
  }

  /** Unpublish = take the site off the public host without touching drafts. */
  async unpublish(input: { scope: DataScope; organizationId: string }) {
    const [updated] = await db
      .update(orgPublicSites)
      .set({ isActive: false, updatedAt: sql`${orgPublicSites.updatedAt}` })
      .where(
        and(
          eq(orgPublicSites.organizationId, input.organizationId),
          scopeWhere(input.scope, ORG_SCOPE_COLUMNS),
        ),
      )
      .returning();
    return updated ?? null;
  }

  // ── Real facts for a new site ────────────────────────────────────────────

  /**
   * What the school has already told us: names, addresses, phones, classes.
   * The starter page is written from these, so a school edits true words
   * instead of deleting sample ones. No student or staff rows are read.
   */
  async facts(organizationId: string): Promise<SiteFacts> {
    const [[org], branches, classRows] = await Promise.all([
      db.select().from(organizations).where(eq(organizations.id, organizationId)).limit(1),
      db
        .select()
        .from(schools)
        .where(and(eq(schools.organizationId, organizationId), eq(schools.isActive, true)))
        .orderBy(asc(schools.createdAt))
        .limit(20),
      db
        .select({ name: classes.name, order: sql<number>`min(${classes.numericOrder})` })
        .from(classes)
        .where(and(eq(classes.organizationId, organizationId), eq(classes.isActive, true)))
        .groupBy(classes.name)
        .orderBy(sql`min(${classes.numericOrder})`)
        .limit(30),
    ]);
    if (!org) throw refuse("NOT_FOUND", "That school wasn't found.");
    const logos = await schoolLogoIds(organizationId, branches.map((b) => b.id));
    const address = (r: {
      addressLine1: string | null;
      addressLine2: string | null;
      city: string | null;
      state: string | null;
      pincode: string | null;
    }) => [r.addressLine1, r.addressLine2, r.city, r.state, r.pincode].filter(Boolean).join(", ");
    return {
      orgName: org.name,
      slug: org.slug,
      email: org.email,
      phone: org.phone,
      classes: classRows.map((c) => c.name),
      schools: branches.map((b) => ({
        id: b.id,
        name: b.name,
        board: b.board,
        address: address(b),
        phone: b.phone,
        email: b.email,
        principalName: b.principalName,
        establishedYear: b.establishedOn ? Number(b.establishedOn.slice(0, 4)) : null,
        hasLogo: logos.has(b.id),
      })),
    };
  }

  /** Copies one of the school's private pictures into the site's public files. */
  private async publicCopy(
    site: { id: string },
    organizationId: string,
    sourceObjectId: string,
  ): Promise<string | null> {
    const source = await storageService.getBytes(organizationId, sourceObjectId);
    if (!source) return null;
    const { id } = await storageService.ingest({
      organizationId,
      schoolId: null,
      purpose: "site_media",
      parentId: site.id,
      uploadedBy: null,
      bytes: source.data,
    });
    await db.transaction(async (tx) => {
      await storageService.attach(tx, {
        organizationId,
        purpose: "site_media",
        parentId: site.id,
        userId: null,
        objectIds: [id],
      });
      await tx
        .insert(publicSiteMedia)
        .values({ siteId: site.id, objectId: id, organizationId })
        .onConflictDoNothing();
    });
    return (await storageService.imageRefs(organizationId, [id])).get(id)?.url ?? null;
  }

  private async siteFor(scope: DataScope, organizationId: string) {
    const [site] = await db
      .select({ id: orgPublicSites.id })
      .from(orgPublicSites)
      .where(
        and(
          eq(orgPublicSites.organizationId, organizationId),
          scopeWhere(scope, ORG_SCOPE_COLUMNS),
        ),
      )
      .limit(1);
    if (!site) throw refuse("NOT_FOUND", "Make the website first.");
    return site;
  }

  /** The branch's own logo (ADR-099), copied so visitors can see it. */
  async useSchoolLogo(scope: DataScope, organizationId: string, schoolId: string) {
    const site = await this.siteFor(scope, organizationId);
    const objectId = (await schoolLogoIds(organizationId, [schoolId])).get(schoolId);
    const url = objectId ? await this.publicCopy(site, organizationId, objectId) : null;
    if (!url) throw refuse("NOT_FOUND", "That branch has no logo yet. Upload one here instead.");
    return { url };
  }

  /**
   * Staff the school may choose to show. Name, designation and qualification
   * only: phones, emails and addresses never come near the website
   * (ADR-041 §3).
   */
  async staffToShow(scope: DataScope, organizationId: string) {
    await this.siteFor(scope, organizationId);
    const rows = await db
      .select({
        id: staff.id,
        firstName: staff.firstName,
        middleName: staff.middleName,
        lastName: staff.lastName,
        designation: staff.designation,
        qualification: staff.qualification,
        photoId: staffPhotos.objectId,
      })
      .from(staff)
      .leftJoin(staffPhotos, eq(staffPhotos.staffId, staff.id))
      .where(
        and(eq(staff.organizationId, organizationId), inArray(staff.status, ["active", "on_leave"])),
      )
      .orderBy(asc(staff.firstName), asc(staff.lastName))
      .limit(500);
    return rows.map((r) => ({
      id: r.id,
      name: [r.firstName, r.middleName, r.lastName].filter(Boolean).join(" "),
      designation: r.designation ?? "",
      qualification: r.qualification ?? "",
      hasPhoto: r.photoId !== null,
    }));
  }

  /** The chosen staff as faculty entries, with public copies of their photos. */
  async importStaff(
    scope: DataScope,
    organizationId: string,
    staffIds: string[],
    withPhotos: boolean,
  ) {
    const site = await this.siteFor(scope, organizationId);
    const people = new Map((await this.staffToShow(scope, organizationId)).map((p) => [p.id, p]));
    const photos = withPhotos
      ? new Map(
          (
            await db
              .select({ staffId: staffPhotos.staffId, objectId: staffPhotos.objectId })
              .from(staffPhotos)
              .where(inArray(staffPhotos.staffId, staffIds))
          ).map((r) => [r.staffId, r.objectId]),
        )
      : new Map<string, string>();
    const members: { name: string; designation: string; qualification: string; imageUrl: string }[] = [];
    for (const id of staffIds) {
      const person = people.get(id);
      if (!person) continue;
      const photo = photos.get(id);
      members.push({
        name: person.name.slice(0, 120),
        designation: person.designation.slice(0, 120) || "Teacher",
        qualification: person.qualification.slice(0, 200),
        imageUrl: photo ? ((await this.publicCopy(site, organizationId, photo)) ?? "") : "",
      });
    }
    return members;
  }

  // ── Enquiries, the desk side ─────────────────────────────────────────────

  async listEnquiries(
    organizationId: string,
    input: { status?: EnquiryStatus; before?: { createdAt: Date; id: string }; limit: number },
  ): Promise<{ items: Enquiry[]; next: { createdAt: Date; id: string } | null }> {
    const { before } = input;
    const rows = await db
      .select()
      .from(siteEnquiries)
      .where(
        and(
          eq(siteEnquiries.organizationId, organizationId),
          input.status ? eq(siteEnquiries.status, input.status) : undefined,
          before
            ? or(
                lt(siteEnquiries.createdAt, before.createdAt),
                and(eq(siteEnquiries.createdAt, before.createdAt), lt(siteEnquiries.id, before.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(siteEnquiries.createdAt), desc(siteEnquiries.id))
      .limit(input.limit + 1);
    const items = rows.slice(0, input.limit);
    const last = items[items.length - 1];
    return {
      items,
      next: rows.length > input.limit && last ? { createdAt: last.createdAt, id: last.id } : null,
    };
  }

  /** One enquiry, to start an admission from it. */
  async getEnquiry(organizationId: string, id: string): Promise<Enquiry> {
    const [row] = await db
      .select()
      .from(siteEnquiries)
      .where(and(eq(siteEnquiries.id, id), eq(siteEnquiries.organizationId, organizationId)))
      .limit(1);
    if (!row) throw refuse("NOT_FOUND", "That enquiry wasn't found.");
    return row;
  }

  async enquiryCounts(organizationId: string): Promise<Record<EnquiryStatus, number>> {
    const rows = await db
      .select({ status: siteEnquiries.status, n: count() })
      .from(siteEnquiries)
      .where(eq(siteEnquiries.organizationId, organizationId))
      .groupBy(siteEnquiries.status);
    const counts = { new: 0, contacted: 0, visited: 0, admitted: 0, closed: 0 };
    for (const row of rows) counts[row.status] = row.n;
    return counts;
  }

  async updateEnquiry(
    organizationId: string,
    id: string,
    change: { status?: EnquiryStatus; note?: string },
    userId: string,
  ): Promise<void> {
    const updated = await db
      .update(siteEnquiries)
      .set({
        ...(change.status ? { status: change.status } : {}),
        ...(change.note !== undefined ? { note: change.note.trim() || null } : {}),
        updatedBy: userId,
      })
      .where(and(eq(siteEnquiries.id, id), eq(siteEnquiries.organizationId, organizationId)))
      .returning({ id: siteEnquiries.id });
    if (updated.length === 0) throw refuse("NOT_FOUND", "That enquiry wasn't found.");
  }

  // ── Public track (anonymous) ─────────────────────────────────────────────

  /**
   * The only door the public site has. Resolves the org by slug and returns
   * the published snapshot — null for unknown slug, unpublished site, or
   * inactive site, indistinguishably. The whitelisted projection is enforced
   * by the router's output schema; nothing else from the org row escapes.
   */
  async getPublishedBySlug(slug: string) {
    const row = await db
      .select({
        organizationId: orgPublicSites.organizationId,
        orgName: organizations.name,
        preset: orgPublicSites.preset,
        publishedContent: orgPublicSites.publishedContent,
        publishedAt: orgPublicSites.publishedAt,
        isActive: orgPublicSites.isActive,
      })
      .from(orgPublicSites)
      .innerJoin(organizations, eq(orgPublicSites.organizationId, organizations.id))
      .where(and(eq(organizations.slug, slug), eq(organizations.isActive, true)))
      .limit(1);

    const site = row[0];
    if (!site || !site.isActive || !site.publishedContent) return null;
    return {
      orgName: site.orgName,
      preset: site.preset,
      content: await toDisplayContent(
        site.organizationId,
        visibleContent(cleanSiteLinks(site.publishedContent as PublicSiteContent)),
      ),
      publishedAt: site.publishedAt ? site.publishedAt.toISOString() : null,
    };
  }

  /**
   * An enquiry from the website's form (ADR-101). Anonymous, so it answers the
   * same "ok" whether it was kept, repeated or taken for a bot, and it writes
   * only to `site_enquiries`. Limits live in the database because the
   * visitor's own address is hidden behind the web host's.
   */
  async submitEnquiry(input: SubmitEnquiryInput): Promise<void> {
    if (input.website) return;
    const phone = enquiryPhone(input.phone);
    if (!phone) throw refuse("BAD_REQUEST", "Enter a 10-digit mobile number.");

    const [site] = await db
      .select({ id: orgPublicSites.id, organizationId: orgPublicSites.organizationId })
      .from(orgPublicSites)
      .innerJoin(organizations, eq(orgPublicSites.organizationId, organizations.id))
      .where(
        and(
          eq(organizations.slug, input.slug),
          eq(organizations.isActive, true),
          eq(orgPublicSites.isActive, true),
          sql`${orgPublicSites.publishedContent} is not null`,
        ),
      )
      .limit(1);
    if (!site) throw refuse("NOT_FOUND", "This school isn't taking enquiries here right now.");

    await db.transaction(async (tx) => {
      // One at a time per site, so the limits below can't be raced.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"enquiry:" + site.id}))`);
      const today = and(
        eq(siteEnquiries.organizationId, site.organizationId),
        gt(siteEnquiries.createdAt, new Date(Date.now() - DAY_MS)),
      );
      const [totals] = await tx
        .select({
          all: count(),
          samePhone: sql<number>`count(*) filter (where ${siteEnquiries.phone} = ${phone})`.mapWith(Number),
        })
        .from(siteEnquiries)
        .where(today);
      if ((totals?.samePhone ?? 0) >= ENQUIRIES_PER_PHONE) return;
      if ((totals?.all ?? 0) >= ENQUIRIES_PER_SITE) {
        throw refuse("CONFLICT", "Please call the school. The form can't take more enquiries today.");
      }
      const [row] = await tx
        .insert(siteEnquiries)
        .values({
          organizationId: site.organizationId,
          siteId: site.id,
          parentName: input.parentName,
          phone,
          childName: input.childName || null,
          className: input.className || null,
          message: input.message || null,
        })
        .returning({ id: siteEnquiries.id });
      await notificationService.emit(tx, {
        kind: "site.enquiry",
        organizationId: site.organizationId,
        sourceId: row!.id,
        params: { parent: input.parentName, className: input.className ?? "" },
      });
    });
  }
}

export const publicSiteService = new PublicSiteService();
