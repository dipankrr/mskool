"use client";

import Link from "@/components/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { printCopy } from "./copy";
import { Card, NoAccess, Options, PageHead, PanelGroup, Pick, PrintLayout, PrintPanel, Tag, TickTable, btn, openPrint, toggleIn } from "./ui";

const c = printCopy.report;
const AUTO = "auto";
const ALL = "all";
type Target = { kind: "exam"; examId: string } | { kind: "term"; termId: string } | { kind: "final" };
const keyOf = (t: Target) => (t.kind === "exam" ? `exam:${t.examId}` : t.kind === "term" ? `term:${t.termId}` : "final");
const KIND_ORDER = { final: 0, term: 1, exam: 2 } as const;

/**
 * REPORT CARDS — a published result, a class it is published for, the
 * students with ticks, and the school's design (the one meant for this class
 * and result unless another is picked). The cards come from the frozen
 * published snapshots, never the live result (ADR-080).
 */
export function ReportCardsPage() {
  const { organizationId, schoolId, activeSession, has } = useActiveContext();
  const yearId = activeSession?.id ?? "";
  const base = { organizationId, schoolId: schoolId ?? "" };
  const ready = Boolean(schoolId && yearId) && has("report_card:read");
  const published = trpc.exam.reportCards.published.useQuery({ ...base, academicYearId: yearId }, { enabled: ready, staleTime: 15_000 });
  const designs = trpc.exam.reportCards.list.useQuery(base, { enabled: ready, staleTime: 60_000 });
  const doc = trpc.exam.reportCards.document.useMutation();

  const [resultKey, setResultKey] = useState("");
  const [classId, setClassId] = useState("");
  const [sectionName, setSectionName] = useState(ALL);
  const [designId, setDesignId] = useState(AUTO);
  const [order, setOrder] = useState<"interleaved" | "fronts-then-backs">("interleaved");
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  const entries = useMemo(() => published.data ?? [], [published.data]);
  const results = useMemo(() => {
    const by = new Map<string, { key: string; label: string; kind: Target["kind"]; classes: number; at: number }>();
    for (const e of entries) {
      const key = keyOf(e.target);
      const at = new Date(e.publishedAt).getTime();
      const had = by.get(key);
      by.set(key, { key, label: e.label, kind: e.target.kind, classes: (had?.classes ?? 0) + 1, at: Math.max(had?.at ?? 0, at) });
    }
    return [...by.values()].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.at - a.at);
  }, [entries]);
  const result = results.find((r) => r.key === resultKey) ?? results[0] ?? null;
  const classEntries = entries.filter((e) => result && keyOf(e.target) === result.key);
  const entry = classEntries.find((e) => e.classId === classId) ?? classEntries[0] ?? null;
  const cards = trpc.exam.resultsV2.cards.useQuery(
    { ...base, academicYearId: yearId, classId: entry?.classId ?? "", target: entry?.target ?? { kind: "final" } },
    { enabled: ready && Boolean(entry), staleTime: 15_000 },
  );
  useEffect(() => setTicked(new Set()), [entry?.classId, result?.key, sectionName]);

  if (!has("report_card:read")) return <NoAccess />;

  const all = cards.data?.cards ?? [];
  const sectionNames = [...new Set(all.map((s) => s.student.sectionName).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const section = sectionNames.includes(sectionName) ? sectionName : ALL;
  const students = section === ALL ? all : all.filter((s) => s.student.sectionName === section);
  const picked = students.filter((s) => ticked.has(s.studentId)).map((s) => s.studentId);

  const list = designs.data ?? [];
  const chosen = designId === AUTO ? null : (list.find((d) => d.id === designId) ?? null);
  // What Automatic resolves to: the same rule as the server's.
  const auto = (() => {
    if (!entry) return null;
    const fits = (d: (typeof list)[number]) => (d.applicableClassIds.length === 0 || d.applicableClassIds.includes(entry.classId)) && (d.resultKinds.length === 0 || d.resultKinds.includes(entry.target.kind));
    const named = list.filter((d) => d.applicableClassIds.includes(entry.classId) && fits(d));
    return named.find((d) => d.isDefault) ?? named[0] ?? list.find((d) => d.isDefault && fits(d)) ?? list.find(fits) ?? list.find((d) => d.isDefault) ?? null;
  })();
  const design = chosen ?? auto;
  const twoSided = design?.design.pages.length === 2;
  const count = picked.length || students.length;

  const print = async () => {
    if (!entry) return;
    try {
      const ids = picked.length ? picked : section === ALL ? [] : students.map((s) => s.studentId);
      const out = await doc.mutateAsync({
        ...base,
        academicYearId: yearId,
        classId: entry.classId,
        target: entry.target,
        ...(chosen ? { designId: chosen.id } : {}),
        ...(ids.length ? { studentIds: ids } : {}),
        ...(twoSided ? { order } : {}),
      });
      openPrint(out.html);
      const notes = [out.held.length ? c.held(out.held) : null, out.overflow ? c.overflow(out.overflow) : null].filter(Boolean);
      if (notes.length) toast.warning(notes.join(" "), { duration: 10_000 });
      else toast.success(`${c.will(out.count)} · ${out.designName}`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="pb-16">
      <PageHead
        title={c.title}
        sub={c.sub}
        right={
          <Link href="/print/designs#report" className={btn.sec}>
            {c.designs}
          </Link>
        }
      />
      {published.data && results.length === 0 ? (
        <Card className="px-6 py-10 text-center text-muted-foreground">{c.none}</Card>
      ) : (
        <PrintLayout
          bar={
            <>
              <Pick label={c.result} value={result?.key ?? ""} onChange={(v) => { setResultKey(v); setClassId(""); }} className="min-w-[240px]">
                {results.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label} · {c.kinds[r.kind]} · {c.classes(r.classes)}
                  </option>
                ))}
              </Pick>
              <Pick label={printCopy.klass} value={entry?.classId ?? ""} onChange={(v) => { setClassId(v); setSectionName(ALL); }}>
                {classEntries.map((e) => (
                  <option key={e.classId} value={e.classId}>
                    {e.className}
                  </option>
                ))}
              </Pick>
              {sectionNames.length > 1 ? (
                <Pick label={printCopy.section} value={section} onChange={setSectionName}>
                  <option value={ALL}>{printCopy.allSections}</option>
                  {sectionNames.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Pick>
              ) : null}
            </>
          }
          list={
            <TickTable
              loading={cards.isLoading || published.isLoading}
              empty={c.empty}
              selected={ticked}
              onToggle={(id) => setTicked((s) => toggleIn(s, id))}
              onAll={(on) => setTicked(on ? new Set(students.map((s) => s.studentId)) : new Set())}
              head={[printCopy.roll, printCopy.name, ...(section === ALL && sectionNames.length > 1 ? [printCopy.section] : []), ""]}
              rows={students.map((s) => ({
                id: s.studentId,
                cells: [
                  <span key="r" className="tabular-nums text-muted-foreground">{s.student.rollNumber ?? printCopy.none}</span>,
                  <span key="n">
                    <b className="block font-semibold">{`${s.student.firstName} ${s.student.lastName}`.trim()}</b>
                    <span className="text-xs text-muted-foreground">{s.student.admissionNumber}</span>
                  </span>,
                  ...(section === ALL && sectionNames.length > 1 ? [<span key="s">{s.student.sectionName ?? printCopy.none}</span>] : []),
                  s.version > 1 ? (
                    <Tag key="v" tone="info">
                      {c.revised} · {c.version(s.version)}
                    </Tag>
                  ) : (
                    <span key="v" />
                  ),
                ],
              }))}
            />
          }
          panel={
            <PrintPanel
              title={c.panel}
              busy={doc.isPending}
              disabled={!entry || count === 0}
              summary={`${c.will(count)}${picked.length ? ` · ${printCopy.selected(picked.length)}` : ""}`}
              onPrint={() => void print()}
            >
              <PanelGroup label={c.design}>
                <select className="h-9 rounded-[10px] border border-line-strong bg-card px-3 text-[13.5px]" value={designId} onChange={(e) => setDesignId(e.target.value)}>
                  <option value={AUTO}>{c.automatic(auto?.name ?? "Classic")}</option>
                  {list.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </PanelGroup>
              {twoSided ? (
                <PanelGroup label={c.order}>
                  <Options
                    value={order}
                    onChange={setOrder}
                    options={[
                      { value: "interleaved", label: c.interleaved },
                      { value: "fronts-then-backs", label: c.frontsFirst },
                    ]}
                  />
                </PanelGroup>
              ) : null}
            </PrintPanel>
          }
        />
      )}
    </div>
  );
}
