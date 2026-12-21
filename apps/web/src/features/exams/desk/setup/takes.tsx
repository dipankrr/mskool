"use client";

import { CheckIcon, MinusIcon, SearchIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { examsCopy as e } from "../copy";
import { useExamBase, useNames } from "../data";
import { fullName, rollCompare } from "../lib";
import { Card, DeskDialog, Empty, Field, Note, Seg, Skeleton, Tick, btn, inputClass, selectClass } from "../ui";
import { setupCopy as c } from "./copy";

/**
 * WHO TAKES WHAT — a class's students down, its subjects across. Optional
 * subjects start unticked; compulsory ones start ticked and can be unticked
 * for a student who is excused. Click a cell to flip it; select students to
 * tick a subject or set a stream for all of them at once.
 */
export function TakesSection({ classId, setClassId }: { classId: string | null; setClassId: (id: string) => void }) {
  const { base, yearId, has } = useExamBase();
  const names = useNames();
  const utils = trpc.useUtils();
  const picked = classId ?? names.classes[0]?.id ?? null;
  const q = trpc.exam.resultsV2.studentSubjects.useQuery({ ...base, academicYearId: yearId, classId: picked ?? "" }, { enabled: Boolean(yearId && picked) && has("enrollment:read"), staleTime: 15_000 });
  const setSubjects = trpc.exam.resultsV2.setStudentSubjects.useMutation();
  const setStream = trpc.exam.resultsV2.setStudentStream.useMutation();
  const [section, setSection] = useState("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkSubject, setBulkSubject] = useState("");
  const [streamOpen, setStreamOpen] = useState(false);
  const [stream, setStreamText] = useState("");
  const canEdit = has("enrollment:update");

  const data = q.data;
  const subjects = useMemo(() => [...(data?.subjects ?? [])].sort((a, b) => Number(b.isElective) - Number(a.isElective) || a.name.localeCompare(b.name)), [data]);
  const sections = useMemo(() => [...new Set((data?.students ?? []).map((s) => s.sectionName).filter((x): x is string => Boolean(x)))].sort(), [data]);
  const needle = search.trim().toLowerCase();
  const students = useMemo(
    () =>
      [...(data?.students ?? [])]
        .filter((s) => (section === "all" || s.sectionName === section) && (!needle || fullName(s).toLowerCase().includes(needle)))
        .sort((a, b) => (a.sectionName ?? "").localeCompare(b.sectionName ?? "") || rollCompare(a, b)),
    [data, section, needle],
  );
  const hasStreams = (data?.students ?? []).some((s) => s.sectionStream || s.ownStream);

  const refresh = () => Promise.all([q.refetch(), utils.exam.resultsV2.class.invalidate(), utils.exam.marks.entry.invalidate()]);
  const send = async (changes: { studentId: string; mappingId: string; takes: boolean }[]) => {
    if (!picked || changes.length === 0) return;
    try {
      const out = await setSubjects.mutateAsync({ ...base, academicYearId: yearId, classId: picked, changes });
      await refresh();
      toast.success(c.takes.changed(out.changed));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const allOn = students.length > 0 && students.every((s) => selected.has(s.studentId));
  const bulkId = bulkSubject || subjects.find((s) => s.isElective)?.mappingId || subjects[0]?.mappingId || "";

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 px-[18px] pt-4 pb-3">
        <h3 className="text-sm font-semibold">{c.takes.title}</h3>
        <select className={cn(selectClass, "ml-auto min-w-[160px]")} value={picked ?? ""} onChange={(ev) => { setClassId(ev.target.value); setSelected(new Set()); setSection("all"); }} aria-label={c.takes.pickClass}>
          {names.classes.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>
      </div>
      <p className="px-[18px] pb-3 text-[12.5px] text-muted-foreground">{c.takes.sub}</p>
      {q.isLoading ? (
        <div className="p-[18px]">
          <Skeleton className="h-48" />
        </div>
      ) : q.isError ? (
        <Empty title={errorMessage(q.error)} />
      ) : !data || data.students.length === 0 ? (
        <p className="px-[18px] py-8 text-[13.5px] text-muted-foreground">{c.takes.noStudents}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 border-t px-[18px] py-3">
            {sections.length > 1 ? <Seg<string> label={c.takes.section} value={section} onChange={setSection} options={[{ value: "all", label: c.takes.allSections }, ...sections.map((s) => ({ value: s, label: s }))]} /> : null}
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
              <input value={search} onChange={(ev) => setSearch(ev.target.value)} placeholder={e.result.search} className="h-8 w-[180px] rounded-lg border border-line-strong bg-card pr-2 pl-7 text-[13px] outline-none focus:border-primary" />
            </div>
            {data.noOptionalPicked > 0 ? <span className="text-[12.5px] font-semibold text-caution">{c.takes.noOptional(data.noOptionalPicked)}</span> : null}
            {canEdit && selected.size > 0 ? (
              <div className="ml-auto flex flex-wrap items-center gap-1.5 rounded-[10px] bg-[#ECEEF3] px-2 py-1">
                <span className="px-1 text-[12.5px] font-semibold text-foreground">{c.takes.selected(selected.size)}</span>
                <select className={cn(selectClass, "h-[30px] text-[12.5px]")} value={bulkId} onChange={(ev) => setBulkSubject(ev.target.value)}>
                  {subjects.map((s) => (
                    <option key={s.mappingId} value={s.mappingId}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button type="button" className={btn.secSm} disabled={setSubjects.isPending} onClick={() => void send([...selected].map((studentId) => ({ studentId, mappingId: bulkId, takes: true })))}>
                  {c.takes.tick}
                </button>
                <button type="button" className={btn.secSm} disabled={setSubjects.isPending} onClick={() => void send([...selected].map((studentId) => ({ studentId, mappingId: bulkId, takes: false })))}>
                  {c.takes.untick}
                </button>
                <button type="button" className={btn.secSm} onClick={() => setStreamOpen(true)}>
                  {c.takes.setStream}
                </button>
              </div>
            ) : null}
          </div>
          <div className="max-h-[calc(100vh-320px)] overflow-auto border-t">
            <table className="w-full border-separate border-spacing-0 text-[13px]">
              <thead>
                <tr>
                  {canEdit ? (
                    <th className="sticky top-0 z-[1] w-10 border-b bg-card py-2.5 pl-[18px]">
                      <button type="button" onClick={() => setSelected(allOn ? new Set() : new Set(students.map((s) => s.studentId)))} aria-label={c.takes.selectAll}>
                        <Tick on={allOn} partial={selected.size > 0 && !allOn} />
                      </button>
                    </th>
                  ) : null}
                  <th className="sticky top-0 z-[1] min-w-[200px] border-b bg-card px-3 py-2.5 text-left text-xs font-semibold text-muted-foreground">{c.takes.student}</th>
                  {hasStreams ? <th className="sticky top-0 z-[1] border-b bg-card px-3 py-2.5 text-left text-xs font-semibold text-muted-foreground">{c.takes.stream}</th> : null}
                  {subjects.map((s) => (
                    <th key={s.mappingId} className={cn("sticky top-0 z-[1] min-w-[76px] border-b bg-card px-2 py-2 text-center text-xs font-semibold", s.isElective ? "text-foreground" : "text-muted-foreground")}>
                      <span className="block max-w-[96px] truncate" title={s.name}>
                        {s.name}
                      </span>
                      <span className="block text-[10.5px] font-medium text-faint">{s.isElective ? c.takes.optional : c.takes.compulsory}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.studentId} className="hover:bg-sunk/50">
                    {canEdit ? (
                      <td className="border-b py-1.5 pl-[18px]">
                        <button type="button" onClick={() => setSelected((p) => (p.has(s.studentId) ? new Set([...p].filter((x) => x !== s.studentId)) : new Set([...p, s.studentId])))} aria-label={fullName(s)}>
                          <Tick on={selected.has(s.studentId)} />
                        </button>
                      </td>
                    ) : null}
                    <td className="border-b px-3 py-1.5">
                      <b className="font-semibold">{fullName(s)}</b>
                      <span className="ml-2 text-xs text-muted-foreground">{[s.sectionName, s.rollNumber ? c.takes.roll(s.rollNumber) : null].filter(Boolean).join(" · ")}</span>
                    </td>
                    {hasStreams ? <td className="border-b px-3 py-1.5 text-ink-2">{s.ownStream ?? c.takes.streamFollow(s.sectionStream)}</td> : null}
                    {subjects.map((sub) => {
                      const on = s.takes.includes(sub.mappingId);
                      return (
                        <td key={sub.mappingId} className="border-b px-2 py-1 text-center">
                          <button
                            type="button"
                            disabled={!canEdit || setSubjects.isPending}
                            onClick={() => void send([{ studentId: s.studentId, mappingId: sub.mappingId, takes: !on }])}
                            className={cn(
                              "inline-grid size-7 place-items-center rounded-[8px] transition-colors",
                              on ? (sub.isElective ? "bg-primary text-white" : "bg-primary-tint text-primary-strong") : "bg-sunk text-faint hover:bg-neutral-tint",
                              !sub.isElective && !on && "bg-danger-tint text-danger",
                            )}
                            aria-label={`${fullName(s)} ${sub.name}`}
                          >
                            {on ? <CheckIcon className="size-3.5" strokeWidth={3} /> : <MinusIcon className="size-3.5" />}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Note tone="info" className="m-[18px]">
            {c.takes.hasMarksWarn}
          </Note>
        </>
      )}
      {streamOpen && picked ? (
        <DeskDialog
          title={c.takes.streamTitle(selected.size)}
          confirm={e.save}
          pending={setStream.isPending}
          onClose={() => setStreamOpen(false)}
          onSubmit={() =>
            void setStream
              .mutateAsync({ ...base, academicYearId: yearId, classId: picked, studentIds: [...selected], stream: stream.trim() || null })
              .then(async (out) => {
                await refresh();
                toast.success(c.takes.changed(out.changed));
                setStreamOpen(false);
              })
              .catch((err) => toast.error(errorMessage(err)))
          }
        >
          <Field label={c.takes.stream} hint={c.takes.streamClear}>
            <input className={inputClass} value={stream} onChange={(ev) => setStreamText(ev.target.value)} placeholder={c.takes.streamPh} autoFocus />
          </Field>
        </DeskDialog>
      ) : null}
    </Card>
  );
}
