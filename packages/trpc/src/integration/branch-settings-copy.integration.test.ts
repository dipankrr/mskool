import { invalidateUserAuthCache, type DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { staff } from "@repo/db/schema";
import { payrollBooksService, payrollService, staffCalendarService } from "@repo/services";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

/** Copying leave types and pay settings from another branch (rule G12). */
vi.setConfig({ testTimeout: 180_000 });

const RUN = Date.now();
const SIX = [false, true, true, true, true, true, true];
const scopes: Record<"from" | "to" | "bare", DataScope> = {} as never;
let admin: string;
let principal: string;

const api = async (userId: string) => {
  await invalidateUserAuthCache(userId);
  return appRouter.createCaller({ session: { user: { id: userId } } } as never);
};
const at = (k: keyof typeof scopes) => ({ organizationId: scopes[k].organizationId, schoolId: scopes[k].schoolId! });
const types = async (k: keyof typeof scopes) => Object.fromEntries((await staffCalendarService.settings(scopes[k], admin)).types.filter((t) => !t.archived).map((t) => [t.name, t]));

beforeAll(async () => {
  const org = await findOrCreateOrganization("branch-copy-itg", "Branch copy ITG");
  await syncDefaultPermissions(org.id);
  admin = (await findOrCreateUser("branch-copy-admin")).id;
  principal = (await findOrCreateUser(`branch-copy-principal-${RUN}`)).id;
  await findOrCreateAssignment({ userId: admin, organizationId: org.id, roleType: "org_admin", scopeType: "org", scopeId: org.id });
  for (const k of ["from", "to", "bare"] as const) {
    const school = await findOrCreateSchool(org.id, `${k[0]}${RUN}`.toUpperCase(), `Copy ${k} ${RUN}`);
    scopes[k] = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  }
  await findOrCreateAssignment({ userId: principal, organizationId: org.id, roleType: "principal", scopeType: "school", scopeId: scopes.to.schoolId! });
  const people = await db
    .insert(staff)
    .values((["from", "to"] as const).map((k, i) => ({ ...at(k), employeeCode: `CPY-${RUN}-${k}`, firstName: k, lastName: "Test", phone: String(RUN + i).slice(-10), dateOfJoining: "2022-04-01" })))
    .returning();
  const month = new Date().toISOString().slice(0, 7);
  for (const [i, k] of (["from", "to"] as const).entries()) {
    await staffCalendarService.start(scopes[k], admin, { startsOn: `${month}-01`, weeks: { teaching: SIX, office: SIX } });
    await payrollService.start(scopes[k], { userId: admin, isOrgAdmin: true }, {
      firstMonth: month,
      way: "full",
      dueDay: 1,
      people: [{ staffId: people[i]!.id, payKind: "monthly", amount: i ? "20000" : "90000", pf: "0", esi: "0", professionalTax: "0", tds: "0", advanceOwed: "0", salaryOwed: "0" }],
    });
  }
  const from = await types("from");
  await staffCalendarService.saveType(scopes.from, { id: from.Casual!.id, name: "Casual", paid: true, daysPerYear: 12, halfDays: true, everyDay: false, carryLimit: 3 });
  await staffCalendarService.saveType(scopes.from, { name: "Exam duty", paid: true, daysPerYear: 5, halfDays: false, everyDay: false, carryLimit: 0 });
  await staffCalendarService.saveType(scopes.to, { name: "Only here", paid: true, daysPerYear: 2, halfDays: true, everyDay: false, carryLimit: 0 });
  await staffCalendarService.updateSettings(scopes.from, { countDaysOffInLeave: true, dayOffChoice: "off" });
  await payrollService.updateSettings(scopes.from, { userId: admin, isOrgAdmin: true }, { dueDay: 7, dayBasis: "fixed_26", unpaidFrom: "typed", unusedLeaveTypeId: (await types("from")).Casual!.id });
}, 300_000);

describe("copying from another branch", () => {
  it("offers only branches that have something to copy", async () => {
    const list = await (await api(admin)).staffAttendance.settings.copySources(at("to"));
    expect(list.map((s) => s.id)).toContain(scopes.from.schoolId);
    expect(list.map((s) => s.id)).not.toContain(scopes.bare.schoolId);
    expect(list.map((s) => s.id)).not.toContain(scopes.to.schoolId);
  });

  it("leave types: same name updated, new added, its own kept", async () => {
    const call = await api(admin);
    await call.staffAttendance.settings.copyFrom({ ...at("to"), fromSchoolId: scopes.from.schoolId! });
    await call.staffAttendance.settings.copyFrom({ ...at("to"), fromSchoolId: scopes.from.schoolId! });
    const now = await types("to");
    expect(now.Casual).toMatchObject({ daysPerYear: 12, carryLimit: 3 });
    expect(now["Exam duty"]).toMatchObject({ daysPerYear: 5, halfDays: false });
    expect(now["Only here"]).toBeDefined();
    expect(Object.keys(now)).toHaveLength(7);
    const page = await staffCalendarService.settings(scopes.to, admin);
    expect(page).toMatchObject({ countDaysOffInLeave: true, dayOffChoice: "off", checkIn: { way: "off", place: null } });
  });

  it("pay settings, matching the paid-out leave by name, and never a salary", async () => {
    await (await api(admin)).payroll.copySettingsFrom({ ...at("to"), fromSchoolId: scopes.from.schoolId! });
    const info = await payrollBooksService.info(scopes.to);
    expect(info.settings).toMatchObject({ dueDay: 7, dayBasis: "fixed_26", unpaidFrom: "typed", unusedLeaveTypeId: (await types("to")).Casual!.id });
    const salaries = await payrollBooksService.salaries(scopes.to, admin);
    expect(JSON.stringify(salaries)).toContain("20000.00");
    expect(JSON.stringify(salaries)).not.toContain("90000");
  });

  it("someone who runs only this branch can't reach into the other", async () => {
    const call = await api(principal);
    expect(await call.staffAttendance.settings.copySources(at("to"))).toEqual([]);
    await expect(call.staffAttendance.settings.copyFrom({ ...at("to"), fromSchoolId: scopes.from.schoolId! })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("a branch that hasn't started has nothing to copy", async () => {
    await expect((await api(admin)).payroll.copySettingsFrom({ ...at("to"), fromSchoolId: scopes.bare.schoolId! })).rejects.toThrow(/nothing to copy/);
  });
});
