import { db } from "@repo/db";
import { guardians, studentGuardians } from "@repo/db/schema";
import { whatsappDigits } from "@repo/contracts/whatsapp";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

export type MainParent = {
  name: string;
  relation: string | null;
  phone: string | null;
  /** The ten digits to WhatsApp them on, or null (ADR-096). */
  whatsapp: string | null;
};

/**
 * Each student's main parent: the primary guardian, else the first one
 * linked. Removed guardians are history, not the family now. One query.
 *
 * The caller has already scoped `studentIds` (a roster, a dues page, a day
 * list); this only reads their guardians.
 */
export async function mainParents(studentIds: readonly string[]): Promise<Map<string, MainParent>> {
  if (studentIds.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([studentGuardians.studentId], {
      studentId: studentGuardians.studentId,
      firstName: guardians.firstName,
      lastName: guardians.lastName,
      relation: studentGuardians.relation,
      phone: guardians.phone,
      whatsappPhone: guardians.whatsappPhone,
    })
    .from(studentGuardians)
    .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
    .where(and(inArray(studentGuardians.studentId, [...studentIds]), isNull(studentGuardians.endedOn)))
    .orderBy(studentGuardians.studentId, desc(studentGuardians.isPrimary), asc(studentGuardians.createdAt));
  return new Map(
    rows.map((row) => [
      row.studentId,
      {
        name: [row.firstName, row.lastName].filter(Boolean).join(" "),
        relation: row.relation,
        phone: row.phone,
        whatsapp: whatsappDigits(row),
      },
    ]),
  );
}
