import {
  can,
  dataScopeFromNode,
  escapeLike,
  getDataScopes,
  getOwnedStudentIds,
  getUserAuthCache,
  isAssignmentExpired,
  loadScopeNode,
  orgScopeNode,
  permissionsInOrg,
  scopeCovers,
  SENSITIVE_PERMISSIONS,
  type DataScope,
  type Permission,
  type ResourceContext,
  type ScopeNode,
  type UserAuthCache,
} from "@repo/authz";
import { assignmentService, attendanceMarkersService, platformService, studentService } from "@repo/services";
// The ungated org resolver (below) reads one row: name + slug, both public
// by nature. No other db use is legitimate in the builder module.
import { db } from "@repo/db";
import { organizations } from "@repo/db/schema";
import { asc, eq, ilike } from "drizzle-orm";
import { initTRPC, TRPCError } from "@trpc/server";
import type { OpenApiMeta } from "trpc-to-openapi";
import { z } from "zod";
import type { Context } from "./context";
import { translateError } from "./errors";

const t = initTRPC.context<Context>().meta<OpenApiMeta>().create();

export const router = t.router;
export const middleware = t.middleware;

/**
 * Turns a database or service failure into something the user can act on
 * (ADR-026). The mapping itself is in `errors.ts`; this is only the seam.
 *
 * Applied FIRST on every authed builder — both staff builders,
 * `protectedProcedure`, and `studentProcedure` — so it wraps authorization as
 * well as the resolver. That is deliberate: `getUserAuthCache` talks to Redis
 * and `loadScopeNode` to Postgres, and an outage in either must not reach the
 * client as a connection string.
 *
 * **This reads a return value rather than using try/catch, and that is not a
 * style choice.** tRPC does not rethrow out of `next()`. It catches whatever the
 * resolver threw, wraps it in an INTERNAL_SERVER_ERROR `TRPCError` whose message
 * is the original exception's, and hands it back as `{ ok: false }`. A
 * try/catch here would compile, read correctly, and never fire.
 *
 * Originally scoped to the two staff builders alone; widened to the other two
 * authed tracks after a security review noted that `/me` reads Redis and
 * Postgres on every page load. Recorded as an amendment on ADR-026.
 */
const translateErrors = t.middleware(async ({ next }) => {
  const result = await next();
  if (result.ok) return result;

  const error = translateError(result.error);

  // The client now gets deliberately vague wording, so the detail has to land
  // somewhere or an untranslated failure becomes invisible — worse than the
  // leak this replaces. There is no logger in this package yet; when there is,
  // this is the call site.
  if (error.code === "INTERNAL_SERVER_ERROR") {
    console.error("[trpc] untranslated error:", error.cause ?? result.error);
  }

  throw error;
});

/**
 * A valid session, nothing more. Use this only where the caller may be either
 * staff or a student — "who am I", "sign out". Anything touching school data
 * must use a staff or student procedure, which carry a tenancy filter.
 */
export const protectedProcedure = t.procedure
  // Same seam as the staff builders: this track touches Redis and Postgres
  // (`/me`), so an infra failure must degrade, not leak.
  .use(translateErrors)
  .use(({ ctx, next }) => {
    if (!ctx.session) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in required." });
    }
    return next({ ctx: { ...ctx, session: ctx.session } });
  });

/**
 * THE PLATFORM TRACK (ADR-135): the person who runs mskool, and nobody else.
 *
 * It sits above tenancy, so no role a school can give reaches it: only
 * `user.is_super_admin`, which no endpoint can set (`pnpm platform:owner`
 * does). Read from the database on every call, never from the session or a
 * cache. Reads only; a write here needs its own decision.
 */
export const platformProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (!(await platformService.isOwner(ctx.session.user.id))) {
    throw new TRPCError({ code: "FORBIDDEN", message: "This login can't open the mskool dashboard." });
  }
  return next();
});

/**
 * Every staff call names the org it is acting in, and optionally a narrower
 * node. The node is resolved from the most specific id present, which is why
 * URLs do not have to encode the whole hierarchy.
 */
