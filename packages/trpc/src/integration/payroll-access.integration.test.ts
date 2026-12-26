import { randomUUID } from "node:crypto";

import { invalidateUserAuthCache, type DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { orgRolePermissions, staff } from "@repo/db/schema";
import { payrollBooksService, payrollMoneyService, payrollRunService, payrollService, type PayActor } from "@repo/services";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

/**
 * EVERY payroll call, found from the router itself, so a new one is covered the
 * day it is added: refused without its permission, refused at another branch,
 * and no id from one school works in another.
 */
vi.setConfig({ testTimeout: 120_000 });

const RUN = Date.now();
const NOV = "2026-11";
const CUTS = { pf: "0", esi: "0", professionalTax: "0", tds: "0" };
const PAYROLL = ["payroll:read", "payroll:manage", "payroll:pay"] as const;
type Permission = (typeof PAYROLL)[number];

/** What needs more than `payroll:read`. Everything else in the router is a read. */
const MANAGE = ["salaryPreview", "start", "updateSettings", "copySources", "copySettingsFrom", "setSalary", "addMonth", "addToMonth", "changeSlip", "holdSlip", "draft.answer", "draft.addLine", "draft.removeLine", "draft.countUnmarked", "oldDue.add", "oldDue.change", "oldDue.close", "advance.give", "advance.update", "advance.returned", "advance.close"];
const PAY = ["draft.finalise", "draft.finalisePerson", "draft.reopen", "recordPayments", "cancelPayment"];
const names = Object.keys((appRouter as unknown as { _def: { procedures: Record<string, unknown> } })._def.procedures)
  .filter((p) => p.startsWith("payroll.") && !p.startsWith("payroll.my."))
  .map((p) => p.slice("payroll.".length));
const needs = (name: string): Permission => (PAY.includes(name) ? "payroll:pay" : MANAGE.includes(name) ? "payroll:manage" : "payroll:read");

let here: DataScope;
let there: DataScope;
let admin: PayActor;
let clerkId: string;

type Call = (input: unknown) => Promise<unknown>;
const callAs = (userId: string, name: string, input: unknown) => {
  const root = appRouter.createCaller({ session: { user: { id: userId } } } as never).payroll as unknown as Record<string, unknown>;
  const fn = name.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], root) as Call;
  return fn(input);
};
const answer = (p: Promise<unknown>) => p.then(() => "allowed", (e: Error) => e.message);
const only = async (...permissions: Permission[]) => {
  await db.delete(orgRolePermissions).where(and(eq(orgRolePermissions.organizationId, here.organizationId), eq(orgRolePermissions.roleType, "accountant"), inArray(orgRolePermissions.permission, [...PAYROLL])));
  for (const permission of permissions) await db.insert(orgRolePermissions).values({ organizationId: here.organizationId, roleType: "accountant", permission }).onConflictDoNothing();
  await invalidateUserAuthCache(clerkId);
};
const at = (s: DataScope) => ({ organizationId: s.organizationId, schoolId: s.schoolId! });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-24T06:00:00+05:30"));
  const org = await findOrCreateOrganization("payroll-access-itg", "Payroll access ITG");
  await syncDefaultPermissions(org.id);
  const make = async (n: number) => {
    const school = await findOrCreateSchool(org.id, `A${RUN}${n}`.slice(-20), `Payroll access ${RUN} ${n}`);
    return { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } satisfies DataScope;
  };
  [here, there] = [await make(1), await make(2)];
  admin = { userId: (await findOrCreateUser("payroll-access-admin")).id, isOrgAdmin: true };
  clerkId = (await findOrCreateUser("payroll-access-clerk")).id;
  await findOrCreateAssignment({ organizationId: org.id, userId: clerkId, roleType: "accountant", scopeType: "school", scopeId: here.schoolId! });
}, 120_000);
afterAll(async () => {
  await only();
  vi.useRealTimers();
});

describe("who may call what", () => {
  it("the lists above name real calls, and there are plenty", () => {
    expect([...MANAGE, ...PAY].filter((n) => !names.includes(n))).toEqual([]);
    expect(names.length).toBeGreaterThan(35);
  });

  it.each([
    ["nothing", []],
    ["payroll:read", ["payroll:read"]],
    ["payroll:manage", ["payroll:read", "payroll:manage"]],
    ["payroll:pay", ["payroll:read", "payroll:pay"]],
  ] as [string, Permission[]][])("with %s, only its own calls get past the door", async (_name, held) => {
    await only(...held);
    for (const name of names) {
      // Nothing but the branch is sent, so a call let in stops at its own input and changes nothing.
      if (held.includes(needs(name)) && ["addDueMonths"].includes(name)) continue;
      const said = await answer(callAs(clerkId, name, at(here)));
      if (held.includes(needs(name))) expect(said, name).not.toMatch(/Missing permission/);
      else expect(said, name).toMatch(/Missing permission/);
    }
  });

  it("all three permissions at one branch open nothing at another", async () => {
    await only(...PAYROLL);
    for (const name of names) expect(await answer(callAs(clerkId, name, at(there))), name).toMatch(/not at this school/);
  });

  it("someone signed in with no role here gets nothing", async () => {
    const stranger = (await findOrCreateUser("payroll-access-stranger")).id;
    for (const name of names) expect(await answer(callAs(stranger, name, at(here))), name).not.toBe("allowed");
    expect(await callAs(stranger, "my.slips", { organizationId: here.organizationId })).toBeNull();
  });
});

