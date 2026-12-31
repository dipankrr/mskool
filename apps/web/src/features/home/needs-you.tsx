"use client";

import { CalendarCheckIcon, CameraIcon, CheckCircle2Icon, ClipboardCheckIcon, ClockIcon, ReceiptIcon, UserPlusIcon, WalletIcon } from "lucide-react";
import Link from "@/components/link";
import { useState } from "react";
import { toast } from "sonner";

import { attendanceCopy } from "@/features/attendance/desk/copy";
import { dayShort } from "@/features/attendance/desk/shared";
import { monthLong, paise, rupees, rupeesOf } from "@/features/fees/desk/format";
import { Card, Skeleton, btn } from "@/features/fees/desk/ui";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { AreaIcon, Blank, Failed, Head, type Hue, type Icon } from "./bits";
import { homeCopy } from "./copy";
import { shortSection, useAttendance, useBase, useExams, useFees, useNow, useTimetableDay } from "./data";
import { uncovered } from "./logic";

const t = homeCopy.needs;
const SHOWN = 6;

type Task = {
  id: string;
  /** 0 now, 1 soon, 2 whenever. */
  rank: 0 | 1 | 2;
  icon: Icon;
  hue: Hue;
  title: string;
  sub: string;
  due?: string;
  action: string;
  href?: string;
  onClick?: () => void;
  busy?: boolean;
  main?: boolean;
};

/** The first few names, and how many more. */
const some = (names: readonly string[], n: number) => (names.length > n ? t.andMore(names.slice(0, n).join(", "), names.length - n) : names.join(", "));

function useTasks(): { tasks: Task[]; loading: boolean; failed: boolean; retry: () => void } {
  const { args, has, ready, today, organizationId, schoolId } = useBase();
  const now = useNow();
  const attendance = useAttendance();
  const timetable = useTimetableDay();
  const fees = useFees();
  const exams = useExams();
  const photos = trpc.student.photoCoverage.useQuery(args, { enabled: ready && has("student:update"), staleTime: 60_000 });
  const remind = trpc.deskReminders.attendance.useMutation();
  // Marks are only looked at for the exams whose marks are being entered or checked.
  const marking = (exams.data ?? []).filter((e) => e.status === "marks_entry" || (e.status === "under_verification" && e.publishedClasses < e.scheduledClasses)).slice(0, 4);
  const progress = trpc.useQueries((q) => marking.map((e) => q.exam.exam.progress({ ...args, id: e.id }, { enabled: ready && has("exam:read"), staleTime: 60_000 })));
  const tasks: Task[] = [];

  const unmarked = attendance.isToday && !attendance.off ? (attendance.day?.unmarked ?? []) : [];
  if (unmarked.length) {
    const canRemind = attendance.wholeSchool && Boolean(schoolId);
    tasks.push({
      id: "unmarked", rank: 0, icon: CalendarCheckIcon, hue: "attendance", due: t.today,
      title: t.unmarked(unmarked.length),
      sub: some(unmarked.map((s) => `${shortSection(s)}${s.markers[0] ? ` · ${s.markers[0]}` : ""}`), 3),
      ...(canRemind
        ? {
            action: t.remind,
            busy: remind.isPending,
            onClick: () =>
              void remind
                .mutateAsync({ organizationId, schoolId: schoolId!, sectionIds: unmarked.map((s) => s.sectionId) })
                .then((r) => {
                  const out = r as { sent: number; recently: number; noTeacher: number; alreadyMarked: number };
                  toast.success(attendanceCopy.today.reminded(out.sent, out.recently, out.noTeacher, out.alreadyMarked));
                })
                .catch((e: unknown) => toast.error(errorMessage(e))),
          }
        : { action: t.open, href: "/attendance" }),
    });
  }

  const gaps = timetable.isToday && timetable.data ? uncovered(timetable.data.sections, now) : [];
  if (gaps.length) {
    tasks.push({
      id: "gaps", rank: 0, icon: ClockIcon, hue: "classes", due: t.today,
      title: t.uncovered(gaps.length),
      sub: some(gaps.map(({ section, lesson }) => t.uncoveredItem(shortSection(section), lesson.period + 1, lesson.teachers[0]!.name.split(" ")[0]!)), 2),
      action: t.seeTimetable, href: "/timetable",
    });
  }

  const o = fees.overview;
  if (o) {
    const all = paise(o.allTimeDue);
    const older = all - paise(o.dueThisMonth);
    const due = fees.month?.due ?? null;
    const past = older > 0n || (due !== null && due < today);
    if (all > 0n) {
      tasks.push({
        id: "owed", rank: past ? 0 : 2, icon: WalletIcon, hue: "danger",
        due: due ? (due < today ? t.since(dayShort(due)) : t.dueOn(dayShort(due))) : undefined,
        title: t.overdue(o.studentsWithDue, rupeesOf(all)),
        sub: older > 0n ? t.overdueOld(rupeesOf(older), monthLong(o.month)) : t.overdueNew(monthLong(o.month)),
        action: t.seeWho, href: "/fees/dues",
      });
    }
    if (o.pending.count > 0 && has("fee_payment:read")) {
      const oldest = fees.desk?.pendingOldest?.slice(0, 10);
      tasks.push({
        id: "pending", rank: 1, icon: ReceiptIcon, hue: "fees",
        due: oldest ? t.daysOld(Math.round((Date.parse(today) - Date.parse(oldest)) / 86_400_000)) : undefined,
        title: t.pending(o.pending.count), sub: t.pendingSub(rupees(o.pending.amount)),
        action: t.review, href: "/fees/receipts?status=pending",
      });
    }
    if (o.studentsNotBilled > 0) {
      tasks.push({ id: "notBilled", rank: 2, icon: UserPlusIcon, hue: "staff", title: t.notBilled(o.studentsNotBilled), sub: t.notBilledSub, action: t.check, href: has("fee_structure:read") ? "/fees/check" : "/fees/dues" });
    }
  }

  marking.forEach((exam, i) => {
    const rows = (progress[i]?.data?.rows ?? []).filter((r) => r.students > 0);
    if (rows.length === 0) return;
    const missing = rows.filter((r) => r.entered < r.students);
    if (missing.length) {
      tasks.push({
        id: `marks-${exam.id}`, rank: 1, icon: ClipboardCheckIcon, hue: "exams",
        title: t.marksMissing(exam.name, missing.length, rows.length),
        sub: t.marksSub(new Set(missing.map((r) => r.sectionId ?? r.classId)).size),
        action: t.seePapers, href: `/exams/${exam.id}?tab=marks`,
      });
    } else if (exam.status === "under_verification" && has("exam:publish")) {
      tasks.push({
        id: `ready-${exam.id}`, rank: 1, icon: ClipboardCheckIcon, hue: "exams", due: t.readyTag, main: true,
        title: t.ready(exam.name), sub: t.readySub(exam.scheduledClasses - exam.publishedClasses),
        action: t.publish, href: `/exams/${exam.id}?tab=results`,
      });
    }
  });

  const noPhoto = (photos.data ?? []).reduce((n, s) => n + s.total - s.withPhoto, 0);
  if (noPhoto > 0) tasks.push({ id: "photos", rank: 2, icon: CameraIcon, hue: "students", title: t.noPhoto(noPhoto), sub: t.noPhotoSub, action: t.photoDay, href: "/students/photos" });

  return {
    tasks: tasks.sort((a, b) => a.rank - b.rank),
    // "Nothing needs you" is only true when every part answered.
    failed: attendance.failed || fees.failed || exams.isError || photos.isError || timetable.isError || progress.some((p) => p.isError),
    retry: () => {
      attendance.retry();
      void Promise.all([fees.failed ? fees.retry() : null, ...[exams, photos, timetable, ...progress].map((q) => (q.isError ? q.refetch() : null))]);
    },
    loading: attendance.loading || (fees.enabled && fees.loading) || exams.isLoading || photos.isLoading || timetable.loading || progress.some((p) => p.isLoading),
  };
}