const staffScopeInput = z.object({
  organizationId: z.uuid(),
  schoolId: z.uuid().optional(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
});

/**
 * There are two different authorization questions, and mixing them up is how
 * a tenancy filter goes wrong:
 *
 *   staffProcedure      "may you act on THIS node?"        → ctx.scope
 *   staffListProcedure  "what may you see UNDER this node?" → ctx.scopes
 *
 * They are separate builders on purpose. A single builder that answered
 * whichever question the input happened to imply would let a mutation
 * addressed at the org node pass on the strength of a section-level grant.
 */

/** Resolves the addressed node, or 403s. Shared by both staff builders. */
async function resolveNode(organizationId: string, nodeId: string) {
  const node =
    nodeId === organizationId
      ? orgScopeNode(organizationId)
      : await loadScopeNode(nodeId, organizationId);

  // Missing node and wrong-tenant node are the same 403 on purpose: a
  // different message would let a caller probe which ids exist elsewhere.
  if (!node) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have access to this resource.",
    });
  }

  return node;
}

/** Does the caller hold this for the whole organisation, not just a branch? */
export function holdsOrgWide(
  ctx: { organizationId: string; authCache: UserAuthCache },
  permission: Permission,
): boolean {
  const { organizationId } = ctx;
  return can(ctx.authCache, permission, {
    organizationId,
    nodeId: organizationId,
    node: orgScopeNode(organizationId),
  });
}

/** Most specific wins: a section id implies its class and school. */
function addressedNodeId(input: z.infer<typeof staffScopeInput>) {
  return input.sectionId ?? input.classId ?? input.schoolId ?? input.organizationId;
}

/**
 * THE TWO 403s, DISTINGUISHED (ADR-026 amendment).
 *
 * "May not act on this node" has two different causes with two different fixes:
 * the caller's role lacks the permission entirely — a role change for an admin —
 * or their role has it but their grant does not reach this node — usually an
 * addressing or assignment-scope problem, and the single most common real-world
 * support question ("why can she see Class 6 but not Class 7?"). Both used to
 * read `Missing permission: X`, which told the reader to fix the wrong thing.
 *
 * The out-of-scope wording names the NODE TYPE rather than its id: the id is
 * meaningless to the reader and the type is the actionable part. Both messages
 * disclose only the caller's own grant state, which `/me` already shows them.
 *
 * The distinction costs nothing extra at the gate: `can()` already ran, and
 * this asks the org-level question the cache can answer without I/O.
 */
function forbiddenMessage(
  authCache: UserAuthCache,
  organizationId: string,
  permission: Permission,
  nodeType: string,
): string {
  const heldInOrg = permissionsInOrg(authCache, organizationId).includes(permission);

  return heldInOrg
    ? `A role you hold has ${permission} but not at this ${nodeType}.`
    : `Missing permission: ${permission}`;
}

/**
 * STRICT staff track (ADR-005). For reads of a single resource and for all
 * mutations.
 *
 *   staffProcedure("school:update").input(...).mutation(...)
 *
 * Requires an assignment that COVERS the addressed node, so a section-scoped
 * teacher cannot act at org level. The handler receives `scope` — the addressed
 * node's own scope, not the granting assignment's.
 *
 * That distinction is the fix for a real bug: taking the filter from the
 * matching assignment meant a class-scoped teacher asking about section 7B got
 * a filter covering the whole of class 7, and every row in it.
 *
 * Permissions in SENSITIVE_PERMISSIONS bypass the Redis snapshot and re-read
 * from Postgres: a revoked approver must lose the ability to approve
 * immediately, not at the end of a cache TTL.
 */
/**
 * The per-resource owner resolver (B6, the resolution layer).
 *
 * Entities that are not scope nodes — a student, today an academic year — have
 * an owning node that must be LOOKED UP before the gate can judge anything.
 * Async and allowed to traverse joins: the interface is shaped by the student
 * case (student → current enrollment → section), not by the one-column year
 * adapter that ships first. Returns null for "no such row in this org"; the
 * middleware turns that into NOT_FOUND, so a cross-tenant id is never
 * distinguishable from a made-up one.
 *
 * Authorization-neutral by contract: this answers "who owns it", never "may
 * you see it".
 */
export type OwnerResolver = (
  organizationId: string,
  id: string,
) => Promise<{ type: string; id: string } | null>;