describe("ids from one school, used in another", () => {
  it("are never found, and nothing changes", async () => {
    const hire = async (s: DataScope, name: string, n: number) =>
      (await db.insert(staff).values({ organizationId: s.organizationId, schoolId: s.schoolId!, employeeCode: `A${RUN}-${n}`, firstName: name, lastName: "Access", phone: String(RUN + n).slice(-10), dateOfJoining: "2022-04-01" }).returning())[0]!.id;
    const [mine, theirs] = [await hire(here, "Mine", 1), await hire(there, "Theirs", 2)];
    for (const [s, staffId] of [[here, mine], [there, theirs]] as const) {
      await payrollService.start(s, admin, { firstMonth: NOV, dueDay: 1, way: "full", people: [{ staffId, payKind: "monthly", amount: "30000", ...CUTS, advanceOwed: "5000", advanceMonthly: "1000", salaryOwed: "700" }] });
    }
    vi.setSystemTime(new Date("2026-12-02T06:00:00+05:30"));
    for (const s of [here, there]) {
      await payrollRunService.countUnmarked(s, { month: NOV, on: true });
      const { draft } = await payrollBooksService.month(s, admin.userId, { month: NOV });
      await payrollRunService.finalise(s, admin, { month: NOV, people: draft!.ready, net: draft!.net });
    }
    const books = async () => {
      const [month, dues, advances, person] = await Promise.all([
        payrollBooksService.month(there, admin.userId, { month: NOV }),
        payrollBooksService.dues(there, admin.userId),
        payrollBooksService.advances(there, admin.userId),
        payrollBooksService.person(there, admin.userId, theirs),
      ]);
      return { month, dues, advances, person };
    };
    const slip = (await books()).month.slips[0]!;
    await payrollMoneyService.record(there, admin, { batchId: randomUUID(), paidOn: "2026-12-02", mode: "cash", targets: [{ kind: "month", id: slip.id, amount: "100" }] });
    const line = randomUUID();
    await payrollRunService.addLine(there, admin, { id: line, staffId: theirs, month: "2026-12", label: "Bonus", direction: "add", amount: "50" });
    const before = await books();
    const [due, advance, payment] = [before.dues.dues.find((d) => d.kind === "opening")!.id, before.advances.advances[0]!.id, before.person.payments[0]!.id];

    await only(...PAYROLL);
    const reason = "Testing";
    const tries: [string, object][] = [
      ["person", { staffId: theirs }],
      ["settlement", { staffId: theirs }],
      ["print.slips", { slipIds: [slip.id] }],
      ["print.settlement", { staffId: theirs }],
      ["print.ledger", { staffId: theirs }],
      ["salaryPreview", { staffId: theirs, payKind: "monthly", amount: "1", ...CUTS, effectiveFrom: "2026-12-01" }],
      ["setSalary", { staffId: theirs, payKind: "monthly", amount: "1", ...CUTS, effectiveFrom: "2026-12-01" }],
      ["addToMonth", { staffId: theirs, month: NOV }],
      ["changeSlip", { slipId: slip.id, amount: "1", reason }],
      ["holdSlip", { slipId: slip.id, reason }],
      ["draft.answer", { staffId: theirs, month: "2026-12", heldReason: reason }],
      ["draft.addLine", { staffId: theirs, month: "2026-12", label: "Bonus", direction: "add", amount: "9" }],
      ["draft.addLine", { id: line, staffId: mine, month: "2026-12", label: "Bonus", direction: "add", amount: "50" }],
      ["draft.removeLine", { lineId: line }],
      ["draft.finalisePerson", { staffId: theirs, month: NOV, again: true }],
      ["recordPayments", { batchId: randomUUID(), paidOn: "2026-12-02", mode: "cash", targets: [{ kind: "month", id: slip.id, amount: "1" }] }],
      ["recordPayments", { batchId: randomUUID(), paidOn: "2026-12-02", mode: "cash", targets: [{ kind: "opening", id: due, amount: "1" }] }],
      ["cancelPayment", { paymentId: payment, reason }],
      ["oldDue.add", { staffId: theirs, amount: "5" }],
      ["oldDue.change", { openingDueId: due, amount: "5" }],
      ["oldDue.close", { openingDueId: due, reason }],
      ["advance.give", { staffId: theirs, amount: "5", givenOn: "2026-12-02", monthly: "5", takeBackFrom: "2026-12" }],
      ["advance.update", { advanceId: advance, monthly: "5", takeBackFrom: "2026-12" }],
      ["advance.returned", { advanceId: advance, amount: "5", returnedOn: "2026-12-02" }],
      ["advance.close", { advanceId: advance, reason }],
    ];
    for (const [name, input] of tries) {
      const said = await answer(callAs(clerkId, name, { ...at(here), ...input }));
      // A plain refusal, not a crash, not an input mistake in this test, and no figure of theirs in it.
      expect(said, name).toMatch(/found|branch|isn't|not in|finalised/i);
      expect(said, name).not.toMatch(/₹|invalid_|Missing/);
    }
    expect(await books()).toEqual(before);
  });
});
