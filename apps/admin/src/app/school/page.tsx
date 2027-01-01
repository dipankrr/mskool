"use client";

import type { PlatformModuleKey, PlatformSchoolDetail } from "@repo/contracts";
import { ArrowLeftIcon, CheckIcon, MessageCircleIcon, PhoneIcon } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { Heading, Problem, quietButton, SetupBar, TopBar } from "@/components/parts";
import { trpc } from "@/lib/api";
import { ago, count, dayMonth, dialable, plural, rupees } from "@/lib/format";
import { billedFor, isQuiet, MIN_BILLED } from "@/lib/schools";

const AREAS: Record<PlatformSchoolDetail["steps"][number]["module"], string> = {
  school: "School details", session: "Session and classes", people: "Students and teachers", fees: "Fees", exams: "Exams",
  golive: "Signing in", before: "Before mskool", staffAttendance: "Staff attendance", payroll: "Payroll",
};
const MODULES: Record<PlatformModuleKey, string> = {
  attendance: "Attendance", fees: "Fees", exams: "Exams", homework: "Homework", notices: "Notices",
  timetable: "Timetable", staffAttendance: "Staff attendance", payroll: "Payroll", website: "School website",
};

export default function SchoolPage() {
  // Read in the browser: the page itself is one static file.
  return <Suspense><School /></Suspense>;
}

function School() {
  const id = useSearchParams().get("id") ?? "";
  const ask = trpc.platform.school.useQuery({ schoolId: id });
  const d = ask.data;
  if (ask.error && !d) return <Problem error={ask.error} onRetry={() => void ask.refetch()} />;

  return (
    <div className="mx-auto max-w-[1280px] px-4 pb-16 sm:px-8">
      <TopBar updatedAt={ask.dataUpdatedAt} busy={ask.isFetching} onRefresh={() => void ask.refetch()}>
        <Link href="/" className="inline-flex items-center gap-1.5 font-semibold text-ink-2 hover:text-ink"><ArrowLeftIcon className="size-4" aria-hidden />All schools</Link>
      </TopBar>
      {ask.error && <p role="alert" className="mb-5 text-danger">Couldn&apos;t refresh. These are the figures from before.</p>}
      {d ? <Detail d={d} /> : <div role="status" aria-label="Loading" className="space-y-5"><span className="wait block h-10 w-80" /><span className="wait block h-20" /><span className="wait block h-96" /></div>}
    </div>
  );
}