/**
 * ADR-029 (AMENDED — see DECISIONS.md). The subject-assignment check
 * constrains ONE role: `subject_teacher` — the teaching-scoped role whose
 * entire authority is the timetable. Everyone else follows the system's
 * standing rule: permission + scope decide (schools shape both per-org;
 * the code assumes nothing about which roles hold what).
 *
 *   - Permission not held via `subject_teacher` (admins, principals,
 *     homeroom class teachers, any custom role) → PASS. Scope already
 *     bound them.
 *   - Held via `subject_teacher` AND via any OTHER role covering the
 *     section → PASS. The union rule everywhere else in this system:
 *     more authority never means less capability (the dual-hat case —
 *     the admin who also teaches).
 *   - Held via `subject_teacher` alone → the (section, subject)
 *     assignment must be theirs, open. The original ADR-029 population:
 *     the Physics teacher entering Chemistry marks, and the swapped-out
 *     teacher whose assignment ended mid-term.
 *
 * Exported because the marks entry read computes `canEnter` from the same
 * verdict — the UI must never show editable cells a save would refuse.
 */
export type SubjectGateVerdict = "pass" | "no-permission" | "not-assigned";

export async function evaluateSubjectGate(args: {
  authCache: UserAuthCache;
  organizationId: string;
  userId: string;
  /** The addressed section's node (the save input's sectionId resolves it). */
  sectionNode: ScopeNode;
  sectionId: string;
  subjectId: string;
  permission: Permission;
}): Promise<SubjectGateVerdict> {
  const { authCache, organizationId, userId, sectionNode, sectionId, subjectId, permission } =
    args;
  const orgPerms = authCache.orgPermissions[organizationId];
  if (!orgPerms) return "no-permission";

  const now = new Date();
  // Active grants of THIS permission that reach the section — the same
  // loop can() runs for this node, enumerated because the question below
  // is not "any?" but "via which role?".
  const granting = authCache.assignments.filter(
    (a) =>
      a.organizationId === organizationId &&
      !isAssignmentExpired(a, now) &&
      scopeCovers(a, sectionNode) &&
      (orgPerms[a.roleType] ?? []).includes(permission),
  );
  if (granting.length === 0) return "no-permission";

  // Only the teaching role is assignment-constrained.
  if (!granting.some((a) => a.roleType === "subject_teacher")) return "pass";

  // The union rule: any non-teaching grant of the same permission wins.
  if (granting.some((a) => a.roleType !== "subject_teacher")) return "pass";

  // Teaching authority alone: the subject must be theirs, open.
  const assigned = await assignmentService.hasSubjectAssignment(
    organizationId,
    userId,
    sectionId,
    subjectId,
  );
  return assigned ? "pass" : "not-assigned";
}

/**
 * May this person write what a class teacher writes about a child (a result
 * remark)? Any role holding the permission over the class or section may,
 * except teaching a subject there: the Physics teacher doesn't write the
 * class teacher's remark.
 */
export async function assertMoreThanSubjectTeacher(args: {
  authCache: UserAuthCache;
  organizationId: string;
  nodeId: string;
  permission: Permission;
}): Promise<void> {
  const node = await resolveNode(args.organizationId, args.nodeId);
  const orgPerms = args.authCache.orgPermissions[args.organizationId];
  if (!orgPerms) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this resource." });
  const now = new Date();
  const allowed = args.authCache.assignments.some(
    (a) =>
      a.organizationId === args.organizationId &&
      a.roleType !== "subject_teacher" &&
      !isAssignmentExpired(a, now) &&
      scopeCovers(a, node) &&
      (orgPerms[a.roleType] ?? []).includes(args.permission),
  );
  if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "Only the class teacher or the office can write this remark." });
}

/**
 * ADR-064: a homework can go to several sections at once. The builder gates
 * the FIRST (section, subject) pair; this checks every one the same way
 * (strict cover plus the subject fact), so a teacher can't add a class they
 * don't teach to a homework.
 */
export async function assertSubjectPairs(args: {
  authCache: UserAuthCache;
  organizationId: string;
  userId: string;
  permission: Permission;
  sectionIds: readonly string[];
  subjectId: string;
}): Promise<void> {
  await Promise.all([...new Set(args.sectionIds)].map(async (sectionId) => {
    const node = await resolveNode(args.organizationId, sectionId);
    if (node.type !== "section") {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Pick classes, not a whole school." });
    }
    const resourceCtx: ResourceContext = { organizationId: args.organizationId, nodeId: node.id, node };
    if (!can(args.authCache, args.permission, resourceCtx)) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: forbiddenMessage(args.authCache, args.organizationId, args.permission, node.type),
      });
    }
    const verdict = await evaluateSubjectGate({
      authCache: args.authCache,
      organizationId: args.organizationId,
      userId: args.userId,
      sectionNode: node,
      sectionId,
      subjectId: args.subjectId,
      permission: args.permission,
    });
    if (verdict !== "pass") {
      throw new TRPCError({
        code: "FORBIDDEN",
        message:
          verdict === "no-permission"
            ? "You do not have access to this resource."
            : "You are not the assigned teacher for this paper.",
      });
    }
  }));
}

