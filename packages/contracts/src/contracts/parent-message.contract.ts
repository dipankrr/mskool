import { z } from "zod";

import { PARENT_LANGUAGES, PARENT_MESSAGE_KINDS } from "../parent-messages";

/**
 * A branch's WhatsApp messages to parents (Settings → WhatsApp messages,
 * ADR-102). The messages, their fill-ins and the built-in text live in
 * "@repo/contracts/parent-messages", which web and phone run themselves.
 */
const kind = z.enum(PARENT_MESSAGE_KINDS);
const language = z.enum(PARENT_LANGUAGES);

export const parentMessageSettingsSchema = z.object({
  language,
  own: z.array(z.object({ kind, language, body: z.string() })),
});

export const saveParentMessageInput = z.object({ kind, language, body: z.string().max(2000) });
export type SaveParentMessageInput = z.infer<typeof saveParentMessageInput>;
export const resetParentMessageInput = z.object({ kind, language });
export type ResetParentMessageInput = z.infer<typeof resetParentMessageInput>;
export const setParentLanguageInput = z.object({ language });

/** Who to WhatsApp about each of these students (their main parent). */
export const parentContactsInput = z.object({
  academicYearId: z.uuid(),
  studentIds: z.array(z.uuid()).max(500),
});
export const parentContactSchema = z.object({
  studentId: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  /** The ten digits to WhatsApp them on, or null (ADR-096). */
  whatsapp: z.string().nullable(),
});
export type ParentContact = z.infer<typeof parentContactSchema>;
