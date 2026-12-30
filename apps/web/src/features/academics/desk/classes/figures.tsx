"use client";

import Link from "@/components/link";
import type { ReactNode } from "react";

import { todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";

import { academicsCopy as c } from "../copy";
import { sumStrength, useAcademicsBase, useClassList, useSectionList, useStrength, useTeachingOverview, useTerms } from "../data";
import { Card, Skeleton, daysBetween, fmtDate } from "../ui";

const f = c.figures;

/**
 * The top of the Classes page: the session at a glance — classes, students,
 * subjects with a teacher, class teachers (when the school uses them) and the
 * term running now. Each figure that has a page of its own opens it. The
 * figures share the pages' cached reads, so they never disagree with them.
 */
export function ClassesFigures() {
  const { has, yearId } = useAcademicsBase();
  const classes = useClassList();
  const sections = useSectionList();
  const strength = useStrength();
  const overview = useTeachingOverview();
  const terms = useTerms();

  if (!classes.data || !sections.data) {
    return (
      <Card className="mb-4 h-[96px] p-4">
        <Skeleton className="h-full w-full" />
      </Card>
    );
  }

  const allSections = [...sections.byClass.values()].flat();
  const total = sumStrength([...strength.bySection.values()]);
  const seats = allSections.every((s) => s.maxStudents) ? allSections.reduce((a, s) => a + (s.maxStudents ?? 0), 0) : null;

  const data = overview.data;
  const ctOn = data?.classTeachersEnabled ?? false;
  const subjectSlots = data ? data.totals.slots - (ctOn ? data.sections.length : 0) : 0;
  const subjectFilled = data ? subjectSlots - data.totals.noTeacher : 0;

  const today = todayIso();
  const running = terms.rows.find((r) => r.startDate <= today && r.endDate >= today) ?? null;
  const next = running ? null : (terms.rows.filter((r) => r.startDate > today).sort((a, b) => a.startDate.localeCompare(b.startDate))[0] ?? null);

  const cells: ReactNode[] = [
    <Figure key="classes" label={f.classes} value={classes.rows.length} note={c.nSections(allSections.length)} />,
    <Figure
      key="students"
      label={f.students}
      value={total.students}
      of={seats ?? undefined}
      ofLabel={seats ? f.seats : undefined}
      meter={seats ? { value: total.students, max: seats, over: total.students > seats } : undefined}
      note={seats ? undefined : total.students ? f.boysGirls(total.boys, total.girls) : f.noStudents}
      href="/students"
    />,
  ];

  if (has("teacher_assignment:read") && yearId) {
    cells.push(
      data ? (
        <Figure
          key="teachers"
          label={f.subjectTeachers}
          value={subjectFilled}
          of={subjectSlots}
          meter={subjectSlots ? { value: subjectFilled, max: subjectSlots } : undefined}
          note={subjectSlots ? undefined : f.noSlots}
          href="/teaching"
        />
      ) : (
        <FigureLoading key="teachers" label={f.subjectTeachers} />
      ),
    );
    if (ctOn && data) {
      const filled = data.sections.length - data.totals.noClassTeacher;
      cells.push(
        <Figure
          key="ct"
          label={f.classTeachers}
          value={filled}
          of={data.sections.length}
          meter={data.sections.length ? { value: filled, max: data.sections.length } : undefined}
          href="/teaching"
        />,
      );
    }
  }

  if (has("academic_year:read") && yearId) {
    cells.push(
      !terms.data ? (
        <FigureLoading key="term" label={f.term} />
      ) : running ? (
        <Figure
          key="term"
          label={f.term}
          text={running.name}
          note={f.termLeft(Math.max(0, daysBetween(today, running.endDate)), fmtDate(running.endDate))}
          href="/terms"
        />
      ) : (
        <Figure
          key="term"
          label={f.term}
          text={terms.rows.length ? f.noTermNow : f.noTerms}
          muted
          note={next ? f.nextTerm(next.name, fmtDate(next.startDate)) : undefined}
          href="/terms"
        />
      ),
    );
  }

  return (
    <Card className="mb-4 overflow-hidden">
      <div className="grid divide-x divide-line" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
        {cells}
      </div>
    </Card>
  );
}

function Figure({
  label,
  value,
  text,
  of,
  ofLabel,
  meter,
  note,
  muted,
  href,
}: {
  label: string;
  value?: number;
  text?: string;
  of?: number;
  ofLabel?: string;
  meter?: { value: number; max: number; over?: boolean };
  note?: string;
  muted?: boolean;
  href?: string;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2 text-[12.5px] font-medium text-muted-foreground">
        {label}
        {href ? <span className="text-faint opacity-0 transition-opacity group-hover:opacity-100">→</span> : null}
      </div>
      {text !== undefined ? (
        <div className={cn("mt-1.5 truncate font-heading text-[19px] leading-tight font-medium", muted && "text-muted-foreground")}>{text}</div>
      ) : (
        <div className="mt-1 font-heading text-[26px] leading-none font-medium tabular-nums">
          {value}
          {of !== undefined ? (
            <span className="text-[15px] text-muted-foreground">
              {" "}
              / {of}
              {ofLabel ? ` ${ofLabel}` : ""}
            </span>
          ) : null}
        </div>
      )}
      {meter ? (
        <span className="mt-2.5 block h-1.5 overflow-hidden rounded-full bg-neutral-tint">
          <i
            className={cn("block h-full rounded-full", meter.over ? "bg-danger" : meter.value >= meter.max ? "bg-primary" : "bg-caution")}
            style={{ width: `${Math.min(100, (meter.value / meter.max) * 100)}%` }}
          />
        </span>
      ) : null}
      {note ? <p className="mt-2 truncate text-[12.5px] text-muted-foreground">{note}</p> : null}
    </>
  );
  const cls = "group block min-w-0 px-4 py-3.5";
  return href ? (
    <Link href={href} className={cn(cls, "transition-colors hover:bg-sunk/60")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function FigureLoading({ label }: { label: string }) {
  return (
    <div className="min-w-0 px-4 py-3.5">
      <div className="text-[12.5px] font-medium text-muted-foreground">{label}</div>
      <Skeleton className="mt-1.5 h-[26px] w-20" />
      <Skeleton className="mt-2.5 h-1.5 w-full" />
    </div>
  );
}