/**
 * A caller's reach for one permission inside `within`, in its two parts
 * (ADR-129). `wide`: where a role OTHER than subject teacher reaches, at its
 * true level, every subject there. `teaches`: whether the subject_teacher role
 * gives it to them too, which counts only for their own (section, subject)
 * pairs (ADR-029 amended). Kept apart because one person often holds both: a
 * class teacher of 6A who teaches Maths in 7B reaches all of 6A, and only
 * Maths in 7B.
 */
export function splitReach(
  authCache: UserAuthCache,
  permission: Permission,
  within: DataScope,
): { wide: DataScope[]; teaches: boolean } {
  const only = (keep: (roleType: string) => boolean) =>
    getDataScopes(
      { ...authCache, assignments: authCache.assignments.filter((a) => keep(a.roleType)) },
      permission,
      within,
    );
  return {
    wide: only((r) => r !== "subject_teacher"),
    teaches: only((r) => r === "subject_teacher").length > 0,
  };
}

/**
 * The portal ownership gate, as a PURE function so the refusal's shape is
 * unit-testable without a database (S4.2): the requested student must appear
 * in this login's ACTIVE `student_portal_access` rows. One parent login may
 * cover several children, so the list is the fact and membership is the
 * whole question.
 */
export function assertStudentOwnership(
  studentIds: string[],
  studentId: string,
): void {
  if (!studentIds.includes(studentId)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have access to this student.",
    });
  }
}

/**
 * The B6 owner resolver for STUDENTS — the staff-track half of the student
 * track. A student is not a scope node; her owning node is her school, read
 * through the service adapter. Null — no such student in this org — and a
 * cross-tenant id are deliberately indistinguishable: both throw the
 * NOT_FOUND the endpoint itself uses, so nothing here confirms an id exists
 * anywhere.
 *
 * Exported from here rather than defined per-router because the student and
 * enrollment routers (S5) both resolve students — one definition, the same
 * reasoning that keeps `assertStudentOwnership` beside the builders.
 */
export const resolveStudentOwner: OwnerResolver = async (
  organizationId,
  id,
) => {
  const schoolId = await studentService.getStudentOwnerId(organizationId, id);

  if (!schoolId) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Student not found.",
    });
  }

  return { type: "school", id: schoolId };
};

