import {
  ensurePortalLinkInput,
  familyCodeIssuedSchema,
  familyCodeListInput,
  familyCodeListSchema,
  familyCodePrintInput,
  familyCodePrintSchema,
  familyCodeStripInput,
  familyCodeStripSchema,
  familySlipPreviewInput,
  familySlipPreviewSchema,
  issueFamilyCodeInput,
  portalAccessSelectSchema,
  portalLinkStatusSchema,
  redeemFamilyCodeInput,
  revokePortalLinkInput,
} from "@repo/contracts";
import { z } from "zod";

import { familyCodePrintService, portalAccessService } from "@repo/services";
import { protectedProcedure, staffProcedure } from "../trpc";

/**
 * PORTAL ACCESS — the family login's links (ADR-007 + ADR-008, global
 * identity per ADR-037). One phone is one login across schools and trusts;
 * which kids it sees is one link row per child. Staff link phones (no
 * secrets — parents set their own passwords from home via the public
 * claim endpoint); the link lifecycle is pending → active → revoked.
 */
export const portalAccessRouter = {
  /**
   * Staff links a guardian phone: the global user on first sight, a PENDING
   * link otherwise. The parent activates it from home via the public claim
   * endpoint — no secret is ever typed or handed over here.
   */
  ensureLink: staffProcedure("portal_access:activate")
    .meta({
      openapi: {
        method: "POST",
        path: "/portal-access/ensure-link",
        tags: ["portal"],
        summary: "Link a guardian phone to a student (pending, no password)",
        protect: true,
      },
    })
    .input(ensurePortalLinkInput)
    .output(portalAccessSelectSchema.nullable())
    .mutation(({ ctx, input }) =>
      portalAccessService.ensureLink(ctx.scope, ctx.userId, input),
    ),

  /** One student's link rows: whose login, which state, secret or not. */
  status: staffProcedure("portal_access:activate")
    .meta({
      openapi: {
        method: "GET",
        path: "/portal-access/status",
        tags: ["portal"],
        summary: "Family login links for one student",
        protect: true,
      },
    })
    .input(z.object({ studentId: z.uuid() }))
    .output(z.array(portalLinkStatusSchema))
    .query(({ ctx, input }) =>
      portalAccessService.linkStatus(ctx.scope, input.studentId),
    ),

  /**
   * The office sends a parent a joining code (ADR-097): makes the link if
   * there is none and returns the code once, for WhatsApp.
   */
  issueCode: staffProcedure("portal_access:activate")
    .meta({
      openapi: {
        method: "POST",
        path: "/portal-access/issue-code",
        tags: ["portal"],
        summary: "Send a parent a joining code",
        protect: true,
      },
    })
    .input(issueFamilyCodeInput)
    .output(familyCodeIssuedSchema)
    .mutation(({ ctx, input }) =>
      portalAccessService.issueCode(ctx.scope, ctx.userId, input),
    ),

  /** A class's families for printed codes (ADR-100): who needs one, who has one, who has joined. */
  codeSlips: staffProcedure("portal_access:activate")
    .input(familyCodeListInput)
    .output(familyCodeListSchema)
    .query(({ ctx, input }) => familyCodePrintService.list(ctx.scope, input.pick)),

  /** The code just made by `issueCode`, as one receipt-roll strip. A mutation so the code stays out of the address. */
  printCodeStrip: staffProcedure("portal_access:activate")
    .input(familyCodeStripInput)
    .output(familyCodeStripSchema)
    .mutation(({ ctx, input }) => familyCodePrintService.strip(ctx.scope, input)),

  /** A sample sheet in the chosen look. Makes no codes. */
  previewCodeSlips: staffProcedure("portal_access:activate")
    .input(familySlipPreviewInput)
    .output(familySlipPreviewSchema)
    .query(({ ctx, input }) => familyCodePrintService.preview(ctx.scope, input.look)),

  /** Makes a code per ticked family and returns the slips to print (ADR-100). */
  printCodeSlips: staffProcedure("portal_access:activate")
    .input(familyCodePrintInput)
    .output(familyCodePrintSchema)
    .mutation(({ ctx, input }) => familyCodePrintService.print(ctx.scope, ctx.userId, input)),

  /**
   * A signed-in parent enters a new code for a child added after they
   * joined (ADR-097). The password is never touched.
   */
  redeemCode: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/portal-access/redeem-code",
        tags: ["portal"],
        summary: "Add a child with a code from the school",
        protect: true,
      },
    })
    .input(redeemFamilyCodeInput)
    .output(z.object({ added: z.number().int() }))
    .mutation(({ ctx, input }) =>
      portalAccessService.redeemCode(ctx.session.user.id, input),
    ),

  /**
   * Staff revokes one login's access to one student (custody, correction).
   * Gated change_phone — the strictest family act — until a dedicated
   * permission exists (recorded, not silent).
   */
  revokeLink: staffProcedure("portal_access:change_phone")
    .meta({
      openapi: {
        method: "POST",
        path: "/portal-access/revoke-link",
        tags: ["portal"],
        summary: "Revoke one login's access to one student",
        protect: true,
      },
    })
    .input(revokePortalLinkInput)
    .output(z.boolean().nullable())
    .mutation(({ ctx, input }) =>
      portalAccessService.revokeLink(ctx.scope, ctx.userId, input),
    ),
};
