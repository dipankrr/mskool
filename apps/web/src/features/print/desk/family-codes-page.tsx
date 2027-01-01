"use client";

import type { FamilyCodeRow, FamilySlipLook, MadeFamilyCode } from "@repo/contracts";
import { keepPreviousData } from "@tanstack/react-query";
import Link from "@/components/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { printCopy } from "./copy";
import { Card, Chips, NoAccess, PageHead, PanelGroup, Pick, PrintLayout, PrintPanel, Tag, Tick, TickTable, btn, fmtDate, openPrint, toggleIn, useClassList, useSectionList } from "./ui";
import { useSlipLook } from "./use-slip-look";

const c = printCopy.codes;
const ALL = "all";
const LIMIT = 200;
const SIZES = [4, 6, 8, 10, 12] as const;
/** The server's sheet, 595 by 842 points, in CSS pixels. */
const SHEET = { width: 793, height: 1122 };

const indiaDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10);
const placeOf = (k: { className: string | null; sectionName: string | null }) =>
  [k.className?.replace(/^class\s+/i, ""), k.sectionName].filter(Boolean).join("-");

/**
 * FAMILY CODES — cut-out slips with a joining code for each parent of a class
 * (ADR-100). The server keeps only a hash of a code, so printing makes new
 * ones. The codes just made stay on this page, so the same slips can be printed
 * again, in another look too, until the page is left.
 */