export function staffProcedure(
  permission: Permission,
  opts: {
    addressedBy?: "scope" | "id";
    resolveOwner?: OwnerResolver;
    /**
     * How the gate judges the RESOLVED owning node (meaningful with
     * resolveOwner). "cover" is ADR-017 strict — mandatory for mutations.
     * "overlap" is the ADR-028 read question: does any grant holding this
     * permission reach INTO the owner's subtree? Required for reads owned by
     * nodes above the caller's grant — a section-scoped teacher does not cover
     * her school, but every year she may read belongs to it.
     */
    gate?: "cover" | "overlap";
    /**
     * ADR-029: subject-content writes answer a SECOND question the scope tree
     * cannot express. With this option the builder requires `sectionId` and
     * `subjectId` in the input (a call omitting them fails validation, never
     * silently skips), and after the normal gate runs
     * `assignmentService.hasSubjectAssignment` — an OPEN subject_teacher
     * assignment for this caller on this pair. A fact miss is NOT_FOUND with
     * the generic wording, so an unassigned pair is indistinguishable from a
     * nonexistent one and probing combinations reveals nothing. Which
     * permissions REQUIRE this option is `SUBJECT_GATED_WRITES`, enforced by
     * check:builders.
     */
    subjectGate?: boolean;
    /**
     * ADR-136: the act changes the whole organisation (the role matrix, a new
     * branch), so the grant must cover it, whichever branch the caller names.
     * Without this a branch grant passes by naming its own branch.
     */
    orgWide?: boolean;
  } = {},
) {
  const addressedById = opts.addressedBy === "id" || Boolean(opts.resolveOwner);

  // subjectGate extends the scope input with the pair the fact check needs —
  // the same runtime-extension mechanism ADR-027 uses for id addressing.
  const baseInput = opts.subjectGate
    ? staffScopeInput.extend({
        sectionId: z.uuid(),
        subjectId: z.uuid(),
      })
    : staffScopeInput;

  return t.procedure
    // ADR-027: when addressedBy:"id", the builder itself attaches a validated
    // row id to the input, because this middleware only sees input parsed
    // before it was attached — a router-level `.input()` runs later and could
    // not hand the gate anything.
    .input(addressedById ? baseInput.extend({ id: z.uuid() }) : baseInput)
    .use(translateErrors)
    .use(async ({ ctx, input, next }) => {
      if (!ctx.session) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Sign in required.",
        });
      }

      const userId = ctx.session.user.id;
      const { organizationId } = input;

      // addressedBy:"id": the node IS the resource being touched, so
      // authorization is evaluated against exactly the row the handler will
      // read or write — never against a node the client merely claimed.
      // With resolveOwner, that id names an entity which is NOT a scope node;
      // its owning node comes from the resolver, and a null means no such row
      // exists in this org.
      let resolvedNodeId: string;
      if (opts.orgWide) {
        resolvedNodeId = organizationId;
      } else if ("id" in input && typeof input.id === "string") {
        if (opts.resolveOwner) {
          const owner = await opts.resolveOwner(organizationId, input.id);
          if (!owner) {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Resource not found.",
            });
          }
          resolvedNodeId = owner.id;
        } else {
          resolvedNodeId = input.id;
        }
      } else {
        resolvedNodeId = addressedNodeId(input);
      }

      const node = await resolveNode(organizationId, resolvedNodeId);

      const authCache = await getUserAuthCache(userId, {
        skipCache: SENSITIVE_PERMISSIONS.has(permission),
      });

      const resourceCtx: ResourceContext = {
        organizationId,
        nodeId: node.id,
        node,
      };

      // The two gates over one resolved node. "cover" (ADR-017 strict) guards
      // every mutation. "overlap" (ADR-028) guards owner-resolved reads: some
      // grant holding the permission must reach into the owning subtree. The
      // overlap test answers only the GATE; ctx.scope below stays the owner's
      // own scope, so service-level filters (history pinning, widening) see
      // exactly what they saw before.
      //
      // An overlap miss splits by whether the caller holds the permission at
      // all: without it anywhere, FORBIDDEN — the request itself is illegitimate
      // and no row was consulted. Holding it but not reaching this owner means
      // the row is simply not theirs: NOT_FOUND, indistinguishable from a made-
      // up id, which is exactly how the service-level filters behaved before
      // owner resolution moved the question ahead of the query.
      if (opts.gate === "overlap") {
        const scopes = getDataScopes(authCache, permission, dataScopeFromNode(node));

        if (scopes.length === 0) {
          const heldInOrg = permissionsInOrg(authCache, organizationId).includes(
            permission,
          );

          if (!heldInOrg) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: forbiddenMessage(
                authCache,
                organizationId,
                permission,
                node.type,
              ),
            });
          }

          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Resource not found.",
          });
        }
      } else if (!can(authCache, permission, resourceCtx)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: forbiddenMessage(authCache, organizationId, permission, node.type),
        });
      }

      // ADR-029 (AMENDED), the second fact — the subject-assignment check
      // now constrains only the subject_teacher role (see
      // evaluateSubjectGate above for the amended rule and its reasoning).
      // The refusal is FORBIDDEN with honest words: the only population
      // that still reaches it is teaching-role holders crossing subjects
      // or whose assignment ended, and telling a caller their OWN
      // assignment fact reveals nothing about anyone else's.
      if (opts.subjectGate) {
        const { sectionId, subjectId } = input as {
          sectionId: string;
          subjectId: string;
        };

        const verdict = await evaluateSubjectGate({
          authCache,
          organizationId,
          userId,
          sectionNode: node,
          sectionId,
          subjectId,
          permission,
        });

        if (verdict !== "pass") {
          throw new TRPCError({
            code: "FORBIDDEN",
            message:
              verdict === "no-permission"
                ? "You do not have access to this resource."
                : "You are not the assigned teacher for this paper.",
          });
        }
      }

      return next({
        ctx: {
          ...ctx,
          session: ctx.session,
          userId,
          organizationId,
          authCache,
          /**
           * The addressed node's scope. can() has already confirmed the user
           * covers it, so this is the narrowest correct filter — narrower than
           * the grant, which is what the caller asked about.
           */
          scope: dataScopeFromNode(node),
          /**
           * Re-runs the STRICT check against this same node for a SECOND
           * permission, beyond the one that gated entry. The academic router
           * uses it to fold `academic_year:read_history` into a row filter: the
           * endpoint is gated on `academic_year:read`, and whether the caller
           * ALSO holds read_history decides if a non-current session is
           * addressable (ADR-024). Bound to the already-resolved node so a
           * caller cannot smuggle in a different one.
           */
          can: (p: Permission) => can(authCache, p, resourceCtx),
        },
      });
    });
}

