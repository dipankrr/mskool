"use client";

import type { NoticeTag, NoticeThreadRow } from "@repo/contracts";
import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { useCallback, useRef } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { intlLocale, monthStyle } from "@/lib/i18n";
import { trpc } from "@/lib/trpc/client";

import { noticesCopy as t } from "./copy";

type Out = inferRouterOutputs<AppRouter>["notice"];
export type Row = Out["list"]["rows"][number];
export type Detail = Out["get"];
export type Reach = Out["reach"];
export type Options = Out["options"];
export type Thread = NoticeThreadRow;
export type Message = Thread["messages"][number];
export type View = "all" | "mine" | "to_approve" | "scheduled" | "need_answer";
export type Tag = NoticeTag;

/** The branch every call names, and what this person may do in it. */
export function useNoticeScope() {
  const { organizationId, schoolId, has } = useActiveContext();
  return {
    scope: { organizationId, schoolId: schoolId ?? "" },
    enabled: Boolean(schoolId) && has("announcement:read"),
    can: { read: has("announcement:read"), write: has("announcement:create"), approve: has("announcement:publish") },
  };
}

/** What waits for this person. Shared by the list's tabs and the sidebar count. */
export function useNoticeCounts() {
  const { scope, enabled } = useNoticeScope();
  return trpc.notice.counts.useQuery(scope, { enabled, staleTime: 30_000, refetchInterval: 120_000 });
}

/**
 * One id per thing sent, kept while the same words are retried. Changed words
 * are a new message, so they get a new id.
 */
export function useReplyKey() {
  const last = useRef<{ body: string; key: string } | null>(null);
  return useCallback((body: string) => {
    if (last.current?.body !== body) last.current = { body, key: crypto.randomUUID() };
    return last.current.key;
  }, []);
}

const IST = { timeZone: "Asia/Kolkata" } as const;
const CLOCK = new Intl.DateTimeFormat(intlLocale, { hour: "numeric", minute: "2-digit", hour12: true, ...IST });
const DAY = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, ...IST });
const DAY_YEAR = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, year: "numeric", ...IST });
const KEY = new Intl.DateTimeFormat("en-CA", IST);

/** "6:51 pm" today, "28 Dec, 6:51 pm" this year, "28 Dec 2025, 6:51 pm" before. */
export function fmtWhen(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const [day, today] = [KEY.format(at), KEY.format(now)];
  if (day === today) return CLOCK.format(at);
  return `${(day.slice(0, 4) === today.slice(0, 4) ? DAY : DAY_YEAR).format(at)}, ${CLOCK.format(at)}`;
}

/** The parts of "who gets it", families first, each a phrase that stands alone. */
export function whoParts(a: { toFamilies: boolean; toStaff: boolean; wholeSchool: boolean }, labels: readonly string[], max = 4): string[] {
  const families = !a.toFamilies ? [] : a.wholeSchool ? [t.who.wholeSchool] : labels.length > max ? [...labels.slice(0, max - 1), t.who.andMore(labels.length - max + 1)] : [...labels];
  return a.toStaff ? [...families, t.who.staff] : families;
}
