import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { staff } from "@repo/db/schema";
import { payrollBooksService, payrollRunService, payrollService, staffService, type PayActor } from "@repo/services";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { findOrCreateOrganization, findOrCreateSchool, findOrCreateUser } from "./world";

/**
 * PAY WHEN PEOPLE COME AND GO: back after leaving, moved to another branch,
 * suspended for part of a month, entered late, or with an amount waiting when
 * something else about them changes. A fresh school each time.
 */
vi.setConfig({ testTimeout: 120_000 });

const RUN = Date.now();
const NOV = "2026-11";
const DEC = "2026-12";
const CUTS = { pf: "0", esi: "0", professionalTax: "0", tds: "0" };
const clock = (iso: string) => vi.setSystemTime(new Date(`${iso}T06:00:00+05:30`));
let orgId: string;
let admin: PayActor;
let scope: DataScope;
let n = 0;

const newSchool = async (): Promise<DataScope> => {
  n += 1;
  const school = await findOrCreateSchool(orgId, `B${RUN}${n}`.slice(-20), `Payroll breaks ${RUN} ${n}`);
  return { organizationId: orgId, schoolId: school.id, classId: null, sectionId: null };
};
const hire = async (name: string, over: Partial<typeof staff.$inferInsert> = {}, at = scope) => {
  n += 1;
  const [row] = await db
    .insert(staff)
    .values({ organizationId: orgId, schoolId: at.schoolId!, employeeCode: `B${RUN}-${n}`, firstName: name, lastName: "Breaks", phone: String(RUN + n).slice(-10), dateOfJoining: "2022-04-01", teachesClasses: true, ...over })
    .returning();
  return row!.id;
};
type Start = { way?: "full" | "track"; at?: DataScope };
const start = (people: { staffId: string; amount: string; payKind?: "monthly" | "daily"; advanceOwed?: string }[], { way = "full", at = scope }: Start = {}) =>
  payrollService.start(at, admin, { firstMonth: NOV, dueDay: 1, way, people: people.map((p) => ({ payKind: "monthly" as const, advanceOwed: "0", salaryOwed: "0", ...CUTS, ...p })) });
const view = (m: string, at = scope) => payrollBooksService.month(at, admin.userId, { month: m });
const finalise = async (m: string, at = scope) => {
  await payrollRunService.countUnmarked(at, { month: m, on: true });
  const d = (await view(m, at)).draft!;
  return payrollRunService.finalise(at, admin, { month: m, people: d.ready, net: d.net });
};
const slipOf = async (staffId: string, m: string) => (await view(m)).slips.find((s) => s.staffId === staffId);
const draftOf = async (staffId: string, m: string) => (await view(m)).draft?.people.find((p) => p.staffId === staffId);

beforeAll(async () => {
  orgId = (await findOrCreateOrganization("payroll-breaks-itg", "Payroll breaks ITG")).id;
  admin = { userId: (await findOrCreateUser("payroll-breaks-admin")).id, isOrgAdmin: true };
  vi.useFakeTimers({ toFake: ["Date"] });
}, 120_000);
beforeEach(async () => {
  clock("2026-11-24");
  scope = await newSchool();
});
afterAll(() => {
  vi.useRealTimers();
});

const leave = (id: string, lastDay: string, at = scope) => staffService.deactivateStaff(at, id, { status: "resigned", lastDay }, admin.userId);
const back = (id: string, over: { backOn?: string; mistake?: boolean } = {}, at = scope) => staffService.reactivateStaff(at, id, admin.userId, over);
const netOf = async (id: string, m: string) => (await draftOf(id, m))?.slip?.net;
const changedFor = async (id: string, m: string) => (await view(m)).changed.filter((x) => x.staffId === id);

