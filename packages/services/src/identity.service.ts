import {
  getDataScopes,
  permissionsInOrg,
  type UserAuthCache,
} from "@repo/authz";
import type { Membership } from "@repo/contracts";
import { db } from "@repo/db";
import { organizations, staff } from "@repo/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { organizationService } from "./organization.service";
import { schoolLogos } from "./school-logo";

/**
 * Who the caller is, and what they may reach — the client's first call after
 * sign-in.
 *
 * This exists because a better-auth session names only the user, while every
 * staff procedure requires an `organizationId`. Something has to tell the
 * browser which orgs it may legitimately name, and that answer has to come from
 * the server: a client that picks its own org id is trivially cross-tenant.
 */
export class IdentityService {
  /**
   * Builds the caller's memberships from an already-loaded auth cache.
   *
   * Takes the cache rather than a userId on purpose. The caller (a tRPC
   * procedure) has already loaded it for the permission check, so re-reading it
   * here would double the Redis round-trips on the request that runs on every
   * page load. It also keeps this service honest about not knowing how sessions
   * are resolved.
   *
   * No DataScope argument, unlike the rest of @repo/services. That is not an
   * exemption from hard rule 1: the scope IS the return value here. The orgs
   * come from the user's own assignments, and the schools inside each are read
   * through listSchools() with scopes derived from those same assignments, so
   * nothing reaches this result that the user does not already hold a grant on.
   */
  async getMemberships(authCache: UserAuthCache): Promise<Membership[]> {
    // ADR-068: a staff member with no grants yet (joined, no classes given)
    // is still staff in their organisation: they see their home branch and
    // an honest "no classes yet", not the no-access notice.
    const records = await db
      .select({ organizationId: staff.organizationId, schoolId: staff.schoolId })
      .from(staff)
      .where(
        and(
          eq(staff.userId, authCache.userId),
          inArray(staff.status, ["active", "on_leave", "suspended"]),
        ),
      );
    const orgIds = [
      ...new Set([
        ...authCache.assignments.map((a) => a.organizationId),
        ...records.map((r) => r.organizationId),
      ]),
    ];

    if (orgIds.length === 0) return [];

    // Every page waits for this call, so what can be asked together is.
    const orgRows = db.select().from(organizations).where(inArray(organizations.id, orgIds));

    const accessIn = async (organizationId: string): Promise<Omit<Membership, "organization">> => {
      const assignments = authCache.assignments.filter(
        (a) => a.organizationId === organizationId,
      );

      // "Which schools may this user see in this org" is the list question, so
      // it takes the permissive path: a branch-scoped principal does not cover
      // the org node, yet must still see their own branch. Reusing
      // listSchools() keeps the tenancy filter in exactly one place.
      const scopes = getDataScopes(authCache, "school:read", {
        organizationId,
        schoolId: null,
        classId: null,
        sectionId: null,
      });

      // A role that lacks school:read is legitimate — an accountant, say. They
      // get the org with no schools rather than a 403, because the session and
      // the membership are both valid; only that one list is empty.
      const ownSchools = records
        .filter((r) => r.organizationId === organizationId)
        .map((r) => ({
          organizationId,
          schoolId: r.schoolId,
          classId: null,
          sectionId: null,
        }));
      const schools =
        scopes.length > 0
          ? await organizationService.listSchools(scopes)
          : assignments.length === 0 && ownSchools.length > 0
            ? await organizationService.listSchools(ownSchools)
            : [];
      const [logos, homeSchoolId] = await Promise.all([
        schoolLogos(organizationId, schools.map((s) => s.id)),
        this.homeSchoolId(authCache.userId, organizationId, schools),
      ]);

      return {
        scopeTypes: [...new Set(assignments.map((a) => a.scopeType))],
        roleTypes: [...new Set(assignments.map((a) => a.roleType))],
        permissions: permissionsInOrg(authCache, organizationId),
        orgWidePermissions: permissionsInOrg(authCache, organizationId, "org"),
        schools: schools.map((s) => ({ ...s, logo: logos.get(s.id) ?? null })),
        homeSchoolId,
      };
    };

    const [organizationRows, access] = await Promise.all([orgRows, Promise.all(orgIds.map(accessIn))]);
    return organizationRows.map((organization) => ({ organization, ...access[orgIds.indexOf(organization.id)]! }));
  }

  /**
   * The default branch (ADR-067 point 5): where this user's own staff record
   * says they work. Only a current record counts, and only one branch — two
   * branches is no answer, and the client falls back to the first branch.
   */
  private async homeSchoolId(
    userId: string,
    organizationId: string,
    visible: { id: string }[],
  ): Promise<string | null> {
    if (visible.length === 0) return null;
    const rows = await db
      .selectDistinct({ schoolId: staff.schoolId })
      .from(staff)
      .where(
        and(
          eq(staff.userId, userId),
          eq(staff.organizationId, organizationId),
          inArray(staff.status, ["active", "on_leave"]),
        ),
      );
    const only = rows.length === 1 ? rows[0]?.schoolId : undefined;
    return only && visible.some((school) => school.id === only) ? only : null;
  }
}

export const identityService = new IdentityService();
