import {
  enquirySchema,
  enquiryStatusSchema,
  publicSitePayloadSchema,
  publicSiteContentInputSchema,
  siteFactsSchema,
  submitEnquiryInput,
  uploadRequestSchema,
  uploadTicketSchema,
} from "@repo/contracts";
import { publicSiteService } from "@repo/services";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { publicProcedure, router, staffProcedure } from "../trpc";

/**
 * PUBLIC SITES (ADR-041). Two tracks, one router:
 *
 *  - `bySlug` is the anonymous door `{slug}.mskool.in` renders through —
 *    publicProcedure, published snapshot only. Unknown/unpublished/inactive
 *    are one null. `submitEnquiry` is its form, and only ever writes an
 *    enquiry (ADR-101).
 *  - the rest is the staff editor: `public_site:read` to open it, `edit` for
 *    the draft, `publish` for the snapshot flip. All org-level, so they
 *    address the org node and staffProcedure contributes the scope.
 */
export const publicSiteRouter = router({
  bySlug: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/public/site/{slug}",
        tags: ["public-site"],
        summary: "The published website snapshot for an org slug",
        protect: false,
      },
    })
    .input(z.object({ slug: z.string().min(2).max(100) }))
    .output(publicSitePayloadSchema.nullable())
    .query(async ({ input }) => {
      return publicSiteService.getPublishedBySlug(input.slug);
    }),

  submitEnquiry: publicProcedure
    .input(submitEnquiryInput)
    .output(z.object({ ok: z.boolean() }))
    .mutation(async ({ input }) => {
      await publicSiteService.submitEnquiry(input);
      return { ok: true };
    }),

  draft: staffProcedure("public_site:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/public-site/draft",
        tags: ["public-site"],
        summary: "The org's site draft for the editor",
        protect: true,
      },
    })
    .output(
      z.object({
        id: z.uuid(),
        organizationId: z.uuid(),
        preset: z.string(),
        presetVersion: z.number(),
        draftContent: publicSiteContentInputSchema.nullable(),
        publishedContent: publicSiteContentInputSchema.nullable(),
        publishedAt: z.date().nullable(),
        isActive: z.boolean(),
        createdAt: z.date(),
        updatedAt: z.date(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const site = await publicSiteService.getForOrg(ctx.scope, input.organizationId);
      if (!site) {
        throw new TRPCError({ code: "NOT_FOUND", message: "No site provisioned yet." });
      }
      return site;
    }),

  create: staffProcedure("public_site:edit")
    .input(
      z.object({
        preset: z.string().min(2).max(50),
        presetVersion: z.number().int().min(1).max(1000).default(1),
        content: publicSiteContentInputSchema,
      }),
    )
    .output(z.object({ ok: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await publicSiteService.create({ scope: ctx.scope, ...input });
      return { ok: true };
    }),

  saveDraft: staffProcedure("public_site:edit")
    .meta({
      openapi: {
        method: "PUT",
        path: "/public-site/draft",
        tags: ["public-site"],
        summary: "Replace the org's site draft",
        protect: true,
      },
    })
    .input(
      z.object({
        preset: z.string().min(2).max(50).optional(),
        content: publicSiteContentInputSchema,
        baseUpdatedAt: z.coerce.date().optional(),
      }),
    )
    .output(z.object({ ok: z.boolean(), updatedAt: z.date() }))
    .mutation(async ({ ctx, input }) => {
      const updated = await publicSiteService.saveDraft({
        scope: ctx.scope,
        organizationId: input.organizationId,
        preset: input.preset,
        content: input.content,
        baseUpdatedAt: input.baseUpdatedAt,
      });
      if (!updated) {
        throw new TRPCError({ code: "NOT_FOUND", message: "No site provisioned yet." });
      }
      return { ok: true, updatedAt: updated.updatedAt };
    }),

  /** Real names, addresses and classes for a new site's first words. */
  facts: staffProcedure("public_site:read")
    .output(siteFactsSchema)
    .query(({ input }) => publicSiteService.facts(input.organizationId)),

  useSchoolLogo: staffProcedure("public_site:edit")
    .input(z.object({ logoOfSchoolId: z.uuid() }))
    .output(z.object({ url: z.string() }))
    .mutation(({ ctx, input }) =>
      publicSiteService.useSchoolLogo(ctx.scope, input.organizationId, input.logoOfSchoolId),
    ),

  staffToShow: staffProcedure("public_site:edit")
    .output(
      z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          designation: z.string(),
          qualification: z.string(),
          hasPhoto: z.boolean(),
        }),
      ),
    )
    .query(({ ctx, input }) => publicSiteService.staffToShow(ctx.scope, input.organizationId)),

  importStaff: staffProcedure("public_site:edit")
    .input(z.object({ staffIds: z.array(z.uuid()).min(1).max(50), withPhotos: z.boolean() }))
    .output(
      z.array(
        z.object({
          name: z.string(),
          designation: z.string(),
          qualification: z.string(),
          imageUrl: z.string(),
        }),
      ),
    )
    .mutation(({ ctx, input }) =>
      publicSiteService.importStaff(ctx.scope, input.organizationId, input.staffIds, input.withPhotos),
    ),

  enquiries: staffProcedure("public_site:read")
    .input(
      z.object({
        status: enquiryStatusSchema.optional(),
        cursor: z.object({ createdAt: z.coerce.date(), id: z.uuid() }).optional(),
        limit: z.number().int().min(1).max(100).default(50),
      }),
    )
    .output(
      z.object({
        items: z.array(enquirySchema),
        next: z.object({ createdAt: z.date(), id: z.uuid() }).nullable(),
      }),
    )
    .query(({ input }) =>
      publicSiteService.listEnquiries(input.organizationId, {
        status: input.status,
        before: input.cursor,
        limit: input.limit,
      }),
    ),

  enquiry: staffProcedure("public_site:read")
    .input(z.object({ enquiryId: z.uuid() }))
    .output(enquirySchema)
    .query(({ input }) => publicSiteService.getEnquiry(input.organizationId, input.enquiryId)),

  enquiryCounts: staffProcedure("public_site:read")
    .output(z.record(enquiryStatusSchema, z.number()))
    .query(({ input }) => publicSiteService.enquiryCounts(input.organizationId)),

  updateEnquiry: staffProcedure("public_site:edit")
    .input(
      z.object({
        enquiryId: z.uuid(),
        status: enquiryStatusSchema.optional(),
        note: z.string().max(1000).optional(),
      }),
    )
    .output(z.object({ ok: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await publicSiteService.updateEnquiry(
        input.organizationId,
        input.enquiryId,
        { status: input.status, note: input.note },
        ctx.userId,
      );
      return { ok: true };
    }),

  publish: staffProcedure("public_site:publish")
    .meta({
      openapi: {
        method: "POST",
        path: "/public-site/publish",
        tags: ["public-site"],
        summary: "Publish the draft to the live site",
        protect: true,
      },
    })
    .input(z.object({ baseUpdatedAt: z.coerce.date().optional() }))
    .output(z.object({ ok: z.boolean(), updatedAt: z.date() }))
    .mutation(async ({ ctx, input }) => {
      const site = await publicSiteService.publish({
        scope: ctx.scope,
        organizationId: input.organizationId,
        baseUpdatedAt: input.baseUpdatedAt,
      });
      return { ok: true, updatedAt: site.updatedAt };
    }),

  unpublish: staffProcedure("public_site:publish")
    .meta({
      openapi: {
        method: "POST",
        path: "/public-site/unpublish",
        tags: ["public-site"],
        summary: "Take the site off the public host",
        protect: true,
      },
    })
    .output(z.object({ ok: z.boolean(), updatedAt: z.date().nullable() }))
    .mutation(async ({ ctx, input }) => {
      const site = await publicSiteService.unpublish({
        scope: ctx.scope,
        organizationId: input.organizationId,
      });
      return { ok: true, updatedAt: site?.updatedAt ?? null };
    }),

  /**
   * THE EDITOR'S UPLOAD (ADR-063), straight to the public bucket:
   * `imageUpload` hands out the link, the browser PUTs the file, and
   * `imageReady` checks it, links it to the site and answers its public link
   * for the draft. Saving the draft stores it as a token, never a URL.
   */
  imageUpload: staffProcedure("public_site:edit")
    .input(z.object({ file: uploadRequestSchema }))
    .output(uploadTicketSchema)
    .mutation(({ ctx, input }) =>
      publicSiteService.imageUpload(ctx.scope, input.organizationId, input.file, ctx.userId),
    ),

  imageReady: staffProcedure("public_site:edit")
    .meta({
      openapi: {
        method: "POST",
        path: "/public-site/images",
        tags: ["public-site"],
        summary: "Check an uploaded public site image and get its link",
        protect: true,
      },
    })
    .input(z.object({ objectId: z.uuid() }))
    .output(z.object({ url: z.string() }))
    .mutation(({ ctx, input }) =>
      publicSiteService.imageReady(ctx.scope, input.organizationId, input.objectId, ctx.userId),
    ),
});
