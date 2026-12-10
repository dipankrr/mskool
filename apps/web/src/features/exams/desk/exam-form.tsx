"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { examsCopy as c } from "./copy";
import { useExamBase, useExamList, useTerms, type ExamDetail } from "./data";
import { papersEditable } from "./lib";
import { DeskDialog, Field, Switch, inputClass, selectClass } from "./ui";

const KINDS = ["regular", "test", "mock", "supplementary", "improvement"] as const;
type Kind = (typeof KINDS)[number];
const needsLink = (k: string) => k === "supplementary" || k === "improvement";

/**
 * The exam's own settings, for a new exam or an existing one. A new exam needs
 * a name, a term and a kind; papers come next on its page. Term grades ride a
 * separate call because turning them on creates their hidden entries.
 */
export function ExamFormDialog({ exam, onClose }: { exam?: ExamDetail["exam"] | null; onClose: () => void }) {
  const router = useRouter();
  const { base } = useExamBase();
  const terms = useTerms();
  const exams = useExamList();
  const utils = trpc.useUtils();
  const defaults = trpc.exam.defaults.get.useQuery(base, { enabled: !exam, staleTime: 60_000 });
  const create = trpc.exam.exam.create.useMutation();
  const update = trpc.exam.exam.update.useMutation();
  const termGrades = trpc.exam.resultsV2.setCarriesTermGrades.useMutation();

  const [name, setName] = useState(exam?.name ?? "");
  const [termId, setTermId] = useState(exam?.termId ?? "");
  const [kind, setKind] = useState<Kind>((exam?.examType as Kind) ?? "regular");
  const [linkedExamId, setLinked] = useState(exam?.linkedExamId ?? "");
  const [capped, setCapped] = useState(exam?.supplementaryCappedAtPass ?? false);
  const [carries, setCarries] = useState<boolean | null>(exam ? exam.carriesTermGrades : null);
  const [check, setCheck] = useState<boolean | null>(exam ? exam.checkMarks : null);
  const [negative, setNegative] = useState(exam?.allowsNegativeMarking ?? false);
  const [error, setError] = useState<string | null>(null);

  const editing = Boolean(exam);
  const frozen = exam ? !papersEditable(exam.status) && exam.status !== "ongoing" : false;
  const termRows = terms.rows;
  const pickedTerm = termId || (termRows.length === 1 ? termRows[0]!.id : "");
  // Term grades: on by default for the first regular exam of a term.
  const firstOfTerm = !(exams.data ?? []).some((e) => e.termId === pickedTerm && e.examType === "regular" && e.id !== exam?.id);
  const carriesOn = carries ?? (kind === "regular" && firstOfTerm);
  const checkOn = check ?? defaults.data?.checkMarksDefault ?? false;
  const linkable = (exams.data ?? []).filter((e) => e.termId === pickedTerm && e.id !== exam?.id && (e.examType === "regular" || e.examType === "supplementary"));
  const pending = create.isPending || update.isPending || termGrades.isPending;

  const submit = async () => {
    setError(null);
    if (!name.trim()) return setError(c.form.needName);
    if (!editing && !pickedTerm) return setError(c.form.needTerm);
    if (!editing && needsLink(kind) && !linkedExamId) return setError(c.form.needLink);
    try {
      if (exam) {
        await update.mutateAsync({
          ...base,
          id: exam.id,
          data: {
            name: name.trim(),
            ...(frozen ? {} : { checkMarks: checkOn, allowsNegativeMarking: negative }),
            ...(exam.examType === "supplementary" ? { supplementaryCappedAtPass: capped } : {}),
          },
        });
        if (carriesOn !== exam.carriesTermGrades) await termGrades.mutateAsync({ ...base, id: exam.id, on: carriesOn });
        await Promise.all([utils.exam.exam.byId.invalidate(), utils.exam.exam.list.invalidate(), utils.exam.exam.progress.invalidate()]);
        toast.success(c.form.saved);
        onClose();
        return;
      }
      const made = await create.mutateAsync({
        ...base,
        data: {
          name: name.trim(),
          termId: pickedTerm,
          examType: kind,
          countsTowardTermResult: kind !== "mock" && kind !== "test",
          checkMarks: checkOn,
          allowsNegativeMarking: negative,
          ...(needsLink(kind) ? { linkedExamId } : {}),
          ...(kind === "supplementary" ? { supplementaryCappedAtPass: capped } : {}),
        },
      });
      if (!made) throw new Error(c.loadFailed);
      if (carriesOn) await termGrades.mutateAsync({ ...base, id: made.id, on: true });
      await utils.exam.exam.list.invalidate();
      toast.success(c.form.created(made.name));
      onClose();
      router.push(`/exams/${made.id}`);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <DeskDialog
      wide
      title={editing ? c.form.editTitle : c.form.newTitle}
      body={editing ? undefined : c.form.newBody}
      confirm={editing ? c.save : c.form.create}
      pending={pending}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Field label={c.form.name}>
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder={c.form.namePh} autoFocus maxLength={150} />
      </Field>
      {!editing ? (
        <>
          <Field label={c.form.term} hint={termRows.length === 0 && !terms.isLoading ? c.form.noTerms : undefined}>
            <select className={cn(selectClass, "w-full")} value={pickedTerm} onChange={(e) => setTermId(e.target.value)}>
              <option value="">{c.form.termPick}</option>
              {termRows.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid gap-1.5">
            <span className="text-[13px] font-semibold">{c.form.kind}</span>
            <div className="grid grid-cols-5 gap-1.5">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={cn(
                    "h-9 rounded-[10px] border border-line-strong px-2 text-[12.5px] font-semibold text-ink-2 hover:bg-sunk",
                    kind === k && "border-primary bg-primary-tint text-primary-strong shadow-[0_0_0_1px_var(--primary)]",
                  )}
                >
                  {c.kinds[k]}
                </button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">{c.kindHelp[kind]}</span>
          </div>
          {needsLink(kind) ? (
            <Field label={c.form.redeems}>
              <select className={cn(selectClass, "w-full")} value={linkedExamId} onChange={(e) => setLinked(e.target.value)}>
                <option value="">{c.form.redeemsPick}</option>
                {linkable.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
        </>
      ) : null}

      <div className="grid gap-3 rounded-[12px] bg-sunk p-3.5">
        {(editing ? exam?.examType === "supplementary" : kind === "supplementary") ? (
          <ToggleRow label={c.form.cappedAtPass} help={c.form.cappedHelp} on={capped} onChange={setCapped} />
        ) : null}
        <ToggleRow label={c.form.termGrades} help={c.form.termGradesHelp} on={carriesOn} onChange={setCarries} disabled={exam?.status === "published" || exam?.status === "locked"} />
        <ToggleRow label={c.form.checkMarks} help={frozen ? c.form.frozen : c.form.checkMarksHelp} on={checkOn} onChange={setCheck} disabled={frozen} />
        <ToggleRow label={c.form.negative} help={frozen ? c.form.frozen : c.form.negativeHelp} on={negative} onChange={setNegative} disabled={frozen} />
      </div>
      {error ? <p className="text-[13px] font-medium text-danger">{error}</p> : null}
    </DeskDialog>
  );
}

function ToggleRow({ label, help, on, onChange, disabled }: { label: string; help: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-semibold">{label}</div>
        <div className="text-xs text-muted-foreground">{help}</div>
      </div>
      <Switch on={on} onChange={onChange} disabled={disabled} label={label} />
    </div>
  );
}