describe("someone who left and came back", () => {
  it("isn't paid for the days between, in the same month or a later one", async () => {
    const [same, later, undone] = [await hire("Asha"), await hire("Bela"), await hire("Chitra")];
    await start([same, later, undone].map((staffId) => ({ staffId, amount: "30000" })));
    for (const id of [same, later, undone]) await leave(id, "2026-11-05");
    await back(same, { backOn: "2026-11-20" });
    await back(undone, { mistake: true });
    clock("2026-12-01");
    // 1 to 5 and 20 to 30 November.
    expect(await netOf(same, NOV)).toBe("16000.00");
    expect(await netOf(later, NOV)).toBe("5000.00");
    expect(await netOf(undone, NOV)).toBe("30000.00");
    const lines = (await draftOf(same, NOV))!.slip!.detail!.earnings;
    expect(lines.reduce((t, l) => t + Number(l.amount), 0)).toBe(16000);
    await finalise(NOV);
    clock("2026-12-20");
    expect(await draftOf(later, DEC)).toBeUndefined();
    await back(later);
    clock("2026-12-31");
    // 12 of 31 days.
    expect(await netOf(later, DEC)).toBe("11613.00");
    expect(await changedFor(later, DEC)).toEqual([]);
  });

  it("isn't waiting for the months they were away", async () => {
    const [id, stays] = [await hire("Deepa"), await hire("Esha")];
    await start([id, stays].map((staffId) => ({ staffId, amount: "30000" })), { way: "track" });
    await leave(id, "2026-11-05");
    clock("2027-01-20");
    await payrollService.addDueMonths(scope);
    await back(id);
    expect((await slipOf(id, NOV))!.net).toBe("5000.00");
    expect((await view(DEC)).waiting).toEqual([]);
    clock("2027-02-01");
    await payrollService.addDueMonths(scope);
    expect((await slipOf(id, "2027-01"))!.net).toBe("11613.00");
  });

  it("can't come back before they left, or leave before they came back", async () => {
    const id = await hire("Farida");
    await start([{ staffId: id, amount: "30000" }]);
    await leave(id, "2026-11-10");
    await expect(back(id, { backOn: "2026-11-10" })).rejects.toThrow(/last day/);
    await back(id, { backOn: "2026-11-20" });
    await expect(leave(id, "2026-11-15")).rejects.toThrow(/came back/);
    await expect(staffService.updateStaff(scope, id, { dateOfJoining: "2026-11-23" }, admin.userId)).resolves.toBeTruthy();
    await leave(id, "2026-11-23");
    await expect(staffService.updateStaff(scope, id, { dateOfJoining: "2026-11-24" }, admin.userId)).rejects.toThrow(/after they left/);
  });
});

describe("someone who moved to a branch without payroll", () => {
  it("is still paid by the old branch for the month they moved in, and not after it", async () => {
    const other = await newSchool();
    const [id, stays] = [await hire("Gita"), await hire("Hema")];
    await start([id, stays].map((staffId) => ({ staffId, amount: "30000" })));
    await staffService.moveStaff(orgId, id, other.schoolId!, admin.userId);
    clock("2026-12-01");
    expect(await netOf(id, NOV)).toBe("30000.00");
    await payrollRunService.answer(scope, admin, { staffId: id, month: NOV, typedDays: 1 });
    await finalise(NOV);
    expect((await slipOf(id, NOV))!.net).toBe("29000.00");
    expect(await draftOf(id, DEC)).toBeUndefined();
  });

  it("is paid once, by the new branch, when that one runs payroll", async () => {
    const other = await newSchool();
    const [id, stays, there] = [await hire("Indu"), await hire("Jaya"), await hire("Kavita", {}, other)];
    await start([id, stays].map((staffId) => ({ staffId, amount: "30000" })));
    await start([{ staffId: there, amount: "20000" }], { at: other });
    await staffService.moveStaff(orgId, id, other.schoolId!, admin.userId);
    clock("2026-12-01");
    expect(await draftOf(id, NOV)).toBeUndefined();
    expect((await view(NOV, other)).draft!.people.find((p) => p.staffId === id)!.slip!.net).toBe("30000.00");
  });
});

