"use client";

import type { AdmitDuesTreatment, AdmitLayout, AdmitWho } from "@repo/contracts";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { rupees } from "@/features/fees/desk/format";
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
  Switch,
  Tag,
  TickTable,
  Thumb,
  fmtDay,
  openPrint,
  todayIst,
  toggleIn,
  useClassList,
  useSectionList,
} from "./ui";

const c = printCopy.admit;
const ALL = "all";

/**
 * ADMIT CARDS — one exam, one class, a section or all; the students in roll
 * order with their dues as of a day. The panel asks who to print and what
 * students with dues get; the server draws the pages (ADR-077).
 */
export function AdmitCardsPage() {
  const search = useSearchParams();
  const { organizationId, schoolId, activeSession, has } = useActiveContext();
  const yearId = activeSession?.id ?? "";
  const today = todayIst();
  const exams = trpc.exam.exam.list.useQuery({ organizationId, schoolId: schoolId ?? "", academicYearId: yearId || undefined }, { enabled: Boolean(schoolId) && has("exam:read"), staleTime: 30_000 });
  const classes = useClassList();
  const sections = useSectionList();
  const doc = trpc.exam.admitCards.document.useMutation();

  const [examId, setExamId] = useState<string>(search.get("exam") ?? "");
  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState<string>(ALL);
  const [asOf, setAsOf] = useState<"exam" | "today" | "other">("exam");
  const [otherDay, setOtherDay] = useState(today);
  const [show, setShow] = useState<"all" | "dues" | "clear">("all");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [who, setWho] = useState<AdmitWho>("everyone");
  const [dues, setDues] = useState<AdmitDuesTreatment>("card_notice");
  const [alsoNotices, setAlsoNotices] = useState(false);
  const [layout, setLayout] = useState<AdmitLayout>("two");
  const [timetable, setTimetable] = useState(true);

  // Coming exams nearest first, then held ones newest first; only exams with papers can print.
  const groups = useMemo(() => {
    const rows = exams.data ?? [];
    const held = rows.filter((r) => r.lastDate && r.lastDate < today).sort((a, b) => (b.lastDate ?? "").localeCompare(a.lastDate ?? ""));
    const ahead = rows.filter((r) => !(r.lastDate && r.lastDate < today)).sort((a, b) => (a.firstDate ?? "9").localeCompare(b.firstDate ?? "9"));
    return { ahead, held };
  }, [exams.data, today]);
  const fallback = groups.ahead.find((r) => r.paperCount > 0) ?? groups.held.find((r) => r.paperCount > 0) ?? groups.ahead[0] ?? groups.held[0] ?? null;
  const exam = (exams.data ?? []).find((r) => r.id === examId) ?? fallback;

  const classOptions = useMemo(
    () => classes.rows.filter((k) => exam?.scheduledClassIds.includes(k.id) && sections.byClass.has(k.id)),
    [classes.rows, exam, sections.byClass],
  );
  const klass = classOptions.find((k) => k.id === classId) ?? classOptions[0] ?? null;
  const classSections = klass ? (sections.byClass.get(klass.id) ?? []) : [];
  const section = classSections.find((s) => s.id === sectionId) ?? null;
  useEffect(() => setTicked(new Set()), [exam?.id, klass?.id, section?.id]);

  const duesAsOf = asOf === "today" ? today : asOf === "other" ? otherDay : undefined;
  const base = { organizationId, schoolId: schoolId ?? "", classId: klass?.id ?? "", ...(section ? { sectionId: section.id } : {}) };
  const list = trpc.exam.admitCards.list.useQuery(
    { ...base, examId: exam?.id ?? "", ...(duesAsOf ? { duesAsOf } : {}) },
    { enabled: Boolean(exam && klass && schoolId), staleTime: 15_000 },
  );

  if (!has("exam:read")) return <NoAccess />;

  const data = list.data;
  const fees = data?.fees ?? "none";
  const students = data?.students ?? [];
  const shown = students.filter((s) => (show === "dues" ? s.hasDues : show === "clear" ? !s.hasDues : true));
  const withDues = students.filter((s) => s.hasDues).length;
  const noPapers = data ? data.papers.length === 0 : false;
  const useTimetable = timetable && !noPapers;

  // Who gets a page with these choices.
  const pool = who === "selected" ? students.filter((s) => ticked.has(s.studentId)) : who === "clear" ? students.filter((s) => !s.hasDues) : who === "dues" ? students.filter((s) => s.hasDues) : students;
  const printing = fees === "none" ? pool : pool.filter((s) => !(s.hasDues && dues === "hold"));
  const canPrint = Boolean(data) && printing.length + (who === "clear" && alsoNotices ? withDues : 0) > 0;

  const print = async () => {
    if (!exam || !klass || !data) return;
    try {
      const out = await doc.mutateAsync({
        ...base,
        examId: exam.id,
        duesAsOf: data.duesAsOf,
        who,
        dues,
        alsoNotices: who === "clear" && alsoNotices,
        layout,
        timetable: useTimetable,
        ...(who === "selected" ? { studentIds: [...ticked] } : {}),
      });
      openPrint(out.html);
      toast.success(c.done(out.cards, out.notices, out.sheets));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="pb-16">
      <PageHead title={c.title} sub={c.sub} />
      {exams.data && !fallback ? (
        <Card className="px-6 py-10 text-center text-muted-foreground">{c.noExams}</Card>
      ) : (
        <PrintLayout
          bar={
            <>
              <Pick label={c.exam} value={exam?.id ?? ""} onChange={setExamId} className="min-w-[220px]">
                {groups.ahead.length ? (
                  <optgroup label={c.ahead}>
                    {groups.ahead.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} · {r.paperCount ? c.papers(r.paperCount) : c.noPapers}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                {groups.held.length ? (
                  <optgroup label={c.held}>
                    {groups.held.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} · {r.paperCount ? c.papers(r.paperCount) : c.noPapers}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
              </Pick>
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
              {fees !== "none" ? (
                <Pick label={c.duesAsOf} value={asOf} onChange={setAsOf} className="min-w-[200px]">
                  <option value="exam">{c.examStarts(data?.firstDate ? fmtDay(data.firstDate) : "—")}</option>
                  <option value="today">{c.today(fmtDay(today))}</option>
                  <option value="other">{c.other}</option>
                </Pick>
              ) : null}
              {fees !== "none" && asOf === "other" ? (
                <label className="grid gap-1">
                  <span className="text-xs font-semibold text-muted-foreground">&nbsp;</span>
                  <input type="date" className="h-9 rounded-[10px] border border-line-strong bg-card px-3 text-[13.5px]" value={otherDay} onChange={(e) => setOtherDay(e.target.value || today)} />
                </label>
              ) : null}
            </>
          }
          list={
            <TickTable
              loading={list.isLoading}
              empty={list.isLoadingError ? errorMessage(list.error) : c.empty}
              selected={ticked}
              onToggle={(id) => {
                setTicked((s) => toggleIn(s, id));
                setWho("selected");
              }}
              onAll={(on) => {
                setTicked(on ? new Set(shown.map((s) => s.studentId)) : new Set());
                if (on) setWho("selected");
              }}
              toolbar={
                fees !== "none" ? (
                  <Chips
                    value={show}
                    onChange={setShow}
                    options={[
                      { value: "all", label: `${c.show.all} · ${students.length}` },
                      { value: "dues", label: `${c.show.dues} · ${withDues}` },
                      { value: "clear", label: `${c.show.clear} · ${students.length - withDues}` },
                    ]}
                  />
                ) : null
              }
              head={[printCopy.roll, printCopy.name, ...(section ? [] : [printCopy.section]), ...(fees !== "none" ? [c.dues] : [])]}
              rows={shown.map((s) => ({
                id: s.studentId,
                cells: [
                  <span key="r" className="tabular-nums text-muted-foreground">{s.rollNumber ?? printCopy.none}</span>,
                  <span key="n" className="flex items-center gap-2.5">
                    <Thumb url={s.photo?.thumbUrl ?? s.photo?.url} name={s.name} />
                    <span>
                      <b className="block font-semibold">{s.name}</b>
                      <span className="text-xs text-muted-foreground">{s.admissionNumber}</span>
                    </span>
                  </span>,
                  ...(section ? [] : [<span key="s">{s.sectionName ?? printCopy.none}</span>]),
                  ...(fees !== "none"
                    ? [
                        s.hasDues ? (
                          <span key="d" className="flex items-center gap-1.5">
                            <Tag tone="cau">{s.due ? rupees(s.due) : c.hasDues}</Tag>
                            {s.previousDues ? <span className="text-[11.5px] text-muted-foreground">{c.lastYear}</span> : null}
                          </span>
                        ) : (
                          <span key="d" className="text-faint">{printCopy.none}</span>
                        ),
                      ]
                    : []),
                ],
              }))}
            />
          }
          panel={
            <PrintPanel
              title={c.panel}
              busy={doc.isPending}
              disabled={!canPrint}
              summary={canPrint ? c.willPrint(printing.length) : c.nothing}
              warn={noPapers && klass ? c.noPapersFor(klass.name) : undefined}
              onPrint={() => void print()}
            >
              <PanelGroup label={c.who}>
                <Options
                  cols={2}
                  value={who}
                  onChange={setWho}
                  options={(["everyone", "clear", "dues", "selected"] as const)
                    .filter((w) => fees !== "none" || w === "everyone" || w === "selected")
                    .map((w) => ({ value: w, label: c.whoOptions[w], disabled: w === "selected" && ticked.size === 0 }))}
                />
              </PanelGroup>
              {fees !== "none" && (who === "everyone" || who === "dues" || who === "selected") ? (
                <PanelGroup label={c.forDues}>
                  <select className="h-9 rounded-[10px] border border-line-strong bg-card px-3 text-[13.5px]" value={dues} onChange={(e) => setDues(e.target.value as AdmitDuesTreatment)}>
                    {(Object.keys(c.duesOptions) as AdmitDuesTreatment[])
                      .filter((d) => fees === "amounts" || (d !== "amount" && d !== "card_notice"))
                      .map((d) => (
                        <option key={d} value={d}>
                          {c.duesOptions[d]}
                        </option>
                      ))}
                  </select>
                  <span className="text-[11.5px] text-muted-foreground">{c.duesNotes[dues]}</span>
                </PanelGroup>
              ) : null}
              {fees !== "none" && who === "clear" && withDues > 0 ? (
                <label className="flex items-center gap-2.5 text-[13px]">
                  <Switch on={alsoNotices} onChange={setAlsoNotices} label={c.alsoNotices} />
                  {c.alsoNotices}
                </label>
              ) : null}
              <PanelGroup label={c.paper}>
                <Options
                  cols={2}
                  value={layout}
                  onChange={setLayout}
                  options={[
                    { value: "two", label: c.two },
                    { value: "one", label: c.one },
                  ]}
                />
              </PanelGroup>
              <label className="flex items-start gap-2.5 text-[13px]">
                <Switch on={useTimetable} disabled={noPapers} onChange={setTimetable} label={c.timetable} />
                <span>
                  <b className="block font-semibold">{c.timetable}</b>
                  {!useTimetable ? <span className="text-[11.5px] text-muted-foreground">{c.timetableOff}</span> : null}
                </span>
              </label>
            </PrintPanel>
          }
        />
      )}
    </div>
  );
}
