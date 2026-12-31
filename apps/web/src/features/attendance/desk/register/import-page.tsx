"use client";

import {
  CODE_STATUS,
  STATUS_CODE,
  matchRegisterRows,
  parseRegisterAnswer,
  registerQuestion,
  totalAgrees,
  type RegisterCell,
  type RegisterCode,
} from "@repo/contracts/register-draft";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, CopyIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { ChatbotButtons } from "@/components/chatbot-buttons";
import { Spinner } from "@/components/ui/spinner";
import { LoadFailed, readFailed } from "@/components/load-failed";
import { Note } from "@/features/exams/desk/ui";
import { Card, Seg, Skeleton, btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { intlLocale } from "@/lib/i18n";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { attendanceCopy } from "../copy";
import { useSectionRoster } from "../roster";
import { SectionPicker, useSectionOptions } from "../section-picker";
import { STATUSES, addDaysIso, type MarkStatus } from "../shared";

const t = attendanceCopy.importReg;
const MONTH = new Intl.DateTimeFormat(intlLocale, { month: "long", year: "numeric", timeZone: "UTC" });
// The question to the chatbot is English (its reply is parsed), so its month name is too.
const MONTH_EN = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const WD = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const lastDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
};
const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1 + n, 1)).toISOString().slice(0, 7);
};
const isSchool = (k: string) => k === "working" || k === "half_day" || k === "exam_day";

/** The register's cell colours, keyed by our codes. */
const CELL: Record<RegisterCode, string> = {
  P: "",
  A: "bg-absent text-white",
  L: "bg-[#FDECC8] text-[#93400A]",
  H: "bg-[linear-gradient(135deg,#D3EEDD_50%,#FAD7D3_50%)] text-ink-2 text-[10px]",
  O: "bg-neutral-tint text-neutral text-[10px]",
};
const SHORT: Record<RegisterCode, string> = { P: "P", A: "A", L: "L", H: "½", O: "Lv" };

type Day = { d: number; date: string; wd: number; kind: string; school: boolean; future: boolean };
type Pop = { line: number; day: number; x: number; y: number };

/**
 * IMPORT A PAPER REGISTER PAGE (ADR-087, release 2). Two steps on one page:
 * ask the school's own chatbot (we write the question, it reads the photo),
 * then a preview in the register's own layout, checked against the calendar
 * and the page's totals. Nothing is saved until Save.
 */
