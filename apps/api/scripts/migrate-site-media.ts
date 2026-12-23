/**
 * Puts the Ujjwal website's photos back into the public bucket (ADR-063).
 *
 * The content first pointed at `/sites/ujjwal/...` files, then at
 * `/api/public/storage/{id}` links that no longer exist. The photos are still
 * on disk (apps/web/public/sites/ujjwal, kept out of git), and the seed
 * content says which photo sits at which place. This walks the CURRENT saved
 * content beside the seed, and swaps only dead picture links for fresh
 * uploads. No words change, and the publish date stays.
 *
 *   pnpm db:migrate:site-media            says what it would do
 *   pnpm db:migrate:site-media --write    uploads and saves
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { publicSiteContentSchema } from "@repo/contracts";
import { db } from "@repo/db";
import { orgPublicSites, organizations } from "@repo/db/schema";
import { publicSiteService, storageService } from "@repo/services";
import { and, eq } from "drizzle-orm";
import { UJJWAL_SITE_CONTENT } from "./ujjwal-site-content";

const MEDIA_DIR = path.resolve("../../apps/web/public/sites/ujjwal");
const STATIC_PREFIX = "/sites/ujjwal/";
const DEAD_LINK = /^\/(api\/public\/storage|sites\/ujjwal)\//;
const WRITE = process.argv.includes("--write");

/** Dead link -> file on disk, by walking both trees together. */
function pair(current: unknown, seed: unknown, found: Map<string, string>, lost: string[]) {
  if (typeof current === "string") {
    if (!DEAD_LINK.test(current)) return;
    if (current.startsWith(STATIC_PREFIX)) found.set(current, current.slice(STATIC_PREFIX.length));
    else if (typeof seed === "string" && seed.startsWith(STATIC_PREFIX)) {
      const file = seed.slice(STATIC_PREFIX.length);
      if (found.has(current) && found.get(current) !== file) throw new Error(`${current} matches two files`);
      found.set(current, file);
    } else lost.push(current);
    return;
  }
  if (!current || typeof current !== "object") return;
  for (const [key, value] of Object.entries(current)) {
    pair(value, (seed as Record<string, unknown> | undefined)?.[key], found, lost);
  }
}

function swap<T>(node: T, links: Map<string, string>): T {
  if (typeof node === "string") return (links.get(node) ?? node) as T;
  if (Array.isArray(node)) return node.map((child) => swap(child, links)) as T;
  if (node && typeof node === "object") {
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, swap(v, links)])) as T;
  }
  return node;
}

async function main() {
  const [row] = await db
    .select({ site: orgPublicSites })
    .from(orgPublicSites)
    .innerJoin(organizations, eq(organizations.id, orgPublicSites.organizationId))
    .where(eq(organizations.slug, "ujjwal"));
  if (!row) throw new Error("No Ujjwal website. Run pnpm db:seed:site first.");
  const { site } = row;

  const found = new Map<string, string>();
  const lost: string[] = [];
  pair(site.draftContent, UJJWAL_SITE_CONTENT, found, lost);
  pair(site.publishedContent, UJJWAL_SITE_CONTENT, found, lost);
  console.log(`${found.size} dead links have a photo on disk, ${lost.length} do not.`);
  if (lost.length > 0) throw new Error(`Nothing written. No photo for: ${lost.slice(0, 5).join(", ")}`);
  const files = await Promise.all(
    [...found].map(async ([link, file]) => ({ link, bytes: await readFile(path.join(MEDIA_DIR, file)) })),
  );
  if (!WRITE || files.length === 0) {
    console.log("Nothing written. Add --write to upload and save.");
    return;
  }

  const links = new Map<string, string>();
  const ids: string[] = [];
  const queue = [...files];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { id } = await storageService.ingest({
          organizationId: site.organizationId,
          schoolId: null,
          purpose: "site_media",
          parentId: null,
          uploadedBy: null,
          bytes: next.bytes,
        });
        ids.push(id);
        links.set(next.link, `storage:${id}`);
      }
    }),
  );
  console.log(`Uploaded ${ids.length} photos.`);

  const draftContent = swap(site.draftContent, links);
  const publishedContent = swap(site.publishedContent, links);
  publicSiteContentSchema.parse(draftContent);
  if (publishedContent) publicSiteContentSchema.parse(publishedContent);
  const saved = await db
    .update(orgPublicSites)
    .set({ draftContent, publishedContent })
    // Only if nobody saved meanwhile.
    .where(and(eq(orgPublicSites.id, site.id), eq(orgPublicSites.publishedAt, site.publishedAt!)))
    .returning({ id: orgPublicSites.id });
  if (saved.length !== 1) throw new Error("The website changed while uploading. Run this again.");
  await publicSiteService.linkSeededMedia(site.organizationId, ids);
  console.log("Saved. The words and the publish date are unchanged.");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
