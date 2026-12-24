"use client";

import { UsersIcon } from "lucide-react";
import { useRouter } from "next/navigation";

import { Card, Skeleton } from "@/features/fees/desk/ui";

import { Blank, Failed, Head, Legend, SplitBar, SubLabel, Swatch, TextLink, textWidth, useWidth } from "./bits";
import { homeCopy } from "./copy";
import { useBase, useSchool } from "./data";
import { axis } from "./logic";
import { tip } from "./tip";

const t = homeCopy.glance;
type School = NonNullable<ReturnType<typeof useSchool>["data"]>;
type ClassCount = { classId: string; name: string; students: number; sections: { name: string; students: number }[] };

function classesOf(school: School): ClassCount[] {
  const map = new Map<string, ClassCount>();
  for (const s of school.sections) {
    const c = map.get(s.classId) ?? { classId: s.classId, name: s.className, students: 0, sections: [] };
    c.students += s.students;
    c.sections.push({ name: s.sectionName, students: s.students });
    map.set(s.classId, c);
  }
  return [...map.values()];
}

/** The fullest of these labels that fits, else the last one cut short. */
function fit(labels: readonly string[], room: number): string {
  const whole = labels.find((l) => textWidth(l) <= room);
  if (whole) return whole;
  let cut = labels.at(-1)!;
  while (cut.length > 1 && textWidth(`${cut}…`) > room) cut = cut.slice(0, -1).trimEnd();
  return `${cut}…`;
}

function Columns({ classes }: { classes: readonly ClassCount[] }) {
  const router = useRouter();
  const [ref, width] = useWidth<HTMLDivElement>();
  const H = 176;
  const pad = { l: 30, r: 6, t: 20, b: 24 };
  const { top, ticks } = axis(Math.max(...classes.map((c) => c.students)));
  const ih = H - pad.t - pad.b;
  const slot = (width - pad.l - pad.r) / classes.length;
  const bar = Math.min(28, slot * 0.5);
  const y = (v: number) => pad.t + ih * (1 - v / top);
  return (
    <div ref={ref} className="h-44">
      {width > 0 ? (
        <svg width={width} height={H} className="[&_text]:text-[11px]">
          {ticks.filter(Number.isInteger).map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke={v ? "#EDEFF3" : "#D9DDE4"} />
              <text x={pad.l - 8} y={y(v) + 3.5} textAnchor="end" fill="#667085">{v}</text>
            </g>
          ))}
          {classes.map((c, i) => {
            const x = pad.l + i * slot + (slot - bar) / 2;
            const at = y(c.students);
            const h = y(0) - at;
            const short = c.name.replace(/^class\s+/i, "");
            return (
              <g
                key={c.classId}
                tabIndex={0}
                role="link"
                aria-label={`${c.name}: ${t.count(c.students)}`}
                className="group cursor-pointer outline-none"
                onClick={() => router.push(`/classes/${c.classId}`)}
                onKeyDown={(e) => { if (e.key === "Enter") router.push(`/classes/${c.classId}`); }}
                {...tip({ title: `${c.name} · ${t.count(c.students)}`, rows: c.sections.map((s) => [String(s.students), t.section(s.name)] as const) })}
              >
                <rect x={pad.l + i * slot} y={pad.t - 16} width={slot} height={ih + 16} rx={6} fill="transparent" className="group-focus-visible:fill-area-students-tint" />
                {h > 0 ? <path d={`M${x} ${y(0)} V${at + Math.min(4, h)} q0 -${Math.min(4, h)} 4 -${Math.min(4, h)} H${x + bar - 4} q4 0 4 ${Math.min(4, h)} V${y(0)}Z`} className="fill-area-students transition-colors group-hover:fill-[#0B5E75]" /> : null}
                <text x={x + bar / 2} y={at - 6} textAnchor="middle" fill="var(--ink-2)" fontWeight={600}>{c.students}</text>
                <text x={x + bar / 2} y={H - 6} textAnchor="middle" fill="#667085">{fit([...(c.sections.length > 1 ? [`${short} · ${t.sec(c.sections.length)}`] : [c.name]), short], slot - 6)}</text>
              </g>
            );
          })}
        </svg>
      ) : null}
    </div>
  );
}

