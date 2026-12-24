import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * A BRANCH'S WHATSAPP MESSAGES TO PARENTS (ADR-102), against real Postgres:
 * its own words per kind and language, the branch language, copying from
 * another branch, who may read and who may change, and whose parents a
 * caller gets back. Writes happen in this suite's own org.
 */

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { user } from "@repo/db/schema";
import { parentMessageDef } from "@repo/contracts/parent-messages";
import { organizationService, parentMessageService } from "@repo/services";

import { appRouter } from "../router";
import { buildWorld, type IntegrationWorld } from "./world";

const RUN = `pm-${randomUUID().slice(0, 8)}`;
let one: DataScope;
let two: DataScope;
let adminId: string;
const at = (s: DataScope) => [s.organizationId, s.schoolId!] as const;

type Call = (path: string, input?: unknown) => Promise<any>;
function makeCaller(userId: string): Call {
  const inner = (appRouter as unknown as { createCaller: (ctx: unknown) => Record<string, unknown> }).createCaller({
    db,
    session: { user: { id: userId } },
    req: { headers: {} },
    res: {},
  });
  return (path, input) => path.split(".").reduce<any>((acc, key) => acc?.[key], inner)(input);
}
async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return (error as { code?: string }).code ?? "UNKNOWN";
  }
}

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const a = await organizationService.createSchool(org.id, { name: `${RUN} One`, legalName: RUN, code: "PM1", board: "cbse" });
  const b = await organizationService.createSchool(org.id, { name: `${RUN} Two`, legalName: RUN, code: "PM2", board: "cbse" });
  one = { organizationId: org.id, schoolId: a.id, classId: null, sectionId: null };
  two = { organizationId: org.id, schoolId: b.id, classId: null, sectionId: null };
  adminId = `admin-${RUN}`;
  await db.insert(user).values({ id: adminId, name: "admin", email: `${RUN}@parent.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
});

describe("a branch's messages to parents", () => {
  it("starts in English with nothing of its own", async () => {
    expect(await parentMessageService.get(...at(one))).toEqual({ language: "en", own: [] });
  });

  it("keeps its own words per language, forgets the built-in text, and resets", async () => {
    await parentMessageService.save(one, adminId, { kind: "dues", language: "bn", body: "{child}: {amount}\r\n" });
    await parentMessageService.save(one, adminId, { kind: "dues", language: "bn", body: "{child} - {amount}" });
    await parentMessageService.save(one, adminId, { kind: "hello", language: "en", body: parentMessageDef("hello").text.en });
    expect((await parentMessageService.get(...at(one))).own).toEqual([{ kind: "dues", language: "bn", body: "{child} - {amount}" }]);
    expect((await parentMessageService.get(...at(two))).own).toEqual([]);
    await parentMessageService.reset(one, { kind: "dues", language: "bn" });
    expect((await parentMessageService.get(...at(one))).own).toEqual([]);
  });

  it("refuses a wrong fill-in and a code message without the code", async () => {
    expect(await code(parentMessageService.save(one, adminId, { kind: "dues", language: "en", body: "{marks}" }))).toBe("BAD_REQUEST");
    expect(await code(parentMessageService.save(one, adminId, { kind: "family_code", language: "en", body: "Hello {parent}" }))).toBe("BAD_REQUEST");
  });

  it("copies another branch's language and words, replacing its own", async () => {
    await parentMessageService.setLanguage(one, "bn");
    await parentMessageService.save(one, adminId, { kind: "absent", language: "bn", body: "{child} আসেনি" });
    await parentMessageService.save(two, adminId, { kind: "dues", language: "en", body: "Pay {amount}" });
    await parentMessageService.copyFrom(two, adminId, one.schoolId!);
    expect(await parentMessageService.get(...at(two))).toEqual({ language: "bn", own: [{ kind: "absent", language: "bn", body: "{child} আসেনি" }] });
  });

  it("never reads another organisation's branch", async () => {
    expect(await code(parentMessageService.get(randomUUID(), one.schoolId!))).toBe("NOT_FOUND");
  });
});

describe("the routers", () => {
  let world: IntegrationWorld;
  beforeAll(async () => {
    world = await buildWorld();
  });

  it("lets a section teacher read the messages but not change them, and keeps other organisations out", async () => {
    const where = { organizationId: world.orgAId, schoolId: world.schoolA1Id };
    const teacher = makeCaller(world.users.teacherC6);
    expect((await teacher("parentMessage.get", where)).language).toMatch(/^(en|bn)$/);
    expect(await code(teacher("parentMessage.setLanguage", { ...where, language: "bn" }))).toBe("FORBIDDEN");
    expect(await code(teacher("parentMessage.save", { ...where, kind: "dues", language: "en", body: "x" }))).toBe("FORBIDDEN");
    expect(await code(makeCaller(world.users.adminB)("parentMessage.get", where))).toBe("FORBIDDEN");
  });

  it("answers parents only for students the caller may see", async () => {
    const where = { organizationId: world.orgAId, schoolId: world.schoolA1Id };
    const admin = makeCaller(world.users.adminA);
    const teacher = makeCaller(world.users.teacherC6);
    const years = await admin("academic.year.list", where);
    const academicYearId = years.find((y: { isCurrent: boolean }) => y.isCurrent)?.id ?? years[0].id;
    const roster = async (call: Call) => {
      const ids: string[] = [];
      const parents = new Map<string, string>();
      let cursor: number | null = 0;
      while (cursor !== null && ids.length < 400) {
        const page: any = await call("student.roster", { ...where, academicYearId, view: "current", sort: "name", limit: 100, cursor });
        for (const r of page.rows) {
          ids.push(r.id);
          if (r.guardian) parents.set(r.id, r.guardian.name);
        }
        cursor = page.nextCursor;
      }
      return { ids, parents };
    };
    const [all, hers] = await Promise.all([roster(admin), roster(teacher)]);
    const asked = [...new Set([...hers.ids, ...all.ids])].slice(0, 500);
    const got = await teacher("student.parentContacts", { ...where, academicYearId, studentIds: asked });
    expect(got.every((c: { studentId: string }) => hers.ids.includes(c.studentId))).toBe(true);
    expect(got.length).toBe(asked.filter((id) => hers.parents.has(id)).length);
    const adminGot = await admin("student.parentContacts", { ...where, academicYearId, studentIds: all.ids.slice(0, 500) });
    expect(new Map(adminGot.map((c: { studentId: string; name: string }) => [c.studentId, c.name]))).toEqual(all.parents);
  });
});
