import { createEnv } from "@repo/env";
import { z } from "zod";

// An empty value (a blank line copied from .env.example) means "not set".
const unsetIfEmpty = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

// The ONLY file in this package allowed to touch process.env directly.
export const env = createEnv({
  /**
   * ADR-063: the S3-compatible buckets that hold file bytes (R2 today; S3 or
   * Backblaze B2 by changing these values and copying the bytes). All are
   * optional so the API boots without them; the first storage call fails
   * with a named error until they are set. One private and one public bucket
   * per environment, and a token scoped to those two buckets.
   */
  STORAGE_ENDPOINT: unsetIfEmpty(z.url()),
  // R2 wants "auto"; S3 and B2 want the bucket's real region.
  STORAGE_REGION: z.string().min(1).default("auto"),
  STORAGE_ACCESS_KEY_ID: unsetIfEmpty(z.string().min(1)),
  STORAGE_SECRET_ACCESS_KEY: unsetIfEmpty(z.string().min(1)),
  STORAGE_PRIVATE_BUCKET: unsetIfEmpty(z.string().min(1)),
  STORAGE_PUBLIC_BUCKET: unsetIfEmpty(z.string().min(1)),
  // Some providers need path-style URLs (bucket in the path, not the host).
  STORAGE_FORCE_PATH_STYLE: z.enum(["true", "false"]).default("false"),
  // Where the public bucket is served from (its custom domain), no trailing slash.
  PUBLIC_FILES_BASE_URL: unsetIfEmpty(z.url()),
  // The staff web app's address, no trailing slash. ID cards printed from the phone
  // put a QR of `<this>/students/<id>` on the card, the same as the web prints.
  // Unset: the QR slot prints empty.
  WEB_APP_URL: unsetIfEmpty(z.url()),
  /**
   * Notifications: only the live server sends pushes. Anywhere else (dev, a
   * copy of the database, tests) deliveries are marked `skipped`, so real
   * parents never get a test alert. Missing means OFF.
   */
  PUSH_ENABLED: z.enum(["true", "false"]).default("false"),
  /**
   * The money check on every fee save (docs/design/fee-rules.md, section 12).
   * "watch": the save goes through, and a broken rule is recorded and mailed.
   * "block": a save that breaks a rule is undone and refused. "off": neither.
   */
  FEES_CHECK_ON_SAVE: z.enum(["off", "watch", "block"]).default("watch"),
  /**
   * Every result is worked out a second way before it is published
   * (results-guard.ts). "block": a difference publishes nothing. "watch": it is
   * only logged. "off": the second sum is skipped.
   */
  RESULTS_CHECK: z.enum(["off", "watch", "block"]).default("block"),
  // Money alerts go to this address through Resend. Unset: they are only
  // recorded, and the hourly fees job answers 500 so its own email goes out.
  ALERT_EMAIL_TO: unsetIfEmpty(z.email()),
  RESEND_API_KEY: unsetIfEmpty(z.string().min(10)),
  ALERT_EMAIL_FROM: z.string().min(3).default("mskool alerts <onboarding@resend.dev>"),
  // Optional: Expo's "enhanced security" access token for the push relay.
  EXPO_ACCESS_TOKEN: unsetIfEmpty(z.string().min(10)),
});
