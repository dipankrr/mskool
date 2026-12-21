"use client";

import { useState } from "react";

import { Face, Tag } from "@/features/academics/desk/ui";
import type { Tone } from "@/features/fees/desk/ui";
import { intlLocale, monthStyle } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { staffCopy as c } from "./copy";
import { hasLeft } from "./data";

export { Card, CardHead, DeskDialog, Face, Field, NoAccess, PageHead, RowMenu, Seg, Skeleton, Switch, Tag, Tick, btn, inputClass, td, th } from "@/features/academics/desk/ui";
export { Tabs } from "@/features/fees/desk/ui";

/** A staff member's face: their photo, else initials in their own colour. */
export function StaffFace({
  name,
  id,
  photo,
  size = 34,
  className,
}: {
  name: string;
  id: string;
  photo: { id: string; url: string; thumbUrl?: string | null } | null | undefined;
  size?: number;
  className?: string;
}) {
  const src = (size <= 48 ? photo?.thumbUrl : null) ?? photo?.url;
  const [failed, setFailed] = useState<string | null>(null);
  if (src && failed !== src) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        onError={() => setFailed(src)}
        className={cn("flex-none rounded-full bg-neutral-tint object-cover outline outline-1 -outline-offset-1 outline-black/10", className)}
        style={{ width: size, height: size }}
      />
    );
  }
  return <Face name={name} seed={id} size={size} className={className} />;
}

/** Working / On leave / Suspended / Left, as a small tag. */
export function StatusTag({ status, until }: { status: string; until?: string | null }) {
  if (status === "active") return <Tag tone="pos">{c.status.active}</Tag>;
  if (status === "on_leave") return <Tag tone="info">{until ? c.status.leaveUntil(shortDay(until)) : c.status.on_leave}</Tag>;
  if (status === "suspended") return <Tag tone="cau">{c.status.suspended}</Tag>;
  const label = (c.status as Record<string, unknown>)[status];
  return <Tag tone="neu">{typeof label === "string" ? label : c.status.left}</Tag>;
}

const APP_TONE: Record<string, Tone> = { joined: "pos", invited: "cau", not_invited: "neu" };

/** On the app / Code sent / Not invited. Nothing for people who left. */
export function AppTag({ state, status }: { state: "joined" | "invited" | "not_invited"; status: string }) {
  if (hasLeft({ status })) return <span className="text-faint">{c.none}</span>;
  return (
    <Tag tone={APP_TONE[state] ?? "neu"} dot>
      {c.app[state]}
    </Tag>
  );
}

const SHORT = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, timeZone: "UTC" });
function shortDay(iso: string) {
  return SHORT.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
}

/** Download text as a file. */
export function downloadText(fileName: string, text: string, type = "text/csv;charset=utf-8") {
  // A byte-order mark so Excel reads the file as UTF-8.
  const blob = new Blob([`\uFEFF${text}`], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
