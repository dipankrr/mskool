"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";

import { intlLocale, monthStyle } from "@/lib/i18n";

type Out = inferRouterOutputs<AppRouter>;
export type StaffRow = Out["staff"]["list"][number];
export type StaffOne = Out["staff"]["byId"];
export type StaffRole = Out["role"]["forStaff"][number];
export type HistoryEntry = Out["role"]["history"][number];
export type EndingRole = Out["role"]["ending"][number];

export type StaffTab = "all" | "teaching" | "office" | "notOnApp" | "left";

const CURRENT = new Set(["active", "on_leave", "suspended"]);

export const hasLeft = (p: { status: string }) => !CURRENT.has(p.status);
export const fullName = (p: { firstName: string; middleName?: string | null; lastName: string }) =>
  [p.firstName, p.middleName, p.lastName].filter(Boolean).join(" ").trim();

/** Whether a job title reads like a teacher. Free text, so a hint, never a rule. */
export function looksLikeTeacher(designation: string): boolean {
  return /\b(prt|tgt|pgt|teacher|lecturer|faculty|tutor|instructor|coach)\b/i.test(designation);
}

/**
 * Office = has a non-teaching job. A principal who teaches is in both tabs;
 * a plain "Subject Teacher" is only in Teaching.
 */
export const isOffice = (p: { teachesClasses: boolean; designation: string | null }) =>
  !p.teachesClasses || (Boolean(p.designation?.trim()) && !looksLikeTeacher(p.designation ?? ""));

export function matches(p: StaffRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  return (
    fullName(p).toLowerCase().includes(q) ||
    p.employeeCode.toLowerCase().includes(q) ||
    (p.designation ?? "").toLowerCase().includes(q) ||
    (digits.length >= 3 && (p.phone ?? "").includes(digits))
  );
}

export function inTab(p: StaffRow, tab: StaffTab): boolean {
  if (tab === "left") return hasLeft(p);
  if (hasLeft(p)) return false;
  if (tab === "teaching") return p.teachesClasses;
  if (tab === "office") return isOffice(p);
  if (tab === "notOnApp") return p.joinState !== "joined";
  return true;
}

export function tabCounts(rows: readonly StaffRow[]): Record<StaffTab, number> {
  const out: Record<StaffTab, number> = { all: 0, teaching: 0, office: 0, notOnApp: 0, left: 0 };
  for (const r of rows) for (const tab of Object.keys(out) as StaffTab[]) if (inTab(r, tab)) out[tab] += 1;
  return out;
}

/** "Class 6" + "A" → "6-A"; a section already named "6A" stays as it is. */
export function sectionLabel(className: string, sectionName: string): string {
  const cls = className.replace(/^class\s+/i, "").trim();
  if (!sectionName) return cls;
  if (sectionName.toLowerCase().startsWith(cls.toLowerCase())) return sectionName;
  return `${cls}-${sectionName}`;
}

/** The row's tags: the class-teacher section first, then "Science · 6-A 6-B". */
export function teachingTags(t: StaffRow["teaching"], max = 2) {
  const tags: { key: string; label: string; classTeacher: boolean }[] = [];
  if (t.classTeacherOf) {
    tags.push({ key: "ct", label: sectionLabel(t.classTeacherOf.className, t.classTeacherOf.sectionName), classTeacher: true });
  }
  for (const s of t.subjects) {
    tags.push({
      key: `s:${s.subjectName}`,
      label: `${s.subjectName} · ${s.sections.map((x) => sectionLabel(x.className, x.sectionName)).join(" ")}`,
      classTeacher: false,
    });
  }
  return { shown: tags.slice(0, max), more: Math.max(0, tags.length - max), all: tags };
}

/** Today in India, as YYYY-MM-DD. */
export function todayIst(now = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

/** The end of a chosen day in India, as the instant a role stops. */
export const endOfDayIst = (iso: string) => new Date(`${iso}T23:59:59+05:30`).toISOString();

const DATE = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, year: "numeric", timeZone: "Asia/Kolkata" });
const DAY = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, timeZone: "Asia/Kolkata" });
const MONTH = new Intl.DateTimeFormat(intlLocale, { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const TIME = new Intl.DateTimeFormat(intlLocale, { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** A calendar date (YYYY-MM-DD) or an instant, as "4 Dec 2026". */
export const fmtDate = (v: string) => DATE.format(new Date(v.length === 10 ? `${v}T12:00:00+05:30` : v));
export const fmtDay = (v: string) => DAY.format(new Date(v.length === 10 ? `${v}T12:00:00+05:30` : v));
export const fmtMonth = (v: string) => MONTH.format(new Date(v));
export const fmtTime = (v: string) => TIME.format(new Date(v));

/** The calendar day (IST) of an instant, as YYYY-MM-DD. */
export const dayOf = (instant: string) => todayIst(new Date(instant));
