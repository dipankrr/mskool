import { createSelectSchema } from "drizzle-zod";
import { z } from "zod";

import { studentPortalAccess } from "@repo/db/schema";

/**
 * PORTAL ACCESS — the family login's credential lifecycle (ADR-007).
 * The phone is the credential, so every input is treated as
 * takeover-sensitive: digits-only phone, a minimum password length that
 * mirrors better-auth's own floor (the service re-checks at the seam),
 * and a REQUIRED reason for the phone change — the audit row is the point.
 */

export const portalAccessSelectSchema = createSelectSchema(studentPortalAccess);
export type PortalAccess = z.infer<typeof portalAccessSelectSchema>;

/** Indian mobile numbers: 10 digits, spaces/hyphens stripped by the client. */
export const portalPhone = z
  .string()
  .regex(/^\d{10}$/, "A phone number is 10 digits.");

/**
 * GLOBAL PHONE IDENTITY (ADR-037). The family login's username is the
 * 10-digit guardian phone itself — no org slug, no school picker, one login
 * across schools and trusts. `userId` is text everywhere below (better-auth
 * ids are not uuids).
 *
 * Flow (ADR-097): admission (or staff) links a phone → link `pending` (no
 * secret) → the office sends a joining code → the parent enters phone + code
 * and sets their own password. Staff never type passwords. A child added
 * later is switched on with a new code, by a signed-in parent.
 */

/** Raw phone as typed (spaces/hyphens tolerated) — normalized in the service. */
export const rawPhone = z.string().min(1).max(20);

/** Staff links a guardian phone to a student. No password — pending only. */
export const ensurePortalLinkInput = z.object({
  studentId: z.uuid(),
  phone: portalPhone,
  guardianId: z.uuid().optional(),
});
export type EnsurePortalLinkInput = z.infer<typeof ensurePortalLinkInput>;

/** The six digits as typed; spaces tolerated, checked in the service. */
const familyCode = z.string().min(1).max(20);

/**
 * First join AND forgotten password share one shape (ADR-097): no password
 * yet → sets the first; one exists → re-sets it (sessions revoked). Every
 * miss is the same refusal.
 */
export const joinFamilyInput = z.object({
  phone: rawPhone,
  code: familyCode,
  password: z.string().min(8, "At least 8 characters.").max(72),
});
export type JoinFamilyInput = z.infer<typeof joinFamilyInput>;

/** The office sends a parent a joining code from the parent's row. */
export const issueFamilyCodeInput = z.object({
  studentId: z.uuid(),
  guardianId: z.uuid(),
});

export const familyCodeIssuedSchema = z.object({
  code: z.string(),
  expiresAt: z.string(),
  phone: z.string(),
  /** The number to WhatsApp the code to (ADR-096), or null. */
  whatsapp: z.string().nullable(),
  parentName: z.string(),
  studentName: z.string(),
  schoolName: z.string(),
  resetsPassword: z.boolean(),
});
export type FamilyCodeIssued = z.infer<typeof familyCodeIssuedSchema>;

/** A signed-in parent enters a new code for a child added later. */
export const redeemFamilyCodeInput = z.object({ code: familyCode });

/** Staff revokes one login's access to one student. Flag, never delete. */
export const revokePortalLinkInput = z.object({
  studentId: z.uuid(),
  /** Text, not uuid — better-auth ids are text (see staff.contract.ts M10). */
  userId: z.string().min(1),
  reason: z.string().min(3, "Say why — the reason is recorded.").max(500).optional(),
});
export type RevokePortalLinkInput = z.infer<typeof revokePortalLinkInput>;

/** One link row as staff sees it: whose login, which state, secret or not. */
export const portalLinkStatusSchema = z.object({
  userId: z.string(),
  username: z.string(),
  guardianId: z.string().nullable(),
  isActive: z.boolean(),
  revokedAt: z.string().nullable(),
  hasCredential: z.boolean(),
  /** When the open joining code runs out, or null when none is open. */
  codeExpiresAt: z.string().nullable(),
});
export type PortalLinkStatus = z.infer<typeof portalLinkStatusSchema>;
