import type { ImageRef } from "@repo/contracts";
import { db } from "@repo/db";
import { feePrintSettings } from "@repo/db/schema";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { storageService } from "./storage.service";

/**
 * THE SCHOOL'S LOGO (ADR-099) — one per branch, shown everywhere the branch is
 * named. It is stored on `fee_print_settings.logo_object_id`, where receipts
 * always kept it; slips, admit cards and salary slips already printed it from
 * there. Writing goes through `feeDocumentsService.updatePrintSettings`, which
 * checks and links the file.
 */

/** Logo file ids by branch. The caller has already decided these branches may be seen. */
export async function schoolLogoIds(
  organizationId: string,
  schoolIds: readonly string[],
): Promise<Map<string, string>> {
  if (schoolIds.length === 0) return new Map();
  const rows = await db
    .select({ schoolId: feePrintSettings.schoolId, objectId: feePrintSettings.logoObjectId })
    .from(feePrintSettings)
    .where(
      and(
        eq(feePrintSettings.organizationId, organizationId),
        inArray(feePrintSettings.schoolId, [...schoolIds]),
        isNotNull(feePrintSettings.logoObjectId),
      ),
    );
  return new Map(rows.flatMap((r) => (r.objectId ? [[r.schoolId, r.objectId] as const] : [])));
}

/** The same logos, ready to show. A branch with none is absent. */
export async function schoolLogos(
  organizationId: string,
  schoolIds: readonly string[],
): Promise<Map<string, ImageRef>> {
  const ids = await schoolLogoIds(organizationId, schoolIds);
  const refs = await storageService.imageRefs(organizationId, [...ids.values()]);
  return new Map(
    [...ids].flatMap(([schoolId, objectId]) => {
      const ref = refs.get(objectId);
      return ref ? [[schoolId, ref] as const] : [];
    }),
  );
}
