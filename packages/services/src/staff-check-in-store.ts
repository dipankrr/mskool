import type { StaffCheckIn } from "@repo/contracts";
import { staff, staffCheckIns, staffPhones } from "@repo/db/schema";
import { and, count, desc, eq, inArray, isNull, ne, notInArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { inBranch, type Branch, type Reader, type Tx } from "./payroll-store";
import type { CheckInReason } from "./staff-check-in-maths";

/** Reads and small writes about check-ins (ADR-090) that more than one attendance service needs. */

export type CheckInRow = typeof staffCheckIns.$inferSelect;
const owner = alias(staff, "phone_owner");

export const toDue = (r: Pick<CheckInRow, "startsAt" | "startsFrom">) => (r.startsAt && r.startsFrom ? { at: r.startsAt.slice(0, 5), from: r.startsFrom } : null);

export const toCheckIn = (r: CheckInRow, phoneOwner: string | null): StaffCheckIn => ({
  id: r.id,
  at: r.tappedAt.toISOString(),
  state: r.state,
  distance: r.distance,
  phoneName: r.phoneName,
  phoneOwner,
  // Only `reasonsFor` writes this column.
  reasons: r.reasons as CheckInReason[],
  note: r.note,
  lateMinutes: r.lateMinutes,
  due: toDue(r),
  refusal: r.refusal,
});

/** Each person's check-in for a date: the one that stands, or the last one the office said no to. */
export async function checkInsOn(tx: Reader, b: Branch, date: string, staffId?: string): Promise<Map<string, StaffCheckIn>> {
  const rows = await tx
    .select({ row: staffCheckIns, first: owner.firstName, last: owner.lastName })
    .from(staffCheckIns)
    .leftJoin(owner, eq(owner.id, staffCheckIns.phoneOwnerId))
    .where(and(inBranch(staffCheckIns, b), eq(staffCheckIns.date, date), staffId ? eq(staffCheckIns.staffId, staffId) : undefined))
    .orderBy(desc(staffCheckIns.createdAt));
  const out = new Map<string, StaffCheckIn>();
  for (const { row, first, last } of rows) {
    const now = out.get(row.staffId);
    if (!now || (now.state === "refused" && row.state !== "refused")) out.set(row.staffId, toCheckIn(row, first ? [first, last].filter(Boolean).join(" ") : null));
  }
  return out;
}

const isWaiting = (b: Branch) => and(inBranch(staffCheckIns, b), eq(staffCheckIns.state, "waiting"));

export async function countWaiting(tx: Reader, b: Branch): Promise<number> {
  const [row] = await tx.select({ n: count() }).from(staffCheckIns).where(isWaiting(b));
  return row?.n ?? 0;
}

/** Days with a check-in nobody has answered, newest first. They stay until answered, also after check-in is turned off (K17). */
export async function waitingByDay(tx: Reader, b: Branch): Promise<{ date: string; count: number; staffIds: string[] }[]> {
  const rows = await tx.select({ date: staffCheckIns.date, staffId: staffCheckIns.staffId }).from(staffCheckIns).where(isWaiting(b)).orderBy(desc(staffCheckIns.date));
  const days = new Map<string, string[]>();
  for (const r of rows) days.set(r.date, [...(days.get(r.date) ?? []), r.staffId]);
  return [...days].map(([date, staffIds]) => ({ date, count: staffIds.length, staffIds }));
}

export async function noteWaiting(tx: Tx, b: Branch, userId: string, date: string, staffIds: readonly string[]) {
  if (!staffIds.length) return;
  await tx
    .update(staffCheckIns)
    .set({ state: "noted", decidedBy: userId, decidedAt: new Date() })
    .where(and(isWaiting(b), eq(staffCheckIns.date, date), inArray(staffCheckIns.staffId, [...staffIds])));
}

type Phone = { phoneId: string; phoneName: string | null };

export async function phoneOf(tx: Reader, b: Branch, staffId: string): Promise<string | null> {
  const [row] = await tx
    .select({ phoneId: staffPhones.phoneId })
    .from(staffPhones)
    .where(and(eq(staffPhones.organizationId, b.organizationId), eq(staffPhones.staffId, staffId), isNull(staffPhones.replacedAt)));
  return row?.phoneId ?? null;
}

/** Somebody else who checks in from this phone, anywhere in the organisation. */
export async function otherOwnerOf(tx: Reader, b: Branch, staffId: string, phoneId: string): Promise<string | null> {
  const [row] = await tx
    .select({ staffId: staffPhones.staffId })
    .from(staffPhones)
    // Someone who has left may have handed the phone on, so it is nobody's.
    .innerJoin(staff, and(eq(staff.id, staffPhones.staffId), notInArray(staff.status, ["resigned", "retired", "terminated"])))
    .where(and(eq(staffPhones.organizationId, b.organizationId), eq(staffPhones.phoneId, phoneId), ne(staffPhones.staffId, staffId), isNull(staffPhones.replacedAt)))
    .limit(1);
  return row?.staffId ?? null;
}

/** This is their phone from now on (K6). */
export async function setPhone(tx: Tx, b: Branch, staffId: string, phone: Phone) {
  if ((await phoneOf(tx, b, staffId)) === phone.phoneId) return;
  await tx
    .update(staffPhones)
    .set({ replacedAt: new Date() })
    .where(and(eq(staffPhones.organizationId, b.organizationId), eq(staffPhones.staffId, staffId), isNull(staffPhones.replacedAt)));
  await tx.insert(staffPhones).values({ ...b, staffId, ...phone });
}
