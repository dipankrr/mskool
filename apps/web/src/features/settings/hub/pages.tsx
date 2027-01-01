"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import { ChevronRightIcon, ImageIcon, SearchIcon, TriangleAlertIcon, UserIcon, XIcon } from "lucide-react";
import Link from "@/components/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { SchoolLogo } from "@/components/school-logo";
import { NoAccess } from "@/features/academics/desk/ui";
import { currentSchoolRule } from "@/features/fees/desk/setup/use-setup";
import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { hubCopy as t } from "./copy";
import { INDEX, SECTIONS, SECTION_BODY, type SectionId } from "./sections";
import { GroupHead, HUE, Tile } from "./ui";

const card = "overflow-hidden rounded-2xl bg-card shadow-[0_0_0_1px_var(--color-border),0_1px_2px_rgb(16_24_40/0.04)]";
const rowLink = "flex min-h-[58px] w-full items-center gap-3.5 px-[18px] py-2.5 text-left transition-colors hover:bg-[#F8FAF9] [&+&]:border-t [&+&]:border-border";

/** Only people who can change something here see Settings. */
function useCanSee() {
  const { has } = useActiveContext();
  return has("school:read");
}

/** What is missing that shows on paper or on a phone: the school's logo, a late fee, the check-in place. */
function useNeeds() {
  const { scopeArgs, has, schoolId, schools } = useActiveContext();
  const on = Boolean(schoolId);
  const school = schools.find((s) => s.id === schoolId);
  const rules = trpc.fees.structure.listLateFeeRules.useQuery(scopeArgs(), { enabled: on && has("fee_structure:update") });
  const staff = trpc.staffAttendance.settings.page.useQuery(scopeArgs(), { enabled: on && has("staff_attendance:manage"), retry: false });
  const out: { id: string; section: SectionId; label: string; value: string }[] = [];
  if (school && !school.logo && has("school:update")) out.push({ id: "logo", section: "school", label: t.rows.logo, value: t.rows.notAdded });
  if (rules.data && !currentSchoolRule(rules.data)) out.push({ id: "lateFee", section: "fees", label: t.rows.lateFee, value: t.notSet });
  if (staff.data && staff.data.checkIn.way !== "off" && !staff.data.checkIn.place) out.push({ id: "place", section: "staff", label: t.rows.place, value: t.notSet });
  return out;
}

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9\u0980-\u09ff%]+/g, " ")}`;

function Mark({ text, q }: { text: string; q: string }) {
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[3px] bg-[#FDEFC2] px-px text-inherit">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/**
 * SETTINGS HOME (ADR-098). What needs a look, you, then the ten sections.
 * Typing in the search shows matching settings instead. Mockup: settings-v2.html.
 */
export function SettingsHomePage() {
  const { schools, schoolId } = useActiveContext();
  const canSee = useCanSee();
  const needs = useNeeds();
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const school = schools.find((s) => s.id === schoolId);
  const branch = branchTitle(schools, schoolId);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = ["INPUT", "TEXTAREA"].includes((document.activeElement?.tagName ?? "").toUpperCase());
      if (e.key === "/" && !typing) {
        e.preventDefault();
        input.current?.focus();
      }
      if (e.key === "Escape" && document.activeElement === input.current) setQ("");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const query = q.trim().toLowerCase();
  const hits = useMemo(() => {
    if (!query) return [];
    const needle = ` ${query.replace(/[^a-z0-9\u0980-\u09ff%]+/g, " ")}`;
    return INDEX.filter((x) => norm(`${x.label} ${x.kw}`).includes(needle));
  }, [query]);

  if (!canSee) return <NoAccess />;

  return (
    <div className="mx-auto max-w-[1040px] pb-16">
      <div className="mt-2 mb-[18px] flex items-center gap-4">
        <SchoolLogo
          url={school?.logo?.url}
          className="size-14 rounded-2xl p-1"
          fallback={
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-card text-faint shadow-[inset_0_0_0_1.5px_#D0D5DD]">
              <ImageIcon className="size-6" />
            </span>
          }
        />
        <div>
          <h1 className="font-heading text-[30px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1 text-muted-foreground">{branch}</p>
        </div>
      </div>

      <label className="mb-5 flex h-12 items-center gap-2.5 rounded-[14px] bg-card pr-2 pl-4 text-muted-foreground shadow-[0_0_0_1px_var(--color-border),0_1px_2px_rgb(16_24_40/0.04)] focus-within:shadow-[0_0_0_1px_var(--color-primary),0_0_0_4px_rgb(15_122_68/0.12)]">
        <SearchIcon className="size-[18px]" />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t.searchPlaceholder}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-faint"
          aria-label={t.searchPlaceholder}
        />
        {q ? (
          <button type="button" className="grid size-8 place-items-center rounded-[9px] hover:bg-sunk" onClick={() => setQ("")} aria-label={t.close}>
            <XIcon className="size-4" />
          </button>
        ) : (
          <kbd className="rounded-[5px] bg-sunk px-1.5 font-sans text-[11px] leading-5 font-semibold text-muted-foreground shadow-[inset_0_0_0_1px_var(--color-border)]">/</kbd>
        )}
      </label>

      {query ? (
        hits.length ? (
          <>
            <GroupHead>{t.searchCount(hits.length)}</GroupHead>
            <div className={card}>
              {hits.map((h) => {
                const s = SECTIONS.find((x) => x.id === h.section);
                return (
                  <Link key={h.id} href={`/settings/${h.section}?row=${h.id}`} className={rowLink}>
                    {s ? <Tile icon={s.icon} hue={s.hue} size="sm" /> : <Tile icon={UserIcon} hue="school" size="sm" />}
                    <div className="min-w-0 flex-1">
                      <div className="text-[14.5px] font-semibold">
                        <Mark text={h.label} q={query} />
                      </div>
                      <div className="text-[12.5px] text-muted-foreground">{t.sections[h.section].title}</div>
                    </div>
                    <ChevronRightIcon className="size-4 text-faint" />
                  </Link>
                );
              })}
            </div>
          </>
        ) : (
          <div className="py-12 text-center text-muted-foreground">
            <b className="mb-1 block text-[15px] text-foreground">{t.searchNone(q.trim())}</b>
            {t.searchNoneHint}
          </div>
        )
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_300px] items-start gap-6">
          <div>
            {needs.length ? (
              <div className="mb-1.5 overflow-hidden rounded-2xl bg-caution-tint shadow-[inset_0_0_0_1px_#FEDF89]">
                <div className="flex items-center gap-3 px-4 pt-3.5 pb-2">
                  <span className="grid size-8 place-items-center rounded-[10px] bg-[#FEF0C7] text-caution">
                    <TriangleAlertIcon className="size-4" />
                  </span>
                  <div>
                    <b className="block text-[15px] font-semibold">{t.needTitle(needs.length)}</b>
                    <small className="text-[13px] text-[#93370D]">{t.needSub}</small>
                  </div>
                </div>
                {needs.map((n) => (
                  <Link key={n.id} href={`/settings/${n.section}?row=${n.id}`} className="flex min-h-[46px] items-center gap-2.5 border-t border-[#FCEBB6] py-1.5 pr-4 pl-[60px] font-medium hover:bg-[#FFF4D6]">
                    <span className="flex-1 text-[14.5px]">{n.label}</span>
                    <span className="text-[13px] font-semibold text-caution">{n.value}</span>
                    <ChevronRightIcon className="size-4 text-[#D6A24C]" />
                  </Link>
                ))}
              </div>
            ) : null}

            <GroupHead>{t.me}</GroupHead>
            <div className={card}>
              <Link href="/settings/me" className={cn(rowLink, "py-3.5")}>
                <span className="grid size-11 place-items-center rounded-full bg-[#DCEFE3] text-[#0B5C33]">
                  <UserIcon className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <b className="block text-[15px] font-semibold">{t.sections.me.title}</b>
                  <small className="text-[13px] text-muted-foreground">{t.meSub}</small>
                </div>
                <ChevronRightIcon className="size-4 text-faint" />
              </Link>
            </div>

            <GroupHead>{t.school}</GroupHead>
            <div className={card}>
              {SECTIONS.map((s) => (
                <Link key={s.id} href={`/settings/${s.id}`} className={rowLink}>
                  <Tile icon={s.icon} hue={s.hue} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[14.5px] font-semibold">{t.sections[s.id].title}</div>
                    <div className="mt-px text-[13px] text-muted-foreground">{t.sections[s.id].sum}</div>
                  </div>
                  {needs.some((n) => n.section === s.id) ? <span className="size-2 rounded-full bg-[#F5B54A]" /> : null}
                  <ChevronRightIcon className="size-4 text-faint" />
                </Link>
              ))}
            </div>
          </div>

          <aside>
            <GroupHead>{t.goodToKnow}</GroupHead>
            <div className={cn(card, "px-4 py-3.5 text-[13px] leading-relaxed text-muted-foreground")}>
              <p>{t.tipBranch}</p>
              <p className="mt-3">{t.tipWork}</p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

/** One section: the sections down the left, its rows on the right. `?row=` lights one up. */
export function SettingsSectionPage({ id }: { id: string }) {
  const canSee = useCanSee();
  const params = useSearchParams();
  const row = params.get("row");
  const needs = useNeeds();
  const known = id === "me" || SECTIONS.some((s) => s.id === id);

  useEffect(() => {
    if (!row) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      const el = document.getElementById(`row-${row}`);
      tries += 1;
      if (el || tries > 30) window.clearInterval(timer);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.animate([{ background: "#FEF0C7" }, { background: "#FEF0C7", offset: 0.3 }, { background: "transparent" }], { duration: 1800 });
    }, 100);
    return () => window.clearInterval(timer);
  }, [row, id]);

  if (!canSee) return <NoAccess />;
  if (!known) return <NoAccess />;
  const sid = id as SectionId;
  const meta = SECTIONS.find((s) => s.id === sid);

  return (
    <div className="mx-auto grid max-w-[1040px] grid-cols-[220px_minmax(0,1fr)] items-start gap-7 pb-16">
      <nav className="sticky top-[72px] mt-2 flex flex-col gap-px">
        {SECTIONS.map((s) => (
          <Link
            key={s.id}
            href={`/settings/${s.id}`}
            className={cn("flex h-[34px] items-center gap-2.5 rounded-[9px] px-2.5 text-[13.5px] font-medium text-ink-2 hover:bg-foreground/5", s.id === sid && "bg-card font-semibold text-foreground shadow-[0_0_0_1px_var(--color-border)]")}
          >
            <s.icon className="size-4" style={{ color: HUE[s.hue].fg }} />
            <span className="flex-1 truncate">{t.sections[s.id].title}</span>
            {needs.some((n) => n.section === s.id) ? <span className="size-2 rounded-full bg-[#F5B54A]" /> : null}
          </Link>
        ))}
        <div className="h-2" />
        <Link href="/settings/me" className={cn("flex h-[34px] items-center gap-2.5 rounded-[9px] px-2.5 text-[13.5px] font-medium text-ink-2 hover:bg-foreground/5", sid === "me" && "bg-card font-semibold text-foreground shadow-[0_0_0_1px_var(--color-border)]")}>
          <UserIcon className="size-4" />
          {t.sections.me.title}
        </Link>
      </nav>
      <div className="min-w-0">
        <div className="mt-1.5 mb-1 flex items-center gap-3.5">
          {meta ? (
            <Tile icon={meta.icon} hue={meta.hue} size="lg" />
          ) : (
            <span className="grid size-11 place-items-center rounded-full bg-[#DCEFE3] text-[#0B5C33]">
              <UserIcon className="size-5" />
            </span>
          )}
          <div>
            <h1 className="font-heading text-[26px] leading-[1.15] font-semibold tracking-[-0.01em]">{t.sections[sid].title}</h1>
            <p className="mt-0.5 text-muted-foreground">{t.sections[sid].sum}</p>
          </div>
        </div>
        <div className="grid gap-1">{SECTION_BODY[sid]()}</div>
      </div>
    </div>
  );
}
