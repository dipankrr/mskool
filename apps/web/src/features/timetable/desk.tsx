"use client";

import { createContext, useContext } from "react";

import { intlLocale } from "@/lib/i18n";

/**
 * WHERE THE PERSON IS in the timetable: the tab, the open class, teacher or
 * day, the selected cell, and the dialog on top. Kept apart from the document
 * so that undo never moves the person around.
 */

export type View = "class" | "teacher" | "school";

export type DeskDialogState =
  | { kind: "timings"; timingId?: string; weekday?: number }
  /** One class's own version of a weekday. */
  | { kind: "ownDay"; ownerId: string; weekday: number }
  | { kind: "together"; sectionIds: string[] }
  | { kind: "separate"; groupId: string }
  | { kind: "clashes" }
  | { kind: "publish" };

export type Desk = {
  view: View;
  setView: (view: View) => void;
  ownerId: string;
  /** Opens a class (by-class tab), and its cell's editor when a key is given. */
  openClass: (ownerId: string, cellKey?: string) => void;
  /** The cell whose editor the class view should open, then clear. */
  openKey: string | null;
  clearOpenKey: () => void;
  staffId: string;
  openTeacher: (staffId: string) => void;
  weekday: number;
  setWeekday: (weekday: number) => void;
  dialog: DeskDialogState | null;
  setDialog: (dialog: DeskDialogState | null) => void;
};

export const DeskContext = createContext<Desk | null>(null);
export function useDesk(): Desk {
  const desk = useContext(DeskContext);
  if (!desk) throw new Error("useDesk needs DeskContext");
  return desk;
}

// ── Clock and week words ───────────────────────────────────────────────────

/** 8:00, 1:25. For a grid, where the half of the day is plain from its place. */
export const clock = (m: number) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")}`;
/** 8:00 am, 1:25 pm. For anything read on its own. */
export const clockAp = (m: number) => `${clock(m)} ${m % 1440 < 720 ? "am" : "pm"}`;
export const clockRange = (a: number, b: number) => `${clock(a)}–${clock(b)}`;

const name = (style: "short" | "long") => {
  const f = new Intl.DateTimeFormat(intlLocale, { weekday: style, timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i))));
};
/** Monday first, as the rules count them. */
export const DAYS = name("short");
export const DAYS_LONG = name("long");

/** "Mon–Fri", "Tue, Thu". */
export function dayNames(days: readonly number[]): string {
  const run = days.length > 2 && days.at(-1)! - days[0]! === days.length - 1;
  return run ? `${DAYS[days[0]!]}–${DAYS[days.at(-1)!]}` : days.map((d) => DAYS[d]).join(", ");
}

// ── Subject colours ────────────────────────────────────────────────────────

const TONES: readonly [tint: string, ink: string][] = [
  ["#E2ECFC", "#1B4F9C"], ["#ECE6FB", "#5B3AA8"], ["#DAF2E9", "#0C5F4E"], ["#FDEADB", "#8F3E06"], ["#FAF0CB", "#6F4E00"], ["#DBF0F7", "#0B586F"],
  ["#FBE4EB", "#95284F"], ["#E8F2D1", "#445D0E"], ["#F7E2F6", "#802C84"], ["#E7EBF1", "#3E4E67"], ["#E0E7FF", "#3730A3"], ["#FFE4DC", "#9A3412"],
];
export const LABEL_TONE = { "--tint": "#EDEFF3", "--ink": "#475467" } as React.CSSProperties;

/** Each subject of the branch gets its own colour, the same in every class: give them all, in a steady order. */
export function subjectTones(subjectIds: readonly string[]): Map<string, React.CSSProperties> {
  return new Map([...new Set(subjectIds)].map((id, i) => {
    const [tint, ink] = TONES[i % TONES.length]!;
    return [id, { "--tint": tint, "--ink": ink } as React.CSSProperties];
  }));
}
