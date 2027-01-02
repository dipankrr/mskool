"use client";

import { PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { examsCopy as e } from "../copy";
import { useExamBase, useExamList, useNames, usePassRules, useTerms, useYearDefaults, useYearMappings } from "../data";
import { Card, Field, Note, Seg, Skeleton, Switch, Tick, btn, inputClass, selectClass } from "../ui";
import { setupCopy as c } from "./copy";
import { buildSetup, formOf, setupSentence, type Choice, type CustomLine, type SavedSetup, type SetupForm, type TargetKind, type WhenFailed } from "./result-form";

type Pick = { kind: TargetKind; termId: string | null };
const CHOICES: readonly Choice[] = ["one_only", "weighted", "average", "add_up", "best_n", "custom"];
let lineSeq = 0;

/**
 * HOW RESULTS ARE MADE — for each term (from its exams) and the final (from
 * the terms): one of five plain choices, or lines for the uncommon setups
 * (Class 11: Theory and Practical apart); which pass rule; how marks and
 * ranks show; and the final's promotion settings. Every class follows the
 * school's setup unless the class has its own.
 */
export function MadeSection() {
  const { base, yearId, has } = useExamBase();
  const terms = useTerms();
  const exams = useExamList();
  const names = useNames();
  const [pick, setPick] = useState<Pick | null>(null);
  const [classId, setClassId] = useState<string | null>(null);
  const current: Pick | null = pick ?? (terms.rows[0] ? { kind: "term", termId: terms.rows[0].id } : { kind: "final", termId: null });
  const key = { ...base, academicYearId: yearId, forClassId: classId, kind: current.kind, termId: current.termId, examId: null };
  const setup = trpc.exam.resultsV2.setup.useQuery(key, { enabled: Boolean(yearId) && has("exam:read"), staleTime: 30_000 });
  // A class with no setup of its own follows the one saved for every class.
  const school = trpc.exam.resultsV2.setup.useQuery({ ...key, forClassId: null }, { enabled: Boolean(yearId && classId) && has("exam:read"), staleTime: 30_000 });

  const defaults = useYearDefaults();
  const fromSchool = (school.data as SavedSetup | null | undefined) ?? null;
  // A class with no pass or fail keeps that when it starts from every class's setup.
  const noPassFail = (defaults.data ?? []).some((d) => d.classId === classId && classId !== null && d.noPassFail);

  if (terms.isLoading || exams.isLoading) return <Skeleton className="h-[420px] rounded-[14px]" />;

  const counted = (exams.data ?? []).filter((x) => x.countsTowardTermResult);
  const sources =
    current.kind === "term"
      ? counted.filter((x) => x.termId === current.termId).map((x) => ({ id: x.id, name: x.name }))
      : terms.rows.map((t) => ({ id: t.id, name: t.name }));
  const lineSources = current.kind === "term" ? sources : [...sources, ...counted.map((x) => ({ id: x.id, name: `${x.name} (${x.termName})` }))];

  return (
    <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
      <Card className="h-fit p-2">
        <div className="px-2.5 pt-1.5 pb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{c.forWho}</div>
        <select className={cn(selectClass, "mb-3 w-full")} value={classId ?? ""} onChange={(ev) => setClassId(ev.target.value || null)}>
          <option value="">{c.everyClass}</option>
          {names.classes.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
          {[...terms.rows.map((t) => ({ kind: "term" as const, termId: t.id, label: t.name })), { kind: "final" as const, termId: null, label: c.made.final }].map((x) => {
            const on = x.kind === current.kind && x.termId === current.termId;
            return (
              <li key={x.termId ?? "final"}>
                <button
                  type="button"
                  onClick={() => setPick({ kind: x.kind, termId: x.termId })}
                  className={cn("w-full rounded-[9px] px-2.5 py-2 text-left text-[13.5px] font-medium hover:bg-sunk", on && "bg-[#ECEEF3] font-semibold text-foreground hover:bg-[#ECEEF3]")}
                >
                  {x.label}
                </button>
              </li>
            );
          })}
        </ul>
      </Card>
      {setup.isLoading || (classId && (school.isLoading || defaults.isLoading)) ? (
        <Skeleton className="h-[420px] rounded-[14px]" />
      ) : setup.isError ? (
        <Note tone="cri">{errorMessage(setup.error)}</Note>
      ) : classId && (school.isLoadingError || defaults.isLoadingError) ? (
        <Note tone="cri">{errorMessage(school.error ?? defaults.error)}</Note>
      ) : (
        <SetupForm
          key={`${current.kind}:${current.termId}:${classId}:${setup.dataUpdatedAt}:${classId ? school.dataUpdatedAt : ""}:${noPassFail}`}
          pick={current}
          classId={classId}
          saved={(setup.data as SavedSetup | null) ?? null}
          inherited={classId && !setup.data && fromSchool ? (noPassFail ? { ...fromSchool, passRuleId: null } : fromSchool) : null}
          sources={sources}
          lineSources={lineSources}
          examIds={new Set(counted.map((x) => x.id))}
          title={current.kind === "final" ? c.made.final : (terms.rows.find((t) => t.id === current.termId)?.name ?? "")}
          who={classId ? names.className(classId) : c.everyClass}
        />
      )}
    </div>
  );
}

function SetupForm({
  pick,
  classId,
  saved,
  inherited,
  sources,
  lineSources,
  examIds,
  title,
  who,
}: {
  pick: Pick;
  classId: string | null;
  saved: SavedSetup | null;
  inherited: SavedSetup | null;
  sources: { id: string; name: string }[];
  lineSources: { id: string; name: string }[];
  examIds: ReadonlySet<string>;
  title: string;
  who: string;
}) {
  const { base, yearId, has } = useExamBase();
  const rules = usePassRules();
  const mappings = useYearMappings();
  const names = useNames();
  const utils = trpc.useUtils();
  const save = trpc.exam.resultsV2.saveSetup.useMutation();
  const initial = useMemo(() => formOf(saved ?? inherited, sources.map((s) => s.id)), [saved, inherited, sources]);
  const [form, setForm] = useState<SetupForm>(initial);
  const [error, setError] = useState<string | null>(null);
  const canEdit = has("exam:update");
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const set = (change: Partial<SetupForm>) => setForm((f) => ({ ...f, ...change }));
  const nameOf = (id: string) => lineSources.find((s) => s.id === id)?.name ?? "";
  const lineSubjects = useMemo(() => {
    const list = classId ? (mappings.byClass.get(classId) ?? []) : [...mappings.byClass.values()].flat();
    return [...new Set(list.map((m) => m.subjectId))].sort((a, b) => names.subjectName(a).localeCompare(names.subjectName(b)));
  }, [classId, mappings.byClass, names]);

  useEffect(() => setError(null), [form]);

  const submit = async () => {
    const built = buildSetup(form, pick.kind, examIds);
    if (!built.ok) return setError(built.problem);
    try {
      await save.mutateAsync({ ...base, academicYearId: yearId, forClassId: classId, kind: pick.kind, termId: pick.termId, examId: null, ...built.value });
      await Promise.all([utils.exam.resultsV2.setup.invalidate(), utils.exam.resultsV2.class.invalidate()]);
      toast.success(c.saved);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const togglePicked = (id: string) => {
    if (form.choice === "one_only") return set({ picked: [id] });
    set({ picked: form.picked.includes(id) ? form.picked.filter((x) => x !== id) : sources.map((s) => s.id).filter((x) => x === id || form.picked.includes(x)) });
  };

  return (
    <Card className="min-w-0">
      <div className="flex flex-wrap items-center gap-2 border-b px-6 py-4">
        <h3 className="font-heading text-xl font-semibold">{title}</h3>
        <span className="text-[13px] text-muted-foreground">· {who}</span>
        <span className="ml-auto text-xs font-medium text-muted-foreground">{saved ? c.made.setFor(who) : inherited ? c.made.sameAsSchool : c.made.notSet}</span>
      </div>
      <div className="grid gap-6 px-6 py-5">
        {!saved ? <Note tone="info">{inherited ? c.made.sameBody : c.made.notSetBody(pick.kind)}</Note> : null}
        {!canEdit ? <Note tone="info">{c.readOnly}</Note> : null}

        <fieldset disabled={!canEdit} className="grid gap-6">
          <div className="grid gap-2">
            <span className="text-[13px] font-semibold">{c.made.madeFrom}</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {CHOICES.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => set({ choice: ch, picked: ch === "one_only" ? form.picked.slice(-1) : form.picked.length >= 2 ? form.picked : sources.map((s) => s.id) })}
                  className={cn("rounded-[12px] border border-line-strong px-3.5 py-2.5 text-left hover:bg-sunk", form.choice === ch && "border-primary bg-primary-tint/50 shadow-[0_0_0_1px_var(--primary)]")}
                >
                  <div className={cn("text-[13.5px] font-semibold", form.choice === ch && "text-primary-strong")}>{c.made.choices[ch]}</div>
                  <div className="text-xs text-muted-foreground">{c.made.choiceHelp[ch]}</div>
                </button>
              ))}
            </div>
          </div>

          {form.choice !== "custom" ? (
            <div className="grid gap-2">
              <span className="text-[13px] font-semibold">{pick.kind === "term" ? c.made.pickExams : c.made.pickTerms}</span>
              {sources.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">{pick.kind === "term" ? c.made.noExams : c.made.noTerms}</p>
              ) : (
                <div className="overflow-hidden rounded-[12px] border">
                  {sources.map((s, i) => {
                    const on = form.picked.includes(s.id);
                    return (
                      <div key={s.id} className={cn("flex items-center gap-3 px-3.5 py-2.5", i > 0 && "border-t")}>
                        <button type="button" onClick={() => togglePicked(s.id)} className="flex flex-1 items-center gap-3 text-left text-[13.5px] font-medium">
                          {form.choice === "one_only" ? (
                            <span className={cn("grid size-[18px] place-items-center rounded-full shadow-[inset_0_0_0_1.5px_#C3C9D3]", on && "shadow-[inset_0_0_0_5px_var(--primary)]")} />
                          ) : (
                            <Tick on={on} />
                          )}
                          {s.name}
                        </button>
                        {form.choice === "weighted" && on ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              className={cn(inputClass, "h-8 w-20 text-right tabular-nums")}
                              value={form.weights[s.id] ?? ""}
                              onChange={(ev) => set({ weights: { ...form.weights, [s.id]: ev.target.value.replace(/[^\d.]/g, "") } })}
                              placeholder="50"
                              inputMode="decimal"
                            />
                            <span className="text-xs text-muted-foreground">%</span>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
              {form.choice === "best_n" ? (
                <Field label={c.made.bestN} className="max-w-[200px]">
                  <input className={inputClass} value={form.best} onChange={(ev) => set({ best: ev.target.value.replace(/\D/g, "") })} inputMode="numeric" />
                </Field>
              ) : null}
            </div>
          ) : (
            <div className="grid gap-2">
              <span className="text-[13px] font-semibold">{c.made.lines}</span>
              <div className="overflow-x-auto rounded-[12px] border">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="bg-sunk text-xs text-muted-foreground">
                      <th className="px-3 py-2 text-left font-semibold">{c.made.source}</th>
                      <th className="px-2 py-2 text-left font-semibold">{c.made.part}</th>
                      <th className="px-2 py-2 text-left font-semibold">{c.made.lineFor}</th>
                      <th className="w-[90px] px-2 py-2 text-left font-semibold">{c.made.weight}</th>
                      <th className="w-[80px] px-2 py-2 text-center font-semibold">{c.made.mustPassLine}</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {form.custom.map((l, i) => {
                      const patch = (change: Partial<CustomLine>) => set({ custom: form.custom.map((x, j) => (j === i ? { ...x, ...change } : x)) });
                      return (
                        <tr key={l.key} className="border-t">
                          <td className="px-2 py-1.5">
                            <select className={cn(selectClass, "h-8 w-full min-w-[160px]")} value={l.sourceId} onChange={(ev) => patch({ sourceId: ev.target.value })}>
                              <option value="" />
                              {lineSources.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <input className={cn(inputClass, "h-8 min-w-[110px]")} value={l.part} onChange={(ev) => patch({ part: ev.target.value })} placeholder={c.made.partPh} />
                          </td>
                          <td className="px-2 py-1.5">
                            <SubjectPicker value={l.subjectIds ?? null} options={lineSubjects} nameOf={names.subjectName} onChange={(subjectIds) => patch({ subjectIds })} />
                          </td>
                          <td className="px-2 py-1.5">
                            <input className={cn(inputClass, "h-8 tabular-nums")} value={l.weight} onChange={(ev) => patch({ weight: ev.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <button type="button" onClick={() => patch({ mustPass: !l.mustPass })} className="inline-grid" aria-label={c.made.mustPassLine}>
                              <Tick on={l.mustPass} />
                            </button>
                          </td>
                          <td className="px-1 py-1.5">
                            <button type="button" className={btn.iconSm} onClick={() => set({ custom: form.custom.filter((_, j) => j !== i) })} aria-label={c.made.removeLine}>
                              <Trash2Icon />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                className={cn(btn.ghostSm, "w-fit")}
                onClick={() => set({ custom: [...form.custom, { key: `x${++lineSeq}`, sourceId: lineSources[0]?.id ?? "", part: "", weight: "", mustPass: false, subjectIds: null }] })}
              >
                <PlusIcon />
                {c.made.addLine}
              </button>
            </div>
          )}

          <div className="rounded-[12px] bg-sunk px-4 py-3 text-[13.5px]">
            <span className="text-muted-foreground">{c.made.sentence}: </span>
            <b className="font-semibold">{setupSentence(form, nameOf)}</b>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={c.made.passRule}>
              <select className={cn(selectClass, "w-full")} value={form.rule} onChange={(ev) => set({ rule: ev.target.value })}>
                <option value="default">{c.made.classDefault}</option>
                <option value="none">{c.made.noPassFail}</option>
                {(rules.data ?? [])
                  .filter((r) => r.isActive)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label={c.made.display}>
              <Seg<"full_marks" | "percent">
                label={c.made.display}
                value={form.display}
                onChange={(display) => set({ display })}
                options={(["full_marks", "percent"] as const).map((v) => ({ value: v, label: c.made.displays[v] }))}
              />
            </Field>
            <div className="flex items-center justify-between gap-3 rounded-[12px] border px-3.5 py-2.5">
              <span className="text-[13.5px] font-semibold">{c.made.showRank}</span>
              <Switch on={form.showRank} onChange={(showRank) => set({ showRank })} label={c.made.showRank} />
            </div>
            <Field label={c.made.ties}>
              <Seg<"competition" | "dense">
                label={c.made.ties}
                value={form.rankTies}
                onChange={(rankTies) => set({ rankTies })}
                options={(["competition", "dense"] as const).map((v) => ({ value: v, label: c.made.tieOptions[v] }))}
              />
            </Field>
          </div>

          {pick.kind === "final" ? (
            <div className="grid gap-3">
              <h4 className="font-heading text-base font-semibold">{c.made.promotion}</h4>
              <div className="grid gap-2 sm:grid-cols-2">
                {(["not_promoted", "compartment", "re_exam", "promote_anyway"] as const).map((w: WhenFailed) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => set({ whenFailed: w })}
                    className={cn("rounded-[12px] border border-line-strong px-3.5 py-2.5 text-left hover:bg-sunk", form.whenFailed === w && "border-primary bg-primary-tint/50 shadow-[0_0_0_1px_var(--primary)]")}
                  >
                    <div className={cn("text-[13.5px] font-semibold", form.whenFailed === w && "text-primary-strong")}>{c.made.failOptions[w]}</div>
                    <div className="text-xs text-muted-foreground">{c.made.failHelp[w]}</div>
                  </button>
                ))}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {form.whenFailed === "compartment" ? (
                  <Field label={c.made.compartmentMax}>
                    <input className={inputClass} value={form.compartmentMax} onChange={(ev) => set({ compartmentMax: ev.target.value.replace(/\D/g, "") })} inputMode="numeric" placeholder="2" />
                  </Field>
                ) : null}
                <Field label={c.made.minAttendance} hint={c.made.minAttendanceHelp}>
                  <input className={inputClass} value={form.minAttendance} onChange={(ev) => set({ minAttendance: ev.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" placeholder="75" />
                </Field>
              </div>
            </div>
          ) : null}
        </fieldset>
      </div>
      {canEdit ? (
        <div className="flex items-center gap-3 border-t px-6 py-3.5">
          {error ? <span className="text-[13px] font-medium text-danger">{error}</span> : dirty ? <span className="text-[13px] text-muted-foreground">{c.unsavedLeave}</span> : null}
          <div className="ml-auto flex gap-2">
            {dirty ? (
              <button type="button" className={btn.ghost} onClick={() => setForm(initial)}>
                {c.discard}
              </button>
            ) : null}
            <button type="button" className={btn.pri} disabled={(!dirty && Boolean(saved)) || save.isPending} onClick={() => void submit()}>
              {save.isPending ? e.saving : c.made.save}
            </button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}

function SubjectPicker({ value, options, nameOf, onChange }: { value: string[] | null; options: string[]; nameOf: (id: string) => string; onChange: (v: string[] | null) => void }) {
  const picked = value ?? [];
  return (
    <details className="relative">
      <summary className="flex h-8 min-w-[150px] cursor-pointer list-none items-center rounded-[10px] border border-line-strong bg-card px-2.5 text-[13px]">
        <span className="truncate">{picked.length ? picked.map(nameOf).join(", ") : c.made.lineForAll}</span>
      </summary>
      <div className="absolute z-20 mt-1 max-h-[240px] w-[220px] overflow-y-auto rounded-[12px] bg-card p-1.5 shadow-[0_12px_32px_rgb(16_24_40/0.18)]">
        {options.map((id) => {
          const on = picked.includes(id);
          return (
            <button
              key={id}
              type="button"
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-sunk"
              onClick={() => {
                const next = on ? picked.filter((x) => x !== id) : [...picked, id];
                onChange(next.length ? next : null);
              }}
            >
              <Tick on={on} className="size-3.5" />
              {nameOf(id)}
            </button>
          );
        })}
      </div>
    </details>
  );
}
