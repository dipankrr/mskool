"use client";

import type { PlatformSchool, PlatformSetup } from "@repo/contracts";
import { ChevronRightIcon, SearchIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { Heading, Mark, MonthColumns, Problem, quietButton, SetupBar, TopBar } from "@/components/parts";
import { trpc } from "@/lib/api";
import { ago, bytes, count, monthShort, plural, rupees, rupeesShort } from "@/lib/format";
import { billedFor, callList, grouped, isQuiet, MIN_BILLED, QUIET_DAYS, setupOf, stops, type Setups, type Sort } from "@/lib/schools";
import { useSetups } from "@/lib/use-setups";

const PAGE = 30;
type Filter = "all" | "setup" | "quiet" | "fees";

export default function SchoolsPage() {
  const overview = trpc.platform.overview.useQuery();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [step, setStep] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const data = overview.data;

  /** What the search and sort leave, in the order shown. Setup is read down this list as far as it is open. */
  const wanted = useMemo(() => {
    const words = search.trim().toLowerCase();
    const matching = (data?.schools ?? []).filter((s) => !words || `${s.name} ${s.organizationName} ${s.city ?? ""}`.toLowerCase().includes(words));
    return grouped(matching, sort).flatMap((g) => g.schools);
  }, [data, search, sort]);
  const open = useMemo(() => wanted.slice(0, limit), [wanted, limit]);
  const { setups, refresh } = useSetups(useMemo(() => open.map((s) => s.id), [open]));

  if (overview.error && !data) return <Problem error={overview.error} onRetry={() => void overview.refetch()} />;

  const all = data?.schools ?? [];
  const read = open.filter((s) => setups[s.id]).length;
  const inSetup = open.filter((s) => setupOf(setups, s.id)?.stuckOn);
  const shown =
    step !== null ? open.filter((s) => setupOf(setups, s.id)?.stuckOn?.key === step)
    : filter === "setup" ? inSetup
    : filter === "quiet" ? wanted.filter((s) => isQuiet(s)).slice(0, limit)
    : filter === "fees" ? wanted.filter((s) => s.feeAlerts > 0).slice(0, limit)
    : open;
  const pick = (next: Filter) => {
    setFilter(next);
    setStep(null);
  };
  const filters: [Filter, string, number][] = [
    ["all", "All", wanted.length],
    ["setup", "Setting up", inSetup.length],
    ["quiet", "Quiet", wanted.filter((s) => isQuiet(s)).length],
    ["fees", "Fee problems", wanted.filter((s) => s.feeAlerts > 0).length],
  ];

  return (
    <div className="mx-auto max-w-[1280px] px-4 pb-16 sm:px-8">
      <TopBar
        updatedAt={overview.dataUpdatedAt}
        busy={overview.isFetching}
        onRefresh={() => {
          void overview.refetch();
          void refresh();
        }}
      >
        <Mark />
      </TopBar>
      {overview.error && <p role="alert" className="mb-5 text-danger">Couldn&apos;t refresh. These are the figures from before.</p>}

      <main className="space-y-10">
        <Totals schools={data ? all : null} month={data?.collectedThisMonth} today={data?.collectedToday} />

        <div className="grid gap-5 lg:grid-cols-2">
          <StopsCard
            schools={open}
            setups={setups}
            read={read}
            of={all.length}
            loading={!data}
            step={step}
            onStep={(key) => {
              setStep(key === step ? null : key);
              setFilter("all");
            }}
          />
          <CallCard schools={all} setups={setups} loading={!data} />
        </div>

        <section>
          <Heading title="Schools">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative">
                <span className="sr-only">Find a school</span>
                <SearchIcon className="absolute top-2.5 left-3 size-4 text-muted" aria-hidden />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setLimit(PAGE);
                  }}
                  placeholder="Find a school or town"
                  className="h-9 w-56 rounded-lg border border-line-strong bg-card pr-3 pl-9 outline-none focus:border-green focus:ring-3 focus:ring-green/15"
                />
              </label>
              <label>
                <span className="sr-only">Order</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-9 rounded-lg border border-line-strong bg-card px-2.5 font-medium text-ink-2">
                  <option value="newest">Newest first</option>
                  <option value="students">Most students first</option>
                  <option value="quiet">Quiet longest first</option>
                </select>
              </label>
            </div>
          </Heading>

          <div className="mb-3 flex flex-wrap items-center gap-1" role="group" aria-label="Show">
            {filters.map(([key, label, n]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key && step === null}
                onClick={() => pick(key)}
                className="h-8 rounded-lg px-3 font-medium text-muted hover:text-ink aria-pressed:bg-ink aria-pressed:text-white"
              >
                {label} <span className="tabular-nums opacity-75">{data ? count(n) : ""}</span>
              </button>
            ))}
            {step !== null && (
              <button type="button" onClick={() => setStep(null)} className="flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 font-medium text-white">
                Stuck on {stops(open, setups).find((s) => s.key === step)?.title} <XIcon className="size-3.5" aria-label="Clear" />
              </button>
            )}
          </div>

          <SchoolTable schools={shown} sort={sort} setups={setups} loading={!data} />
          {data && shown.length === 0 && (
            <p className="card mt-3 p-8 text-center text-muted">
              {all.length === 0 ? "No schools yet. Add the first one with pnpm db:provision." : search ? `No school matches “${search}”.` : read < open.length && (filter === "setup" || step) ? "Still reading setup." : "No school here."}
            </p>
          )}
          {wanted.length > limit && (
            <button type="button" className={`${quietButton} mt-4`} onClick={() => setLimit((n) => n + PAGE)}>
              Show {Math.min(PAGE, wanted.length - limit)} more of {count(wanted.length)}
            </button>
          )}
        </section>

        {data && (
          <div className="grid gap-5 lg:grid-cols-2">
            <MonthColumns
              title="Fees collected"
              note="All schools, by the date paid, less refunds"
              data={data.months.map((m) => ({ label: monthShort(m.month), value: Math.max(0, Number(m.collected)), short: rupeesShort(m.collected), full: rupees(m.collected) }))}
            />
            <MonthColumns
              title="Students added"
              note="All schools, by the day they were put on mskool"
              data={data.months.map((m) => ({ label: monthShort(m.month), value: m.studentsAdded, short: count(m.studentsAdded), full: plural(m.studentsAdded, "student") }))}
            />
          </div>
        )}

        {data && (
          <p className="text-[13px] text-muted">
            Server and database are answering. The database holds {bytes(data.databaseBytes)}.{" "}
            {data.failedPushesWeek === 0 ? "No phone alerts failed in the last 7 days." : `${plural(data.failedPushesWeek, "phone alert")} failed in the last 7 days.`}
          </p>
        )}
      </main>
    </div>
  );
}