/**
 * ONE SECTION'S ATTENDANCE ON ONE DAY (ADR-105).
 *
 * Who may mark is not a role question alone: the school may take it from the
 * timetable, a list, or name someone else for a day, and none of those is a
 * grant on the section. So the gate here is `attendanceMarkersService.mayMark`,
 * which starts from the same role grants and then asks the school's choice.
 *
 *   "mark"  the save. Only who may mark that date.
 *   "read"  that day's marks. Who may mark it, or whoever may read the
 *           section's attendance anyway.
 *
 * It opens exactly the named section and nothing beside it: `scope` is the
 * section's own.
 */
export function sectionDayProcedure(want: "mark" | "read") {
  return t.procedure
    .input(staffScopeInput.extend({ sectionId: z.uuid(), date: z.iso.date() }))
    .use(translateErrors)
    .use(async ({ ctx, input, next }) => {
      if (!ctx.session) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in required." });
      const userId = ctx.session.user.id;
      const { organizationId } = input;
      const node = await resolveNode(organizationId, input.sectionId);
      if (node.type !== "section" || !node.schoolId || !node.classId || (input.schoolId && input.schoolId !== node.schoolId)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this resource." });
      }
      const authCache = await getUserAuthCache(userId, {});
      const reads = want === "read" && can(authCache, "attendance:read", { organizationId, nodeId: node.id, node });
      if (!reads) {
        const verdict = await attendanceMarkersService.mayMark(
          authCache,
          userId,
          { organizationId, schoolId: node.schoolId },
          { id: node.id, classId: node.classId },
          input.date,
        );
        if (!verdict.ok) throw new TRPCError({ code: "FORBIDDEN", message: verdict.message });
      }
      return next({
        ctx: { ...ctx, session: ctx.session, userId, organizationId, authCache, schoolId: node.schoolId, scope: dataScopeFromNode(node) },
      });
    });
}

/**
 * A branch list's input: the branch is REQUIRED (ADR-067). A class or section
 * may narrow further and must sit inside that branch.
 */
const staffListInput = staffScopeInput.extend({ schoolId: z.uuid() });

/**
 * PERMISSIVE staff track, one branch. For list endpoints only (ADR-017,
 * ADR-067).
 *
 *   staffListProcedure("subject:read").query(...)
 *
 * Asks the opposite question to staffProcedure: not "do you cover this node"
 * but "which of your grants fall inside it". A class teacher listing her
 * branch's subjects addresses the school node, which her class grant does not
 * cover — under the strict check that is a 403, yet her own rows are exactly
 * what the screen needs.
 *
 * The handler receives `scopes`, already clipped to the addressed subtree, to
 * be ORed by scopeWhere(). Clipping happens in getDataScopes(); a grant in
 * another school cannot survive it, so it can never reach the OR.
 *
 * **The branch is required.** Before ADR-067 the clients named the org alone
 * and let this builder clip, which for a user whose role covers the whole org
 * meant every branch's rows on a screen that was about one. Requiring
 * `schoolId` makes forgetting it a type error. Lists that really are org-wide
 * use `orgListProcedure`.
 */
export function staffListProcedure(permission: Permission) {
  return t.procedure
    .input(staffListInput)
    .use(translateErrors)
    .use(async ({ ctx, input, next }) => {
      const resolved = await resolveListScopes(ctx, input, permission);

      // A class or section from another branch is the same 403 as a node that
      // does not exist: the request contradicts itself, and the most specific
      // id would otherwise silently win over the branch it named.
      if (resolved.node.type !== "org" && dataScopeFromNode(resolved.node).schoolId !== input.schoolId) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You do not have access to this resource.",
        });
      }

      return next({ ctx: { ...ctx, ...resolved.ctx, schoolId: input.schoolId } });
    });
}

