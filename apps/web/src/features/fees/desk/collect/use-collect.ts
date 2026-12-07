"use client";

import { useEffect, useState } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";

import { paise } from "../format";
import { dueName, feeMonthOf, isOpen, leftOn, type Summary } from "../student/use-student-fees";
import { sum, type Group, type Item } from "./logic";

const MINUTE = 60 * 1000;

/** What's owed, as the counter shows it: last session first, then each fee month. */
export function buildGroups(data: Summary, today = todayIso()): Group[] {
  const groups: Group[] = [];
  const prev: Item[] = data.previousDues
    .filter((row) => row.status === "unpaid" || row.status === "partial")
    .map((row) => ({
      kind: "prev" as const,
      id: row.id,
      name: row.description?.trim() || "",
      balance: paise(row.amount) - paise(row.paidAmount),
      concession: 0n,
      paid: paise(row.paidAmount),
      dueDate: null,
    }))
    .filter((row) => row.balance > 0n);
  if (prev.length) {
    groups.push({ key: "prev", month: null, items: prev, balance: sum(prev.map((i) => i.balance)), dueDate: null, state: "overdue" });
  }
  const now = today.slice(0, 7);
  const byMonth = new Map<string, Item[]>();
  for (const due of data.dues) {
    if (!isOpen(due)) continue;
    const left = leftOn(due);
    if (left <= 0n) continue;
    const key = feeMonthOf(due);
    byMonth.set(key, [
      ...(byMonth.get(key) ?? []),
      {
        kind: "due",
        id: due.id,
        name: dueName(due),
        balance: left,
        concession: paise(due.concessionAmount) + paise(due.discountAmount),
        paid: paise(due.paidAmount),
        dueDate: due.dueDate,
      },
    ]);
  }
  for (const [month, items] of [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    items.sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? "") || a.name.localeCompare(b.name));
    const dueDate = items.map((i) => i.dueDate ?? "").sort()[0] ?? null;
    // This month counts as due, not overdue, the way the server counts it.
    const state: Group["state"] = month < now ? "overdue" : month === now ? "due" : "ahead";
    groups.push({ key: month, month, items, balance: sum(items.map((i) => i.balance)), dueDate, state });
  }
  return groups;
}

export type Opened = { id: string; name: string; where: string; due: string };

const OPENED_KEY = "mskool.fees.opened.v1";

/** Students opened at the counter today, newest first, kept on this device. */
export function useOpenedToday() {
  const [list, setList] = useState<Opened[]>([]);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(OPENED_KEY) ?? "null") as { day: string; list: Opened[] } | null;
      if (raw?.day === todayIso()) setList(raw.list);
    } catch {
      /* a bad entry just starts the day empty */
    }
  }, []);
  const remember = (entry: Opened) => {
    setList((current) => {
      const next = [entry, ...current.filter((e) => e.id !== entry.id)].slice(0, 6);
      try {
        localStorage.setItem(OPENED_KEY, JSON.stringify({ day: todayIso(), list: next }));
      } catch {
        /* storage full or blocked: the row is a convenience */
      }
      return next;
    });
  };
  return { list, remember };
}

const PRINT_KEY = "mskool.fees.printAfter.v1";

export function usePrintAfter(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(true);
  useEffect(() => {
    setOn(localStorage.getItem(PRINT_KEY) !== "off");
  }, []);
  return [
    on,
    (v: boolean) => {
      setOn(v);
      try {
        localStorage.setItem(PRINT_KEY, v ? "on" : "off");
      } catch {
        /* ignore */
      }
    },
  ];
}

/** The student search: the dues list read, which matches name, admission number and parent's phone. */
export function useStudentSearch(query: string) {
  const { scopeArgs, activeSession } = useActiveContext();
  const [debounced, setDebounced] = useState(query);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(query.trim()), 180);
    return () => clearTimeout(id);
  }, [query]);
  return trpc.fees.dashboard.list.useQuery(
    {
      ...scopeArgs(),
      academicYearId: activeSession?.id ?? "",
      search: debounced,
      show: "all",
      sort: "name",
      page: 1,
      pageSize: 8,
    },
    { enabled: debounced.length >= 2 && Boolean(activeSession?.id), staleTime: MINUTE, placeholderData: (prev) => prev },
  );
}
