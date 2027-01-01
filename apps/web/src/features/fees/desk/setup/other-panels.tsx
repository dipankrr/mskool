"use client";

import { AlertTriangleIcon, MoreHorizontalIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Check, Pick, Text } from "@/features/students/profile/fields";
import { todayIso } from "@/lib/format";
import { intlLocale, monthStyle } from "@/lib/i18n";
import { prepareImage, putToUploadLink } from "@/lib/image-upload";
import { isMoneyString } from "@/lib/money";
import { useCreateParam } from "@/lib/use-create-param";
import { cn } from "@/lib/utils";

import { useStudentSearch } from "../collect/use-collect";
import { useAskFirst, useBeforeEdit } from "../corrections/ask-first";
import { correctionsCopy } from "../corrections/copy";
import { longDate, monthShort, paise, rupees, rupeesOf, shortDate } from "../format";
import { Shell } from "../student/dialogs";
import { Card, CardHead, Seg, Skeleton, Tag, btn, td, th } from "../ui";
import { receiptPreviewCopy, setupCopy } from "./copy";
import { chargedMonthsOf, currentSchoolRule, currentSchoolRules, monthEnd, sessionMonths, type Head, type SetupData, type SetupWrites } from "./use-setup";

const fld = "h-9 rounded-[9px] border border-line-strong bg-card px-2.5 text-[13.5px] outline-none focus:border-primary focus:ring-3 focus:ring-primary/15";
const lab = "mb-[7px] flex items-center text-xs font-semibold text-muted-foreground";

function Toggle({ on, onChange, children, disabled }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} className="flex items-center gap-2.5 py-1 text-left text-[13px] text-ink-2 disabled:opacity-60">
      <span className={cn("relative h-[18px] w-8 flex-none rounded-full bg-[#D0D5DD] transition-colors", on && "bg-primary")}>
        <span className={cn("absolute top-0.5 left-0.5 size-3.5 rounded-full bg-white transition-[left]", on && "left-4")} />
      </span>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Months and due day
// ---------------------------------------------------------------------------