function Totals({ schools, month, today }: { schools: PlatformSchool[] | null; month?: string; today?: string }) {
  const sum = (of: (s: PlatformSchool) => number) => (schools ?? []).reduce((n, s) => n + of(s), 0);
  const orgs = new Set(schools?.map((s) => s.organizationId)).size;
  const facts: [string, string, string?][] = schools
    ? [
        ["Active", count(sum((s) => s.active)), "Every child marked as with a school"],
        ["This session", count(sum((s) => s.thisSession)), "Enrolled in the current session, with or without a section"],
        ["Not in a class", count(sum((s) => s.notInClass)), "Active, but no class or no section this session"],
        ["Billed for", count(sum(billedFor)), `Studying now, or ${MIN_BILLED} for a smaller school`],
      ]
    : [];
  return (
    <section className="grid gap-x-12 gap-y-8 lg:grid-cols-[auto_1fr_auto]">
      <div>
        <h1 className="font-sans text-[14px] font-medium text-ink-2">Students studying now</h1>
        {schools ? <p className="text-[56px] leading-[1.1] font-semibold tracking-tight">{count(sum((s) => s.studying))}</p> : <span className="wait mt-2 block h-12 w-40" />}
        {schools && <p className="text-muted">in {plural(schools.length, "school")}, {plural(orgs, "organization")}</p>}
      </div>
      <dl className="grid grid-cols-2 content-center gap-x-8 gap-y-4 sm:grid-cols-4 lg:border-l lg:border-line lg:pl-12">
        {facts.map(([label, value, hint]) => (
          <div key={label} title={hint}>
            <dt className="text-muted">{label}</dt>
            <dd className="text-[22px] leading-tight font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {schools && (
        <dl className="content-center lg:border-l lg:border-line lg:pl-12">
          <dt className="text-muted">Fees collected this month</dt>
          <dd className="text-[22px] leading-tight font-semibold">{rupees(month ?? "0")}</dd>
          <dd className="text-muted">{rupees(today ?? "0")} today</dd>
        </dl>
      )}
    </section>
  );
}

function StopsCard({ schools, setups, read, of, loading, step, onStep }: {
  schools: PlatformSchool[]; setups: Setups; read: number; of: number; loading: boolean; step: string | null; onStep: (key: string) => void;
}) {
  const list = stops(schools, setups);
  const top = list[0]?.schools.length ?? 1;
  const [more, setMore] = useState(false);
  const reading = read < schools.length;
  return (
    <section className="card p-5">
      <Heading title="Where setup is stuck" note={loading ? "Reading the schools" : reading ? `Reading setup, ${read} of ${schools.length}` : read < of ? `The first ${count(read)} of ${count(of)} schools, as listed below` : "The step holding each school up"} />
      {list.length === 0 ? (
        loading || reading ? <Waiting rows={4} /> : <p className="py-4 text-muted">Every school has finished setting up.</p>
      ) : (
        <ul className="-mx-2">
          {(more ? list : list.slice(0, 6)).map((s) => (
            <li key={s.key}>
              <button type="button" aria-pressed={step === s.key} onClick={() => onStep(s.key)} className="grid w-full grid-cols-[1fr_96px_auto] items-center gap-x-4 rounded-lg px-2 py-2 text-left hover:bg-sunk aria-pressed:bg-sunk">
                <span className="min-w-0">
                  <span className="block font-medium">{s.title}</span>
                  <span className="block truncate text-[13px] text-muted">{s.schools.map((x) => x.name).join(", ")}</span>
                </span>
                <span aria-hidden><span className="block h-2 rounded-r bg-green" style={{ width: `${(s.schools.length / top) * 100}%` }} /></span>
                <span className="w-6 text-right font-semibold tabular-nums">{s.schools.length}<span className="sr-only"> schools</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.length > 6 && <button type="button" className="mt-2 font-semibold text-green-strong hover:underline" onClick={() => setMore(!more)}>{more ? "Show fewer" : `Show all ${list.length} steps`}</button>}
    </section>
  );
}

function CallCard({ schools, setups, loading }: { schools: PlatformSchool[]; setups: Setups; loading: boolean }) {
  const list = callList(schools, setups);
  return (
    <section className="card p-5">
      <Heading title="Who to call" note={`Fee problems, and schools with no staff activity for ${QUIET_DAYS} days`} />
      {loading ? <Waiting rows={4} /> : list.length === 0 ? <p className="py-4 text-muted">Nobody. Every school has been active this week.</p> : (
        <ul className="-mx-2">
          {list.slice(0, 6).map(({ school, why, detail }) => (
            <li key={school.id}>
              <Link href={`/school?id=${school.id}`} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 rounded-lg px-2 py-2 hover:bg-sunk">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{school.name}</span>
                  <span className="block truncate text-[13px] text-muted">{detail}</span>
                </span>
                <span className={`text-[13px] font-semibold ${why === "Fee problem" ? "text-danger" : "text-caution"}`}>{why}</span>
                <ChevronRightIcon className="size-4 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {list.length > 6 && <p className="mt-2 text-[13px] text-muted">And {plural(list.length - 6, "more school")}. Use Quiet or Fee problems below.</p>}
    </section>
  );
}

const cell = "px-3 py-3 text-right tabular-nums whitespace-nowrap";

function SchoolTable({ schools, sort, setups, loading }: { schools: PlatformSchool[]; sort: Sort; setups: Setups; loading: boolean }) {
  if (loading) return <div className="card p-5"><Waiting rows={6} /></div>;
  if (schools.length === 0) return null;
  const heads = ["Studying now", "Active", "This session", "Not in a class", "Attendance today", "Fees this month", "Last active"];
  return (
    <>
    <SchoolList schools={schools} sort={sort} setups={setups} />
    <div className="card hidden overflow-x-auto md:block">
      <table className="w-full min-w-[1080px] border-collapse">
        <thead>
          <tr className="border-b border-line text-[13px] text-muted">
            <th scope="col" className="py-2.5 pr-3 pl-5 text-left font-medium">School</th>
            <th scope="col" className="px-3 py-2.5 text-left font-medium">Setup</th>
            {heads.map((h) => <th key={h} scope="col" className="px-3 py-2.5 text-right font-medium whitespace-nowrap last:pr-5">{h}</th>)}
          </tr>
        </thead>
        {grouped(schools, sort).map((g) => (
          <tbody key={g.id} className="border-b border-line last:border-0">
            <tr>
              <th scope="rowgroup" colSpan={9} className="px-5 pt-4 pb-1 text-left text-[13px] font-semibold text-ink-2">
                {g.name}
                <span className="font-normal text-muted">
                  {g.schools.length > 1 && `, ${g.schools.length} schools, ${count(g.studying)} studying`}
                  {g.billed > 0 && `, billed for ${count(g.billed)}`}
                </span>
              </th>
            </tr>
            {g.schools.map((s) => <SchoolRow key={s.id} school={s} setup={setups[s.id]} />)}
          </tbody>
        ))}
      </table>
    </div>
    </>
  );
}

/** The same schools on a phone: setup, students and last activity; the rest is a tap away. */
function SchoolList({ schools, sort, setups }: { schools: PlatformSchool[]; sort: Sort; setups: Setups }) {
  return (
    <div className="space-y-5 md:hidden">
      {grouped(schools, sort).map((g) => (
        <section key={g.id}>
          <h3 className="mb-1.5 text-[13px] font-semibold text-ink-2">
            {g.name}
            {g.billed > 0 && <span className="font-normal text-muted">, billed for {count(g.billed)}</span>}
          </h3>
          <ul className="card divide-y divide-line">
            {g.schools.map((s) => {
              const setup = setups[s.id];
              return (
                <li key={s.id}>
                  <Link href={`/school?id=${s.id}`} className="block p-4 active:bg-sunk">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-semibold">{s.name}</span>
                      <span className="shrink-0"><b className="text-[17px] font-semibold tabular-nums">{count(s.studying)}</b> studying</span>
                    </span>
                    <span className="mt-1 flex justify-between gap-3 text-[13px] text-muted">
                      <span className={isQuiet(s) ? "font-semibold text-caution" : ""}>{s.lastActiveAt ? `Active ${ago(s.lastActiveAt)}` : "Never active"}</span>
                      {s.notInClass > 0 && <span>{count(s.notInClass)} not in a class</span>}
                    </span>
                    <span className="mt-2.5 block">
                      {setup === undefined ? <span className="wait block h-5 w-40" /> : setup === "failed" ? <span className="text-muted">Couldn&apos;t read setup</span> : (
                        <>
                          <SetupBar setup={setup} />
                          <span className="block text-[13px]">{setup.stuckOn ? <>Stuck on <b className="font-semibold">{setup.stuckOn.title}</b></> : "Finished"}</span>
                        </>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function SchoolRow({ school: s, setup }: { school: PlatformSchool; setup: PlatformSetup | "failed" | undefined }) {
  const quiet = isQuiet(s);
  const off = s.dayType === "holiday" || s.dayType === "weekend";
  return (
    <tr className="relative hover:bg-sunk">
      <th scope="row" className="w-[260px] py-3 pr-3 pl-5 text-left font-normal">
        <Link href={`/school?id=${s.id}`} className="block font-semibold after:absolute after:inset-0">{s.name}</Link>
        <span className="block truncate text-[13px] text-muted">{[s.city, `joined ${ago(s.joinedOn)}`].filter(Boolean).join(", ")}</span>
      </th>
      <td className="max-w-[270px] px-3 py-3">
        {setup === undefined ? <span className="wait block h-8 w-44" /> : setup === "failed" ? <span className="text-muted">Couldn&apos;t read setup</span> : (
          <>
            <SetupBar setup={setup} />
            <span className="block truncate text-[13px]" title={setup.stuckOn?.fact}>{setup.stuckOn ? <>Stuck on <b className="font-semibold">{setup.stuckOn.title}</b></> : "Finished"}</span>
          </>
        )}
      </td>
      <td className={`${cell} text-[17px] font-semibold`}>{count(s.studying)}</td>
      <td className={cell}>{count(s.active)}</td>
      <td className={cell}>{count(s.thisSession)}</td>
      <td className={`${cell} ${s.notInClass > 0 ? "font-semibold text-caution" : ""}`}>{count(s.notInClass)}</td>
      <td className={cell}>{s.sections === 0 ? <span className="text-muted">No sections</span> : off && s.sectionsMarkedToday === 0 ? <span className="text-muted">{s.dayType === "holiday" ? "Holiday" : "Day off"}</span> : `${Math.min(s.sectionsMarkedToday, s.sections)} of ${s.sections}`}</td>
      <td className={cell}>{rupees(s.collectedThisMonth)}</td>
      <td className={`${cell} pr-5 ${quiet ? "font-semibold text-caution" : ""}`}>{s.lastActiveAt ? ago(s.lastActiveAt) : "never"}</td>
    </tr>
  );
}

function Waiting({ rows }: { rows: number }) {
  return <div className="space-y-3 py-1" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <span key={i} className="wait block h-9" />)}</div>;
}