function Detail({ d }: { d: PlatformSchoolDetail }) {
  const s = d.school;
  const phone = dialable(s.phone);
  const figures: [string, number, string][] = [
    ["Active", s.active, "Every child marked as with the school"],
    ["This session", s.thisSession, "Enrolled in the current session, with or without a section"],
    ["Not in a class", s.notInClass, "Active, but no class or no section this session"],
  ];
  const billed = billedFor(s);
  return (
    <main className="space-y-9">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[30px] leading-tight">{s.name}</h1>
          <p className="mt-1 text-muted">
            {[s.organizationName !== s.name && s.organizationName, s.city, s.sessionName ? `session ${s.sessionName}` : "no session yet", `joined ${ago(s.joinedOn)}`].filter(Boolean).join(" · ")}
          </p>
          <p className={isQuiet(s) ? "font-semibold text-caution" : "text-muted"}>{s.lastActiveAt ? `Staff last active ${ago(s.lastActiveAt)}` : "No staff activity yet"}</p>
        </div>
        {phone ? (
          <div className="flex gap-2">
            <a href={`tel:+${phone}`} className={quietButton}><PhoneIcon className="size-4" aria-hidden />{s.phone}</a>
            <a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer" className={quietButton}><MessageCircleIcon className="size-4" aria-hidden />WhatsApp</a>
          </div>
        ) : <p className="text-muted">No phone number saved</p>}
      </div>

      <section className="flex flex-wrap items-end gap-x-12 gap-y-5">
        <div>
          <h2 className="font-sans text-[14px] font-medium text-ink-2">Studying now</h2>
          <p className="text-[48px] leading-[1.1] font-semibold tracking-tight">{count(s.studying)}</p>
          <p className="text-muted">{billed === 0 ? "Not billed yet" : billed > s.studying ? `Billed for ${MIN_BILLED}, the smallest bill` : `Billed for ${count(billed)}`}</p>
        </div>
        <dl className="flex flex-wrap gap-x-10 gap-y-3 pb-1">
          {figures.map(([label, n, hint]) => (
            <div key={label} title={hint}>
              <dt className="text-muted">{label}</dt>
              <dd className={`text-[22px] leading-tight font-semibold ${label === "Not in a class" && n > 0 ? "text-caution" : ""}`}>{count(n)}</dd>
            </div>
          ))}
          <div><dt className="text-muted">This month</dt><dd className="text-[22px] leading-tight font-semibold">{count(s.addedThisMonth)} added, {count(s.leftThisMonth)} left</dd></div>
        </dl>
      </section>

      {d.feeAlerts.length > 0 && (
        <section role="alert" className="card p-5">
          <Heading title="Fee problems to look into" note="Found by the fee check, which works every total out twice" />
          <ul className="space-y-1.5">{d.feeAlerts.map((a) => <li key={a.id}>{a.message} <span className="text-muted">first seen {ago(a.firstSeenAt)}</span></li>)}</ul>
        </section>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <SetupCard d={d} />
        <div className="space-y-5">
          <section className="card p-5">
            <Heading title="What they use" />
            <ul className="divide-y divide-line">
              {d.modules.map((m) => (
                <li key={m.key} className="flex justify-between py-2"><span>{MODULES[m.key]}</span><span className={m.lastUsedAt ? "text-ink-2" : "text-muted"}>{m.lastUsedAt ? ago(m.lastUsedAt) : "never used"}</span></li>
              ))}
            </ul>
          </section>
          <AttendanceCard d={d} />
          <section className="card p-5">
            <Heading title="Fees" />
            <dl className="divide-y divide-line">
              <Line label="Collected this month" value={rupees(s.collectedThisMonth)} />
              <Line label="Collected today" value={rupees(s.collectedToday)} />
              {d.fees && <Line label="Due up to this month" value={rupees(d.fees.due)} />}
              {d.fees && <Line label="Students who owe" value={`${count(d.fees.studentsWithDue)} of ${count(d.fees.studentsBilled)}`} />}
            </dl>
          </section>
          <section className="card p-5">
            <Heading title="People" />
            <dl className="divide-y divide-line">
              <Line label="Staff with a login" value={`${count(d.staffWithLogin)} of ${count(d.staffTotal)}`} />
              <Line label="Staff active this week" value={count(s.staffActiveWeek)} />
              <Line label="Students whose family has joined" value={`${count(s.familiesJoined)} of ${count(s.active)}`} />
              <Line label="Family logins active this week" value={count(s.familiesActiveWeek)} />
            </dl>
            {d.people.length > 0 && (
              <ul className="mt-4 space-y-2 border-t border-line pt-4">
                {d.people.map((p) => (
                  <li key={p.id} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">{p.name}{p.designation && <span className="text-muted">, {p.designation}</span>}</span>
                    <span className="shrink-0 text-muted">{p.lastSeenAt ? ago(p.lastSeenAt) : "signed out"}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {d.classes.length > 0 && (
            <section className="card p-5">
              <Heading title="Studying, by class" />
              <dl className="divide-y divide-line">{d.classes.map((c) => <Line key={c.id} label={c.name} note={plural(c.sections, "section")} value={count(c.studying)} />)}</dl>
            </section>
          )}
          {(d.principalName || d.email || d.address) && (
            <section className="card space-y-1 p-5">
              <Heading title="Contact" />
              {d.principalName && <p>{d.principalName}, principal</p>}
              {d.email && <p>{d.email}</p>}
              {d.address && <p className="text-muted">{d.address}</p>}
            </section>
          )}
        </div>
      </div>
    </main>
  );
}

function Line({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="flex justify-between gap-4 py-2"><dt>{label}{note && <span className="text-muted">, {note}</span>}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>;
}

function SetupCard({ d }: { d: PlatformSchoolDetail }) {
  const { stuckOn } = d.setup;
  const areas = [...new Set(d.steps.map((s) => s.module))];
  return (
    <section className="card p-5 sm:p-6">
      <Heading title="Setup"><SetupBar setup={d.setup} /></Heading>
      {stuckOn ? (
        <div className="border-b border-line pb-5">
          <p className="text-muted">Stuck on</p>
          <p className="text-[22px] leading-tight font-semibold">{stuckOn.title}</p>
          <p className="mt-0.5">{stuckOn.fact}{stuckOn.holdsUp > 0 && <span className="text-muted">. {stuckOn.holdsUp === 1 ? "1 step waits" : `${stuckOn.holdsUp} steps wait`} for it</span>}</p>
        </div>
      ) : <p className="border-b border-line pb-5">Finished. Nothing is left to do.</p>}
      {areas.map((area) => (
        <div key={area} className="mt-5">
          <h3 className="mb-1 text-[13px] font-semibold text-ink-2">{AREAS[area]}</h3>
          <ul>
            {d.steps.filter((s) => s.module === area).map((s) => {
              const on = s.key === stuckOn?.key;
              const settled = s.state === "done" || s.state === "def";
              return (
                <li key={s.key} className="grid grid-cols-[20px_1fr_auto] gap-x-2.5 py-1.5">
                  {s.state === "done" ? <CheckIcon className="mt-0.5 size-4 text-green" aria-hidden /> : <span aria-hidden className={`mt-1.5 ml-1 size-2 rounded-full ${on ? "bg-green" : "border border-line-strong"}`} />}
                  <span className="min-w-0">
                    <span className={on ? "font-semibold" : settled ? "" : "text-ink-2"}>{s.title}</span>
                    <span className="block text-[13px] text-muted">{s.state === "skip" ? (s.skipReason ?? "No reason given") : s.state === "wait" ? `Waits for ${s.waitsOn}` : s.fact}</span>
                  </span>
                  <span className={`text-[13px] ${on ? "font-semibold text-green-strong" : "text-muted"}`}>
                    {on ? "Stuck here" : { done: "Done", next: "To do", todo: "To do", wait: "Waiting", def: "Default is fine", skip: "Skipped" }[s.state]}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

function AttendanceCard({ d }: { d: PlatformSchoolDetail }) {
  const top = Math.max(d.school.sections, ...d.attendance.map((a) => a.sectionsMarked), 1);
  return (
    <section className="card p-5">
      <Heading title="Attendance, last 14 days" note={d.school.sections ? `Sections marked each day, out of ${d.school.sections}` : "No sections with students yet"} />
      <ol className="mt-4 flex items-end gap-1">
        {d.attendance.map((a, i) => {
          const off = a.dayType === "holiday" || a.dayType === "weekend";
          const say = `${dayMonth(a.date)}: ${off && !a.sectionsMarked ? "day off" : `${a.sectionsMarked} marked`}`;
          return (
            <li key={a.date} title={say} className="group flex-1">
              <span aria-hidden className="flex h-16 items-end justify-center border-b border-line-strong">
                <span className="w-full max-w-4 rounded-t bg-green group-hover:bg-green-strong" style={{ height: `${(a.sectionsMarked / top) * 100}%` }} />
              </span>
              <span aria-hidden className={`mt-1 block text-center text-[12px] tabular-nums ${off ? "text-muted/60" : "text-muted"}`}>{i % 2 === 1 ? Number(a.date.slice(8)) : "\u00a0"}</span>
              <span className="sr-only">{say}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
