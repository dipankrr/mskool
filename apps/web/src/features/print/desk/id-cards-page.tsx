"use client";

import Link from "@/components/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { printCopy } from "./copy";
import {
  Card,
  Chips,
  NoAccess,
  Options,
  PageHead,
  PanelGroup,
  Pick,
  PrintLayout,
  PrintPanel,
  Tag,
  Thumb,
  TickTable,
  btn,
  inputClass,
  openPrint,
  toggleIn,
  useClassList,
  useSectionList,
} from "./ui";

const c = printCopy.id;
const ALL = "all";
const DEFAULT = "default";

/**
 * ID CARDS — a class or one section, the students with their photo state,
 * the design and the paper. The server draws the cards from the school's
 * design (ADR-065); the designs themselves live on Card designs.
 */
export function IdCardsPage() {
  const { organizationId, schoolId, activeSession, has, scopeArgs } = useActiveContext();
  const yearId = activeSession?.id ?? "";
  const search = useSearchParams();
  // Students picked on the Students list or a profile arrive as ?ids=.
  const [chosen, setChosen] = useState<string[]>(() =>
    (search.get("ids") ?? "").split(",").filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 200),
  );
  const classes = useClassList();
  const sections = useSectionList();
  const templates = trpc.idCard.template.list.useQuery(scopeArgs(), { enabled: Boolean(schoolId), staleTime: 30_000 });
  const utils = trpc.useUtils();

  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState<string>(ALL);
  const [show, setShow] = useState<"all" | "photo" | "noPhoto">("all");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [templateId, setTemplateId] = useState<string>(DEFAULT);
  const [paper, setPaper] = useState<"a4" | "card">("a4");
  const [gap, setGap] = useState("4");
  const [margin, setMargin] = useState("8");
  const [flip, setFlip] = useState<"long" | "short">("long");
  const [busy, setBusy] = useState(false);

  const classOptions = classes.rows.filter((k) => sections.byClass.has(k.id));
  const klass = classOptions.find((k) => k.id === classId) ?? classOptions[0] ?? null;
  const classSections = klass ? (sections.byClass.get(klass.id) ?? []) : [];
  const section = classSections.find((s) => s.id === sectionId) ?? null;
  useEffect(() => setTicked(new Set()), [klass?.id, section?.id]);

  const listArgs = {
    academicYearId: yearId,
    view: "current" as const,
    sort: "class" as const,
    ...(chosen.length ? { studentIds: chosen } : { ...(klass ? { classId: klass.id } : {}), ...(section ? { sectionId: section.id } : {}) }),
  };
  const roster = trpc.student.roster.useQuery(
    { organizationId, schoolId: schoolId ?? "", ...listArgs, limit: 100 },
    { enabled: Boolean(schoolId && yearId && klass) && !chosen.length && has("id_card:print"), staleTime: 30_000 },
  );
  const summary = trpc.idCard.print.summary.useQuery(
    { organizationId, schoolId: schoolId ?? "", list: listArgs },
    { enabled: Boolean(schoolId && yearId && (klass || chosen.length)) && has("id_card:print"), staleTime: 30_000 },
  );

  const rows = useMemo(() => roster.data?.rows ?? [], [roster.data]);
  if (!has("id_card:print")) return <NoAccess />;

  const shown = rows.filter((r) => (show === "photo" ? r.photo : show === "noPhoto" ? !r.photo : true));
  const noPhoto = rows.filter((r) => !r.photo).length;
  const picked = [...ticked];
  const count = picked.length || (summary.data?.printable ?? 0);
  const limit = summary.data?.limit ?? 200;
  const tooMany = !picked.length && count > limit;
  const missing = picked.length ? rows.filter((r) => ticked.has(r.id) && !r.photo).length : (summary.data?.noPhoto ?? 0);
  const active = (templates.data ?? []).filter((t) => t.status !== "inactive");
  // With no school default, "School default" can't print: start on the first design instead.
  const hasDefault = active.some((t) => t.isDefault);
  const design = templateId === DEFAULT && !hasDefault ? (active[0]?.id ?? DEFAULT) : templateId;
  const noDesign = templates.data !== undefined && active.length === 0;
  const where = chosen.length ? c.chosen(chosen.length) : section ? `${klass?.name ?? ""} ${section.name}` : (klass?.name ?? "");

  const print = async () => {
    if ((!klass && !chosen.length) || !schoolId) return;
    setBusy(true);
    try {
      const n = (v: string, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
      const out = await utils.idCard.print.document.fetch({
        organizationId,
        schoolId,
        list: { ...listArgs, ...(picked.length ? { studentIds: picked } : {}) },
        ...(design !== DEFAULT ? { templateId: design } : {}),
        paper: paper === "card" ? { kind: "card" } : { kind: "a4", columnGapMm: n(gap, 4), rowGapMm: n(gap, 4), marginXMm: n(margin, 8), marginYMm: n(margin, 8), flip },
      }, { retry: false });
      openPrint(out.html);
      toast.success(c.done(out.cardCount));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-16">
      <PageHead
        title={c.title}
        sub={c.sub}
        right={
          has("id_card:manage") ? (
            <Link href="/print/designs" className={btn.sec}>
              {c.manageDesigns}
            </Link>
          ) : null
        }
      />
      {classes.data && classOptions.length === 0 ? (
        <Card className="px-6 py-10 text-center text-muted-foreground">{c.noClasses}</Card>
      ) : (
        <PrintLayout
          bar={
            <>
              <Pick label={printCopy.klass} value={klass?.id ?? ""} onChange={(v) => { setClassId(v); setSectionId(ALL); }}>
                {classOptions.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </Pick>
              <Pick label={printCopy.section} value={section?.id ?? ALL} onChange={setSectionId}>
                <option value={ALL}>{printCopy.allSections}</option>
                {classSections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Pick>
              <Pick label={c.design} value={design} onChange={setTemplateId} className="min-w-[200px]">
                {hasDefault || noDesign ? <option value={DEFAULT}>{c.defaultDesign}</option> : null}
                {active.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.isDefault ? " ★" : ""}
                  </option>
                ))}
              </Pick>
            </>
          }
          list={
            chosen.length ? (
              <Card className="flex flex-wrap items-center gap-3 px-5 py-4">
                <span className="text-[13.5px]">{c.chosen(chosen.length)}</span>
                <button type="button" className={btn.secSm} onClick={() => setChosen([])}>
                  {c.byClass}
                </button>
              </Card>
            ) : (
            <TickTable
              loading={roster.isLoading}
              empty={roster.isLoadingError ? errorMessage(roster.error) : c.empty}
              selected={ticked}
              onToggle={(id) => setTicked((s) => toggleIn(s, id))}
              onAll={(on) => setTicked(on ? new Set(shown.map((r) => r.id)) : new Set())}
              toolbar={
                <Chips
                  value={show}
                  onChange={setShow}
                  options={[
                    { value: "all", label: `${c.show.all} · ${rows.length}` },
                    { value: "photo", label: `${c.show.photo} · ${rows.length - noPhoto}` },
                    { value: "noPhoto", label: `${c.show.noPhoto} · ${noPhoto}` },
                  ]}
                />
              }
              head={[printCopy.roll, printCopy.name, ...(section ? [] : [printCopy.section]), c.photo]}
              rows={shown.map((r) => {
                const name = [r.firstName, r.middleName, r.lastName].filter(Boolean).join(" ");
                return {
                  id: r.id,
                  cells: [
                    <span key="r" className="tabular-nums text-muted-foreground">{r.rollNumber ?? printCopy.none}</span>,
                    <span key="n" className="flex items-center gap-2.5">
                      <Thumb url={r.photo?.thumbUrl ?? r.photo?.url} name={name} />
                      <span>
                        <b className="block font-semibold">{name}</b>
                        <span className="text-xs text-muted-foreground">{r.admissionNumber}</span>
                      </span>
                    </span>,
                    ...(section ? [] : [<span key="s">{r.sectionName ?? printCopy.none}</span>]),
                    r.photo ? <Tag key="p" tone="pos">{c.photo}</Tag> : <Tag key="p" tone="cau">{c.noPhoto}</Tag>,
                  ],
                };
              })}
            />
            )
          }
          panel={
            <PrintPanel
              title={c.panel}
              busy={busy}
              disabled={(!klass && !chosen.length) || count === 0 || tooMany || noDesign}
              summary={noDesign ? c.noDesign : tooMany ? c.tooMany(limit) : c.who(count, picked.length ? printCopy.selected(picked.length) : where)}
              warn={
                missing > 0 ? (
                  <>
                    {c.noPhotoWarn(missing)}{" "}
                    <Link href="/students/photos" className="font-semibold underline">
                      {c.addPhotos}
                    </Link>
                  </>
                ) : undefined
              }
              onPrint={() => void print()}
            >
              <PanelGroup label={c.paper}>
                <Options
                  value={paper}
                  onChange={setPaper}
                  options={[
                    { value: "a4", label: c.a4, meta: c.a4Meta },
                    { value: "card", label: c.card, meta: c.cardMeta },
                  ]}
                />
              </PanelGroup>
              {paper === "a4" ? (
                <div className="grid grid-cols-2 gap-2">
                  <PanelGroup label={c.gaps}>
                    <input className={inputClass} inputMode="decimal" value={gap} onChange={(e) => setGap(e.target.value)} />
                  </PanelGroup>
                  <PanelGroup label={c.margins}>
                    <input className={inputClass} inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} />
                  </PanelGroup>
                  <PanelGroup label={c.flip}>
                    <select className={inputClass} value={flip} onChange={(e) => setFlip(e.target.value as "long" | "short")}>
                      <option value="long">{c.flipLong}</option>
                      <option value="short">{c.flipShort}</option>
                    </select>
                  </PanelGroup>
                </div>
              ) : null}
            </PrintPanel>
          }
        />
      )}
    </div>
  );
}