describe("suspended for part of a month", () => {
  it("is asked about, and cuts only those days, after it is lifted too", async () => {
    clock("2026-11-20");
    const [now, lifted, gone] = [await hire("Leela"), await hire("Mina"), await hire("Nita")];
    await start([now, lifted, gone].map((staffId) => ({ staffId, amount: "30000" })));
    for (const id of [now, lifted, gone]) await staffService.deactivateStaff(scope, id, { status: "suspended" }, admin.userId);
    clock("2026-11-28");
    await back(lifted);
    await leave(gone, "2026-11-28");
    clock("2026-12-01");
    for (const id of [now, lifted, gone]) {
      expect((await draftOf(id, NOV))!.problem).toBe("suspended");
      expect((await view(NOV)).people.find((p) => p.staffId === id)!.suspended).toBe(true);
    }
    await payrollRunService.answer(scope, admin, { staffId: now, month: NOV, suspendedPay: "half" });
    await payrollRunService.answer(scope, admin, { staffId: lifted, month: NOV, suspendedPay: "none" });
    await payrollRunService.answer(scope, admin, { staffId: gone, month: NOV, suspendedPay: "none" });
    // 19 days and half of 11; all but 20 to 27; 19 days.
    expect(await netOf(now, NOV)).toBe("24500.00");
    expect(await netOf(lifted, NOV)).toBe("22000.00");
    expect(await netOf(gone, NOV)).toBe("19000.00");
    await finalise(NOV);
    expect((await draftOf(now, DEC))!.problem).toBe("suspended");
    expect((await draftOf(lifted, DEC))!.problem).toBeNull();
    expect(await draftOf(gone, DEC)).toBeUndefined();
  });

  it("says which part of a tracked month was suspended, so the days they worked stay paid", async () => {
    const [part, whole] = [await hire("Kakoli"), await hire("Labanya")];
    await start([part, whole].map((staffId) => ({ staffId, amount: "30000" })), { way: "track" });
    await staffService.deactivateStaff(scope, part, { status: "suspended", from: "2026-11-21" }, admin.userId);
    await staffService.deactivateStaff(scope, whole, { status: "suspended", from: "2026-11-01" }, admin.userId);
    clock("2026-12-01");
    await payrollService.addDueMonths(scope);
    const { waiting } = await view(NOV);
    expect(waiting.find((w) => w.staffId === part)).toMatchObject({ reason: "suspended", net: "30000.00", stopped: "10000.00" });
    expect(waiting.find((w) => w.staffId === whole)).toMatchObject({ reason: "suspended", net: "30000.00", stopped: "30000.00" });
  });

  it("doesn't hold up a tracked month they worked in full", async () => {
    const id = await hire("Oni");
    await start([{ staffId: id, amount: "30000" }], { way: "track" });
    clock("2026-12-01");
    await staffService.deactivateStaff(scope, id, { status: "suspended" }, admin.userId);
    await payrollService.addDueMonths(scope);
    expect((await slipOf(id, NOV))!.net).toBe("30000.00");
    clock("2026-12-10");
    await back(id);
    clock("2027-01-01");
    await payrollService.addDueMonths(scope);
    expect(await slipOf(id, DEC)).toBeUndefined();
    expect((await view(DEC)).waiting).toMatchObject([{ staffId: id, reason: "suspended" }]);
  });
});

describe("a correction already made", () => {
  it("goes when the month is reopened, because the month has it itself now", async () => {
    const id = await hire("Puja");
    await start([{ staffId: id, amount: "30000" }]);
    clock("2026-12-01");
    await finalise(NOV);
    await staffService.updateStaff(scope, id, { dateOfJoining: "2026-11-11" }, admin.userId);
    expect(await changedFor(id, DEC)).toMatchObject([{ amount: "-10000.00", fix: "line" }]);
    await payrollRunService.addLine(scope, admin, { staffId: id, month: DEC, label: "November days corrected", direction: "cut", amount: "10000", forMonth: NOV, days: true });
    await payrollRunService.addLine(scope, admin, { staffId: id, month: DEC, label: "November bonus", direction: "add", amount: "500", forMonth: NOV });
    expect(await changedFor(id, DEC)).toEqual([]);
    await payrollRunService.reopen(scope, admin, { month: NOV, reason: "Joining date" });
    await finalise(NOV);
    expect((await slipOf(id, NOV))!.net).toBe("20000.00");
    expect((await draftOf(id, DEC))!.lines).toMatchObject([{ label: "November bonus" }]);
  });

  it("keeps a bonus on a tracked month when the days change after it", async () => {
    const id = await hire("Rina");
    await start([{ staffId: id, amount: "30000" }], { way: "track" });
    clock("2026-12-01");
    await payrollService.addDueMonths(scope);
    const slip = (await slipOf(id, NOV))!;
    await payrollService.changeSlip(scope, admin, { slipId: slip.id, amount: "32000", reason: "Puja bonus" });
    await leave(id, "2026-11-20");
    expect(await changedFor(id, NOV)).toMatchObject([{ was: "30000.00", now: "20000.00", amount: "-10000.00", fix: "slip" }]);
    await payrollService.changeSlip(scope, admin, { slipId: slip.id, amount: "22000", reason: "November days corrected" });
    expect(await changedFor(id, NOV)).toEqual([]);
    expect(await slipOf(id, NOV)).toMatchObject({ earned: "20000.00", days: 20, change: "2000.00", changeReason: "Puja bonus", net: "22000.00" });
  });
});

