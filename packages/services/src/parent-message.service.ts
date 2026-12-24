import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { parentMessageTemplates, schools } from "@repo/db/schema";
import type { ResetParentMessageInput, SaveParentMessageInput } from "@repo/contracts";
import {
  PARENT_LANGUAGES,
  PARENT_MESSAGE_KINDS,
  parentMessageDef,
  parentTemplateProblem,
  type ParentLanguage,
  type ParentMessageKind,
  type TemplateProblem,
} from "@repo/contracts/parent-messages";
import { and, eq } from "drizzle-orm";

import { requireSchoolId } from "./academic.service";
import { refuse } from "./service-error";

const OK = { ok: true as const };

const asLanguage = (value: string): ParentLanguage => ((PARENT_LANGUAGES as readonly string[]).includes(value) ? (value as ParentLanguage) : "en");

function problemText(p: TemplateProblem): string {
  if (p.kind === "empty") return "Write the message.";
  if (p.kind === "long") return `Keep the message under ${p.max} letters.`;
  if (p.kind === "unknown") return `{${p.name}} can't be used in this message.`;
  if (p.kind === "missing") return `Keep {${p.name}} in this message.`;
  return "A { or } is out of place.";
}

/**
 * SETTINGS → WHATSAPP MESSAGES (ADR-102): the language a branch writes to
 * parents in, and its own words for each message. Only text: a staff member's
 * own WhatsApp sends it. Writes are guarded by school_settings:update in the
 * router; every staff member who sees students may read.
 */
export const parentMessageService = {
  async get(organizationId: string, schoolId: string) {
    const [[school], rows] = await Promise.all([
      db
        .select({ language: schools.parentMessageLanguage })
        .from(schools)
        .where(and(eq(schools.id, schoolId), eq(schools.organizationId, organizationId))),
      db
        .select({ kind: parentMessageTemplates.kind, language: parentMessageTemplates.language, body: parentMessageTemplates.body })
        .from(parentMessageTemplates)
        .where(and(eq(parentMessageTemplates.organizationId, organizationId), eq(parentMessageTemplates.schoolId, schoolId))),
    ]);
    if (!school) throw refuse("NOT_FOUND", "That school is not in this organisation.");
    return {
      language: asLanguage(school.language),
      own: rows
        // A message kind that no longer exists is ignored, not an error.
        .filter((r) => (PARENT_MESSAGE_KINDS as readonly string[]).includes(r.kind))
        .map((r) => ({ kind: r.kind as ParentMessageKind, language: asLanguage(r.language), body: r.body })),
    };
  },

  /** Text the same as the built-in is not kept, so later changes to that reach this branch. */
  async save(scope: DataScope, userId: string, input: SaveParentMessageInput) {
    const schoolId = requireSchoolId(scope);
    const body = input.body.replace(/\r\n?/g, "\n").trim();
    const problem = parentTemplateProblem(input.kind, body);
    if (problem) throw refuse("BAD_REQUEST", problemText(problem));
    if (body === parentMessageDef(input.kind).text[input.language]) return this.reset(scope, input);
    await db
      .insert(parentMessageTemplates)
      .values({ organizationId: scope.organizationId, schoolId, kind: input.kind, language: input.language, body, updatedBy: userId })
      .onConflictDoUpdate({
        target: [parentMessageTemplates.schoolId, parentMessageTemplates.kind, parentMessageTemplates.language],
        set: { body, updatedBy: userId, updatedAt: new Date() },
      });
    return OK;
  },

  async reset(scope: DataScope, input: ResetParentMessageInput) {
    const schoolId = requireSchoolId(scope);
    await db
      .delete(parentMessageTemplates)
      .where(
        and(
          eq(parentMessageTemplates.organizationId, scope.organizationId),
          eq(parentMessageTemplates.schoolId, schoolId),
          eq(parentMessageTemplates.kind, input.kind),
          eq(parentMessageTemplates.language, input.language),
        ),
      );
    return OK;
  },

  async setLanguage(scope: DataScope, language: ParentLanguage) {
    const schoolId = requireSchoolId(scope);
    await db
      .update(schools)
      .set({ parentMessageLanguage: language })
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    return OK;
  },

  /** This branch takes another's language and texts, replacing its own. The router checked both branches. */
  async copyFrom(scope: DataScope, userId: string, fromSchoolId: string) {
    const schoolId = requireSchoolId(scope);
    if (fromSchoolId === schoolId) throw refuse("BAD_REQUEST", "Pick another branch.");
    const from = await this.get(scope.organizationId, fromSchoolId);
    await db.transaction(async (tx) => {
      await tx
        .delete(parentMessageTemplates)
        .where(and(eq(parentMessageTemplates.organizationId, scope.organizationId), eq(parentMessageTemplates.schoolId, schoolId)));
      if (from.own.length) {
        await tx
          .insert(parentMessageTemplates)
          .values(from.own.map((o) => ({ organizationId: scope.organizationId, schoolId, ...o, updatedBy: userId })));
      }
      await tx
        .update(schools)
        .set({ parentMessageLanguage: from.language })
        .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    });
    return OK;
  },
};