export function NeedsYou() {
  const { tasks, loading, failed, retry } = useTasks();
  const [all, setAll] = useState(false);
  const shown = all ? tasks : tasks.slice(0, SHOWN);
  return (
    <Card className="flex h-full flex-col">
      <Head
        title={t.title}
        meta={
          <span className="flex items-center gap-2">
            {tasks.length ? <span className="rounded-full bg-foreground px-[7px] text-xs leading-5 font-semibold text-white">{tasks.length}</span> : null}
            {tasks.length > 1 ? t.meta : null}
          </span>
        }
      />
      {tasks.length === 0 && !loading && failed ? (
        <div className="grid flex-1 place-items-center"><Failed retry={retry} /></div>
      ) : tasks.length === 0 && !loading ? (
        <div className="grid flex-1 place-items-center">
          <div className="flex flex-col items-center">
            <CheckCircle2Icon className="mt-6 size-7 text-present" aria-hidden />
            <div className="-mt-6">
              <Blank title={t.clear} body={t.clearBody} />
            </div>
          </div>
        </div>
      ) : (
        <ul className="px-2 pt-1.5 pb-2">
          {shown.map((task) => (
            <li key={task.id} className="flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-xl px-2.5 py-[11px] transition-colors hover:bg-sunk sm:flex-nowrap [&+li]:shadow-[0_-1px_0_var(--border)] hover:[&+li]:shadow-none">
              <AreaIcon icon={task.icon} hue={task.hue} size={32} />
              <div className="min-w-0 flex-1">
                <b className="block leading-[1.35] font-semibold">{task.title}</b>
                <span className="block truncate text-[12.5px] text-muted-foreground" title={task.sub}>{task.sub}</span>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2.5">
                {task.due ? <span className={cn("text-xs font-semibold whitespace-nowrap", ["text-danger", "text-caution", "font-medium text-muted-foreground"][task.rank])}>{task.due}</span> : null}
                {task.href ? (
                  <Link href={task.href} className={task.main ? cn(btn.pri, "h-[30px] rounded-lg px-2.5 text-[12.5px]") : btn.secSm}>{task.action}</Link>
                ) : (
                  <button type="button" className={btn.secSm} disabled={task.busy} onClick={task.onClick}>{task.action}</button>
                )}
              </div>
            </li>
          ))}
          {loading ? (
            <li className="flex items-center gap-3.5 px-2.5 py-[11px]">
              <Skeleton className="size-8 rounded-[9px]" />
              <span className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-3.5 w-3/5" />
                <Skeleton className="h-3 w-2/5" />
              </span>
            </li>
          ) : null}
          {tasks.length > SHOWN ? (
            <li className="px-2.5 pt-2 pb-1">
              <button type="button" className={cn(btn.link, "text-[13px]")} onClick={() => setAll(!all)}>{all ? t.less : t.more(tasks.length - SHOWN)}</button>
            </li>
          ) : null}
        </ul>
      )}
    </Card>
  );
}