export function MonthsPanel({ data, writes }: { data: SetupData; writes: SetupWrites }) {
  const w = setupCopy.months;
  const months = sessionMonths(data.session?.startDate, data.session?.endDate);
  const [charged, setCharged] = useState<string[]>(() => chargedMonthsOf(data.settings, data.session));
  const [day, setDay] = useState(data.settings?.dueDay ?? 10);
  const [apply, setApply] = useState(true);
  const [other, setOther] = useState(false);
  useEffect(() => {
    if (!data.settings) return;
    setCharged(chargedMonthsOf(data.settings, data.session));
    setDay(data.settings.dueDay);
  }, [data.settings, data.session]);
  const dirty = data.settings && (day !== data.settings.dueDay || [...charged].sort().join() !== [...chargedMonthsOf(data.settings, data.session)].sort().join() || data.settings.chargedMonths.length === 0);

  const save = async () => {
    const out = await writes.setSession.mutateAsync({ ...writes.scope(), academicYearId: data.yearId, data: { chargedMonths: [...charged].sort(), dueDay: day, applyToFees: apply } });
    await writes.refresh();
    const applied = "applied" in out && out.applied ? (out.applied as { updated?: number }).updated : undefined;
    toast.success(applied !== undefined ? w.applied(applied) : w.saved);
  };

  return (
    <Card>
      <CardHead title={w.title} />
      <div className="px-[18px] pt-3.5 pb-5">
        <div className={lab}>{w.charge}</div>
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.max(months.length, 1)}, minmax(0, 1fr))` }}>
          {months.map((m) => {
            const on = charged.includes(m);
            return (
              <button
                key={m}
                type="button"
                aria-pressed={on}
                disabled={!data.can.structure}
                onClick={() => setCharged((x) => (on ? x.filter((y) => y !== m) : [...x, m]))}
                className={cn(
                  "h-10 rounded-[10px] font-semibold text-faint shadow-[inset_0_0_0_1px_var(--line-strong)]",
                  on && "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1px_rgb(15_122_68/0.4)]",
                )}
              >
                {monthShort(m)}
              </button>
            );
          })}
        </div>
        <div className={cn(lab, "mt-[18px]")}>{w.dueOn}</div>
        <div className="flex flex-wrap items-center gap-3">
          <Seg
            value={other || ![1, 5, 10, 15].includes(day) ? "other" : String(day)}
            label={w.dueOn}
            onChange={(v) => {
              setOther(v === "other");
              if (v !== "other") setDay(Number(v));
            }}
            options={[...[1, 5, 10, 15].map((d) => ({ value: String(d), label: w.day(d) })), { value: "other", label: w.other }]}
          />
          {other || ![1, 5, 10, 15].includes(day) ? (
            <input
              aria-label={w.dueOn}
              type="number"
              min={1}
              max={28}
              value={day}
              onChange={(e) => setDay(Math.min(28, Math.max(1, Number(e.target.value) || 1)))}
              className={cn(fld, "w-20")}
            />
          ) : null}
        </div>
        <div className="mt-4">
          <Toggle on={apply} onChange={setApply}>
            {w.apply}
          </Toggle>
          <p className="mt-1 ml-[42px] text-xs text-muted-foreground">{w.note}</p>
        </div>
        {data.can.structure ? (
          <button type="button" className={cn(btn.pri, "mt-4")} disabled={!dirty || writes.setSession.isPending || charged.length === 0} onClick={() => void save().catch(() => undefined)}>
            {writes.setSession.isPending ? <Spinner /> : null}
            {w.save}
          </button>
        ) : null}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Fee types
// ---------------------------------------------------------------------------

export function TypesPanel({ data, writes }: { data: SetupData; writes: SetupWrites }) {
  const w = setupCopy.types;
  const [edit, setEdit] = useState<Head | "new" | null>(null);
  const heads = (data.heads ?? []).filter((h) => h.isActive && !h.isSystem);
  useCreateParam(data.can.heads, () => setEdit("new"));
  const use = (id: string) => data.desk?.headUse.find((u) => u.feeHeadId === id);
  const first = useAskFirst();
  const before = useBeforeEdit();

  // Retiring stops nothing that is already being charged, so say who still is.
  const stillCharged = async (id: string) => {
    const would = await before.edit({ kind: "retire_fee", feeHeadId: id });
    const ask = correctionsCopy.ask.retire;
    if (would.students === 0) return null;
    return { title: ask.title, body: would.names.length ? ask.plans(would.students, would.names.join(", ")) : ask.service(would.students), confirm: ask.confirm };
  };
  const retire = async (id: string) => {
    await writes.retireHead.mutateAsync({ ...writes.scope(), id });
    await writes.refresh();
    toast.success(w.retired);
  };

  return (
    <Card className="overflow-hidden">
      <CardHead
        title={w.title}
        meta={w.meta}
        className="pb-3"
        right={
          data.can.heads ? (
            <button type="button" className={cn(btn.pri, "h-[30px] px-2.5 text-[12.5px]")} onClick={() => setEdit("new")}>
              <PlusIcon aria-hidden />
              {w.add}
            </button>
          ) : null
        }
      />
      <table className="w-full border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr>
            <th className={th}>{w.cols.name}</th>
            <th className={th}>{w.cols.short}</th>
            <th className={th}>{w.cols.kind}</th>
            <th className={cn(th, "text-right")}>{w.cols.used}</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {heads.map((h) => {
            const u = use(h.id);
            const used = u?.structures ? w.plans(u.structures) : u?.services ? w.students(u.services) : w.notUsed;
            return (
              <tr key={h.id} className="hover:[&>td]:bg-sunk">
                <td className={td}>
                  <b className="font-semibold">{h.name}</b>
                  {h.partOfAdmission ? <div className="text-xs text-muted-foreground">{w.admission}</div> : null}
                </td>
                <td className={cn(td, "text-muted-foreground")}>{h.shortCode ?? "—"}</td>
                <td className={td}>
                  <Tag tone={h.category === "optional" ? "neu" : h.category === "fine" ? "cri" : "pos"}>{w.kinds[h.category]}</Tag>
                </td>
                <td className={cn(td, "text-right text-muted-foreground")}>{used}</td>
                <td className={cn(td, "text-right")}>
                  {data.can.heads ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<button type="button" className={btn.iconSm} aria-label={setupCopy.plans.more} />}>
                        <MoreHorizontalIcon aria-hidden />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setEdit(h)}>{w.edit}</DropdownMenuItem>
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={first.checking || writes.retireHead.isPending}
                          onClick={() => void first.start(() => stillCharged(h.id), () => retire(h.id))}
                        >
                          {w.retire}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {edit ? <HeadDialog head={edit === "new" ? null : edit} writes={writes} onClose={() => setEdit(null)} /> : null}
      {first.dialog}
    </Card>
  );
}

function HeadDialog({ head, writes, onClose }: { head: Head | null; writes: SetupWrites; onClose: () => void }) {
  const w = setupCopy.types;
  const [name, setName] = useState(head?.name ?? "");
  const [short, setShort] = useState(head?.shortCode ?? "");
  const [kind, setKind] = useState<string>(head?.category ?? "regular");
  // Only a fee paid once can be one of the admission fees.
  const [admission, setAdmission] = useState(head?.partOfAdmission ?? false);
  const pending = writes.createHead.isPending || writes.updateHead.isPending;
  const submit = async () => {
    const body = { name: name.trim(), shortCode: short.trim() || null, category: kind as Head["category"], partOfAdmission: kind === "one_time" && admission };
    if (head) await writes.updateHead.mutateAsync({ ...writes.scope(), id: head.id, data: body });
    else await writes.createHead.mutateAsync({ ...writes.scope(), data: body });
    await writes.refresh();
    toast.success(w.saved);
    onClose();
  };
  return (
    <Shell title={head ? w.dialogEdit : w.dialogAdd} confirm={setupCopy.months.save} pending={pending} disabled={!name.trim()} onClose={onClose} onSubmit={() => void submit().catch(() => undefined)}>
      <Text id="head-name" label={w.name} value={name} onChange={setName} maxLength={150} />
      <Text id="head-short" label={w.short} value={short} onChange={setShort} maxLength={20} hint={w.shortHint} />
      <div className="grid gap-1.5">
        <Pick
          id="head-kind"
          label={w.kind}
          value={kind}
          placeholder={w.kind}
          options={(["regular", "one_time", "optional", "fine"] as const).map((k) => ({ value: k, label: w.kinds[k]! }))}
          onChange={setKind}
        />
        <p className="text-xs text-muted-foreground">{w.kindHint}</p>
      </div>
      {kind === "one_time" ? (
        <div className="grid gap-1">
          <Check id="head-admission" label={w.admission} checked={admission} onChange={setAdmission} />
          <p className="pl-6 text-xs text-muted-foreground">{w.admissionHint}</p>
        </div>
      ) : null}
    </Shell>
  );
}

// ---------------------------------------------------------------------------
// Student picker (services, last session's dues)
// ---------------------------------------------------------------------------

type Picked = { id: string; name: string; klass: string; className: string | null };

function StudentPicker({ value, onChange }: { value: Picked | null; onChange: (v: Picked | null) => void }) {
  const [q, setQ] = useState("");
  const found = useStudentSearch(q);
  if (value) {
    return (
      <div className="flex items-center gap-2 rounded-[10px] bg-sunk px-3 py-2 text-[13.5px]">
        <b className="font-semibold">{value.name}</b>
        <span className="text-muted-foreground">{value.klass}</span>
        <button type="button" className={cn(btn.ghostSm, "ml-auto")} onClick={() => onChange(null)}>
          {setupCopy.services.change}
        </button>
      </div>
    );
  }
  return (
    <div className="grid gap-1.5">
      <label className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={setupCopy.services.search} className={cn(fld, "w-full pl-8")} />
      </label>
      {q.trim().length >= 2 ? (
        <div className="max-h-56 overflow-y-auto rounded-[10px] border">
          {(found.data?.rows ?? []).map((r) => (
            <button
              key={r.studentId}
              type="button"
              onClick={() => onChange({ id: r.studentId, name: r.studentName, klass: [r.className, r.sectionName].filter(Boolean).join(" "), className: r.className ?? null })}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13.5px] hover:bg-sunk"
            >
              <b className="font-semibold">{r.studentName}</b>
              <span className="text-muted-foreground">
                {[r.className, r.sectionName].filter(Boolean).join(" ")} · {r.admissionNumber}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bus and other services
// ---------------------------------------------------------------------------

export function ServicesPanel({ data, writes }: { data: SetupData; writes: SetupWrites }) {
  const w = setupCopy.services;
  const [adding, setAdding] = useState(false);
  useCreateParam(data.can.structure, () => setAdding(true));
  const [stopping, setStopping] = useState<NonNullable<SetupData["desk"]>["services"][number] | null>(null);
  const [filter, setFilter] = useState("all");
  const rows = data.desk?.services ?? [];
  const kinds = [...new Map(rows.map((r) => [r.feeHeadId, r.headName])).entries()];
  const shown = filter === "all" ? rows : rows.filter((r) => r.feeHeadId === filter);

  return (
    <Card className="overflow-hidden">
      <CardHead
        title={w.title}
        meta={w.meta}
        className="pb-3"
        right={
          <>
            {kinds.length > 1 ? (
              <Seg value={filter} label={w.service} onChange={setFilter} options={[{ value: "all", label: w.all }, ...kinds.map(([id, name]) => ({ value: id, label: name }))]} />
            ) : null}
            {data.can.structure ? (
              <button type="button" className={cn(btn.pri, "h-[30px] px-2.5 text-[12.5px]")} onClick={() => setAdding(true)}>
                <PlusIcon aria-hidden />
                {w.add}
              </button>
            ) : null}
          </>
        }
      />
      <table className="w-full border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr>
            <th className={th}>{w.cols.student}</th>
            <th className={th}>{w.cols.service}</th>
            <th className={th}>{w.cols.detail}</th>
            <th className={cn(th, "text-right")}>{w.cols.month}</th>
            <th className={th}>{w.cols.from}</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 ? (
            <tr>
              <td className={cn(td, "py-8 text-center text-muted-foreground")} colSpan={6}>
                {w.empty}
              </td>
            </tr>
          ) : (
            shown.map((r) => (
              <tr key={r.id} className="hover:[&>td]:bg-sunk">
                <td className={td}>
                  <b className="font-semibold">{r.studentName}</b> <span className="text-muted-foreground">{[r.className, r.sectionName].filter(Boolean).join(" ")}</span>
                </td>
                <td className={td}>{r.headName}</td>
                <td className={cn(td, "text-muted-foreground")}>{r.serviceDetail ?? "—"}</td>
                <td className={cn(td, "text-right font-semibold tabular-nums")}>{rupees(r.monthlyAmount)}</td>
                <td className={td}>{shortDate(r.subscribedFrom)}</td>
                <td className={cn(td, "text-right")}>
                  {data.can.structure ? (
                    <button type="button" className={btn.ghostSm} onClick={() => setStopping(r)}>
                      {w.stop}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      {adding ? <ServiceDialog data={data} writes={writes} onClose={() => setAdding(false)} /> : null}
      {stopping ? (
        <Shell
          title={w.stopTitle(stopping.studentName, stopping.headName)}
          body={w.stopBody}
          confirm={w.stop}
          danger
          pending={writes.stopService.isPending}
          onClose={() => setStopping(null)}
          onSubmit={() =>
            void writes.stopService
              .mutateAsync({ ...writes.scope(), id: stopping.id })
              .then(async () => {
                await writes.refresh();
                toast.success(w.stopped);
                setStopping(null);
              })
              .catch(() => undefined)
          }
        />
      ) : null}
    </Card>
  );
}

function ServiceDialog({ data, writes, onClose }: { data: SetupData; writes: SetupWrites; onClose: () => void }) {
  const w = setupCopy.services;
  const optional = (data.heads ?? []).filter((h) => h.isActive && h.category === "optional");
  const [student, setStudent] = useState<Picked | null>(null);
  const [head, setHead] = useState(optional[0]?.id ?? "");
  const [detail, setDetail] = useState("");
  const [monthly, setMonthly] = useState("");
  // Still bringing in the session's fees: the bus counts from its first day too, or
  // the months before today would never be on the sheet.
  const start = data.session?.startDate ?? "";
  const klass = data.oldFees?.classes.find((c) => c.name === student?.className);
  const early = Boolean(data.oldFees?.billFromStart && start && klass && ["filling", "started"].includes(klass.state));
  const [picked, setPicked] = useState<string | null>(null);
  const from = picked ?? (early || todayIso() < start ? start : todayIso());
  const left = chargedMonthsOf(data.settings, data.session).filter((m) => m >= from.slice(0, 7)).length || 1;
  const autoAnnual = isMoneyString(monthly.trim()) ? rupeesOf(paise(monthly.trim()) * BigInt(left)) : "";
  const [annual, setAnnual] = useState("");
  const annualValue = annual.trim() || (isMoneyString(monthly.trim()) ? (Number(monthly.trim()) * left).toFixed(2) : "");
  const valid = student && head && isMoneyString(monthly.trim()) && paise(monthly.trim()) > 0n && isMoneyString(annualValue);

  if (optional.length === 0) {
    return <Shell title={w.dialog} body={w.noOptional} confirm={setupCopy.months.save} pending={false} disabled onClose={onClose} onSubmit={onClose} />;
  }

  const submit = async () => {
    await writes.addService.mutateAsync({
      ...writes.scope(),
      data: {
        studentId: student!.id,
        academicYearId: data.yearId,
        feeHeadId: head,
        serviceDetail: detail.trim() || null,
        monthlyAmount: monthly.trim(),
        annualAmount: annualValue,
        subscribedFrom: from,
      },
    });
    await writes.refresh();
    toast.success(w.saved);
    onClose();
  };

  return (
    <Shell title={w.dialog} confirm={setupCopy.months.save} pending={writes.addService.isPending} disabled={!valid} onClose={onClose} onSubmit={() => void submit().catch(() => undefined)}>
      <div className="grid gap-1.5">
        <span className="text-[13px] font-medium">{w.student}</span>
        <StudentPicker value={student} onChange={setStudent} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Pick id="svc-head" label={w.service} value={head} placeholder={w.service} options={optional.map((h) => ({ value: h.id, label: h.name }))} onChange={setHead} />
        <Text id="svc-from" label={w.from} type="date" value={from} onChange={setPicked} />
      </div>
      <Text id="svc-detail" label={w.detail} value={detail} onChange={setDetail} hint={w.detailHint} maxLength={255} />
      <div className="grid grid-cols-2 gap-3">
        <Text id="svc-monthly" label={w.monthly} value={monthly} onChange={setMonthly} placeholder="0" />
        <Text id="svc-annual" label={w.annual} value={annual} onChange={setAnnual} placeholder={autoAnnual.replace("₹", "").replace(/,/g, "")} hint={w.annualHint} />
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------------------
// Late fee
// ---------------------------------------------------------------------------

export function LatePanel({ data, writes }: { data: SetupData; writes: SetupWrites }) {
  const w = setupCopy.late;
  const rule = currentSchoolRule(data.lateRules);
  const [type, setType] = useState<string>(rule?.calculationType ?? "flat");
  const [value, setValue] = useState(rule ? String(Number(rule.value)) : "50");
  const [grace, setGrace] = useState(String(rule?.gracePeriodDays ?? 5));
  const [cap, setCap] = useState(rule?.maxLateFee ? String(Number(rule.maxLateFee)) : "");
  const [per, setPer] = useState<string>(rule?.applyPer ?? "month");
  const [planRule, setPlanRule] = useState(false);
  useEffect(() => {
    if (!rule) return;
    setType(rule.calculationType);
    setValue(String(Number(rule.value)));
    setGrace(String(rule.gracePeriodDays));
    setCap(rule.maxLateFee ? String(Number(rule.maxLateFee)) : "");
    setPer(rule.applyPer);
  }, [rule]);
  const planRules = (data.lateRules ?? []).filter((r) => r.isActive && r.feeStructureId);
  const valid = isMoneyString(value.trim()) && paise(value.trim()) > 0n && /^\d+$/.test(grace.trim()) && (!cap.trim() || isMoneyString(cap.trim()));
  const dirty =
    !rule ||
    rule.calculationType !== type ||
    paise(rule.value) !== paise(value.trim() || "0") ||
    String(rule.gracePeriodDays) !== grace.trim() ||
    (rule.maxLateFee ? String(Number(rule.maxLateFee)) : "") !== cap.trim() ||
    rule.applyPer !== per;
  const first = useAskFirst();
  const before = useBeforeEdit();
  const pending = first.checking || writes.addLateRule.isPending || writes.removeLateRule.isPending;

  // Late fees are worked out from the rules in force, so removing one forgives what is owed under it.
  const forgiven = async (ruleIds: string[]) => {
    const ask = correctionsCopy.ask.late;
    if (ruleIds.length === 0) return null;
    const would = await before.edit({ kind: "late_fee_rule", ruleIds });
    return would.students > 0 ? { title: ask.title, body: ask.body(would.students, rupees(would.amount)), confirm: ask.confirm } : null;
  };

  // A rule started today is replaced; an older one stays for the dues that fell due under it.
  const replaced = rule && String(rule.effectiveFrom).slice(0, 10) === todayIso() ? rule : null;
  const save = async () => {
    const today = todayIso();
    if (replaced) await writes.removeLateRule.mutateAsync({ ...writes.scope(), id: replaced.id });
    await writes.addLateRule.mutateAsync({
      ...writes.scope(),
      data: {
        feeStructureId: null,
        calculationType: type as "flat",
        value: value.trim(),
        gracePeriodDays: Number(grace.trim()),
        maxLateFee: cap.trim() || null,
        applyPer: per as "month",
        effectiveFrom: today,
      },
    });
    await writes.refresh();
    toast.success(w.saved);
  };
  const stop = async () => {
    // All of them: with only the newest gone, an older rule would take over.
    try {
      for (const r of currentSchoolRules(data.lateRules)) await writes.removeLateRule.mutateAsync({ ...writes.scope(), id: r.id });
      toast.success(w.turnedOff);
    } finally {
      await writes.refresh();
    }
  };

  const removePlanRule = async (id: string) => {
    await writes.removeLateRule.mutateAsync({ ...writes.scope(), id });
    await writes.refresh();
  };

  const dueDay = data.settings?.dueDay ?? 10;
  const month = new Date().toISOString().slice(0, 7);
  const due = `${month}-${String(dueDay).padStart(2, "0")}`;
  const g = Number(grace) || 0;
  const late = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, dueDay + g + 5)).toISOString().slice(0, 10);
  const amount =
    type === "percentage" ? `${value || 0}% of what's owed` : type === "per_day" ? rupeesOf(paise(value || "0") * 5n) : rupees(value || "0");
  const inl = "inline-block h-[34px] rounded-[9px] bg-card px-2.5 align-middle text-[15px] font-semibold text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none focus:shadow-[inset_0_0_0_1.5px_var(--primary)]";

  return (
    <Card>
      <CardHead
        title={w.title}
        meta={w.meta}
        right={
          data.can.structure && (data.structures?.length ?? 0) > 0 ? (
            <button type="button" className={btn.secSm} onClick={() => setPlanRule(true)}>
              <PlusIcon aria-hidden />
              {w.forPlan}
            </button>
          ) : null
        }
      />
      <div className="px-[18px] pt-3.5 pb-5">
        {!rule ? <p className="mb-2 text-[13px] text-muted-foreground">{w.none}</p> : null}
        <div className="text-[17px] leading-[2.4] text-ink-2">
          {w.charge}{" "}
          {type !== "percentage" ? "₹" : ""}
          <input aria-label={w.amount} value={value} onChange={(e) => setValue(e.target.value)} className={cn(inl, "w-20 text-right")} />{" "}
          <select aria-label={w.howLabel} value={type} onChange={(e) => setType(e.target.value)} className={inl}>
            <option value="flat">{w.types.flat}</option>
            <option value="percentage">{w.types.percentage}</option>
            <option value="per_day">{w.types.per_day}</option>
          </select>{" "}
          <select aria-label={w.perLabel} value={per} onChange={(e) => setPer(e.target.value)} className={inl}>
            <option value="month">{w.per.month}</option>
            <option value="fee">{w.per.fee}</option>
          </select>{" "}
          {w.after} <input aria-label={w.grace} value={grace} onChange={(e) => setGrace(e.target.value)} inputMode="numeric" className={cn(inl, "w-14 text-right")} /> {w.days} {w.ofDue}, {w.upTo} ₹
          <input aria-label={w.cap} value={cap} onChange={(e) => setCap(e.target.value)} placeholder={w.noCap} className={cn(inl, "w-24 text-right")} />.
        </div>
        <div className="mt-4 flex items-center gap-3 rounded-xl bg-sunk px-3.5 py-3">
          <AlertTriangleIcon className="size-5 flex-none text-area-fees" aria-hidden />
          <div>
            <b className="font-semibold">{w.example}</b>
            <span className="block text-[12.5px] text-muted-foreground">
              {w.exampleText(longDate(due), longDate(late), amount, cap.trim() && type !== "flat" ? ` (never more than ${rupees(cap.trim())})` : "")} {w.exampleNone}
            </span>
          </div>
        </div>
        <p className="mt-3.5 text-xs text-muted-foreground">{w.note}</p>
        {data.can.structure ? (
          <div className="mt-4 flex gap-2">
            <button type="button" className={btn.pri} disabled={!valid || !dirty || pending} onClick={() => void first.start(() => forgiven(replaced ? [replaced.id] : []), save)}>
              {pending ? <Spinner /> : null}
              {rule ? w.save : w.setOne}
            </button>
            {rule ? (
              <button type="button" className={btn.ghost} disabled={pending} onClick={() => void first.start(() => forgiven(currentSchoolRules(data.lateRules).map((r) => r.id)), stop)}>
                {w.turnOff}
              </button>
            ) : null}
          </div>
        ) : null}

        {planRules.length ? (
          <div className="mt-6">
            <div className={lab}>{w.planRules}</div>
            <div className="grid gap-2">
              {planRules.map((r) => (
                <div key={r.id} className="flex items-center gap-3 rounded-xl bg-sunk px-3.5 py-2.5 text-[13px]">
                  <div>
                    <b className="font-semibold">{w.planRule(data.structures?.find((s) => s.id === r.feeStructureId)?.name ?? "—")}</b>
                    <span className="block text-muted-foreground">
                      {r.calculationType === "percentage" ? `${Number(r.value)}%` : rupees(r.value)} {w.types[r.calculationType]?.replace(/^[₹%] /, "")} · {w.after} {r.gracePeriodDays} {w.days} {w.ofDue}
                      {r.maxLateFee ? ` · ${w.upTo} ${rupees(r.maxLateFee)}` : ""}
                    </span>
                  </div>
                  {data.can.structure ? (
                    <button
                      type="button"
                      className={cn(btn.ghostSm, "ml-auto")}
                      disabled={pending}
                      onClick={() => void first.start(() => forgiven([r.id]), () => removePlanRule(r.id))}
                    >
                      {w.remove}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {planRule ? <PlanRuleDialog data={data} writes={writes} onClose={() => setPlanRule(false)} /> : null}
      {first.dialog}
    </Card>
  );
}

function PlanRuleDialog({ data, writes, onClose }: { data: SetupData; writes: SetupWrites; onClose: () => void }) {
  const w = setupCopy.late;
  const [plan, setPlan] = useState(data.structures?.[0]?.id ?? "");
  const [type, setType] = useState("flat");
  const [value, setValue] = useState("");
  const [grace, setGrace] = useState("5");
  const [cap, setCap] = useState("");
  const valid = plan && isMoneyString(value.trim()) && /^\d+$/.test(grace.trim()) && (!cap.trim() || isMoneyString(cap.trim()));
  const submit = async () => {
    await writes.addLateRule.mutateAsync({
      ...writes.scope(),
      data: {
        feeStructureId: plan,
        calculationType: type as "flat",
        value: value.trim(),
        gracePeriodDays: Number(grace),
        maxLateFee: cap.trim() || null,
        applyPer: "month",
        effectiveFrom: todayIso(),
      },
    });
    await writes.refresh();
    onClose();
  };
  return (
    <Shell title={w.dialog} confirm={w.save} pending={writes.addLateRule.isPending} disabled={!valid} onClose={onClose} onSubmit={() => void submit().catch(() => undefined)}>
      <Pick id="pr-plan" label={w.plan} value={plan} placeholder={w.plan} options={(data.structures ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={setPlan} />
      <Pick id="pr-type" label={w.howLabel} value={type} placeholder={w.howLabel} options={Object.entries(w.types).map(([value, label]) => ({ value, label }))} onChange={setType} />
      <div className="grid grid-cols-3 gap-3">
        <Text id="pr-value" label={w.amount} value={value} onChange={setValue} />
        <Text id="pr-grace" label={w.grace} value={grace} onChange={setGrace} inputMode="numeric" />
        <Text id="pr-cap" label={w.cap} value={cap} onChange={setCap} />
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------------------
// Last session's dues
// ---------------------------------------------------------------------------

export function PrevPanel({ data, writes }: { data: SetupData; writes: SetupWrites }) {
  const w = setupCopy.prev;
  const rows = data.desk?.previous ?? [];
  const [adding, setAdding] = useState(false);
  const [cancelling, setCancelling] = useState<(typeof rows)[number] | null>(null);
  const [reason, setReason] = useState("");
  const left = rows.reduce((s, r) => s + paise(r.balance), 0n);
  useCreateParam(data.can.structure, () => setAdding(true));

  return (
    <Card className="overflow-hidden">
      <CardHead
        title={w.title}
        meta={rows.length ? w.total(rows.length, rupeesOf(left)) : w.meta}
        className="pb-3"
        right={
          data.can.structure ? (
            <button type="button" className={btn.secSm} onClick={() => setAdding(true)}>
              <PlusIcon aria-hidden />
              {w.add}
            </button>
          ) : null
        }
      />
      <table className="w-full border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr>
            <th className={th}>{w.cols.student}</th>
            <th className={th}>{w.cols.classNow}</th>
            <th className={th}>{w.cols.from}</th>
            <th className={cn(th, "text-right")}>{w.cols.owed}</th>
            <th className={cn(th, "text-right")}>{w.cols.paid}</th>
            <th className={cn(th, "text-right")}>{w.cols.left}</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className={cn(td, "py-8 text-center text-muted-foreground")} colSpan={7}>
                {w.empty}
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.id} className="hover:[&>td]:bg-sunk">
                <td className={td}>
                  <b className="font-semibold">{r.studentName}</b>
                  {r.description ? <div className="text-xs text-muted-foreground">{r.description}</div> : null}
                </td>
                <td className={td}>{[r.className, r.sectionName].filter(Boolean).join(" ") || "—"}</td>
                <td className={cn(td, "text-muted-foreground")}>{r.fromSession ?? w.beforeApp}</td>
                <td className={cn(td, "text-right tabular-nums")}>{rupees(r.amount)}</td>
                <td className={cn(td, "text-right tabular-nums")}>{paise(r.paid) > 0n ? rupees(r.paid) : "—"}</td>
                <td className={cn(td, "text-right font-semibold tabular-nums", paise(r.balance) > 0n ? "text-danger" : "text-faint")}>{rupees(r.balance)}</td>
                <td className={cn(td, "text-right")}>
                  {data.can.structure && paise(r.paid) === 0n ? (
                    <button type="button" className={btn.ghostSm} onClick={() => setCancelling(r)}>
                      {w.cancel}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      {adding ? <PrevDialog data={data} writes={writes} onClose={() => setAdding(false)} /> : null}
      {cancelling ? (
        <Shell
          title={w.cancelTitle(cancelling.studentName)}
          confirm={w.cancel}
          danger
          pending={writes.cancelPrevious.isPending}
          disabled={!reason.trim()}
          onClose={() => setCancelling(null)}
          onSubmit={() =>
            void writes.cancelPrevious
              .mutateAsync({ ...writes.scope(), id: cancelling.id, data: { reason: reason.trim() } })
              .then(async () => {
                await writes.refresh();
                toast.success(w.cancelled);
                setCancelling(null);
                setReason("");
              })
              .catch(() => undefined)
          }
        >
          <Text id="prev-reason" label={w.reason} value={reason} onChange={setReason} maxLength={255} />
        </Shell>
      ) : null}
    </Card>
  );
}

function PrevDialog({ data, writes, onClose }: { data: SetupData; writes: SetupWrites; onClose: () => void }) {
  const w = setupCopy.prev;
  const [student, setStudent] = useState<Picked | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const valid = student && isMoneyString(amount.trim()) && paise(amount.trim()) > 0n;
  const submit = async () => {
    await writes.addPrevious.mutateAsync({
      ...writes.scope(),
      data: { studentId: student!.id, academicYearId: data.yearId, amount: amount.trim(), description: note.trim() || null },
    });
    await writes.refresh();
    toast.success(w.saved);
    onClose();
  };
  return (
    <Shell title={w.dialog} confirm={setupCopy.months.save} pending={writes.addPrevious.isPending} disabled={!valid} onClose={onClose} onSubmit={() => void submit().catch(() => undefined)}>
      <div className="grid gap-1.5">
        <span className="text-[13px] font-medium">{setupCopy.services.student}</span>
        <StudentPicker value={student} onChange={setStudent} />
      </div>
      <Text id="prev-amount" label={w.amount} value={amount} onChange={setAmount} placeholder="0" />
      <Text id="prev-note" label={w.note} value={note} onChange={setNote} hint={w.noteHint} maxLength={255} />
    </Shell>
  );
}

// ---------------------------------------------------------------------------
// Monthly dues
// ---------------------------------------------------------------------------

export function DuesPanel({ data, writes }: { data: SetupData; writes: SetupWrites }) {
  const w = setupCopy.dues;
  const months = sessionMonths(data.session?.startDate, data.session?.endDate).filter((m) => chargedMonthsOf(data.settings, data.session).includes(m));
  const made = new Set((data.desk?.months ?? []).filter((m) => m.made).map((m) => m.month));
  const next = months.find((m) => !made.has(m)) ?? null;
  const auto = data.mode === "monthly_auto";
  const [busy, setBusy] = useState<"next" | "rest" | null>(null);
  const run = data.lastRun;

  const setMode = async (on: boolean) => {
    await writes.setMode.mutateAsync({ ...writes.scope(), mode: on ? "monthly_auto" : "monthly_manual" });
    await writes.refresh();
    toast.success(w.modeSaved(on));
  };
  const makeNext = async () => {
    if (!next) return;
    setBusy("next");
    try {
      const out = await writes.generateThrough.mutateAsync({ ...writes.scope(), data: { academicYearId: data.yearId, through: monthEnd(next) } });
      await writes.refresh();
      toast.success(out.inserted ? w.done(out.inserted, out.studentsWithNewDues) : w.nothing);
    } catch {
      // toast shown by the mutation
    } finally {
      setBusy(null);
    }
  };
  const makeRest = async () => {
    if (!window.confirm(w.restConfirm)) return;
    setBusy("rest");
    try {
      await writes.startRun.mutateAsync({ ...writes.scope(), data: { academicYearId: data.yearId, upTo: "rest" } });
      toast.success(w.running);
      await writes.refresh();
    } catch {
      // toast shown by the mutation
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHead title={w.title} />
      <div className="px-[18px] pt-3.5 pb-5">
        <Toggle on={auto} onChange={(v) => void setMode(v).catch(() => undefined)} disabled={!data.can.structure || writes.setMode.isPending}>
          <b className="text-sm font-semibold text-foreground">{w.auto}</b>
        </Toggle>
        <p className="mt-1 mb-4 ml-[42px] text-xs text-muted-foreground">{w.autoNote}</p>
        <div className="grid gap-[5px]" style={{ gridTemplateColumns: `repeat(${Math.max(months.length, 1)}, minmax(0, 1fr))` }}>
          {months.map((m) => {
            const done = made.has(m);
            const isNext = m === next;
            return (
              <div
                key={m}
                className={cn(
                  "rounded-[9px] bg-sunk px-0.5 py-[7px] text-center text-[11.5px] text-faint",
                  done && "bg-primary-tint text-primary-strong",
                  isNext && "bg-card text-foreground shadow-[inset_0_0_0_1.5px_var(--foreground)]",
                )}
              >
                <b className={cn("block text-[12.5px] font-semibold text-muted-foreground", done && "text-primary-strong", isNext && "text-foreground")}>{monthShort(m)}</b>
                {done ? w.created : isNext ? (auto ? shortDate(`${m}-01`) : "—") : w.later}
              </div>
            );
          })}
        </div>
        {data.can.dues ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {next ? (
              <button type="button" className={btn.sec} disabled={busy !== null} onClick={() => void makeNext()}>
                {busy === "next" ? <Spinner /> : null}
                {w.createNow(monthShort(next))}
              </button>
            ) : null}
            {next ? (
              <button type="button" className={btn.ghost} disabled={busy !== null} onClick={() => void makeRest()}>
                {busy === "rest" ? <Spinner /> : null}
                {w.createRest}
              </button>
            ) : null}
          </div>
        ) : null}
        {run ? (
          <p className="mt-2.5 text-xs text-muted-foreground">
            {run.status === "running" ? w.running : w.lastRun(new Date(run.startedAt).toLocaleString(intlLocale, { day: "numeric", month: monthStyle, hour: "numeric", minute: "2-digit" }), run.studentCount, run.failedCount)}
          </p>
        ) : null}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Receipts
// ---------------------------------------------------------------------------

export function ReceiptsPanel({ data, writes }: { data: SetupData; writes: SetupWrites }) {
  const w = setupCopy.receipts;
  const s = data.settings;
  const p = data.printing;
  const [prefix, setPrefix] = useState(s?.receiptPrefix ?? "");
  const [next, setNext] = useState(String(s?.nextReceiptNumber ?? 1));
  const [layout, setLayout] = useState<string>(p?.receiptLayout ?? "a4_half_two");
  const [header, setHeader] = useState(p?.headerText ?? "");
  const [sub, setSub] = useState(p?.subText ?? "");
  const [footer, setFooter] = useState(p?.footerText ?? "");
  const [upi, setUpi] = useState<string>(p?.upiMode ?? "off");
  const [upiId, setUpiId] = useState(p?.upiId ?? "");
  const [payee, setPayee] = useState(p?.upiPayeeName ?? "");
  const [words, setWords] = useState(p?.showAmountInWords ?? true);
  const [qrId, setQrId] = useState<string | null>(p?.upiImageObjectId ?? null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!s) return;
    setPrefix(s.receiptPrefix);
    setNext(String(s.nextReceiptNumber));
  }, [s]);
  useEffect(() => {
    if (!p) return;
    setLayout(p.receiptLayout);
    setHeader(p.headerText);
    setSub(p.subText);
    setFooter(p.footerText);
    setUpi(p.upiMode);
    setUpiId(p.upiId ?? "");
    setPayee(p.upiPayeeName ?? "");
    setWords(p.showAmountInWords);
    setQrId(p.upiImageObjectId);
  }, [p]);

  const code = (data.session?.startDate ?? "").slice(2, 7).replace("-", "");
  const nextNo = `${prefix || "RCP"}-${code}-${String(Number(next) || 1).padStart(5, "0")}`;
  const sessionDirty = s && (prefix !== s.receiptPrefix || Number(next) !== s.nextReceiptNumber);
  const printDirty =
    p &&
    (layout !== p.receiptLayout ||
      header !== p.headerText ||
      sub !== p.subText ||
      footer !== p.footerText ||
      upi !== p.upiMode ||
      upiId !== (p.upiId ?? "") ||
      payee !== (p.upiPayeeName ?? "") ||
      words !== p.showAmountInWords ||
      qrId !== p.upiImageObjectId);
  const pending = writes.setSession.isPending || writes.updatePrinting.isPending;

  const save = async () => {
    if (sessionDirty) {
      await writes.setSession.mutateAsync({ ...writes.scope(), academicYearId: data.yearId, data: { receiptPrefix: prefix.trim(), nextReceiptNumber: Number(next) } });
    }
    if (printDirty) {
      await writes.updatePrinting.mutateAsync({
        ...writes.scope(),
        data: {
          receiptLayout: layout as "a4_full",
          headerText: header,
          subText: sub,
          footerText: footer,
          upiMode: upi as "off",
          upiId: upiId.trim() || null,
          upiPayeeName: payee.trim() || null,
          showAmountInWords: words,
          upiImageObjectId: qrId,
        },
      });
    }
    await writes.refresh();
    toast.success(w.saved);
  };

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const image = await prepareImage(file, 1200, "png");
      if (!image) throw new Error(setupCopy.receipts.badImage);
      const ticket = await writes.imageUpload.mutateAsync({ ...writes.scope(), data: { kind: "upi_qr", file: { contentType: image.contentType, sizeBytes: image.sizeBytes } } });
      await putToUploadLink(ticket, image);
      setQrId(ticket.objectId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setUploading(false);
    }
  };

  if (!s || !p) {
    return (
      <Card className="p-5">
        <Skeleton className="h-64 w-full" />
      </Card>
    );
  }

  const canEdit = data.can.structure;
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <Card>
        <CardHead title={w.title} />
        <div className="grid gap-3 px-[18px] pt-3.5 pb-5">
          <div className="grid grid-cols-2 gap-2">
            <Text id="rc-prefix" label={w.prefix} value={prefix} onChange={setPrefix} maxLength={20} />
            <Text id="rc-next" label={w.next} value={next} onChange={(v) => setNext(v.replace(/\D/g, ""))} inputMode="numeric" />
          </div>
          <p className="text-xs text-muted-foreground">
            {w.nextIs} <b className="font-semibold text-foreground">{nextNo}</b>
          </p>
          <div>
            <div className={cn(lab, "mt-2")}>{w.paper}</div>
            <div className="flex flex-wrap [&>div]:flex-wrap">
              <Seg value={layout} label={w.paper} onChange={setLayout} options={Object.entries(w.layouts).map(([value, label]) => ({ value, label }))} />
            </div>
          </div>
          <Lines id="rc-header" label={w.header} value={header} onChange={setHeader} />
          <Lines id="rc-sub" label={w.sub} value={sub} onChange={setSub} />
          <Lines id="rc-footer" label={w.footer} value={footer} onChange={setFooter} />
          <div>
            <div className={cn(lab, "mt-2")}>{w.upi}</div>
            <Seg value={upi} label={w.upi} onChange={setUpi} options={Object.entries(w.upiModes).map(([value, label]) => ({ value, label }))} />
          </div>
          {upi === "upi_id" ? (
            <div className="grid grid-cols-2 gap-2">
              <Text id="rc-upi" label={w.upiId} value={upiId} onChange={setUpiId} placeholder="school@bank" />
              <Text id="rc-payee" label={w.payee} value={payee} onChange={setPayee} />
            </div>
          ) : null}
          {upi === "image" ? (
            <label className={cn(btn.secSm, "w-fit cursor-pointer")}>
              {uploading ? <Spinner /> : null}
              {uploading ? w.uploading : qrId ? w.replace : w.upload}
              <input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
            </label>
          ) : null}
          <Toggle on={words} onChange={setWords}>
            {w.words}
          </Toggle>
          {canEdit ? (
            <button type="button" className={cn(btn.pri, "mt-2 w-fit")} disabled={(!sessionDirty && !printDirty) || pending || !prefix.trim() || !Number(next)} onClick={() => void save().catch(() => undefined)}>
              {pending ? <Spinner /> : null}
              {w.save}
            </button>
          ) : null}
        </div>
      </Card>
      <ReceiptPaper header={header} sub={sub} footer={footer} number={nextNo} words={words} qr={upi !== "off"} />
    </div>
  );
}

function ReceiptPaper({ header, sub, footer, number, words, qr }: { header: string; sub: string; footer: string; number: string; words: boolean; qr: boolean }) {
  const w = receiptPreviewCopy;
  const today = useMemo(() => longDate(todayIso()), []);
  const line = "flex justify-between border-b border-dashed border-line-strong py-[5px]";
  return (
    <div className="-rotate-[0.4deg] rounded-md bg-white px-[22px] pt-[22px] pb-[18px] text-xs shadow-[0_1px_3px_rgb(16_24_40/0.12),0_12px_32px_rgb(16_24_40/0.1)] xl:sticky xl:top-[76px]">
      <div className="mb-2.5 border-b-[1.5px] border-foreground pb-2.5 text-center">
        <b className="block font-heading text-base whitespace-pre-line">{header || "—"}</b>
        {sub ? <span className="text-[11px] whitespace-pre-line text-muted-foreground">{sub}</span> : null}
      </div>
      <div className="flex justify-between py-0.5 text-muted-foreground">
        <span className="font-bold tracking-[0.06em] text-foreground uppercase">{w.title}</span>
        <span>
          {number} · {today}
        </span>
      </div>
      <div className="flex justify-between py-0.5 text-muted-foreground">
        <span>{w.student}</span>
        <span>{w.adm}</span>
      </div>
      <div className={cn(line, "mt-2")}>
        <span>{w.tuition}</span>
        <b>3,600</b>
      </div>
      <div className={line}>
        <span>{w.prev}</span>
        <b>1,800</b>
      </div>
      <div className={line}>
        <span>{w.late}</span>
        <b>100</b>
      </div>
      <div className="mt-1 flex justify-between border-t-[1.5px] border-foreground pt-[7px] text-[13px]">
        <span>{w.total}</span>
        <b>₹5,500</b>
      </div>
      {words ? <div className="mt-1 text-[11px] text-muted-foreground italic">{w.words}</div> : null}
      {qr ? (
        <div className="mt-3.5 flex items-center gap-2.5 text-[11px] text-muted-foreground">
          <i className="block size-11 rounded-[3px] bg-[repeating-conic-gradient(var(--foreground)_0_25%,#fff_0_50%)] bg-[length:8px_8px]" />
          <span>{w.scan}</span>
        </div>
      ) : null}
      {footer ? <div className="mt-3 text-center text-[11px] whitespace-pre-line text-muted-foreground">{footer}</div> : null}
    </div>
  );
}

/** A few lines of text that print as they are typed, line breaks kept. */
function Lines({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        rows={Math.min(Math.max(value.split("\n").length, 1), 4)}
        onChange={(e) => onChange(e.target.value)}
        className="resize-none rounded-[9px] border border-line-strong bg-card px-2.5 py-2 text-[13.5px] outline-none focus:border-primary focus:ring-3 focus:ring-primary/15"
      />
    </div>
  );
}