/**
 * PERMISSIVE staff track, the whole org. Only for lists that are about the
 * organisation itself — its branches, its roles and permissions — or a summary
 * built on purpose to span branches (ADR-067 point 2).
 *
 *   orgListProcedure("school:read").query(...)
 *
 * `schoolId` stays optional here, and the clipping is the same as
 * staffListProcedure's: a branch principal listing schools sees their branch.
 */
export function orgListProcedure(permission: Permission) {
  return t.procedure
    .input(staffScopeInput)
    .use(translateErrors)
    .use(async ({ ctx, input, next }) => {
      const resolved = await resolveListScopes(ctx, input, permission);
      return next({ ctx: { ...ctx, ...resolved.ctx } });
    });
}

/** Shared by both list builders: sign-in, node, grants clipped to it. */
async function resolveListScopes(
  ctx: Context,
  input: z.infer<typeof staffScopeInput>,
  permission: Permission,
) {
  if (!ctx.session) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Sign in required.",
    });
  }

  const userId = ctx.session.user.id;
  const { organizationId } = input;

  const [node, authCache] = await Promise.all([
    resolveNode(organizationId, addressedNodeId(input)),
    getUserAuthCache(userId, { skipCache: SENSITIVE_PERMISSIONS.has(permission) }),
  ]);

  const scopes = getDataScopes(
    authCache,
    permission,
    dataScopeFromNode(node),
  );

  // Empty means no grant overlaps the addressed subtree. It must never be
  // read as "unfiltered" — scopeWhere() throws on an empty list for the
  // same reason.
  if (scopes.length === 0) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: forbiddenMessage(authCache, organizationId, permission, node.type),
    });
  }

  return {
    node,
    ctx: {
  session: ctx.session,
  userId,
  organizationId,
  authCache,
  /** Granted subtrees within the addressed node. OR these. */
  scopes,
  /**
   * The PERMISSIVE counterpart of staffProcedure's `can`: does any
   * grant within the addressed subtree carry `p`? The academic list
   * endpoints gate on `academic_year:read` and use this to decide
   * whether `read_history` widens the query to closed sessions
   * (ADR-024). A school principal holds read_history at their branch,
   * not at the org node they address, so the strict question would
   * wrongly deny them — this asks the one the list needs.
   */
  canWithin: (p: Permission) =>
    getDataScopes(authCache, p, dataScopeFromNode(node)).length > 0,
  /**
   * The grants for a SECOND permission inside the addressed subtree, clipped
   * the same way as `scopes`. Empty means the caller does not hold it here.
   * The Students list uses it to show attendance and dues only on the
   * students whose figures the caller may read.
   */
  scopesFor: (p: Permission): DataScope[] =>
    getDataScopes(authCache, p, dataScopeFromNode(node)),
    },
  };
}

/**
 * The STUDENT track (ADR-005). No permission gate and no role lookup —
 * students hold no role_assignments and never reach can().
 *
 * Authorization is ownership: the requested studentId must appear in this
 * user's student_portal_access rows. One parent login may cover several
 * children, so `studentIds` is a list and the handler filters by it.
 *
 * Namespace these routers `portal.*`, and remember hard rule 8 — student-facing
 * results come from published_report_cards only.
 */
export const studentProcedure = t.procedure
  // Same seam as everywhere else authed: portal access is a database read.
  .use(translateErrors)
  .use(async ({ ctx, next }) => {
  if (!ctx.session) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in required." });
  }

  const userId = ctx.session.user.id;
  const studentIds = await getOwnedStudentIds(userId);

  if (studentIds.length === 0) {
    throw new TRPCError({
  code: "FORBIDDEN",
  message: "This account has no portal access.",
    });
  }

  return next({
    ctx: {
  ...ctx,
  session: ctx.session,
  userId,
  /** Every student this login may act for. Filter all queries by this. */
  studentIds,
  /**
   * Confirms the requested student belongs to this login. Call it before
   * returning anything about a specific child — passing a studentId
   * straight from input to a query is the leak this prevents. The pure
   * gate lives above (`assertStudentOwnership`); this is its seam.
   */
  assertOwnsStudent(studentId: string) {
    assertStudentOwnership(studentIds, studentId);
  },
    },
  });
});

export type StaffDataScope = DataScope;