function Fact({ label, value, unit }: { label: string; value: string | number; unit?: string }) {
  return (
    <div>
      <span className="block text-[12.5px] text-muted-foreground">{label}</span>
      <span className="mt-0.5 block font-heading text-xl leading-[1.1] font-medium">
        {value}
        {unit ? <small className="ml-1 font-sans text-xs text-muted-foreground">{unit}</small> : null}
      </span>
    </div>
  );
}

function Split({ label, parts, right }: { label: string; parts: { label: string; n: number; color: string }[]; right?: React.ReactNode }) {
  const total = parts.reduce((n, p) => n + p.n, 0);
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="text-[12.5px] text-muted-foreground">{label}</span>
        <span className="font-heading text-[22px] leading-[1.1] font-medium">{total}</span>
      </div>
      <SplitBar label={parts.map((p) => `${p.label} ${p.n}`).join(", ")} parts={parts.map((p) => ({ label: p.label, value: p.n, text: String(p.n), note: total ? `${Math.round((p.n / total) * 100)}%` : "", color: p.color }))} />
      <Legend className="gap-x-3 pt-1.5 text-xs">
        {parts.map((p) => <span key={p.label}><Swatch color={p.color} />{p.label} <b>{p.n}</b></span>)}
        {right}
      </Legend>
    </div>
  );
}

/** The branch's size: slow to change, so low on the page. */
export function GlanceCard() {
  const q = useSchool();
  const { has, session } = useBase();
  if (!has("student:read")) return null;
  const school = q.data;
  const classes = school ? classesOf(school) : [];
  const teachers = school?.staff?.teaching ?? 0;
  return (
    <Card>
      <Head icon={UsersIcon} hue="students" title={t.title} meta={session?.name} right={has("class:read") ? <TextLink href="/classes">{t.open}</TextLink> : null} />
      {q.isError ? (
        <Failed retry={() => void q.refetch()} />
      ) : !school ? (
        <div className="p-[18px]"><Skeleton className="h-44 w-full" /></div>
      ) : school.students.total === 0 ? (
        <Blank title={t.noStudents} />
      ) : (
        <div className="grid lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 pr-2 pb-3 pl-[18px]">
            <div className="-mx-[18px]"><SubLabel right={<span className="text-xs">{t.hover}</span>}>{t.each}</SubLabel></div>
            <Columns classes={classes} />
          </div>
          <div className="flex flex-col gap-3.5 px-[18px] pt-3 pb-4 max-lg:border-t lg:border-l">
            <Split
              label={t.students}
              parts={[
                { label: t.boys, n: school.students.boys, color: "#1D63C7" },
                { label: t.girls, n: school.students.girls, color: "#C9701A" },
                ...(school.students.other ? [{ label: t.other, n: school.students.other, color: "#98A2B3" }] : []),
              ]}
            />
            {school.staff ? (
              <Split
                label={t.staff}
                parts={[
                  { label: t.teaching, n: school.staff.teaching, color: "#4F46E5" },
                  { label: t.office, n: school.staff.office, color: "#14A38B" },
                ]}
                right={school.staff.notJoined ? <TextLink href="/staff" className="ml-auto text-xs">{t.notJoined(school.staff.notJoined)}</TextLink> : null}
              />
            ) : null}
            <div className="grid grid-cols-3 gap-3 border-t pt-3">
              <Fact label={t.classes} value={classes.length} />
              <Fact label={t.sections} value={school.sections.length} />
              {teachers ? <Fact label={t.perTeacher} value={Math.round(school.students.total / teachers)} unit={t.perTeacherUnit} /> : null}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
