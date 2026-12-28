import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { addDays, isoOf } from "./days";

/** The family notice board's rules, pure. */

export type NoticePage = inferRouterOutputs<AppRouter>["portalNotice"]["list"];
export type NoticeRow = NoticePage["rows"][number];
export type NoticeTag = NoticeRow["tag"];
export type Notice = inferRouterOutputs<AppRouter>["portalNotice"]["get"];

/** The contract's limit; `@repo/contracts` itself can't run on the phone. */
export const REPLY_MAX = 1000;

/** One across, then two side by side: the board is the same shape however long the list is. */
export const ON_BOARD = 3;

const TAG_ORDER: readonly NoticeTag[] = ["general", "academics", "exams", "fees", "events", "holidays", "meetings", "sports", "transport"];

/** The choice of tags, always in the same order, however the server found them. */
export const inOrder = (tags: readonly NoticeTag[]): NoticeTag[] => [...tags].sort((a, b) => TAG_ORDER.indexOf(a) - TAG_ORDER.indexOf(b));

/** Pages end to end. A notice sent while the list was open pushes one row onto the next page, so each shows once. */
export function rowsOf(pages: readonly NoticePage[]): NoticeRow[] {
  const byId = new Map<string, NoticeRow>();
  for (const row of pages.flatMap((p) => p.rows)) if (!byId.has(row.id)) byId.set(row.id, row);
  return [...byId.values()];
}

/** The newest on the board, the rest below it by month ("2026-12"). */
export function arrange(rows: readonly NoticeRow[]): { board: NoticeRow[]; months: { month: string; rows: NoticeRow[] }[] } {
  const months: { month: string; rows: NoticeRow[] }[] = [];
  for (const row of rows.slice(ON_BOARD)) {
    const month = isoOf(new Date(row.at)).slice(0, 7);
    const last = months.at(-1);
    if (last?.month === month) last.rows.push(row);
    else months.push({ month, rows: [row] });
  }
  return { board: rows.slice(0, ON_BOARD), months };
}

const HOME_DAYS = 3;

/** The one notice Home may name: the newest, from the last few days, until it is opened or the board is visited. */
export function noticeForHome(rows: readonly NoticeRow[], visits: { seen: string | null; opened: readonly string[] }, now: Date): NoticeRow | null {
  const newest = rows[0];
  if (!newest || visits.opened.includes(newest.id) || isAfter(newest.at, visits.seen)) return null;
  return isoOf(new Date(newest.at)) > addDays(isoOf(now), -HOME_DAYS) ? newest : null;
}

/** The board was visited at or after this notice. */
function isAfter(at: string, seen: string | null): boolean {
  return seen !== null && new Date(at).getTime() <= new Date(seen).getTime();
}

/** Came since the last visit. The first visit ever has nothing to compare with, so nothing is new. */
export function isFresh(at: string, seen: string | null): boolean {
  return seen !== null && !isAfter(at, seen);
}

export type TextPart = { text: string; href: string | null };

const MOBILE = "(?:\\+?91[ -]?|0)?[6-9]\\d(?:[ -]?\\d){8}";
/** With its area code: "033 2456 7890". */
const LANDLINE = "0[1-8]\\d{1,3}[ -]?\\d{2,4}[ -]?\\d{4}";
const LINK = new RegExp(`https?://\\S+|www\\.\\S+|[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+|${MOBILE}|${LANDLINE}`, "gi");

function hrefOf(found: string): string {
  if (/^https?:/i.test(found)) return found;
  if (/^www\./i.test(found)) return `https://${found}`;
  if (found.includes("@")) return `mailto:${found}`;
  const digits = found.replace(/\D/g, "");
  return `tel:${digits.length === 12 ? "+" : ""}${digits}`;
}

/** What someone typed, cut where a web address, an email or a phone number can be tapped. */
export function linkParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let from = 0;
  const add = (part: string, href: string | null) => {
    if (!part) return;
    const last = parts.at(-1);
    if (href === null && last?.href === null) last.text += part;
    else parts.push({ text: part, href });
  };
  for (const match of text.matchAll(LINK)) {
    // The full stop after an address belongs to the sentence.
    const found = match[0].replace(/[.,;:!?)\]'"।]+$/, "");
    const start = match.index;
    // Part of a longer number is not a phone number.
    if (/^[+\d]/.test(found) && (/\d$/.test(text.slice(0, start)) || /^\d/.test(text.slice(start + found.length)))) continue;
    add(text.slice(from, start), null);
    add(found, hrefOf(found));
    from = start + found.length;
  }
  add(text.slice(from), null);
  return parts;
}