export function FamilyCodesPage() {
  const { activeSession, has, scopeArgs, schoolId } = useActiveContext();
  const yearId = activeSession?.id ?? "";
  const allowed = has("portal_access:activate");
  const classes = useClassList();
  const sections = useSectionList();
  const utils = trpc.useUtils();
  const make = trpc.portalAccess.printCodeSlips.useMutation();

  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState<string>(ALL);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [made, setMade] = useState<{ codes: MadeFamilyCode[]; where: string; pick: { academicYearId: string; classId: string; sectionId?: string } } | null>(null);
  const [look, setLook] = useSlipLook();

  const classOptions = classes.rows.filter((k) => sections.byClass.has(k.id));
  const klass = classOptions.find((k) => k.id === classId) ?? classOptions[0] ?? null;
  const classSections = klass ? (sections.byClass.get(klass.id) ?? []) : [];
  const section = classSections.find((s) => s.id === sectionId) ?? null;
  const pick = { academicYearId: yearId, classId: klass?.id ?? "", ...(section ? { sectionId: section.id } : {}) };
  const list = trpc.portalAccess.codeSlips.useQuery(
    { ...scopeArgs(), pick },
    { enabled: Boolean(schoolId && yearId && klass) && allowed, staleTime: 15_000 },
  );

  const preview = trpc.portalAccess.previewCodeSlips.useQuery(
    { ...scopeArgs(), look: { ...look, list: false } },
    { enabled: Boolean(schoolId) && allowed, staleTime: Infinity, placeholderData: keepPreviousData },
  );

  const families = useMemo(() => list.data?.families ?? [], [list.data]);
  const canTick = (f: FamilyCodeRow) => f.state === "new" || (f.state === "code" && replaceOpen);
  // Everyone who needs one starts ticked, up to one print's worth; the rest wait for the next print.
  useEffect(() => {
    setTicked(new Set(families.filter((f) => f.state === "new" || (f.state === "code" && replaceOpen)).slice(0, LIMIT).map((f) => f.phone)));
  }, [families, replaceOpen]);

  if (!allowed) return <NoAccess />;

  const tickable = families.filter(canTick);
  const picked = tickable.filter((f) => ticked.has(f.phone));
  const replacing = picked.filter((f) => f.state === "code").length;
  const withCode = families.filter((f) => f.state === "code").length;
  const joined = families.filter((f) => f.state === "joined").length;
  const missing = list.data?.missing ?? [];
  const where = [klass?.name, section?.name].filter(Boolean).join(" ");

  const run = async (again: boolean) => {
    const what = again && made ? { pick: made.pick, phones: made.codes.map((m) => m.phone), made: made.codes, replaceOpen: false } : { pick, phones: picked.map((f) => f.phone), replaceOpen };
    try {
      const out = await make.mutateAsync({ ...scopeArgs(), ...what, look });
      // Kept before the window opens: a blocked pop-up must not lose the codes.
      setMade((was) => ({ codes: out.codes, where: again && was ? was.where : where, pick: what.pick }));
      setReplaceOpen(false);
      openPrint(out.html);
      toast.success(look.paper ? c.willRoll(out.slips) : c.done(out.slips, out.sheets));
      if (out.skipped) toast.message(c.skipped(out.skipped));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      void utils.portalAccess.codeSlips.invalidate();
      void utils.portalAccess.status.invalidate();
    }
  };
  const sheets = look.paper ? picked.length : Math.ceil(picked.length / look.perSheet) + (look.list ? Math.ceil(picked.length / 30) : 0);

  return (
    <div className="pb-16">
      <PageHead title={c.title} sub={c.sub} />
      {classes.data && sections.data && classOptions.length === 0 ? (
        <Card className="px-6 py-10 text-center text-muted-foreground">{printCopy.id.noClasses}</Card>
      ) : (
        <PrintLayout
          bar={
            <>
              <Pick label={printCopy.klass} value={klass?.id ?? ""} onChange={(v) => { setClassId(v); setSectionId(ALL); setReplaceOpen(false); }}>
                {classOptions.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </Pick>
              <Pick label={printCopy.section} value={section?.id ?? ALL} onChange={(v) => { setSectionId(v); setReplaceOpen(false); }}>
                <option value={ALL}>{printCopy.allSections}</option>
                {classSections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Pick>
              {list.data ? <span className="ml-auto self-center text-[13px] text-muted-foreground">{c.counts(joined, families.length)}</span> : null}
            </>
          }
          list={
            <>
              {list.error ? (
                <Card className="px-4 py-3 text-[13.5px] text-danger">{errorMessage(list.error)}</Card>
              ) : (
                <TickTable
                  loading={list.isLoading}
                  empty={c.empty}
                  selected={new Set(picked.map((f) => f.phone))}
                  selectable={tickable.map((f) => f.phone)}
                  countLabel={c.parents(families.length)}
                  onToggle={(id) => setTicked((s) => toggleIn(s, id))}
                  onAll={(on) => setTicked(on ? new Set(tickable.slice(0, LIMIT).map((f) => f.phone)) : new Set())}
                  head={[c.child, c.parent, c.status]}
                  rows={families.map((f) => ({
                    id: f.phone,
                    dim: !canTick(f),
                    cells: [
                      <span key="n">
                        <b className="block font-semibold">{f.children[0]!.name}</b>
                        <span className="text-xs text-muted-foreground">
                          {[placeOf(f.children[0]!), f.children[0]!.rollNumber ? `${printCopy.roll} ${f.children[0]!.rollNumber}` : null].filter(Boolean).join(" · ")}
                          {f.children.length > 1 ? ` · ${c.also(f.children.slice(1).map((k) => [k.name, placeOf(k)].filter(Boolean).join(" ")))}` : ""}
                        </span>
                      </span>,
                      <span key="p">
                        <span className="block">{f.parentName || printCopy.none}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">{`${f.phone.slice(0, 5)} ${f.phone.slice(5)}`}</span>
                      </span>,
                      f.state === "joined" ? (
                        <Tag key="s" tone="pos">{c.joined}</Tag>
                      ) : f.state === "code" ? (
                        <Tag key="s" tone="cau">{c.hasCode(fmtDate(indiaDay(f.codeExpiresAt!)))}</Tag>
                      ) : (
                        <span key="s" className="text-muted-foreground">{f.hasPassword ? c.addsChild : c.notJoined}</span>
                      ),
                    ],
                  }))}
                />
              )}
              {missing.length ? (
                <Card className="grid gap-2 px-4 py-3 text-[13px]">
                  <b className="font-semibold">{c.missing(missing.length)}</b>
                  {(["no_phone", "switched_off"] as const).map((reason) => {
                    const group = missing.filter((m) => m.reason === reason);
                    return group.length ? (
                      <div key={reason} className="grid gap-1.5">
                        <span className="text-muted-foreground">{c.reasons[reason]}</span>
                        <span className="flex flex-wrap gap-1.5">
                          {group.map((m) => (
                            <Link key={m.studentId} href={`/students/${m.studentId}`} className="rounded-full border border-line-strong px-2.5 py-0.5 hover:bg-sunk">
                              {m.name} <span className="text-muted-foreground">{placeOf(m)}</span>
                            </Link>
                          ))}
                        </span>
                      </div>
                    ) : null;
                  })}
                </Card>
              ) : null}
            </>
          }
          panel={
            <div className="grid gap-3">
              <PrintPanel
                title={c.panel}
                label={c.make}
                busy={make.isPending}
                disabled={picked.length === 0 || picked.length > LIMIT || list.isFetching}
                summary={picked.length > LIMIT ? c.tooMany(LIMIT) : look.paper ? c.willRoll(picked.length) : c.will(picked.length, sheets)}
                warn={replacing ? c.replaceWarn(replacing) : undefined}
                onPrint={() => void run(false)}
              >
                <p className="text-[13px] leading-snug text-muted-foreground">{c.note}</p>
                {preview.isError ? null : <SheetPreview page={preview.data} label={c.preview} />}
                <PanelGroup label={c.language}>
                  <Chips value={look.language} onChange={(language) => setLook({ language })} options={[{ value: "en", label: "English" }, { value: "bn", label: "বাংলা" }]} />
                </PanelGroup>
                <PanelGroup label={printCopy.slips.paper}>
                  <Chips
                    value={look.paper ?? "a4"}
                    onChange={(v) => setLook({ paper: v === "a4" ? undefined : v })}
                    options={[{ value: "a4", label: "A4" }, { value: "thermal_58", label: c.roll(58) }, { value: "thermal_80", label: c.roll(80) }]}
                  />
                </PanelGroup>
                {look.paper ? null : (
                  <>
                <PanelGroup label={c.perSheet}>
                  <Chips
                    value={String(look.perSheet)}
                    onChange={(v) => setLook({ perSheet: Number(v) as FamilySlipLook["perSheet"] })}
                    options={SIZES.map((n) => ({ value: String(n), label: n }))}
                  />
                </PanelGroup>
                <PanelGroup label={c.ink}>
                  <Chips
                    value={look.colour ? "colour" : "bw"}
                    onChange={(v) => setLook({ colour: v === "colour" })}
                    options={[{ value: "bw", label: c.bw }, { value: "colour", label: c.colour }]}
                  />
                </PanelGroup>
                  </>
                )}
                <Check on={look.features} label={c.features} meta={c.featuresMeta} onChange={(features) => setLook({ features })} />
                {look.paper ? null : <Check on={look.list} label={c.list} meta={c.listMeta} onChange={(on) => setLook({ list: on })} />}
                {withCode ? <Check on={replaceOpen} label={c.replace(withCode)} meta={c.replaceMeta} onChange={setReplaceOpen} /> : null}
              </PrintPanel>
              {made ? (
                <Card className="grid gap-2 px-4 py-4 text-[13px]">
                  <b className="font-semibold">{c.ready(made.where, made.codes.length)}</b>
                  <span className="text-muted-foreground">{c.readyNote}</span>
                  <button type="button" className={btn.sec} disabled={make.isPending} onClick={() => void run(true)}>
                    {c.again}
                  </button>
                </Card>
              ) : null}
            </div>
          }
        />
      )}
    </div>
  );
}

function Check({ on, label, meta, onChange }: { on: boolean; label: string; meta: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} onClick={() => onChange(!on)} className="flex items-start gap-2 text-left text-[13px]">
      <span className="mt-0.5">
        <Tick on={on} />
      </span>
      <span>
        <b className="block font-semibold">{label}</b>
        <span className="text-[12px] text-muted-foreground">{meta}</span>
      </span>
    </button>
  );
}

/** The real sheet, small, with made-up families and dots for the code. */
function SheetPreview({ page, label }: { page: { html: string; width: number; height: number } | undefined; label: string }) {
  // Points to the browser's pixels. A roll strip is long, so it is kept to an A4's height here.
  const sheet = page ? { width: (page.width * 4) / 3, height: (page.height * 4) / 3 } : SHEET;
  const width = Math.min(210, (297 * sheet.width) / sheet.height);
  const scale = width / sheet.width;
  return (
    <div className="grid justify-items-center rounded-[10px] bg-sunk py-3">
      <div className="overflow-hidden rounded-[3px] bg-white shadow-card" style={{ width, height: sheet.height * scale }}>
        {page ? (
          <iframe
            title={label}
            srcDoc={page.html}
            sandbox=""
            tabIndex={-1}
            scrolling="no"
            className="pointer-events-none origin-top-left border-0"
            style={{ width: sheet.width, height: sheet.height, transform: `scale(${scale})` }}
          />
        ) : null}
      </div>
    </div>
  );
}
