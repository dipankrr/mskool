"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import type { AdmissionNumberSettings } from "@repo/contracts";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Card, Field, NoAccess, PageHead, Skeleton, Switch, btn, inputClass } from "@/features/academics/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { settingsCopy } from "./copy";

const c = settingsCopy.admission;

type Draft = { auto: boolean; mode: "follow" | "format"; prefix: string; digits: string; start: string };

const draftOf = (s: AdmissionNumberSettings): Draft => ({
  auto: s.auto,
  mode: s.digits === null ? "follow" : "format",
  prefix: s.prefix,
  digits: s.digits === null ? "4" : String(s.digits),
  start: s.start === null ? "" : String(s.start),
});

const settingsOf = (d: Draft): AdmissionNumberSettings =>
  d.mode === "follow"
    ? { auto: d.auto, prefix: "", digits: null, start: null }
    : { auto: d.auto, prefix: d.prefix.trim(), digits: Number(d.digits), start: d.start.trim() ? Number(d.start) : null };

function errorsOf(d: Draft): Partial<Record<"prefix" | "digits" | "start", string>> {
  const e: Partial<Record<"prefix" | "digits" | "start", string>> = {};
  if (d.mode !== "format") return e;
  const prefix = d.prefix.trim();
  if (!/^[A-Za-z0-9/\-_. ]*$/.test(prefix)) e.prefix = c.errors.prefix;
  else if (/[0-9]$/.test(prefix)) e.prefix = c.errors.prefixDigit;
  const digits = Number(d.digits);
  if (!d.digits || !Number.isInteger(digits) || digits < 1 || digits > 8) e.digits = c.errors.digits;
  if (d.start.trim() && (!Number.isInteger(Number(d.start)) || Number(d.start) < 1)) e.start = c.errors.start;
  return e;
}

const sample = (d: Draft) => `${d.prefix.trim()}${(d.start.trim() ? d.start.trim().replace(/^0+(?=\d)/, "") : "1").padStart(Number(d.digits) || 1, "0")}`;

/**
 * ADMISSION NUMBERS — whether the admission form fills in the next number,
 * and how: following the last one typed, or the branch's own format. The
 * number the next admission gets is shown live from the server.
 */
export function AdmissionNumbersPage() {
  const { organizationId, schoolId, schools, has } = useActiveContext();
  const utils = trpc.useUtils();
  const q = trpc.student.admissionNumberSettings.useQuery({ organizationId, schoolId: schoolId ?? "" }, { enabled: Boolean(schoolId) && has("school_settings:update") });
  const save = trpc.student.setAdmissionNumberSettings.useMutation();
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => {
    if (q.data && !draft) setDraft(draftOf(q.data.settings));
  }, [q.data, draft]);

  if (!has("school_settings:update")) return <NoAccess />;
  const branch = branchTitle(schools, schoolId);

  if (!draft || !q.data) {
    return (
      <div className="pb-16">
        <PageHead title={c.title} sub={c.sub(branch)} />
        <Skeleton className="h-72 w-full max-w-[720px] rounded-[14px]" />
      </div>
    );
  }

  const errors = errorsOf(draft);
  const dirty = JSON.stringify(settingsOf(draft)) !== JSON.stringify(q.data.settings);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((p) => (p ? { ...p, [k]: v } : p));

  return (
    <div className="pb-16">
      <PageHead title={c.title} sub={c.sub(branch)} />
      <div className="grid max-w-[980px] items-start gap-4 lg:grid-cols-[1fr_300px]">
        <Card className="grid gap-5 px-6 py-5">
          <div className="flex items-start gap-3">
            <Switch on={draft.auto} label={c.auto} onChange={(v) => set("auto", v)} />
            <div className="-mt-0.5">
              <b className="block text-[14px] font-semibold">{c.auto}</b>
              <span className="text-[13px] text-muted-foreground">{draft.auto ? c.autoOn : c.autoOff}</span>
            </div>
          </div>

          <div className={cn("grid gap-3", !draft.auto && "pointer-events-none opacity-50")}>
            <b className="text-[13px] font-semibold">{c.mode}</b>
            <div className="grid gap-2 sm:grid-cols-2">
              {(["follow", "format"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={draft.mode === m}
                  onClick={() => set("mode", m)}
                  className={cn("rounded-[11px] border border-line-strong px-3.5 py-3 text-left hover:bg-sunk", draft.mode === m && "border-primary bg-primary-tint/60 hover:bg-primary-tint/60")}
                >
                  <b className="block text-[13.5px] font-semibold">{m === "follow" ? c.follow : c.format}</b>
                  {m === "follow" ? <span className="text-xs text-muted-foreground">{c.followHint}</span> : <span className="text-xs text-muted-foreground">{c.prefixHint}</span>}
                </button>
              ))}
            </div>
            {draft.mode === "format" ? (
              <div className="grid grid-cols-3 gap-3">
                <Field label={c.prefix} error={errors.prefix}>
                  <input className={inputClass} value={draft.prefix} onChange={(e) => set("prefix", e.target.value)} maxLength={20} placeholder="ADM-" />
                </Field>
                <Field label={c.digits} hint={c.digitsHint} error={errors.digits}>
                  <input className={inputClass} inputMode="numeric" value={draft.digits} onChange={(e) => set("digits", e.target.value.replace(/\D/g, ""))} maxLength={1} />
                </Field>
                <Field label={c.start} hint={c.startHint} error={errors.start}>
                  <input className={inputClass} inputMode="numeric" value={draft.start} onChange={(e) => set("start", e.target.value.replace(/\D/g, ""))} maxLength={8} placeholder="1" />
                </Field>
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2 border-t pt-4">
            {dirty ? (
              <button type="button" className={btn.ghost} onClick={() => setDraft(draftOf(q.data!.settings))}>
                {c.discard}
              </button>
            ) : null}
            <button
              type="button"
              className={btn.pri}
              disabled={!dirty || Object.keys(errors).length > 0 || save.isPending}
              onClick={async () => {
                try {
                  if (!schoolId) return;
                  const out = await save.mutateAsync({ organizationId, schoolId, settings: settingsOf(draft) });
                  utils.student.admissionNumberSettings.setData({ organizationId, schoolId }, out);
                  setDraft(draftOf(out.settings));
                  toast.success(c.saved);
                } catch (e) {
                  toast.error(errorMessage(e));
                }
              }}
            >
              {settingsCopy.save}
            </button>
          </div>
        </Card>

        <Card className="px-5 py-4">
          {draft.auto && draft.mode === "format" && !Object.keys(errors).length ? (
            <>
              <span className="text-xs font-semibold text-muted-foreground">{c.looksLike}</span>
              <b className="mt-1 block font-heading text-[26px] font-semibold tracking-wide tabular-nums">{sample(draft)}</b>
            </>
          ) : null}
          <span className={cn("block text-xs font-semibold text-muted-foreground", draft.auto && draft.mode === "format" && "mt-4")}>{c.next}</span>
          {q.data.next && !dirty ? (
            <b className="mt-1 block font-heading text-[22px] font-semibold tabular-nums">{q.data.next}</b>
          ) : (
            <span className="mt-1 block text-[13px] text-muted-foreground">{q.data.next && dirty ? c.saveToSee : c.nextNone}</span>
          )}
        </Card>
      </div>
    </div>
  );
}