/**
 * The PUBLIC track (ADR-041). Anonymous by design: `{slug}.mskool.in` is
 * read by visitors with no session, so `publicSite.bySlug` cannot sit
 * behind protectedProcedure. The builder is deliberately narrow about what
 * that license means:
 *
 *  - it carries NO authorization and NO identity — handlers must never
 *    trust a caller, must never accept ids that select arbitrary rows, and
 *    must return only payloads that are public by nature (the published
 *    site snapshot);
 *  - the service seam it calls (`PublicSiteService.getPublishedBySlug`)
 *    answers unknown slug / unpublished / inactive with one null, so the
 *    route cannot be used to probe which orgs have sites;
 *  - it is NOT a license for future "just read a table" routes — a route
 *    that wants ungated access to operational data is a leak, not a
 *    convenience. New public routes join here only with an ADR.
 *
 * Named (not a bare `t.procedure` in a router) so `scripts/check:builders`
 * keeps routers/ free of ad-hoc ungated re-creations.
 */
export const publicProcedure = t.procedure
  // Same seam as the authed builders: the published read touches Postgres,
  // and an outage must degrade, not leak a connection string.
  .use(translateErrors);

// ---------------------------------------------------------------------------
// The health check
// ---------------------------------------------------------------------------

/**
 * Lives HERE, inside the builder module, and that placement is the point.
 *
 * The health check is the one route that must run on a valid session alone —
 * gating "is the API up" behind a role would make monitoring depend on
 * credentials. But an exported ungated builder (`publicProcedure = t.procedure`)
 * offered every future router an authorization-free starting point, reachable
 * by reflex from muscle memory. Deleting the export makes such a procedure
 * unconstructible outside this file: there is no longer a bare builder on the
 * package's surface to reach for, and `scripts/check:builders` keeps routers/
 * free of both `t.procedure` and local re-creations.
 *
 * So the single legitimate consumer moved in with the builders rather than the
 * builders moving out. If a second genuinely ungated route ever appears, do not
 * export `t` or rename this one — give the route its own explicit gated
 * builder, or reopen this decision in an ADR.
 */
export const healthRouter = router({
  health: t.procedure
    .meta({
  openapi: {
    method: "GET",
    path: "/health",
    tags: ["health"],
    summary: "Liveness check",
    protect: false,
  },
    })
    .input(z.undefined())
    .output(z.string())
    .query(() => "Healthy"),

  /**
   * The login page's org resolver (ADR-007). A family signs in by phone,
   * but the stored username is `{org_slug}-{phone}`, so the browser needs
   * the slug BEFORE there is a session — `me` is unreachable and the org
   * is unknowable. The subdomain carries it in production; in dev and on
   * preview hosts it does not, so the page asks: "which school family are
   * you?" and this turns the human answer into the slug.
   *
   * Ungated on purpose (same reasoning as `health`, and this is the second
   * and last legitimate ungated route): the payload is one row's name +
   * slug, both public by nature (they appear on every document the school
   * prints). No ids beyond the slug's own, no members, no children — the
   * ownership door stays shut behind the session.
   */
  orgBySlug: t.procedure
    .meta({
  openapi: {
    method: "GET",
    path: "/public/org",
    tags: ["health"],
    summary: "Resolve a school's org slug for the family login",
    protect: false,
  },
    })
    .input(z.object({ name: z.string().min(1).max(255) }))
    .output(z.object({ slug: z.string(), name: z.string() }).nullable())
    .query(({ input }) =>
  db
    .select({ slug: organizations.slug, name: organizations.name })
    .from(organizations)
    .where(eq(organizations.name, input.name))
    .limit(1)
    .then((rows) => rows[0] ?? null),
    ),

  /**
   * The school picker's list. Name-only prefix match over orgs — the same
   * public-by-nature fields (`slug`, `name`) as `orgBySlug`, enough for the
   * datalist to suggest as the parent types. Capped, because a production
   * multi-tenant has thousands of orgs and the picker needs a handful of
   * suggestions, not a directory dump.
   */
  orgsByNamePrefix: t.procedure
    .meta({
  openapi: {
    method: "GET",
    path: "/public/orgs",
    tags: ["health"],
    summary: "School names for the family-login picker",
    protect: false,
  },
    })
    .input(z.object({ prefix: z.string().max(255) }))
    .output(z.array(z.object({ slug: z.string(), name: z.string() })))
    .query(({ input }) =>
  db
    .select({ slug: organizations.slug, name: organizations.name })
    .from(organizations)
    // Escape first: prefix:"%" must suggest nothing, not ten orgs.
    .where(ilike(organizations.name, `${escapeLike(input.prefix)}%`))
    .orderBy(asc(organizations.name))
    .limit(10),
    ),
});
