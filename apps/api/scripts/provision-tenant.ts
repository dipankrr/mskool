/**
 * Provision a new tenant — `pnpm db:provision -- --org-name "..." ...`.
 *
 * Creates what a school can't create for itself: the organization with its
 * permission matrix, the first school with its scope node (hard rule 12), and
 * the org admin's staff record, phone login and org-level grant. Then it issues
 * the admin a joining code, exactly as the office does for any staff member
 * (ADR-068): the admin opens the app, types their phone, then the code, and
 * chooses their own password. No shared default password exists.
 *
 * Everything before the code is written in ONE transaction, so a failed run
 * leaves nothing behind and can simply be run again.
 *
 * A code lasts 7 days. If it runs out (or is lost) before the admin joins:
 *
 *   pnpm db:provision -- --reissue-code --admin-phone 9876543210
 *
 * No session is created: we'd have to know each school's dates, and the admin's
 * first session runs automatically (ADR-056).
 */
import { parseArgs } from "node:util";

import { DEFAULT_ROLE_PERMISSIONS, insertScopeNode, ROLE_TYPES } from "@repo/authz";
import { createOrganizationSchema, createSchoolSchema, isReservedSiteSlug } from "@repo/contracts";
import { db } from "@repo/db";
import {
  organizations,
  orgRolePermissions,
  roleAssignments,
  schools,
  staff,
  user,
} from "@repo/db/schema";
import { staffLoginService, staffUsername } from "@repo/services";
import { and, eq, inArray } from "drizzle-orm";

const USAGE = `
Usage: pnpm db:provision -- \\
  --org-name "Sunrise Education Trust" \\
  --org-slug sunrise-trust \\
  --school-name "Sunrise Public School" \\
  --school-code SPS-MAIN \\
  --admin-name "Asha Rao" \\
  --admin-phone 9876543210 \\
  [--board cbse] [--web-url https://web.mskool.in]

  A new joining code for an admin who has not joined yet:
  pnpm db:provision -- --reissue-code --admin-phone 9876543210
`;

/** Where a school signs in. Not WEB_APP_URL: in a developer's .env that is localhost, which must never reach a school. */
const LIVE_WEB_URL = "https://web.mskool.in";

/** The same 10-digit rule as the app: a leading +91 or 0 is dropped. */
function phoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const tail = digits.length > 10 ? digits.slice(-10) : digits;
  if (!/^\d{10}$/.test(tail)) {
    throw new Error(`"${raw}" is not a 10-digit phone number.`);
  }
  return tail;
}

function readOptions() {
  const { values } = parseArgs({
    // pnpm forwards a literal "--", and parseArgs treats everything after one as
    // positional, so `pnpm db:provision -- --org-name x` would lose every option.
    args: process.argv.slice(2).filter((arg) => arg !== "--"),
    options: {
      "org-name": { type: "string" },
      "org-slug": { type: "string" },
      "school-name": { type: "string" },
      "school-code": { type: "string" },
      "admin-name": { type: "string" },
      "admin-phone": { type: "string" },
      board: { type: "string", default: "cbse" },
      "web-url": { type: "string", default: LIVE_WEB_URL },
      "reissue-code": { type: "boolean", default: false },
    },
  });

  const webUrl = values["web-url"]!.replace(/\/+$/, "");

  if (values["reissue-code"]) {
    if (!values["admin-phone"]) throw new Error(`Missing: --admin-phone\n${USAGE}`);
    return { reissue: true as const, adminPhone: phoneDigits(values["admin-phone"]), webUrl };
  }

  const required = [
    "org-name",
    "org-slug",
    "school-name",
    "school-code",
    "admin-name",
    "admin-phone",
  ] as const;
  const missing = required.filter((key) => !values[key]);
  if (missing.length > 0) {
    throw new Error(`Missing: ${missing.map((key) => `--${key}`).join(", ")}\n${USAGE}`);
  }

  return {
    reissue: false as const,
    orgName: values["org-name"]!,
    orgSlug: values["org-slug"]!,
    schoolName: values["school-name"]!,
    schoolCode: values["school-code"]!,
    adminName: values["admin-name"]!.trim(),
    adminPhone: phoneDigits(values["admin-phone"]!),
    board: values.board!,
    webUrl,
  };
}

function printCode(invite: { code: string; expiresAt: string; phone: string }, webUrl: string) {
  const until = new Date(invite.expiresAt).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  console.log(`
Ready. The admin signs in with:

  Website       ${webUrl}/login
  Phone         ${invite.phone}
  Joining code  ${invite.code}   (works once, until ${until})

They type the phone, then the code, then choose their own password.

Message to send them (copy from here):
--------------------------------------
Welcome to mSkool! Your school is ready.

1. Open ${webUrl}/login on a computer
2. Enter your phone number: ${invite.phone}
3. Enter your joining code: ${invite.code}
4. Choose your own password

The code works once, until ${until}. Please don't share it.
--------------------------------------
`);
}

