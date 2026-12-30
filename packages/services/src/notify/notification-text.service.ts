import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { notificationTemplates, schools } from "@repo/db/schema";
import type { NotificationTextSettings, SaveNotificationTextInput } from "@repo/contracts";
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { requireSchoolId } from "../academic.service";
import { refuse } from "../service-error";
import { KINDS, type KindDef } from "./kinds";
import { forgetSchoolText } from "./school-text";
import { BODY_MAX, FMT, TITLE_MAX, templateProblems } from "./text";

const OK = { ok: true as const };

/** Kinds in the order the editor shows them: by area, then as listed. */
const AREA_ORDER = ["attendance", "homework", "fees", "results", "school", "account", "staff"];
const kindList = () =>
  Object.entries(KINDS as Record<string, KindDef>).sort(
    ([, a], [, b]) => AREA_ORDER.indexOf(a.category) - AREA_ORDER.indexOf(b.category),
  );

function kindOrRefuse(kind: string): KindDef {
  const def = Object.hasOwn(KINDS, kind) ? (KINDS as Record<string, KindDef>)[kind] : undefined;
  if (!def) throw refuse("NOT_FOUND", "There is no such notification.");
  return def;
}

/**
 * SETTINGS → NOTIFICATIONS (ADR-094): a branch's own words for each
 * notification, Bangla dates for those words, and which notifications it
 * sends at all. Every change reaches the next notification, never one
 * already sent. Guarded by school_settings:update in the router.
 */
