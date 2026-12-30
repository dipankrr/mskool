"use client";

import { BriefcaseIcon, CalendarCheckIcon, ClipboardCheckIcon, CoinsIcon, IdCardIcon, NotebookTabsIcon, ReceiptIcon, SearchIcon, UserPlusIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { cn } from "@/lib/utils";

import { AreaIcon, type Hue, type Icon } from "./bits";
import { homeCopy } from "./copy";
import { useBase } from "./data";

const t = homeCopy.actions;
type Action = { key: string; label: string; href: string; icon: Icon; hue: Hue; show: boolean };

/** The jobs done most, each one key away. Only what the person may do. */
export function QuickActions() {
  const router = useRouter();
  const { has } = useBase();
  const all: Action[] = [
    { key: "F", label: t.collect, href: "/fees/collect", icon: ReceiptIcon, hue: "fees", show: has("fee_payment:create") },
    { key: "A", label: t.attendance, href: has("attendance:create") ? "/attendance/mark" : "/attendance", icon: CalendarCheckIcon, hue: "attendance", show: has("attendance:read") },
    { key: "N", label: t.admit, href: "/students/new", icon: UserPlusIcon, hue: "students", show: has("student:create") },
    { key: "M", label: t.marks, href: "/exams", icon: ClipboardCheckIcon, hue: "exams", show: has("marks:create") },
    { key: "P", label: t.idCards, href: "/print/id-cards", icon: IdCardIcon, hue: "neutral", show: has("id_card:print") },
    { key: "S", label: t.staff, href: "/staff?create=1", icon: BriefcaseIcon, hue: "staff", show: has("staff:create") },
  ];
  // Someone whose work is fees gets the fee jobs in the room that leaves.
  const fees: Action[] = [
    { key: "D", label: t.dues, href: "/fees/dues", icon: CoinsIcon, hue: "danger", show: has("fee_report:read") },
    { key: "B", label: t.dayBook, href: "/fees/ledger", icon: NotebookTabsIcon, hue: "fees", show: has("fee_report:read") },
    { key: "R", label: t.receipt, href: "/fees/receipts", icon: SearchIcon, hue: "neutral", show: has("fee_payment:read") },
  ];
  const main = all.filter((a) => a.show);
  const actions = [...main, ...(main.length <= 3 ? fees.filter((a) => a.show) : [])];
  const hrefs = actions.map((a) => `${a.key}${a.href}`).join(" ");

  useEffect(() => {
    const byKey = new Map(hrefs.split(" ").map((k) => [k[0], k.slice(1)]));
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
      if (el?.closest("input, textarea, select, [contenteditable]") || document.querySelector("[role=dialog], [role=menu]")) return;
      const href = byKey.get(e.key.toUpperCase());
      if (href) router.push(href);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hrefs, router]);

  if (actions.length === 0) return null;
  return (
    <nav aria-label={t.label} className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none">
      {actions.map((a, i) => (
        <Link
          key={a.key}
          href={a.href}
          title={`${a.label} (${a.key})`}
          aria-keyshortcuts={a.key}
          className={cn(
            "group relative flex h-[52px] min-w-0 items-center gap-2 rounded-xl px-2.5 text-[13.5px] font-semibold whitespace-nowrap transition-[box-shadow,transform] hover:-translate-y-px motion-reduce:hover:translate-y-0",
            i === 0 && a.key === "F" ? "bg-primary text-white shadow-[inset_0_-1px_0_rgb(0_0_0/0.12)] hover:bg-primary-strong" : "bg-card shadow-card hover:shadow-[0_0_0_1px_var(--line-strong),0_6px_16px_rgb(16_24_40/0.08)]",
          )}
        >
          <AreaIcon icon={a.icon} hue={a.hue} size={30} className={i === 0 && a.key === "F" ? "bg-white/15 text-white" : undefined} />
          <span className="min-w-0 truncate">{a.label}</span>
          <kbd
            className={cn(
              "absolute top-1.5 right-1.5 rounded border px-1 font-sans text-[10px] leading-3.5 font-medium opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100",
              i === 0 && a.key === "F" ? "border-white/20 bg-white/15" : "bg-neutral-tint text-muted-foreground",
            )}
            aria-hidden
          >
            {a.key}
          </kbd>
        </Link>
      ))}
    </nav>
  );
}
