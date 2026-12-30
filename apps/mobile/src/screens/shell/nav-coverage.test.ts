import { readdirSync } from "fs";
import { join } from "path";

import { buildNav } from "./nav";

/**
 * Every staff screen is in the sidebar, or is named here with why it is not.
 * A new screen fails this test until one of the two is done.
 */
const NOT_LISTED: Record<string, string> = {
  "/more": "a tab",
  "/attendance/manage/periods": "one section's, picked at /attendance/manage",
  "/attendance/manage/period-edit": "one section's, picked at /attendance/manage",
  "/attendance/manage/policy": "one section's, picked at /attendance/manage",
  "/guardian-form": "one student's",
  "/portal-access": "one student's",
  "/student-form": "one student's",
  "/students/add-many-excel": "one class's, picked at /students/add-many",
  "/students/add-many-paper": "one class's, picked at /students/add-many",
  "/students/add-many-saved": "one class's, picked at /students/add-many",
  "/students/add-many-sheet": "one class's, picked at /students/add-many",
  "/homework/check": "one homework's",
  "/homework/class": "one class's",
  "/homework/comments": "one homework's",
  "/homework/edit": "one homework's",
  "/homework/thread": "one homework's",
  "/homework/quiz": "one homework's",
  "/homework/review": "one homework's",
  "/homework/ticks": "one homework's",
  "/payroll/person-ledger": "one person's",
  "/payroll/salary": "one person's",
  "/payroll/salary-form": "one person's",
  "/payroll/settlement": "one person's",
  "/payroll/slip": "one person's",
  "/staff-days/person": "one person's",
  "/role": "one role's",
  "/staff-added": "follows adding someone",
  "/staff-history": "one person's",
  "/staff-leave": "one person's",
  "/staff-profile": "one person's",
  "/staff-welcome": "follows signing in",
  "/teacher-assignment-form": "one section's, picked at /teaching",
  "/teacher-assignments": "one section's, picked at /teaching",
  "/teaching-section": "one section's",
  "/teaching-teacher": "one teacher's",
  "/settings": "at the foot of the sidebar (ADR-098)",
  "/settings/search": "opens from Settings",
};

const APP = join(__dirname, "../../app/(staff)");

function routes(dir: string, base: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      return routes(join(dir, entry.name), entry.name.startsWith("(") ? base : `${base}/${entry.name}`);
    }
    const name = entry.name.replace(/\.tsx$/, "");
    if (name === entry.name || name === "_layout") return [];
    return [name === "index" ? base : `${base}/${name}`];
  });
}

const pathOf = (href: unknown) =>
  (typeof href === "string" ? href : (href as { pathname: string }).pathname).replace(/\/\([^)]+\)/g, "");

describe("the sidebar and the screens", () => {
  const all = [...new Set(routes(APP, ""))].filter((path) => !path.includes("["));
  const listed = new Set(
    buildNav(() => true, { attendance: true, salary: true })
      .flatMap((group) => group.items)
      .flatMap((item) => [item.href as unknown, ...item.subs.map((sub) => sub.href as unknown)])
      .filter((href) => href !== undefined)
      .map(pathOf),
  );

  it("lists every screen that opens on its own", () => {
    expect(all.filter((path) => !listed.has(path) && !(path in NOT_LISTED))).toEqual([]);
  });

  it("keeps no reason for a screen that is gone or listed", () => {
    expect(Object.keys(NOT_LISTED).filter((path) => !all.includes(path) || listed.has(path))).toEqual([]);
  });

  it("opens only screens that exist", () => {
    const sections = ["school", "students", "attendance", "fees", "exams", "notif"].map((id) => `/settings/${id}`);
    expect([...listed].filter((path) => !all.includes(path) && !sections.includes(path))).toEqual([]);
  });
});
