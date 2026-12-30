import { z } from "zod";

/**
 * A school's own notification text (Settings → Notifications, ADR-094).
 * The kind list, its fill-ins and default text live in the services package;
 * this is the wire shape of the editor.
 */

export const NOTIFICATION_TITLE_MAX = 120;
export const NOTIFICATION_BODY_MAX = 300;

export const notificationTextCaseSchema = z.object({
  key: z.string(),
  when: z.string(),
  defaultTitle: z.string(),
  defaultBody: z.string(),
  // The school's own text, or null when it uses the default.
  title: z.string().nullable(),
  body: z.string().nullable(),
});

export const notificationTextKindSchema = z.object({
  kind: z.string(),
  name: z.string(),
  about: z.string(),
  category: z.enum(["attendance", "homework", "fees", "results", "account", "school", "staff"]),
  audience: z.enum(["family", "staff"]),
  on: z.boolean(),
  fills: z.array(z.object({ name: z.string(), about: z.string() })),
  cases: z.array(notificationTextCaseSchema),
  // Fill-in values for the preview, written the English way and the Bangla way.
  sample: z.object({ en: z.record(z.string(), z.string()), bn: z.record(z.string(), z.string()) }),
});
export type NotificationTextKind = z.infer<typeof notificationTextKindSchema>;

/** Night hours, in minutes after midnight. The same time twice: no night hours. */
export const notificationNightSchema = z.object({
  from: z.number().int().min(0).max(1439),
  to: z.number().int().min(0).max(1439),
});
export type NotificationNight = z.infer<typeof notificationNightSchema>;

export const notificationTextSettingsSchema = z.object({
  banglaDates: z.boolean(),
  night: notificationNightSchema,
  kinds: z.array(notificationTextKindSchema),
});
export type NotificationTextSettings = z.infer<typeof notificationTextSettingsSchema>;

export const saveNotificationTextInput = z.object({
  kind: z.string().min(1).max(64),
  textCase: z.string().min(1).max(32),
  title: z.string().trim().min(1, "Write a title.").max(NOTIFICATION_TITLE_MAX),
  body: z.string().trim().max(NOTIFICATION_BODY_MAX),
});
export type SaveNotificationTextInput = z.infer<typeof saveNotificationTextInput>;

export const resetNotificationTextInput = z.object({
  kind: z.string().min(1).max(64),
  // No case: every case of the kind goes back to the default.
  textCase: z.string().min(1).max(32).optional(),
});

export const setNotificationOnInput = z.object({ kind: z.string().min(1).max(64), on: z.boolean() });
export const setNotificationNightInput = notificationNightSchema;
export const setNotificationBanglaDatesInput = z.object({ on: z.boolean() });
