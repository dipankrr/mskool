"use client";

import type { AdmissionSlipCode, AdmissionSlipLayout, MadeFamilyCode } from "@repo/contracts";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { rupees } from "@/features/fees/desk/format";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { printCopy } from "./copy";
import { SLIP_FEES, paperOf, useSlipFees, useSlipFirstMonth, useSlipPaper } from "./slip-paper";
import { NoAccess, Options, PageHead, PanelGroup, Pick, PrintLayout, PrintPanel, Tag, Thumb, TickTable, fmtDate, inputClass, openPrint, todayIst, toggleIn, useClassList } from "./ui";

const c = printCopy.slips;
const ALL = "all";
const LIMIT = 200;

/**
 * ADMISSION SLIPS — everyone admitted between two dates, ticked, printed as
 * two half-page copies or a full page, with the fees the parent was told
 * about (ADR-083).
 */
export function SlipsPage() {
  const { organizationId, schoolId, has } = useActiveContext();
  const today = todayIst();
  const classes = useClassList();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [classId, setClassId] = useState<string>(ALL);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [paper, setPaper] = useSlipPaper();
  const [a4, setA4] = useState<"two" | "one">("two");
  const layout: AdmissionSlipLayout = paper === "a4" ? a4 : paper;
  const setLayout = (next: AdmissionSlipLayout) => {
    setPaper(paperOf(next));
    if (next === "two" || next === "one") setA4(next);
  };
  const [fees, setFees] = useSlipFees();
  const [firstMonth, setFirstMonth] = useSlipFirstMonth();
  const canCode = has("portal_access:activate");
  const [code, setCode] = useState<AdmissionSlipCode>("new");
  // Codes made on this page: printing the same slips again keeps them.
  const [made, setMade] = useState<MadeFamilyCode[]>([]);
  const doc = trpc.student.admissionSlip.document.useMutation();
  const list = trpc.student.admissionSlip.list.useQuery(
    { organizationId, schoolId: schoolId ?? undefined, from, to: to < from ? from : to, ...(classId !== ALL ? { classId } : {}) },
    { enabled: Boolean(schoolId) && has("student:read"), staleTime: 15_000 },
  );
  const rows = list.data?.students ?? [];
  // A new list starts with everyone ticked: slips are usually printed for all of them.
  useEffect(() => setTicked(new Set((list.data?.students ?? []).slice(0, LIMIT).map((r) => r.studentId))), [list.data]);

  if (!has("student:read")) return <NoAccess />;
  const canSeeFees = list.data?.canSeeFees ?? false;
  const picked = rows.filter((r) => ticked.has(r.studentId)).map((r) => r.studentId);

  const print = async () => {
    try {
      const out = await doc.mutateAsync({ organizationId, schoolId: schoolId ?? undefined, studentIds: picked, layout, fees: canSeeFees ? fees : "none", firstMonth, code: canCode ? code : "none", made: code === "replace" ? [] : made.slice(-LIMIT) });
      if (out.codes.length) setMade((was) => [...was.filter((m) => !out.codes.some((n) => n.phone === m.phone)), ...out.codes]);
      openPrint(out.html);
      toast.success(c.done(out.slips, out.sheets, out.fullPage), { description: c.codes(out.codes.length, out.codesOut) || undefined });
      // One replacement is enough: a second click must not cancel it.
      if (code === "replace") setCode("new");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="pb-16">
      <PageHead title={c.title} sub={c.sub} />
      <PrintLayout
        bar={
          <>
            <label className="grid gap-1">
              <span className="text-xs font-semibold text-muted-foreground">{c.from}</span>
              <input type="date" className={inputClass} value={from} max={today} onChange={(e) => setFrom(e.target.value || from)} />
            </label>
            <label className="grid gap-1">
              <span className="text-xs font-semibold text-muted-foreground">{c.to}</span>
              <input type="date" className={inputClass} value={to} min={from} max={today} onChange={(e) => setTo(e.target.value || to)} />
            </label>
            <Pick label={printCopy.klass} value={classId} onChange={setClassId}>
              <option value={ALL}>{c.allClasses}</option>
              {classes.rows.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </Pick>
          </>
        }
        list={
          <>
            <TickTable
              loading={list.isLoading}
              empty={c.empty}
              selected={ticked}
              onToggle={(id) => setTicked((s) => toggleIn(s, id))}
              onAll={(on) => setTicked(on ? new Set(rows.slice(0, LIMIT).map((r) => r.studentId)) : new Set())}
              head={[printCopy.name, printCopy.klass, c.date, ...(canSeeFees ? [c.balance] : [])]}
              rows={rows.map((r) => ({
                id: r.studentId,
                cells: [
                  <span key="n" className="flex items-center gap-2.5">
                    <Thumb url={r.photo?.thumbUrl ?? r.photo?.url} name={r.name} />
                    <span>
                      <b className="block font-semibold">{r.name}</b>
                      <span className="text-xs text-muted-foreground">{r.admissionNumber}</span>
                    </span>
                  </span>,
                  <span key="k">{[r.className?.replace(/^class\s+/i, ""), r.sectionName].filter(Boolean).join("-") || printCopy.none}</span>,
                  <span key="d" className="tabular-nums">{fmtDate(r.admissionDate)}</span>,
                  ...(canSeeFees
                    ? [
                        r.balance === null ? (
                          <span key="b" className="text-faint">{c.noPlan}</span>
                        ) : Number(r.balance) > 0 ? (
                          <Tag key="b" tone="cau">{rupees(r.balance)}</Tag>
                        ) : (
                          <Tag key="b" tone="pos">{c.paidUp}</Tag>
                        ),
                      ]
                    : []),
                ],
              }))}
            />
            {list.data?.truncated ? <p className="text-[12.5px] text-caution">{c.truncated}</p> : null}
          </>
        }
        panel={
          <PrintPanel
            title={c.panel}
            busy={doc.isPending}
            disabled={picked.length === 0 || picked.length > LIMIT}
            summary={picked.length > LIMIT ? c.tooMany(LIMIT) : printCopy.selected(picked.length)}
            warn={!canSeeFees && list.data ? c.noFeeAccess : undefined}
            onPrint={() => void print()}
          >
            <PanelGroup label={c.paper}>
              <Options
                value={layout}
                onChange={setLayout}
                options={[
                  { value: "two", label: c.two, meta: c.twoMeta },
                  { value: "one", label: c.one, meta: c.oneMeta },
                  { value: "thermal_58", label: c.roll(58), meta: c.rollMeta },
                  { value: "thermal_80", label: c.roll(80), meta: c.rollMeta },
                ]}
              />
            </PanelGroup>
            {canSeeFees ? (
              <PanelGroup label={c.fees}>
                <Options
                  value={fees}
                  onChange={setFees}
                  options={SLIP_FEES.map((k) => ({
                    value: k,
                    label: c.feesOptions[k]![0],
                    meta: c.feesOptions[k]![1],
                    extra:
                      k === "admission_only" ? (
                        <label className="flex items-start gap-2 px-3 py-1 text-[13px]">
                          <input type="checkbox" checked={firstMonth} onChange={(e) => setFirstMonth(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
                          <span>
                            <b className="block font-semibold">{c.firstMonth}</b>
                            <span className="block text-[11.5px] leading-snug text-muted-foreground">{c.firstMonthMeta}</span>
                          </span>
                        </label>
                      ) : undefined,
                  }))}
                />
              </PanelGroup>
            ) : null}
            {canCode ? (
              <PanelGroup label={c.code}>
                <Options
                  value={code}
                  onChange={setCode}
                  options={(["new", "replace", "none"] as const).map((k) => ({ value: k, label: c.codeOptions[k]![0], meta: c.codeOptions[k]![1] }))}
                />
              </PanelGroup>
            ) : null}
          </PrintPanel>
        }
      />
    </div>
  );
}
