"use client";

import Link from "next/link";
import type { PlatformSetup } from "@repo/contracts";
import { RefreshCwIcon } from "lucide-react";
import Image from "next/image";
import { useEffect } from "react";

import icon from "@/app/icon.svg";
import { problemOf, signOut } from "@/lib/api";
import { clock } from "@/lib/format";

export const quietButton = "inline-flex h-9 items-center gap-2 rounded-lg border border-line-strong bg-card px-3 text-[13.5px] font-semibold text-ink-2 hover:bg-sunk disabled:opacity-60";

export function Mark() {
  return (
    <span className="flex items-center gap-2.5 font-heading text-[17px] font-semibold">
      <Image src={icon} alt="" width={28} height={28} className="rounded-[7px]" unoptimized />
      mskool
    </span>
  );
}

export function TopBar({ updatedAt, busy, onRefresh, children }: { updatedAt: number; busy: boolean; onRefresh: () => void; children: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-5 pb-7">
      {children}
      <div className="ml-auto flex items-center gap-2">
        {updatedAt > 0 && <span className="mr-1 hidden text-[13px] text-muted sm:inline">Updated {clock(updatedAt)}</span>}
        <button type="button" className={quietButton} onClick={onRefresh} disabled={busy}>
          <RefreshCwIcon className={`size-3.5 ${busy ? "animate-spin" : ""}`} aria-hidden />
          Refresh
        </button>
        <button type="button" className={quietButton} onClick={() => void signOut()}>Sign out</button>
      </div>
    </header>
  );
}

/** A read that failed. Signed out goes to sign-in; the others say what to do. */
export function Problem({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const problem = problemOf(error);
  useEffect(() => {
    if (problem === "signedOut") window.location.replace("/login");
  }, [problem]);
  if (problem === "signedOut") return null;
  const say = {
    notOwner: ["This login can't open this page", "It works only for the person who runs mskool. Sign out, then use that login."],
    missing: ["No such school", "It isn't on mskool, or it has been closed."],
    noAnswer: ["mskool isn't answering", "The server may be down or starting up. Nothing is wrong with the schools' records."],
  }[problem];
  return (
    <div role="alert" className="card mx-auto mt-16 max-w-[440px] p-7">
      <h1 className="text-[20px]">{say[0]}</h1>
      <p className="mt-1.5 text-muted">{say[1]}</p>
      <div className="mt-5 flex gap-2">
        {problem === "noAnswer" && <button type="button" className={quietButton} onClick={onRetry}>Try again</button>}
        {problem === "missing" && <Link href="/" className={quietButton}>All schools</Link>}
        {problem === "notOwner" && <button type="button" className={quietButton} onClick={() => void signOut()}>Sign out</button>}
      </div>
    </div>
  );
}

export function SetupBar({ setup }: { setup: Pick<PlatformSetup, "done" | "total"> }) {
  const share = setup.total ? Math.round((setup.done / setup.total) * 100) : 0;
  return (
    <span className="flex items-center gap-2.5">
      <span className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-green-track" aria-hidden>
        <span className="block h-full rounded-full bg-green" style={{ width: `${share}%` }} />
      </span>
      <span className="text-[13px] whitespace-nowrap text-muted tabular-nums">{setup.done} of {setup.total}</span>
    </span>
  );
}

export function Heading({ title, note, children }: { title: string; note?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div>
        <h2 className="text-[18px] leading-snug">{title}</h2>
        {note && <p className="text-[13px] text-muted">{note}</p>}
      </div>
      {children}
    </div>
  );
}

/** One number a month. Every column carries its value, so it needs no axis. */
export function MonthColumns({ title, note, data }: { title: string; note: string; data: { label: string; value: number; short: string; full: string }[] }) {
  const top = Math.max(...data.map((d) => d.value), 1);
  return (
    <section className="card p-5">
      <Heading title={title} note={note} />
      <ol className="mt-5 flex items-end gap-2">
        {data.map((d) => (
          <li key={d.label} className="group flex flex-1 flex-col items-center" title={`${d.label}: ${d.full}`}>
            <span className="text-[13px] text-ink-2 tabular-nums" aria-hidden>{d.short}</span>
            <span className="mt-1.5 flex h-28 w-full items-end justify-center border-b border-line-strong" aria-hidden>
              <span className="w-6 rounded-t bg-green group-hover:bg-green-strong" style={{ height: d.value > 0 ? `${Math.max(2, (d.value / top) * 100)}%` : 0 }} />
            </span>
            <span className="mt-1.5 text-[13px] text-muted" aria-hidden>{d.label}</span>
            <span className="sr-only">{d.label}: {d.full}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