export function RegisterImportPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { scopeArgs, activeSession, has, schoolId, schools } = useActiveContext();
  const utils = trpc.useUtils();
  const yearId = activeSession?.id ?? "";
  const today = todayIso();
  const { options } = useSectionOptions();
  const [sectionId, setSectionId] = useState(params.get("section") ?? "");
  const [month, setMonth] = useState(params.get("month") ?? today.slice(0, 7));
  const [text, setText] = useState("");
  const [stage, setStage] = useState<"ask" | "review">("ask");
  const [edits, setEdits] = useState<Map<string, RegisterCell | null>>(new Map());
  const [picks, setPicks] = useState<Map<number, string>>(new Map());
  const [replace, setReplace] = useState<"keep" | "replace">("keep");
  const [pop, setPop] = useState<Pop | null>(null);
  const [showQuestion, setShowQuestion] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!sectionId && options.length) setSectionId(options[0]!.id);
  }, [sectionId, options]);

  const from = `${month}-01`;
  const to = lastDay(month);
  const readTo = to < today ? to : today;
  const section = options.find((o) => o.id === sectionId);
  const canWrite = has("attendance:create");
  const ready = Boolean(yearId && sectionId);

  const calendar = trpc.attendance.calendar.list.useQuery({ ...scopeArgs(), academicYearId: yearId, month: Number(month.slice(5)) }, { enabled: Boolean(yearId), staleTime: 60_000 });
  const history = trpc.attendance.statusHistory.useQuery({ ...scopeArgs(), sectionId, fromDate: from, toDate: readTo }, { enabled: ready && from <= today });
  const { roster, query: rosterQuery } = useSectionRoster(sectionId);

  const days = useMemo<Day[]>(() => {
    const kinds = new Map((calendar.data ?? []).map((d) => [d.date, d.dayType as string]));
    const list: Day[] = [];
    for (let s = from; s <= to; s = addDaysIso(s, 1)) {
      const wd = new Date(`${s}T00:00:00Z`).getUTCDay();
      const kind = kinds.get(s) ?? (wd === 0 ? "weekend" : "working");
      list.push({ d: Number(s.slice(8)), date: s, wd, kind, school: isSchool(kind), future: s > today });
    }
    return list;
  }, [calendar.data, from, to, today]);
  const dayOf = useMemo(() => new Map(days.map((d) => [d.d, d])), [days]);
  const schoolDays = days.filter((d) => d.school && !d.future);

  const existing = useMemo(() => {
    const m = new Map<string, MarkStatus>();
    for (const r of history.data ?? []) m.set(`${r.studentId}|${r.date}`, r.status as MarkStatus);
    return m;
  }, [history.data]);

  const sessionStart = activeSession?.startDate?.slice(0, 7) ?? "0000-00";
  const firstDay = activeSession?.onMskoolFrom ?? null;
  const lastMonth = [activeSession?.endDate?.slice(0, 7) ?? "9999-99", today.slice(0, 7)].sort()[0]!;

  // ---- the question
  const school = schools.find((s) => s.id === schoolId);
  const question = useMemo(
    () =>
      registerQuestion({
        schoolName: school?.name ?? "our school",
        sectionLabel: section?.label ?? "",
        month,
        monthName: MONTH_EN.format(new Date(`${from}T00:00:00Z`)),
        schoolDays: schoolDays.map((d) => d.d),
        students: roster.filter((r) => booksIn(r, from)).map((r) => ({ roll: r.roll, name: r.name })),
      }),
    [school, section, month, from, schoolDays, roster],
  );

  // ---- the reply
  const parsed = useMemo(() => (text.trim() ? parseRegisterAnswer(text) : null), [text]);
  const auto = useMemo(() => (parsed ? matchRegisterRows(parsed.rows, roster.map((r) => ({ studentId: r.studentId, roll: r.roll, name: r.name }))) : []), [parsed, roster]);
  const byId = useMemo(() => new Map(roster.map((r) => [r.studentId, r])), [roster]);

  const rows = useMemo(() => {
    if (!parsed) return [];
    return parsed.rows.map((r, i) => {
      const pick = picks.get(r.line);
      const skipped = pick === "skip";
      const studentId = skipped ? null : (pick ?? auto[i]?.studentId ?? null);
      const how = pick ? null : (auto[i]?.how ?? null);
      const cells = new Map(r.cells);
      for (const d of days) {
        const key = `${r.line}|${d.d}`;
        if (!edits.has(key)) continue;
        const v = edits.get(key);
        if (v) cells.set(d.d, v);
        else cells.delete(d.d);
      }
      const student = studentId ? byId.get(studentId) : undefined;
      const inSection = (day: Day) => !student || booksIn(student, day.date);
      const saveable = (day: Day) => day.school && !day.future && inSection(day);
      let read = 0;
      let unsure = 0;
      let off = 0;
      let blanks = 0;
      // The page's total counts school days only, so a stray mark on a holiday doesn't count.
      const counted = new Map([...cells].filter(([day]) => dayOf.get(day)?.school));
      for (const d of days) {
        const c = cells.get(d.d);
        if (d.school && (c?.code === "P" || c?.code === "L")) read += 1;
        if (!saveable(d)) {
          if (c && !d.future && !d.school) off += 1;
          continue;
        }
        if (!c) blanks += 1;
        else if (c.unsure) unsure += 1;
      }
      const agrees = r.totalUnsure || totalAgrees(counted, r.total);
      return { ...r, studentId, student, skipped, how, cells, read, unsure, off, blanks, agrees, saveable, inSection };
    });
  }, [parsed, picks, auto, edits, days, dayOf, byId]);

  const matchedRows = rows.filter((r) => r.studentId);
  const used = new Set(matchedRows.map((r) => r.studentId!));
  const unmatched = rows.filter((r) => !r.studentId && !r.skipped);
  const missing = roster.filter((r) => booksIn(r, from) && !used.has(r.studentId));
  const payload = matchedRows.map((r) => ({
    studentId: r.studentId!,
    marks: days.flatMap((d) => {
      const c = r.cells.get(d.d);
      return c?.code && !c.unsure && r.saveable(d) ? [{ date: d.date, status: CODE_STATUS[c.code] }] : [];
    }),
  })).filter((r) => r.marks.length > 0);
  const toSave = payload.reduce((n, r) => n + r.marks.length, 0);
  const clash = payload.reduce((n, r) => n + r.marks.filter((m) => existing.has(`${r.studentId}|${m.date}`)).length, 0);
  const willSave = replace === "replace" ? toSave : toSave - clash;
  const totalsOff = matchedRows.filter((r) => !r.agrees);
  const unsureCount = rows.filter((r) => !r.skipped).reduce((n, r) => n + r.unsure, 0);
  const offCount = matchedRows.reduce((n, r) => n + r.off, 0);
  const blankCount = matchedRows.reduce((n, r) => n + r.blanks, 0);
  const otherPage =
    parsed &&
    ((parsed.month && parsed.month !== month) ||
      (parsed.sectionLabel && section && parsed.sectionLabel.toLowerCase().replace(/\s+/g, "") !== section.label.toLowerCase().replace(/\s+/g, "")));

  const save = trpc.attendance.importRegisterMonth.useMutation({
    onSuccess: async (out) => {
      toast.success(t.saved(out.saved, out.kept));
      await Promise.all([utils.attendance.statusHistory.invalidate(), utils.student.roster.invalidate(), utils.attendance.summary.invalidate()]);
      router.push(`/attendance/register?section=${sectionId}&month=${month}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const change = (next: { section?: string; month?: string }) => {
    const s = next.section ?? sectionId;
    const m = next.month ?? month;
    setSectionId(s);
    setMonth(m);
    setText("");
    setEdits(new Map());
    setPicks(new Map());
    setStage("ask");
    router.replace(`/attendance/register/import?section=${s}&month=${m}`);
  };

  const copy = async () => {
    await navigator.clipboard.writeText(question);
    setCopied(true);
    toast.success(t.copied);
    setTimeout(() => setCopied(false), 2000);
  };

  const scrollTo = (line: number) => document.getElementById(`reg-line-${line}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  const openCell = (e: React.MouseEvent, line: number, day: number) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = Math.max(12, Math.min(rect.left + rect.width / 2 - 140, window.innerWidth - 292));
    const y = rect.bottom + 150 > window.innerHeight ? rect.top - 142 : rect.bottom + 8;
    setPop({ line, day, x, y });
  };
  const setCell = (line: number, day: number, code: RegisterCode | null) => {
    setEdits((m) => new Map(m).set(`${line}|${day}`, code ? { code, unsure: false } : null));
    setPop(null);
  };

  if (!has("attendance:read")) return <p className="p-8 text-muted-foreground">{attendanceCopy.noAccess}</p>;
  const loading = rosterQuery.isLoading || calendar.isLoading || (history.isLoading && from <= today);

  return (
    <div className="pb-10">
      <Link href={`/attendance/register?section=${sectionId}&month=${month}`} className="mt-1 inline-flex items-center gap-1 text-[13px] font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-3.5" />
        {t.backToRegister}
      </Link>
      <div className="mt-2 mb-5 flex flex-wrap items-end gap-4">
        <div className="min-w-0">
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{stage === "ask" ? t.title : t.reviewTitle}</h1>
          <p className="mt-1.5 max-w-[640px] text-[14.5px] text-muted-foreground">
            {stage === "ask" ? t.lead : t.reviewLead(section?.label ?? "", MONTH.format(new Date(`${from}T00:00:00Z`)))}
          </p>
        </div>
      </div>

      {stage === "ask" ? (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <SectionPicker options={options} value={sectionId} onPick={(id) => change({ section: id })} placeholder={attendanceCopy.register.pickSection} />
            <div className="ml-1.5 inline-flex h-[38px] items-center rounded-[10px] bg-card shadow-[inset_0_0_0_1px_var(--line-strong)]">
              <button type="button" aria-label={attendanceCopy.register.prevMonth} disabled={month <= sessionStart} onClick={() => change({ month: shiftMonth(month, -1) })} className="grid h-[38px] w-[34px] place-items-center text-muted-foreground hover:text-foreground disabled:opacity-35">
                <ChevronLeftIcon className="size-4" />
              </button>
              <span className="min-w-[140px] px-1.5 text-center font-semibold">{MONTH.format(new Date(`${from}T00:00:00Z`))}</span>
              <button type="button" aria-label={attendanceCopy.register.nextMonth} disabled={month >= lastMonth} onClick={() => change({ month: shiftMonth(month, 1) })} className="grid h-[38px] w-[34px] place-items-center text-muted-foreground hover:text-foreground disabled:opacity-35">
                <ChevronRightIcon className="size-4" />
              </button>
            </div>
          </div>

          {loading ? (
            <Card className="grid gap-3 p-6"><Skeleton className="h-6 w-60" /><Skeleton className="h-40 w-full" /></Card>
          ) : readFailed(rosterQuery, calendar, history) ? (
            <Card><LoadFailed of={[rosterQuery, calendar, history]} /></Card>
          ) : schoolDays.length === 0 ? (
            <Note tone="info">{t.noSchoolDays}</Note>
          ) : (
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <Card className="p-5">
                <StepHead n={1} title={t.step1} />
                <p className="mt-1 text-[13px] text-muted-foreground">{t.step1Body}</p>
                <div className="mt-4 rounded-[12px] bg-sunk p-3.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
                    <b className="font-semibold whitespace-nowrap">{section?.label}</b>
                    <span className="whitespace-nowrap text-muted-foreground">· {MONTH.format(new Date(`${from}T00:00:00Z`))}</span>
                    <span className="w-full text-muted-foreground sm:ml-auto sm:w-auto">{schoolDays.length} school days · {roster.filter((r) => booksIn(r, from)).length} students</span>
                  </div>
                  <button type="button" onClick={() => setShowQuestion((v) => !v)} className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary-strong hover:underline">
                    <ChevronDownIcon className={cn("size-3.5 transition-transform", showQuestion && "rotate-180")} />
                    {showQuestion ? t.hideQuestion : t.showQuestion}
                  </button>
                  {showQuestion ? <pre className="mt-2 max-h-[260px] overflow-auto rounded-[10px] bg-card p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-ink-2 shadow-[inset_0_0_0_1px_var(--border)]">{question}</pre> : null}
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button type="button" className={btn.pri} onClick={() => void copy()}>
                    {copied ? <CheckIcon /> : <CopyIcon />}
                    {t.copy}
                  </button>
                  <ChatbotButtons question={question} buttonClassName={btn.secSm} className="contents" />
                </div>
                <p className="mt-3 text-xs text-faint">{t.privacy}</p>
                {firstDay && from < firstDay ? (
                  <p className="mt-3 border-t pt-3 text-[13px]">
                    <Link href={`/attendance/register/totals?section=${sectionId}`} className={btn.link}>{attendanceCopy.totals.instead}</Link>
                  </p>
                ) : null}
              </Card>

              <Card className="flex flex-col p-5">
                <StepHead n={2} title={t.step2} />
                <p className="mt-1 text-[13px] text-muted-foreground">{t.step2Body}</p>
                <textarea
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setEdits(new Map());
                    setPicks(new Map());
                  }}
                  placeholder={t.placeholder}
                  spellCheck={false}
                  aria-label={t.step2}
                  className="mt-4 min-h-[220px] w-full resize-y rounded-[12px] border border-line-strong bg-card p-3 font-mono text-[12px] outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15"
                />
                <div className="mt-3 space-y-2">
                  {text.trim() && !parsed ? <Note tone="cri">{t.notFound}</Note> : null}
                  {existing.size > 0 ? <p className="text-[12.5px] text-muted-foreground">{t.already(existing.size)}</p> : null}
                </div>
                <div className="mt-3 flex items-center gap-3">
                  {parsed ? (
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary-strong">
                      <CheckIcon className="size-4" />
                      {t.found(parsed.rows.length)}
                    </span>
                  ) : null}
                  <button type="button" className={cn(btn.pri, "ml-auto")} disabled={!parsed} onClick={() => setStage("review")}>
                    {t.check}
                    <ArrowRightIcon />
                  </button>
                </div>
              </Card>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-4">
            <Stat label={t.stats.read} value={rows.length} sub={t.stats.matched(matchedRows.length)} />
            <Stat label={t.stats.toSave} value={willSave} />
            <Stat label={t.stats.look} value={unmatched.length + totalsOff.length + unsureCount} tone="cau" sub={unsureCount ? `${unsureCount} unclear ${unsureCount === 1 ? "mark" : "marks"}` : undefined} />
            <Stat label={t.stats.inMskool} value={clash} />
          </div>

          <div className="mb-4 space-y-2">
            {otherPage ? <Note tone="cri">{t.problems.otherPage(parsed!.sectionLabel, parsed!.month)}</Note> : null}
            {unmatched.length ? <Problem tone="cri" text={t.problems.unmatched(unmatched.length)} onShow={() => scrollTo(unmatched[0]!.line)} /> : null}
            {totalsOff.length ? <Problem text={t.problems.totals(totalsOff.length)} onShow={() => scrollTo(totalsOff[0]!.line)} /> : null}
            {unsureCount ? <Problem text={t.problems.unclear(unsureCount)} onShow={() => scrollTo(rows.find((r) => r.unsure && !r.skipped)!.line)} /> : null}
            {offCount ? <Problem tone="info" text={t.problems.offDays(offCount)} /> : null}
            {blankCount ? <Problem tone="info" text={t.problems.blanks(blankCount)} /> : null}
            {missing.length ? <Problem tone="info" text={t.problems.missing(missing.length > 6 ? `${missing.slice(0, 5).map((m) => m.name).join(", ")} and ${missing.length - 5} more` : missing.map((m) => m.name).join(", "))} /> : null}
            {!otherPage && !unmatched.length && !totalsOff.length && !unsureCount ? <Note tone="pos">{t.allGood}</Note> : null}
          </div>

          <Card className="overflow-hidden">
            <div className="max-h-[calc(100vh-330px)] overflow-auto">
              <table className="border-separate border-spacing-0 text-[12.5px]">
                <thead>
                  <tr>
                    <th className="sticky top-0 left-0 z-[4] h-[46px] min-w-[170px] border-b bg-card px-3.5 sm:min-w-[240px] text-left text-[11px] font-semibold text-muted-foreground shadow-[inset_-1px_0_0_var(--border)]">{attendanceCopy.register.student}</th>
                    {days.map((d) => (
                      <th key={d.d} className={cn("sticky top-0 z-[3] h-[46px] w-7 min-w-7 border-b bg-card p-0 text-center text-[11px] leading-[1.15] font-semibold text-muted-foreground", colBg(d))}>
                        <b className={cn("block text-[12.5px]", d.school && !d.future ? "text-foreground" : "text-faint")}>{d.d}</b>
                        {WD[d.wd]}
                      </th>
                    ))}
                    <th className="sticky top-0 right-[52px] z-[4] w-[52px] min-w-[52px] border-b bg-card text-center text-[11px] font-semibold text-muted-foreground shadow-[inset_1px_0_0_var(--line-strong)]">{t.colRead}</th>
                    <th className="sticky top-0 right-0 z-[4] w-[52px] min-w-[52px] border-b bg-card text-center text-[11px] font-semibold text-muted-foreground">{t.colPage}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const rowBg = r.skipped ? "bg-sunk" : !r.studentId ? "bg-danger-tint/50" : !r.agrees ? "bg-caution-tint" : "bg-card";
                    return (
                      <tr key={r.line} id={`reg-line-${r.line}`} className={cn("group", r.skipped && "opacity-55")}>
                        <td className={cn("sticky left-0 z-[2] border-b px-3.5 py-1.5 shadow-[inset_-1px_0_0_var(--border)]", rowBg)}>
                          {r.studentId && r.student ? (
                            <div className="flex items-center gap-2.5 whitespace-nowrap">
                              <span className="inline-block w-[22px] font-medium text-muted-foreground">{r.student.roll ?? "–"}</span>
                              <div className="min-w-0">
                                <div className="text-[13px] font-semibold">{r.student.name}</div>
                                {r.how === "roll" || plain(r.name) !== plain(r.student.name) ? (
                                  <div className="text-[11.5px] text-muted-foreground">{r.how === "roll" ? `${t.byRoll} · ` : ""}{t.readAs(r.name)}</div>
                                ) : null}
                              </div>
                              {picks.has(r.line) ? (
                                <button type="button" className="ml-auto text-[11.5px] font-semibold text-muted-foreground hover:text-foreground" onClick={() => setPicks((m) => { const n = new Map(m); n.delete(r.line); return n; })}>
                                  {t.change}
                                </button>
                              ) : null}
                            </div>
                          ) : (
                            <div className="flex flex-col gap-1">
                              <span className="text-[12px] text-muted-foreground">{t.readAs(`${r.roll ? `${r.roll} · ` : ""}${r.name || "?"}`)}</span>
                              <select
                                aria-label={t.pickStudent}
                                value={r.skipped ? "skip" : ""}
                                onChange={(e) => setPicks((m) => new Map(m).set(r.line, e.target.value))}
                                className="h-8 w-[210px] rounded-lg border border-line-strong bg-card px-2 text-[12.5px] font-semibold outline-none focus:border-primary"
                              >
                                <option value="" disabled>{t.pickStudent}</option>
                                {roster.filter((s) => !used.has(s.studentId) && booksIn(s, from)).map((s) => (
                                  <option key={s.studentId} value={s.studentId}>{s.roll ? `${s.roll} · ` : ""}{s.name}</option>
                                ))}
                                <option value="skip">{t.skip}</option>
                              </select>
                            </div>
                          )}
                        </td>
                        {days.map((d) => {
                          const c = r.cells.get(d.d);
                          const saveable = r.saveable(d);
                          const had = r.studentId ? existing.get(`${r.studentId}|${d.date}`) : undefined;
                          const title = !d.school && c ? t.offDay : r.studentId && !r.inSection(d) ? t.notInSection : c?.unsure ? t.unsure : undefined;
                          return (
                            <td key={d.d} className={cn("h-10 w-7 min-w-7 border-b p-0 text-center", colBg(d), r.skipped && "bg-transparent")}>
                              {c || (saveable && !r.skipped) ? (
                                <button
                                  type="button"
                                  title={title}
                                  disabled={r.skipped || !canWrite || d.future}
                                  onClick={(e) => openCell(e, r.line, d.d)}
                                  className={cn(
                                    "relative inline-grid size-6 place-items-center rounded-[7px] text-[11px] font-bold hover:shadow-[0_0_0_1.5px_var(--foreground)] disabled:hover:shadow-none",
                                    c?.code && !c.unsure ? CELL[c.code] : "",
                                    c?.unsure && "bg-caution-tint text-caution shadow-[inset_0_0_0_1.5px_var(--caution)]",
                                    !c && "text-faint opacity-0 group-hover:opacity-40 hover:!opacity-100",
                                    c && (!saveable || (r.studentId && !r.inSection(d))) && "opacity-35 line-through",
                                  )}
                                >
                                  {c?.unsure ? "?" : c?.code === "P" ? <span className="size-1.5 rounded-full bg-present opacity-75" /> : c?.code ? SHORT[c.code] : "+"}
                                  {had && saveable && c?.code && !c.unsure ? <i className={cn("absolute -top-0.5 -right-0.5 size-1.5 rounded-full", STATUS_CODE[had] === c.code ? "bg-primary" : "bg-caution")} /> : null}
                                </button>
                              ) : null}
                            </td>
                          );
                        })}
                        <td className={cn("sticky right-[52px] z-[2] border-b text-center font-semibold shadow-[inset_1px_0_0_var(--line-strong)]", rowBg)}>{r.read}</td>
                        <td className={cn("sticky right-0 z-[2] border-b text-center font-semibold", rowBg, !r.agrees && !r.skipped && "text-caution")} title={!r.agrees && r.total !== null ? t.totalOff(r.total, r.read) : undefined}>
                          {r.total ?? "–"}
                          {r.totalUnsure ? "?" : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-4 border-t px-4 py-3 text-[12.5px] text-muted-foreground">
              {STATUSES.map((s) => {
                const code = STATUS_CODE[s.key];
                return (
                  <span key={s.key} className="inline-flex items-center gap-[7px]">
                    <i className={cn("inline-grid size-5 place-items-center rounded-md text-[10px] font-bold not-italic", CELL[code], code === "P" && "bg-transparent")}>
                      {code === "P" ? <span className="size-1.5 rounded-full bg-present opacity-75" /> : SHORT[code]}
                    </i>
                    {s.label}
                  </span>
                );
              })}
              <span className="inline-flex items-center gap-[7px]"><i className="inline-grid size-5 place-items-center rounded-md bg-caution-tint text-[10px] font-bold text-caution not-italic shadow-[inset_0_0_0_1.5px_var(--caution)]">?</i>{t.unsure.split(".")[0]}</span>
              <span className="inline-flex items-center gap-[7px]"><i className="size-1.5 rounded-full bg-caution" />{t.stats.inMskool}</span>
            </div>
          </Card>

          <div className="sticky bottom-0 z-[20] -mx-1 mt-4 rounded-[14px] bg-white/95 shadow-[0_0_0_1px_var(--border),0_-8px_24px_rgb(16_24_40/0.06)] backdrop-blur-[8px]">
            <div className="flex flex-wrap items-center gap-3 px-5 py-3.5">
              {clash > 0 ? (
                <div className="flex items-center gap-2.5 text-[13px]">
                  <span className="font-semibold">{t.keepTitle}</span>
                  <Seg label={t.keepTitle} value={replace} onChange={setReplace} options={[{ value: "keep", label: `${t.keep} (${clash})` }, { value: "replace", label: t.replace }]} />
                </div>
              ) : null}
              <span className="flex-1" />
              <button type="button" className={btn.ghost} onClick={() => setStage("ask")} disabled={save.isPending}>
                <ArrowLeftIcon />
                {t.back}
              </button>
              <button
                type="button"
                className={cn(btn.pri, "h-[42px] rounded-[11px] px-[18px] text-sm")}
                disabled={!canWrite || willSave === 0 || save.isPending}
                onClick={() => save.mutate({ ...scopeArgs(), sectionId, month, replace: replace === "replace", rows: payload })}
              >
                {save.isPending ? <Spinner /> : null}
                {save.isPending ? t.saving : willSave === 0 ? t.nothing : t.save(willSave)}
              </button>
            </div>
          </div>
        </>
      )}

      {pop ? <CellPicker pop={pop} onPick={(code) => setCell(pop.line, pop.day, code)} onClose={() => setPop(null)} day={dayOf.get(pop.day)} /> : null}
    </div>
  );
}

type Books = { leftOn: string | null };

/**
 * In the section some time from a on. Same rule as the server's import: the
 * page is the truth for who sat in class, so an enrolment date (often just
 * when someone was typed in) doesn't stop a mark; leaving does.
 */
function booksIn(r: Books, a: string) {
  return !r.leftOn || r.leftOn > a;
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");


function colBg(d: Day) {
  if (d.future) return "bg-[#FAFAFB]";
  return d.kind === "weekend" ? "bg-[#FAFAFB]" : d.kind === "holiday" ? "bg-[repeating-linear-gradient(135deg,#FAFAFB_0_5px,#F2F4F7_5px_10px)]" : d.kind === "exam_day" ? "bg-[#F6F5FE]" : "";
}

function StepHead({ n, title }: { n: number; title: string }) {
  return (
    <h2 className="flex items-center gap-2 text-[15px] font-semibold">
      <span className="grid size-[22px] place-items-center rounded-full bg-foreground text-[11.5px] text-white">{n}</span>
      {title}
    </h2>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: "cau" | "pos" }) {
  return (
    <Card className="px-4 py-3.5">
      <div className="text-xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">{label}</div>
      <div className={cn("mt-1.5 font-heading text-[26px] leading-none font-medium tabular-nums", tone === "cau" && value > 0 && "text-caution", tone === "pos" && "text-primary-strong")}>{value}</div>
      {sub ? <div className="mt-1 text-[12.5px] text-muted-foreground">{sub}</div> : null}
    </Card>
  );
}

function Problem({ text, onShow, tone = "cau" }: { text: string; onShow?: () => void; tone?: "cau" | "cri" | "info" }) {
  return (
    <Note
      tone={tone}
      action={
        onShow ? (
          <button type="button" className="text-[13px] font-semibold underline-offset-2 hover:underline" onClick={onShow}>
            {t.show}
          </button>
        ) : undefined
      }
    >
      {text}
    </Note>
  );
}

/** Pick one mark for a cell: the five, or empty. */
function CellPicker({ pop, day, onPick, onClose }: { pop: Pop; day?: Day; onPick: (code: RegisterCode | null) => void; onClose: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <>
      <button type="button" aria-label={attendanceCopy.register.cancel} className="fixed inset-0 z-[60] cursor-default" onClick={onClose} />
      <div role="dialog" aria-label={day ? day.date : undefined} className="fixed z-[70] w-[280px] rounded-[14px] bg-popover p-3 shadow-pop" style={{ left: pop.x, top: pop.y }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
        {day ? <div className="mb-2 text-[12.5px] font-semibold text-muted-foreground">{new Intl.DateTimeFormat(intlLocale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day.date}T00:00:00Z`))}</div> : null}
        <div className="grid grid-cols-6 gap-1">
          {STATUSES.map((s, i) => {
            const code = STATUS_CODE[s.key];
            return (
              <button
                key={s.key}
                ref={i === 0 ? first : undefined}
                type="button"
                onClick={() => onPick(code)}
                className="flex h-11 flex-col items-center justify-center gap-px rounded-[9px] text-xs leading-[1.1] font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk"
              >
                {s.short}
                <small className="text-[9.5px] font-medium text-muted-foreground">{s.key === "on_leave" ? attendanceCopy.status.leaveShort : s.label}</small>
              </button>
            );
          })}
          <button type="button" onClick={() => onPick(null)} className="flex h-11 flex-col items-center justify-center gap-px rounded-[9px] text-xs font-semibold text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk">
            –<small className="text-[9.5px] font-medium">{t.empty}</small>
          </button>
        </div>
      </div>
    </>
  );
}
