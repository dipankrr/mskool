"use client";

import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { useCreateParam } from "@/lib/use-create-param";
import { cn } from "@/lib/utils";

import { examsCopy as e } from "../copy";
import { useExamBase, useNames, useOlderRule, usePassRules, useScales, useYearDefaults, useYearMappings, type PassRule } from "../data";
import { plain } from "../lib";
import { Card, CardHead, DeskDialog, Empty, Field, RowMenu, Skeleton, Switch, Tick, btn, inputClass, selectClass, td, th } from "../ui";
import { setupCopy as c } from "./copy";

const PRESETS = ["simple_33", "icse_9", "isc_11", "cbse_9_11"] as const;

/**
 * PASS RULES — named rules any result can use, with four ready-made ones;
 * then the defaults table: which rule and grading scale each class uses
 * unless a result picks another.
 */
export function RulesSection() {
  const { base, has } = useExamBase();
  const rules = usePassRules();
  const defaults = useYearDefaults();
  const older = useOlderRule();
  const showOlder = older && defaults.data && !defaults.data.some((d) => d.classId === null && (d.passRuleId || d.noPassFail));
  const utils = trpc.useUtils();
  const preset = trpc.exam.resultsV2.passRules.applyPreset.useMutation();
  const retire = trpc.exam.resultsV2.passRules.deactivate.useMutation();
  const [editing, setEditing] = useState<PassRule | "new" | null>(null);
  const [retiring, setRetiring] = useState<PassRule | null>(null);
  const names = useNames();
  const canEdit = has("exam:update");
  const active = (rules.data ?? []).filter((r) => r.isActive);
  useCreateParam(Boolean(rules.data) && canEdit, () => setEditing("new"));
  const subjectsAll = useYearMappings();
  const subjectName = (id: string) => names.subjectName(id) || id.slice(0, 6);

  const refresh = () => Promise.all([utils.exam.resultsV2.passRules.list.invalidate(), utils.exam.resultsV2.class.invalidate()]);

  return (
    <div className="grid gap-4">
      <Card>
        <CardHead
          title={c.rules.title}
          meta={c.rules.sub}
          right={
            canEdit ? (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger className={btn.secSm}>{c.rules.presets}</DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {PRESETS.map((p) => (
                      <DropdownMenuItem
                        key={p}
                        onClick={() =>
                          void preset
                            .mutateAsync({ ...base, preset: p })
                            .then(async () => {
                              await refresh();
                              toast.success(c.rules.presetNames[p]);
                            })
                            .catch((err) => toast.error(errorMessage(err)))
                        }
                      >
                        {c.rules.presetNames[p]}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <button type="button" className={cn(btn.pri, "h-[30px] rounded-lg px-3 text-[12.5px]")} onClick={() => setEditing("new")}>
                  <PlusIcon className="size-3.5" />
                  {c.rules.add}
                </button>
              </>
            ) : null
          }
        />
        {showOlder ? (
          <p className="px-[18px] pt-3 text-[13.5px] text-ink-2">
            {c.rules.older(older.minSubjectsToPass, older.graceMarksAllowed && older.maxGracePerSubject && older.maxGraceTotal ? { per: plain(older.maxGracePerSubject), total: plain(older.maxGraceTotal) } : null)}
          </p>
        ) : null}
        {rules.isLoading ? (
          <div className="p-[18px]">
            <Skeleton className="h-24" />
          </div>
        ) : active.length === 0 ? (
          <p className="px-[18px] py-8 text-[13.5px] text-muted-foreground">{c.rules.none}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-[13.5px]">
              <thead>
                <tr>
                  <th className={cn(th, "pl-[18px]")}>{c.rules.cols.name}</th>
                  <th className={th}>{c.rules.cols.pass}</th>
                  <th className={th}>{c.rules.cols.min}</th>
                  <th className={th}>{c.rules.cols.must}</th>
                  <th className={th}>{c.rules.cols.overall}</th>
                  <th className={th}>{c.rules.cols.grace}</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody>
                {active.map((r) => (
                  <tr key={r.id} className="group hover:bg-sunk/60">
                    <td className={cn(td, "pl-[18px]")}>
                      <button type="button" className="font-semibold hover:text-primary-strong" onClick={() => canEdit && setEditing(r)}>
                        {r.name}
                      </button>
                      {r.failingGrades.length ? <span className="block text-xs text-muted-foreground">{`${r.failingGrades.join(", ")} fails`}</span> : null}
                    </td>
                    <td className={td}>{r.subjectPassPercent ? `${plain(r.subjectPassPercent)}%` : <span className="text-muted-foreground">{c.rules.fromPapers}</span>}</td>
                    <td className={td}>{r.minSubjects ?? <span className="text-muted-foreground">{c.rules.allCount}</span>}</td>
                    <td className={cn(td, "max-w-[220px] truncate")}>{r.mustPassSubjectIds.length ? r.mustPassSubjectIds.map(subjectName).join(", ") : <span className="text-muted-foreground">{c.rules.noneMust}</span>}</td>
                    <td className={td}>{r.overallPercentMin ? `${plain(r.overallPercentMin)}%` : <span className="text-muted-foreground">{e.none}</span>}</td>
                    <td className={td}>{r.grace ? c.rules.graceLine(plain(r.grace.perSubject), plain(r.grace.total)) : <span className="text-muted-foreground">{c.rules.noGrace}</span>}</td>
                    <td className={cn(td, "w-10 pr-3 text-right")}>
                      {canEdit ? (
                        <span className="inline-flex items-center gap-1">
                          <button type="button" className={btn.secSm} onClick={() => setEditing(r)}>
                            {e.edit}
                          </button>
                          <RowMenu items={[{ label: c.rules.retire, danger: true, onClick: () => setRetiring(r) }]} />
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <DefaultsCard rules={active} />

      {editing ? <RuleDialog rule={editing === "new" ? null : editing} subjects={[...new Set([...subjectsAll.byClass.values()].flat().map((m) => m.subjectId))]} subjectName={subjectName} onClose={() => setEditing(null)} /> : null}
      {retiring ? (
        <DeskDialog
          danger
          title={c.rules.retireTitle(retiring.name)}
          body={c.rules.retireBody}
          confirm={c.rules.retire}
          pending={retire.isPending}
          onClose={() => setRetiring(null)}
          onSubmit={() =>
            void retire
              .mutateAsync({ ...base, id: retiring.id })
              .then(async () => {
                await refresh();
                toast.success(c.rules.retired);
                setRetiring(null);
              })
              .catch((err) => toast.error(errorMessage(err)))
          }
        />
      ) : null}
    </div>
  );
}

function RuleDialog({ rule, subjects, subjectName, onClose }: { rule: PassRule | null; subjects: string[]; subjectName: (id: string) => string; onClose: () => void }) {
  const { base } = useExamBase();
  const utils = trpc.useUtils();
  const save = trpc.exam.resultsV2.passRules.save.useMutation();
  const [name, setName] = useState(rule?.name ?? c.rules.presetNames.simple_33 ?? "");
  const [pass, setPass] = useState(rule?.subjectPassPercent ? plain(rule.subjectPassPercent) : "33");
  const [min, setMin] = useState(rule?.minSubjects ? String(rule.minSubjects) : "");
  const [must, setMust] = useState<string[]>(rule?.mustPassSubjectIds ?? []);
  const [grades, setGrades] = useState<string[]>(rule?.failingGrades ?? []);
  const [overall, setOverall] = useState(rule?.overallPercentMin ? plain(rule.overallPercentMin) : "");
  const [graceOn, setGraceOn] = useState(Boolean(rule?.grace));
  const [per, setPer] = useState(rule?.grace ? plain(rule.grace.perSubject) : "5");
  const [total, setTotal] = useState(rule?.grace ? plain(rule.grace.total) : "10");
  const [absentFails, setAbsentFails] = useState(rule?.absentFailsPaper ?? true);
  const [exemptLeaves, setExemptLeaves] = useState(rule?.exemptLeavesFullMarks ?? true);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    try {
      await save.mutateAsync({
        ...base,
        ...(rule ? { id: rule.id } : {}),
        name: name.trim(),
        subjectPassPercent: pass.trim() || null,
        minSubjects: min.trim() ? Number(min) : null,
        mustPassSubjectIds: must,
        failingGrades: grades,
        overallPercentMin: overall.trim() || null,
        grace: graceOn ? { perSubject: per.trim() || "0", total: total.trim() || "0" } : null,
        absentFailsPaper: absentFails,
        exemptLeavesFullMarks: exemptLeaves,
      });
      await Promise.all([utils.exam.resultsV2.passRules.list.invalidate(), utils.exam.resultsV2.class.invalidate()]);
      toast.success(c.saved);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <DeskDialog wide title={rule ? c.rules.editTitle : c.rules.newTitle} confirm={e.save} pending={save.isPending} disabled={!name.trim()} onClose={onClose} onSubmit={() => void submit()}>
      <Field label={c.rules.name}>
        <input className={inputClass} value={name} onChange={(ev) => setName(ev.target.value)} autoFocus maxLength={100} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={c.rules.subjectPass} hint={c.rules.subjectPassHelp}>
          <input className={inputClass} value={pass} onChange={(ev) => setPass(ev.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" />
        </Field>
        <Field label={c.rules.minSubjects} hint={c.rules.minSubjectsHelp}>
          <input className={inputClass} value={min} onChange={(ev) => setMin(ev.target.value.replace(/\D/g, ""))} inputMode="numeric" />
        </Field>
        <Field label={c.rules.overallMin}>
          <input className={inputClass} value={overall} onChange={(ev) => setOverall(ev.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" />
        </Field>
      </div>
      <div className="grid gap-1.5">
        <span className="text-[13px] font-semibold">{c.rules.mustPass}</span>
        <div className="flex max-h-[120px] flex-wrap gap-1.5 overflow-y-auto">
          {subjects
            .sort((a, b) => subjectName(a).localeCompare(subjectName(b)))
            .map((id) => {
              const on = must.includes(id);
              return (
                <button key={id} type="button" onClick={() => setMust(on ? must.filter((x) => x !== id) : [...must, id])} className={cn("flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium", on ? "bg-primary-tint text-primary-strong" : "bg-sunk")}>
                  <Tick on={on} className="size-3.5" />
                  {subjectName(id)}
                </button>
              );
            })}
        </div>
      </div>
      <FailingGrades value={grades} onChange={setGrades} />
      <div className="grid gap-3 rounded-[12px] bg-sunk p-3.5">
        <div className="flex items-center gap-3">
          <span className="flex-1 text-[13.5px] font-semibold">{c.rules.grace}</span>
          <Switch on={graceOn} onChange={setGraceOn} label={c.rules.grace} />
        </div>
        {graceOn ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={c.rules.gracePer}>
              <input className={inputClass} value={per} onChange={(ev) => setPer(ev.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" />
            </Field>
            <Field label={c.rules.graceTotal}>
              <input className={inputClass} value={total} onChange={(ev) => setTotal(ev.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" />
            </Field>
          </div>
        ) : null}
        <div className="flex items-center gap-3">
          <span className="flex-1 text-[13.5px] font-semibold">{c.rules.absentFails}</span>
          <Switch on={absentFails} onChange={setAbsentFails} label={c.rules.absentFails} />
        </div>
        <div className="flex items-center gap-3">
          <span className="flex-1 text-[13.5px] font-semibold">{c.rules.exemptLeaves}</span>
          <Switch on={exemptLeaves} onChange={setExemptLeaves} label={c.rules.exemptLeaves} />
        </div>
      </div>
      {error ? <p className="text-[13px] font-medium text-danger">{error}</p> : null}
    </DeskDialog>
  );
}

/** The grades on the school's scales, to tick: one typed in any other way would never match. */
function FailingGrades({ value, onChange }: { value: string[]; onChange: (grades: string[]) => void }) {
  const scales = useScales();
  const active = (scales.data ?? []).filter((s) => s.isActive);
  const onScale = new Set(active.flatMap((s) => s.bands.map((b) => b.gradeLabel)));
  // One kept from before that no scale has now: still there to untick.
  const rest = value.filter((g) => !onScale.has(g));
  const groups = [...active.map((s) => ({ key: s.id, name: s.name, grades: [...new Set(s.bands.map((b) => b.gradeLabel))] })), ...(rest.length ? [{ key: "rest", name: c.rules.notOnScale, grades: rest }] : [])];
  return (
    <div className="grid gap-1.5">
      <span className="text-[13px] font-semibold">{c.rules.failingGrades}</span>
      {scales.isLoading ? (
        <Skeleton className="h-7" />
      ) : groups.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">{c.rules.noScales}</p>
      ) : (
        groups.map((g) => (
          <div key={g.key} role="group" aria-label={`${c.rules.failingGrades}: ${g.name}`} className="flex flex-wrap items-center gap-1.5">
            {groups.length > 1 ? <span className="w-full text-[12.5px] text-muted-foreground">{g.name}</span> : null}
            {g.grades.map((label) => {
              const on = value.includes(label);
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange(on ? value.filter((x) => x !== label) : [...value, label])}
                  className={cn("flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium", on ? "bg-primary-tint text-primary-strong" : "bg-sunk")}
                >
                  <Tick on={on} className="size-3.5" />
                  {label}
                </button>
              );
            })}
          </div>
        ))
      )}
      <span className="text-[12.5px] text-muted-foreground">{c.rules.failingGradesHelp}</span>
    </div>
  );
}

const NO_PASS_FAIL = "none";
/** What the rule list shows for a row: "" = nothing of its own. */
const ruleValue = (d: { passRuleId: string | null; noPassFail: boolean } | null) => (d?.noPassFail ? NO_PASS_FAIL : (d?.passRuleId ?? ""));

function DefaultsCard({ rules }: { rules: PassRule[] }) {
  const { base, yearId, has } = useExamBase();
  const defaults = useYearDefaults();
  const scales = useScales();
  const names = useNames();
  const utils = trpc.useUtils();
  const save = trpc.exam.resultsV2.saveDefaults.useMutation();
  const canEdit = has("exam:update");
  const rowOf = (classId: string | null) => (defaults.data ?? []).find((d) => d.classId === classId) ?? null;
  const activeScales = (scales.data ?? []).filter((s) => s.isActive);

  const change = async (classId: string | null, patch: { rule?: string; gradingScaleId?: string | null }) => {
    const was = rowOf(classId);
    const rule = patch.rule ?? ruleValue(was);
    try {
      await save.mutateAsync({
        ...base,
        academicYearId: yearId,
        forClassId: classId,
        passRuleId: rule === "" || rule === NO_PASS_FAIL ? null : rule,
        noPassFail: rule === NO_PASS_FAIL,
        gradingScaleId: patch.gradingScaleId !== undefined ? patch.gradingScaleId : (was?.gradingScaleId ?? null),
      });
      await Promise.all([utils.exam.resultsV2.defaults.invalidate(), utils.exam.resultsV2.class.invalidate()]);
      toast.success(c.saved);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (defaults.isLoading || names.loading) return <Skeleton className="h-48 rounded-[14px]" />;
  if (defaults.isError) return <Empty title={errorMessage(defaults.error)} />;

  const rows: { id: string | null; label: string }[] = [{ id: null, label: c.rules.school }, ...names.classes.map((k) => ({ id: k.id, label: k.name }))];
  return (
    <Card>
      <CardHead title={c.rules.defaults} meta={c.rules.defaultsSub} />
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr>
              <th className={cn(th, "pl-[18px]")}>{c.rules.colClass}</th>
              <th className={th}>{c.rules.colRule}</th>
              <th className={th}>{c.rules.colScale}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const d = rowOf(r.id);
              return (
                <tr key={r.id ?? "school"} className={cn(r.id === null && "bg-sunk/50")}>
                  <td className={cn(td, "pl-[18px] font-semibold")}>{r.label}</td>
                  <td className={td}>
                    <select className={cn(selectClass, "h-8 min-w-[200px]")} disabled={!canEdit || save.isPending} value={ruleValue(d)} onChange={(ev) => void change(r.id, { rule: ev.target.value })}>
                      <option value="">{r.id === null ? c.rules.noRule : c.rules.followSchool}</option>
                      <option value={NO_PASS_FAIL}>{c.made.noPassFail}</option>
                      {rules.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className={td}>
                    <select className={cn(selectClass, "h-8 min-w-[200px]")} disabled={!canEdit || save.isPending} value={d?.gradingScaleId ?? ""} onChange={(ev) => void change(r.id, { gradingScaleId: ev.target.value || null })}>
                      <option value="">{r.id === null ? c.rules.noScale : c.rules.followSchool}</option>
                      {activeScales.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
