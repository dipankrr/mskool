import {
  academicService,
  admissionService,
  feesBillingService,
  feesService,
  organizationService,
  todayInIst,
  type AdmitItem,
} from "@repo/services";
import { db } from "@repo/db";
import {
  academicYears,
  authzAuditLog,
  feeHeads,
  feeInstallments,
  feeStructures,
  financialTransactions,
  guardians,
  notificationEvents,
  studentEnrollments,
  studentFeeAssignments,
  studentGuardians,
  studentPortalAccess,
  students,
  user,
} from "@repo/db/schema";
import { eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";

/**
 * Admitting many students together (ADR-124) must give exactly what admitting them
 * one by one gives. This makes the random schools the tests compare: build one plan
 * twice, save each a different way, and `written()` reads back every table with names
 * for ids.
 */
const RUN = `am-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();
const RELATIONS = ["father", "mother", "legal_guardian"] as const;

export const plusDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const monthStart = (n: number) => {
  const [y, m] = TODAY.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
};

export function dice(seed: number) {
  let x = (seed * 2654435761) >>> 0 || 1;
  const next = () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 2 ** 32;
  };
  return {
    int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)),
    chance: (p: number) => next() < p,
    pick: <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)] as T,
  };
}

export interface Row {
  number: string | null;
  roll: string | null;
  section: number;
  isNew: boolean | null;
  admitted: string | null;
  family: number | null;
  parent: string;
  relation: (typeof RELATIONS)[number];
  whatsapp: number | null;
}
export interface Plan {
  startsMonth: number;
  current: boolean;
  format: boolean;
  billing: boolean;
  here: Row[];
  rows: Row[];
}

export function planOf(seed: number, size?: number): Plan {
  const r = dice(seed);
  const startsMonth = -r.int(0, 8);
  const start = monthStart(startsMonth);
  const families = r.int(1, 12);
  // Some sheets are clean, some full of clashes.
  const messy = r.chance(0.5);
  const row = (i: number, old: boolean): Row => ({
    number: old || r.chance(0.4) ? `OLD-${messy && r.chance(0.15) ? 1 : (old ? 1 : 100) + i}` : null,
    roll: r.chance(0.5) ? String(messy ? r.int(1, 25) : (old ? 500 : 1) + i) : null,
    section: r.int(0, 1),
    isNew: r.pick([true, false, null]),
    admitted: r.chance(0.5) ? [plusDays(start, r.int(-300, 40)), TODAY].sort()[0]! : null,
    family: r.chance(0.8) ? r.int(1, families) : null,
    parent: r.pick(["Rakesh", "rakesh ", "Sunita", "Amal"]),
    relation: r.pick(RELATIONS),
    whatsapp: r.pick([null, null, 77, 88]),
  });
  return {
    startsMonth,
    current: r.chance(0.7),
    format: r.chance(0.6),
    billing: r.chance(0.6),
    here: Array.from({ length: r.int(0, 4) }, (_, i) => row(i, true)),
    rows: Array.from({ length: size ?? r.int(2, 34) }, (_, i) => row(i, false)),
  };
}

export const adminId = `admin-${RUN}`;
let n = Number(String(Date.now()).slice(-5));

export async function build(plan: Plan) {
  n += 1;
  // A login is one per phone across every school, so each twin has its own phones.
  const prefix = `9${String(n).padStart(6, "0").slice(-6)}`;
  const phone = (i: number) => `${prefix}${String(i).padStart(3, "0")}`;
  const start = monthStart(plan.startsMonth);
  const end = plusDays(monthStart(plan.startsMonth + 12), -1);
  const name = `${RUN}-${n}`;
  const org = await organizationService.createOrganization({ name, legalName: name, slug: name });
  const school = await organizationService.createSchool(org.id, { name, legalName: name, code: `AM${n}`, board: "cbse" });
  const scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  const own = { organizationId: org.id, schoolId: school.id };
  await admissionService.setAdmissionNumberSettings(
    scope,
    plan.format ? { auto: true, prefix: "ADM-", digits: 4, start: 1 } : { auto: true, prefix: "", digits: null, start: null },
  );
  const [year] = await db
    .insert(academicYears)
    .values({ ...own, name: "Now", startDate: start, endDate: end, originalEndDate: end, isCurrent: plan.current, status: "active" as const })
    .returning();
  const klass = await academicService.createClass(scope, { name: "One", numericOrder: 1 });
  const sections: string[] = [];
  for (const s of ["A", "B"]) {
    sections.push((await academicService.createSection(scope, { academicYearId: year!.id, classId: klass.id, name: s })).id);
  }
  if (plan.billing) {
    const [tuition] = await db.insert(feeHeads).values({ ...own, name: "Tuition", category: "regular" as const }).returning();
    const made = await feesService.createFeeStructure(scope, { academicYearId: year!.id, classId: klass.id, name: "Plan" }, adminId);
    await feesService.createFeeStructureLine(scope, made.id, { feeHeadId: tuition!.id, frequency: "monthly", amount: "700.00", whoPays: "everyone" } as never);
    await db.update(feeStructures).set({ billingStartedAt: new Date(Date.now() - 3_600_000) }).where(eq(feeStructures.id, made.id));
  }
  const itemOf = (r: Row, i: number, who: string): AdmitItem => ({
    key: `${who} ${i}`,
    student: {
      ...(r.number ? { admissionNumber: r.number } : {}),
      firstName: `${who} ${String(i).padStart(3, "0")}`,
      lastName: "K",
      dateOfBirth: "2014-01-01",
      gender: "female",
      ...(r.admitted ? { admissionDate: r.admitted } : {}),
    },
    sectionId: sections[r.section]!,
    rollNumber: r.roll,
    isNewAdmission: r.isNew,
    guardian: r.family
      ? {
          firstName: r.parent,
          lastName: "P",
          relation: r.relation,
          phone: phone(r.family),
          whatsappPhone: r.whatsapp === null ? null : r.whatsapp === 88 ? phone(r.family) : phone(500 + r.whatsapp),
          isPrimary: true,
          isEmergencyContact: true,
          canAccessPortal: true,
        }
      : null,
  });
  const at = { academicYearId: year!.id, classId: klass.id };
  const oneByOne = async (items: AdmitItem[]) => {
    const failed: string[] = [];
    for (const item of items) {
      try {
        await admissionService.admit(scope, adminId, {
          student: item.student,
          enrollment: { ...at, sectionId: item.sectionId, rollNumber: item.rollNumber, isNewAdmission: item.isNewAdmission },
          guardians: item.guardian ? [item.guardian] : [],
        });
      } catch (error) {
        failed.push(`${item.key}: ${why(error)}`);
      }
    }
    return failed;
  };
  await oneByOne(plan.here.map((r, i) => itemOf(r, i, "Old")));
  return {
    scope,
    at,
    phone,
    sections,
    schoolId: school.id,
    items: plan.rows.map((r, i) => itemOf(r, i, "Kid")),
    oneByOne,
    together: async (items: AdmitItem[]) =>
      (await admissionService.admitMany(scope, adminId, at, items)).failed.map((f) => `${f.key}: ${why(f.error)}`),
    /** Everything written, with names for ids, so two schools can be compared. */
    async written() {
      const kids = await db.select().from(students).where(eq(students.schoolId, school.id));
      const ids = kids.map((k) => k.id);
      const people = await db.select().from(guardians).where(eq(guardians.organizationId, org.id));
      const access = ids.length ? await db.select().from(studentPortalAccess).where(inArray(studentPortalAccess.studentId, ids)) : [];
      const logins = access.length ? await db.select().from(user).where(inArray(user.id, access.map((a) => a.userId))) : [];
      const records = await db.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.schoolId, school.id));
      const enrolled = await db.select().from(studentEnrollments).where(eq(studentEnrollments.schoolId, school.id));
      const kidOf = new Map(kids.map((k) => [k.id, k.firstName]));
      const names = new Map<string, string>([
        ...kidOf,
        ...people.map((p) => [p.id, `${p.phone} ${p.firstName}`] as const),
        ...logins.map((l) => [l.id, `login ${l.username}`] as const),
        ...enrolled.map((e) => [e.id, `place of ${kidOf.get(e.studentId)}`] as const),
        ...records.map((x) => [x.id, `fees of ${kidOf.get(x.studentId)}`] as const),
        ...sections.map((id, i) => [id, `section ${i}`] as const),
      ]);
      const tables = {
        // Without a set format the next number follows the one typed last, and a
        // group has no "last": only who was given one is compared there.
        students: plan.format ? kids : kids.map((k) => (k.firstName.startsWith("Kid") && !plan.rows[Number(k.firstName.slice(4))]!.number ? { ...k, admissionNumber: "auto" } : k)),
        enrolled,
        people,
        links: ids.length ? await db.select().from(studentGuardians).where(inArray(studentGuardians.studentId, ids)) : [],
        access,
        logins,
        records,
        audit: await db.select().from(authzAuditLog).where(eq(authzAuditLog.organizationId, org.id)),
        notices: await db.select().from(notificationEvents).where(eq(notificationEvents.schoolId, school.id)),
        dues: await db.select().from(feeInstallments).where(eq(feeInstallments.schoolId, school.id)),
        ledger: await db.select().from(financialTransactions).where(eq(financialTransactions.schoolId, school.id)),
      };
      const plain = (row: object) =>
        JSON.stringify(Object.fromEntries(Object.entries(row).filter(([k, v]) => k !== "id" && !(v instanceof Date))))
          .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => names.get(id) ?? "?")
          .replaceAll(prefix, "P");
      return Object.fromEntries(Object.entries(tables).map(([t, rows]) => [t, rows.map(plain).sort()]));
    },
  };
}

export const why = (error: unknown) => {
  const e = error as { name?: string; message?: string; cause?: { constraint_name?: string } };
  return e.cause?.constraint_name ?? e.message;
};

export const clean = (size: number): Plan => ({
  startsMonth: -2,
  current: true,
  format: true,
  billing: true,
  here: [],
  rows: Array.from({ length: size }, (_, i) => ({ number: null, roll: String(i + 1), section: 0, isNew: true, admitted: null, family: i + 1, parent: "Amal", relation: "father" as const, whatsapp: null })),
});

export async function makeAdmin() {
  await db
    .insert(user)
    .values({ id: adminId, name: "Admin", email: `${RUN}@add-many.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
}
