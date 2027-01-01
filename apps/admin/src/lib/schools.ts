import type { PlatformSchool, PlatformSetup } from "@repo/contracts";

import { daysSince, plural } from "./format";

/** The pricing page's smallest bill (MIN_STUDENTS in apps/site/src/pricing.ts). Change both together. */
export const MIN_BILLED = 150;
export const QUIET_DAYS = 7;

/** Students a school is billed for. A school with nobody studying yet isn't billed. */
export const billedFor = (s: Pick<PlatformSchool, "studying">) => (s.studying === 0 ? 0 : Math.max(MIN_BILLED, s.studying));

/** Setup by school id. Missing while it is being read. */
export type Setups = Readonly<Record<string, PlatformSetup | "failed" | undefined>>;
export const setupOf = (setups: Setups, id: string) => {
  const s = setups[id];
  return s && s !== "failed" ? s : null;
};

/** Days since staff did anything, counted from the joining day when nobody has yet. */
export const quietDays = (s: PlatformSchool, now?: Date) => daysSince(s.lastActiveAt ?? s.joinedOn, now);
export const isQuiet = (s: PlatformSchool, now?: Date) => quietDays(s, now) >= QUIET_DAYS;

export type Call = { school: PlatformSchool; why: string; detail: string; weight: number };

/** Who to call, worst first, each school once with its main reason. */
export function callList(schools: readonly PlatformSchool[], setups: Setups, now?: Date): Call[] {
  return schools
    .flatMap((school): Call[] => {
      const stuck = setupOf(setups, school.id)?.stuckOn;
      const quiet = quietDays(school, now);
      if (school.feeAlerts > 0) return [{ school, why: "Fee problem", detail: `The fee check found ${plural(school.feeAlerts, "problem")}`, weight: 5000 + school.feeAlerts }];
      if (isQuiet(school, now)) {
        const days = plural(quiet, "day");
        if (!school.lastActiveAt) return [{ school, why: "Never started", detail: `Joined ${days} ago and nothing has been done`, weight: 3000 + quiet }];
        if (school.studying > 0) return [{ school, why: "Gone quiet", detail: `${plural(school.studying, "student")}, and no staff activity for ${days}`, weight: 4000 + school.studying }];
        return [{ school, why: "Stopped in setup", detail: stuck ? `Stuck on ${stuck.title}, quiet for ${days}` : `Quiet for ${days}`, weight: 2000 + quiet }];
      }
      return [];
    })
    .sort((a, b) => b.weight - a.weight);
}

export type Stop = { key: string; title: string; schools: PlatformSchool[] };

/** The steps schools are stuck on, the most crowded first. */
export function stops(schools: readonly PlatformSchool[], setups: Setups): Stop[] {
  const byStep = new Map<string, Stop>();
  for (const school of schools) {
    const at = setupOf(setups, school.id)?.stuckOn;
    if (!at) continue;
    const stop = byStep.get(at.key) ?? { key: at.key, title: at.title, schools: [] };
    stop.schools.push(school);
    byStep.set(at.key, stop);
  }
  return [...byStep.values()].sort((a, b) => b.schools.length - a.schools.length);
}

export type Sort = "newest" | "students" | "quiet";
export type Group = { id: string; name: string; schools: PlatformSchool[]; studying: number; billed: number };

/** Schools under their organization. The order of organizations follows each one's first school. */
export function grouped(schools: readonly PlatformSchool[], sort: Sort): Group[] {
  const by: Record<Sort, (a: PlatformSchool, b: PlatformSchool) => number> = {
    newest: (a, b) => b.joinedOn.localeCompare(a.joinedOn),
    students: (a, b) => b.studying - a.studying,
    quiet: (a, b) => quietDays(b) - quietDays(a),
  };
  const groups = new Map<string, Group>();
  for (const s of [...schools].sort(by[sort])) {
    const g = groups.get(s.organizationId) ?? { id: s.organizationId, name: s.organizationName, schools: [], studying: 0, billed: 0 };
    g.schools.push(s);
    g.studying += s.studying;
    g.billed += billedFor(s);
    groups.set(s.organizationId, g);
  }
  return [...groups.values()];
}