describe("an amount waiting for next month", () => {
  it("is paid by a branch that only tracks, after a move", async () => {
    const other = await newSchool();
    const [id, stays, there] = [await hire("Sima"), await hire("Tara"), await hire("Uma", {}, other)];
    await start([id, stays].map((staffId) => ({ staffId, amount: "30000" })));
    await start([{ staffId: there, amount: "20000" }], { at: other, way: "track" });
    clock("2026-12-01");
    await finalise(NOV);
    await payrollService.setSalary(scope, admin, { staffId: id, payKind: "monthly", amount: "32000", ...CUTS, effectiveFrom: "2026-11-01" });
    await staffService.moveStaff(orgId, id, other.schoolId!, admin.userId);
    clock("2027-01-01");
    await payrollService.addDueMonths(other);
    const slip = (await view(DEC, other)).slips.find((s) => s.staffId === id)!;
    expect(slip).toMatchObject({ earned: "32000.00", change: "2000.00", net: "34000.00" });
  });

  it("reaches someone held when the school goes over to tracking, and a cut bigger than the pay carries on", async () => {
    const [id, cut] = [await hire("Vina"), await hire("Yamini")];
    await start([{ staffId: id, amount: "30000" }, { staffId: cut, amount: "5000" }]);
    clock("2026-12-01");
    await payrollRunService.answer(scope, admin, { staffId: id, month: NOV, heldReason: "Papers" });
    await finalise(NOV);
    await payrollService.updateSettings(scope, admin, { way: "track" });
    await payrollService.setSalary(scope, admin, { staffId: id, payKind: "monthly", amount: "31000", ...CUTS, effectiveFrom: "2026-11-01" });
    clock("2026-12-31");
    await finalise(DEC);
    await db.insert((await import("@repo/db/schema")).payrollLines).values({ organizationId: orgId, schoolId: scope.schoolId!, staffId: cut, month: "2027-01", kind: "one_time", label: "Lost keys", amount: "-7000" });
    clock("2027-03-01");
    await payrollService.addDueMonths(scope);
    expect((await slipOf(id, "2027-01"))!).toMatchObject({ change: "1000.00", net: "32000.00" });
    expect((await slipOf(cut, "2027-01"))!.net).toBe("0.00");
    expect((await slipOf(cut, "2027-02"))!.net).toBe("3000.00");
  });
});

describe("a salary typed after the days were", () => {
  it("shows the same pay before it is saved as after", async () => {
    const id = await hire("Mitali");
    await start([]);
    clock("2026-11-30");
    await payrollRunService.answer(scope, admin, { staffId: id, month: NOV, typedDays: 3 });
    const input = { staffId: id, payKind: "monthly" as const, amount: "12000", ...CUTS, effectiveFrom: "2026-11-01" };
    const { draft } = await payrollService.previewSalary(scope, admin, input);
    await payrollService.setSalary(scope, admin, input);
    expect(draft!.after).toBe(await netOf(id, NOV));
  });
});

describe("someone entered late", () => {
  it("has their last pay, and what is waiting, on the final settlement", async () => {
    const stays = await hire("Asim");
    await start([{ staffId: stays, amount: "20000" }]);
    clock("2026-12-02");
    await finalise(NOV);
    const id = await hire("Bimal", { dateOfJoining: "2026-11-01" });
    await payrollService.setSalary(scope, admin, { staffId: id, payKind: "monthly", amount: "30000", ...CUTS, effectiveFrom: "2026-11-01" });
    await leave(id, "2026-11-20");
    await payrollRunService.addLine(scope, admin, { staffId: id, month: DEC, label: "Exam duty", direction: "add", amount: "500" });
    const s = await payrollBooksService.settlement(scope, admin.userId, id);
    expect(s).toMatchObject({ finalised: false, total: "20500.00" });
    expect(s.slip!.net).toBe("20000.00");
  });

  it("is named for every month that never paid them", async () => {
    const stays = await hire("Chandan");
    await start([{ staffId: stays, amount: "20000" }]);
    clock("2026-12-31");
    await finalise(NOV);
    await finalise(DEC);
    const id = await hire("Dipak", { dateOfJoining: "2026-11-16" });
    await payrollService.setSalary(scope, admin, { staffId: id, payKind: "monthly", amount: "30000", ...CUTS, effectiveFrom: "2026-11-16" });
    expect(await changedFor(id, "2027-01")).toMatchObject([{ month: NOV, was: "0.00", now: "15000.00", amount: "15000.00", fix: "missed", slipId: null }, { month: DEC, now: "30000.00", fix: "missed" }]);
    await payrollRunService.finalisePerson(scope, admin, { staffId: id, month: NOV });
    await payrollRunService.finalisePerson(scope, admin, { staffId: id, month: DEC });
    expect(await changedFor(id, "2027-01")).toEqual([]);
    expect((await slipOf(id, NOV))!.net).toBe("15000.00");
  });
});

it("keeps the staff row and its breaks in step", async () => {
  const id = await hire("Eva");
  await leave(id, "2026-11-10");
  await back(id, { backOn: "2026-11-20" });
  const [row] = await db.select().from(staff).where(eq(staff.id, id));
  expect(row).toMatchObject({ status: "active", dateOfLeaving: null });
});