export const notificationTextService = {
  async get(scope: DataScope): Promise<NotificationTextSettings> {
    const schoolId = requireSchoolId(scope);
    const [school] = await db
      .select({
        bangla: schools.notificationBanglaDates,
        off: schools.notificationsOff,
        nightFrom: schools.notificationNightFrom,
        nightTo: schools.notificationNightTo,
      })
      .from(schools)
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    if (!school) throw refuse("NOT_FOUND", "That school is not in this organisation.");
    const rows = await db
      .select()
      .from(notificationTemplates)
      .where(and(eq(notificationTemplates.organizationId, scope.organizationId), eq(notificationTemplates.schoolId, schoolId)));
    const own = new Map(rows.map((r) => [`${r.kind}:${r.textCase}`, r]));
    const off = new Set(school.off);

    return {
      banglaDates: school.bangla,
      night: { from: school.nightFrom, to: school.nightTo },
      kinds: kindList().map(([kind, def]) => ({
        kind,
        name: def.text.name,
        about: def.text.about,
        category: def.category,
        audience: def.audience,
        on: !off.has(kind),
        fills: Object.entries(def.text.fills).map(([name, about]) => ({ name, about })),
        cases: Object.entries(def.text.cases).map(([key, c]) => {
          const mine = own.get(`${kind}:${key}`);
          return { key, when: c.when, defaultTitle: c.title, defaultBody: c.body, title: mine?.title ?? null, body: mine?.body ?? null };
        }),
        sample: { en: def.text.values(def.text.sample, FMT.en), bn: def.text.values(def.text.sample, FMT.bn) },
      })),
    };
  },

  /**
   * Saves a branch's own text for one case. Text the same as the default is
   * not kept, so a later change to the default reaches this branch too.
   */
  async save(scope: DataScope, userId: string, input: SaveNotificationTextInput) {
    const schoolId = requireSchoolId(scope);
    const def = kindOrRefuse(input.kind);
    const c = Object.hasOwn(def.text.cases, input.textCase) ? def.text.cases[input.textCase] : undefined;
    if (!c) throw refuse("NOT_FOUND", "There is no such text for this notification.");
    const title = input.title.trim();
    const body = input.body.trim();
    if (!title) throw refuse("BAD_REQUEST", "Write a title.");
    if (title.length > TITLE_MAX) throw refuse("BAD_REQUEST", `Keep the title under ${TITLE_MAX} letters.`);
    if (body.length > BODY_MAX) throw refuse("BAD_REQUEST", `Keep the message under ${BODY_MAX} letters.`);
    const allowed = Object.keys(def.text.fills);
    const problems = [...templateProblems(title, allowed), ...templateProblems(body, allowed)];
    if (problems.length) throw refuse("BAD_REQUEST", [...new Set(problems)].join(" "));

    if (title === c.title && body === c.body) return this.reset(scope, { kind: input.kind, textCase: input.textCase });
    await db
      .insert(notificationTemplates)
      .values({ organizationId: scope.organizationId, schoolId, kind: input.kind, textCase: input.textCase, title, body, updatedBy: userId })
      .onConflictDoUpdate({
        target: [notificationTemplates.schoolId, notificationTemplates.kind, notificationTemplates.textCase],
        set: { title, body, updatedBy: userId, updatedAt: new Date() },
      });
    forgetSchoolText(schoolId);
    return OK;
  },

  /** Back to the built-in text, for one case or the whole kind. */
  async reset(scope: DataScope, input: { kind: string; textCase?: string }) {
    const schoolId = requireSchoolId(scope);
    kindOrRefuse(input.kind);
    await db
      .delete(notificationTemplates)
      .where(
        and(
          eq(notificationTemplates.organizationId, scope.organizationId),
          eq(notificationTemplates.schoolId, schoolId),
          eq(notificationTemplates.kind, input.kind),
          input.textCase ? eq(notificationTemplates.textCase, input.textCase) : undefined,
        ),
      );
    forgetSchoolText(schoolId);
    return OK;
  },

  /** Turns one notification on or off for this branch. Off: nothing is sent, not even to the inbox. */
  async setOn(scope: DataScope, input: { kind: string; on: boolean }) {
    const schoolId = requireSchoolId(scope);
    kindOrRefuse(input.kind);
    await db
      .update(schools)
      .set({
        notificationsOff: input.on
          ? sql`array_remove(${schools.notificationsOff}, ${input.kind}::text)`
          : sql`array_append(array_remove(${schools.notificationsOff}, ${input.kind}::text), ${input.kind}::text)`,
      })
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    forgetSchoolText(schoolId);
    return OK;
  },

  async setBanglaDates(scope: DataScope, on: boolean) {
    const schoolId = requireSchoolId(scope);
    await db
      .update(schools)
      .set({ notificationBanglaDates: on })
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    forgetSchoolText(schoolId);
    return OK;
  },

  /** When this branch's phones stay quiet. The same time twice: never. */
  async setNight(scope: DataScope, input: { from: number; to: number }) {
    const schoolId = requireSchoolId(scope);
    await db
      .update(schools)
      .set({ notificationNightFrom: input.from, notificationNightTo: input.to })
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    forgetSchoolText(schoolId);
    return OK;
  },

  /** Of these branches, the active ones, by name (the router has checked the caller's right in each). */
  async branches(organizationId: string, schoolIds: readonly string[]) {
    if (!schoolIds.length) return [];
    return db
      .select({ id: schools.id, name: schools.name })
      .from(schools)
      .where(and(eq(schools.organizationId, organizationId), eq(schools.isActive, true), inArray(schools.id, [...schoolIds])))
      .orderBy(asc(schools.name));
  },

  /**
   * This branch takes another branch's notification text, Bangla dates, night
   * hours and on/off list, replacing its own. The router has checked the caller's right
   * in both branches.
   */
  async copyFrom(scope: DataScope, userId: string, fromSchoolId: string) {
    const schoolId = requireSchoolId(scope);
    if (fromSchoolId === schoolId) throw refuse("BAD_REQUEST", "Pick another branch.");
    await db.transaction(async (tx) => {
      const [from] = await tx
        .select({
          bangla: schools.notificationBanglaDates,
          off: schools.notificationsOff,
          nightFrom: schools.notificationNightFrom,
          nightTo: schools.notificationNightTo,
        })
        .from(schools)
        .where(and(eq(schools.id, fromSchoolId), eq(schools.organizationId, scope.organizationId)));
      if (!from) throw refuse("NOT_FOUND", "That branch is not in this organisation.");
      const theirs = await tx
        .select()
        .from(notificationTemplates)
        .where(and(eq(notificationTemplates.organizationId, scope.organizationId), eq(notificationTemplates.schoolId, fromSchoolId)));
      await tx
        .delete(notificationTemplates)
        .where(and(eq(notificationTemplates.organizationId, scope.organizationId), eq(notificationTemplates.schoolId, schoolId)));
      if (theirs.length) {
        await tx.insert(notificationTemplates).values(
          theirs.map((t) => ({
            organizationId: scope.organizationId,
            schoolId,
            kind: t.kind,
            textCase: t.textCase,
            title: t.title,
            body: t.body,
            updatedBy: userId,
          })),
        );
      }
      await tx
        .update(schools)
        .set({
          notificationBanglaDates: from.bangla,
          notificationsOff: from.off,
          notificationNightFrom: from.nightFrom,
          notificationNightTo: from.nightTo,
        })
        .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    });
    forgetSchoolText(schoolId);
    return OK;
  },
};