/** A fresh code for an admin record that exists but has not joined yet. */
async function reissue(phone: string, webUrl: string) {
  const rows = await db
    .select({ id: staff.id, organizationId: staff.organizationId, userId: staff.userId })
    .from(staff)
    .where(and(eq(staff.phone, phone), inArray(staff.status, ["active", "on_leave"])));
  if (rows.length === 0) throw new Error(`No current staff record has the phone ${phone}.`);
  if (rows.length > 1) {
    throw new Error(`${rows.length} organisations have current staff on ${phone}; reissue from the app instead.`);
  }
  const row = rows[0]!;
  if (!row.userId) {
    throw new Error(`${phone} has no login to complete; add them from the app's Staff screen instead.`);
  }
  // The actor is the admin's own login: the code is for them, and nobody else
  // in a brand-new organisation could have issued it.
  const invite = await staffLoginService.invite(row.organizationId, row.id, row.userId);
  printCode(invite, webUrl);
}

async function provision(options: Exclude<ReturnType<typeof readOptions>, { reissue: true }>) {
  // Validate everything before anything is written.
  const organizationInput = createOrganizationSchema.parse({
    name: options.orgName,
    legalName: options.orgName,
    slug: options.orgSlug,
  });
  const schoolInput = createSchoolSchema.parse({
    name: options.schoolName,
    legalName: options.schoolName,
    code: options.schoolCode,
    board: options.board,
  });

  if (isReservedSiteSlug(options.orgSlug)) {
    throw new Error(`"${options.orgSlug}" is kept for mskool itself. Pick another slug.`);
  }
  const [existingOrg] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, options.orgSlug));
  if (existingOrg) {
    throw new Error(`An organization with the slug "${options.orgSlug}" already exists.`);
  }
  const username = staffUsername(options.adminPhone);
  const [existingLogin] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.username, username));
  if (existingLogin) {
    throw new Error(`A staff login on ${options.adminPhone} already exists.`);
  }
  const [currentStaff] = await db
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.phone, options.adminPhone), inArray(staff.status, ["active", "on_leave", "suspended"])));
  if (currentStaff) {
    throw new Error(`${options.adminPhone} is already current staff at another school.`);
  }

  const [firstName, ...rest] = options.adminName.split(/\s+/);

  const made = await db.transaction(async (tx) => {
    const [organization] = await tx.insert(organizations).values(organizationInput).returning();
    if (!organization) throw new Error("Failed to create organization.");

    // The org's own copy of the default matrix (ADR-011).
    await tx.insert(orgRolePermissions).values(
      ROLE_TYPES.flatMap((roleType) =>
        DEFAULT_ROLE_PERMISSIONS[roleType].map((permission) => ({
          organizationId: organization.id,
          roleType,
          permission,
        })),
      ),
    );

    const [school] = await tx
      .insert(schools)
      .values({ ...schoolInput, organizationId: organization.id })
      .returning();
    if (!school) throw new Error("Failed to create school.");
    await insertScopeNode(tx, { id: school.id, type: "school", organizationId: organization.id });

    // The login the joining code completes: phone username, no password yet.
    // Joining sets the password through the credential seam (hard rule 9).
    const [login] = await tx
      .insert(user)
      .values({
        id: crypto.randomUUID(),
        name: options.adminName,
        email: null,
        username,
        displayUsername: options.adminPhone,
        mustChangePassword: false,
      })
      .returning({ id: user.id });
    if (!login) throw new Error("Failed to create the admin login.");

    const [admin] = await tx
      .insert(staff)
      .values({
        organizationId: organization.id,
        // notNull, so even an org-level admin has a primary posting.
        schoolId: school.id,
        userId: login.id,
        phone: options.adminPhone,
        employeeCode: "ADMIN-001",
        firstName: firstName ?? options.adminName,
        lastName: rest.join(" ") || "-",
        designation: "Administrator",
      })
      .returning({ id: staff.id });
    if (!admin) throw new Error("Failed to create the admin staff record.");

    // For scopeType 'org' the scopeId must equal the organization (ADR-019).
    await tx.insert(roleAssignments).values({
      userId: login.id,
      organizationId: organization.id,
      roleType: "org_admin",
      scopeType: "org",
      scopeId: organization.id,
      grantedBy: null,
    });

    return { organizationId: organization.id, staffId: admin.id, userId: login.id };
  });

  console.log(`  + organization ${options.orgSlug}`);
  console.log(`  + school ${options.schoolCode}`);
  console.log(`  + admin ${options.adminName} (ADMIN-001), org admin`);

  const invite = await staffLoginService.invite(made.organizationId, made.staffId, made.userId);
  printCode(invite, options.webUrl);
}

async function main() {
  const options = readOptions();
  if (options.reissue) {
    await reissue(options.adminPhone, options.webUrl);
  } else {
    await provision(options);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
