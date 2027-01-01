"use client";

import type { AdmissionSlipLayout, MadeFamilyCode } from "@repo/contracts";
import { WhatsAppButton, useParentMessages } from "@/components/whatsapp";
import { whatsappDigits } from "@repo/contracts/whatsapp";
import { intlLocale } from "@/lib/i18n";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowLeftRightIcon,
  CameraIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileTextIcon,
  HashIcon,
  KeyRoundIcon,
  LinkIcon,
  LogOutIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PhoneIcon,
  PlusIcon,
  PrinterIcon,
  ReceiptIcon,
  RotateCcwIcon,
  ShieldOffIcon,
  UserMinusIcon,
} from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AssignStructureDialog } from "@/features/fees/assign-structure-dialog";
import { useFeeProfileMutations } from "@/features/fees/use-fee-profile";
import { useActiveContext } from "@/features/session/active-context";
import { useStudentPhotoUploader } from "@/features/students/photo-card";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { attendanceTone, capitalize, fullName, hasMoney, initials, longDate, rupees, shortDate } from "../desk-list/format";
import { profileCopy as c } from "./copy";
import {
  EditStudentDialog,
  FamilyCodeDialog,
  GuardianDialog,
  LeaveDialog,
  PlaceDialog,
  ReasonDialog,
  RejoinDialog,
  useRefresh,
  type PlaceMode,
} from "./dialogs";
import { LEFT_STATUSES, useProfile, type Block, type Guardian, type ProfileData, type StudentRecord } from "./use-profile";

/**
 * THE STUDENT PROFILE — the office desk's whole record of one child. Header
 * band with the actions; what's left of the admission and what needs a look;
 * four tiles; family and details on the right; fee, attendance and result
 * history in tabs below. Every write is a dialog (dialogs.tsx).
 */

const BLOOD: Record<string, string> = {
  a_positive: "A+",
  a_negative: "A−",
  b_positive: "B+",
  b_negative: "B−",
  ab_positive: "AB+",
  ab_negative: "AB−",
  o_positive: "O+",
  o_negative: "O−",
};

const DAY_TONE: Record<string, string> = {
  present: "bg-present",
  late: "bg-late",
  half_day: "bg-late",
  absent: "bg-absent",
  on_leave: "bg-area-fees/50",
  none: "bg-neutral-tint",
};

function ageOf(dob: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob);
  if (!m) return null;
  const now = new Date();
  let age = now.getFullYear() - Number(m[1]);
  const before = now.getMonth() + 1 < Number(m[2]) || (now.getMonth() + 1 === Number(m[2]) && now.getDate() < Number(m[3]));
  if (before) age -= 1;
  return age;
}

function maskAadhaar(value: string | null): string | null {
  if (!value) return null;
  return `XXXX XXXX ${value.slice(-4)}`;
}

/** Opens server-made HTML (slip, statement) in a new window and prints it. */
function printHtml(html: string) {
  const win = window.open("", "_blank");
  if (!win) {
    toast.error(c.actions.popupBlocked);
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.addEventListener("load", () => win.print());
  setTimeout(() => win.print(), 600);
}

// ── Small pieces ─────────────────────────────────────────────────────────────

function Card({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-[14px] bg-card shadow-card", className)}>
      {title ? (
        <h2 className="flex items-center gap-2 border-b px-[18px] py-3 text-xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
          {title}
          {action ? <span className="ml-auto text-[12.5px] tracking-normal normal-case">{action}</span> : null}
        </h2>
      ) : null}
      {children}
    </section>
  );
}

function BlockView<T>({ block, children }: { block: Block<T>; children: (data: T) => ReactNode }) {
  if (block.state === "hidden") return null;
  if (block.state === "loading") {
    return (
      <div className="space-y-2" aria-hidden>
        <span className="block h-6 w-28 animate-pulse rounded bg-neutral-tint" />
        <span className="block h-3 w-44 animate-pulse rounded bg-neutral-tint" />
      </div>
    );
  }
  if (block.state === "error") {
    return (
      <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
        {c.failed}
        <button type="button" onClick={block.retry} className="font-semibold text-primary-strong hover:underline">
          {c.retry}
        </button>
      </p>
    );
  }
  return <>{children(block.data)}</>;
}

function TextLink({ onClick, href, children }: { onClick?: () => void; href?: string; children: ReactNode }) {
  const cls = "rounded-sm font-semibold text-primary-strong outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-primary/25";
  if (href) return <Link href={href} className={cls}>{children}</Link>;
  return (
    <button type="button" onClick={onClick} className={cls}>
      {children}
    </button>
  );
}

const bandBtn =
  "inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/14 px-3 text-[13px] font-semibold text-white outline-none transition-colors hover:bg-white/22 focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-50 [&>svg]:size-4";

// ── Page ─────────────────────────────────────────────────────────────────────

type DialogName = null | "edit" | "leave" | "rejoin" | PlaceMode | "guardian" | "fees";

export function StudentProfilePage({ studentId }: { studentId: string }) {
  const data = useProfile(studentId);
  const { student } = data;

  if (student.isPending) {
    return <p className="p-6 text-muted-foreground">{c.loading}</p>;
  }
  if (student.isError || !student.data) {
    return (
      <div className="p-6">
        <BackLink />
        <p className="mt-4 text-muted-foreground">{c.notFound}</p>
      </div>
    );
  }
  return <Profile record={student.data} data={data} />;
}

function BackLink() {
  return (
    <Link href="/students" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground">
      <ArrowLeftIcon className="size-4" aria-hidden />
      {c.back}
    </Link>
  );
}

function Profile({ record, data }: { record: StudentRecord; data: ProfileData }) {
  const { has, scopeArgs, writeScopeArgs, membership } = useActiveContext();
  const router = useRouter();
  const utils = trpc.useUtils();
  const [dialog, setDialog] = useState<DialogName>(null);
  const [editingGuardian, setEditingGuardian] = useState<Guardian | null>(null);
  const [printing, setPrinting] = useState<null | "slip" | "statement">(null);
  // The joining code on a slip printed here: printing it again keeps the code.
  const [madeCodes, setMadeCodes] = useState<MadeFamilyCode[]>([]);

  const enrollment = data.enrollment;
  const left = Boolean(
    enrollment && (enrollment.leftOn || (LEFT_STATUSES as readonly string[]).includes(enrollment.enrollmentStatus)),
  );
  const inactive = record.status !== "active";
  const name = fullName(record);
  const studentId = record.id;
  const collectHref = `/fees/collect?student=${studentId}`;

  const can = {
    edit: has("student:update"),
    enrol: has("enrollment:create"),
    place: has("enrollment:update"),
    leave: has("enrollment:delete"),
    collect: has("fee_payment:create"),
    statement: has("fee_report:read"),
    // Slips are branch office work (ADR-083): a class or section grant is refused.
    slip: membership.scopeTypes.some((t) => t === "org" || t === "school"),
    assignFees: has("student_fee_assignment:create"),
    portal: has("portal_access:activate"),
    revoke: has("portal_access:change_phone"),
  };

  const fees = data.fees.state === "ready" ? data.fees.data : null;
  const guardians = data.guardians.state === "ready" ? data.guardians.data.filter((g) => !g.endedOn) : null;
  const feeMutations = useFeeProfileMutations();
  const refresh = useRefresh();

  async function print(kind: "slip" | "statement", layout: AdmissionSlipLayout = "one") {
    setPrinting(kind);
    try {
      if (kind === "slip") {
        const doc = await utils.client.student.admissionSlip.document.mutate({
          ...scopeArgs(),
          studentIds: [studentId],
          layout,
          fees: can.statement ? "admission" : "none",
          code: can.portal ? "new" : "none",
          made: madeCodes,
        });
        if (doc.codes.length) {
          setMadeCodes(doc.codes);
          void utils.portalAccess.status.invalidate();
        }
        printHtml(doc.html);
      } else {
        const doc = await utils.fees.document.statement.fetch({ ...scopeArgs(), academicYearId: data.yearId, studentId });
        printHtml(doc.html);
      }
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPrinting(null);
    }
  }

  // To finish — the steps the admission still needs, in office order.
  const steps: { key: string; label: string; act?: () => void; href?: string }[] = [];
  let othersCount = 0;
  if (!left && !inactive && !data.enrollmentLoading && data.can.enrollment && data.yearId) {
    if (!enrollment) {
      if (can.enrol) steps.push({ key: "enrol", label: c.finish.enrol, act: () => setDialog("enrol") });
      else othersCount++;
    } else if (!enrollment.sectionId) {
      if (can.place) steps.push({ key: "place", label: c.finish.place, act: () => setDialog("place") });
      else othersCount++;
    }
    if (guardians && guardians.length === 0) {
      if (can.edit) steps.push({ key: "parent", label: c.finish.parent, act: () => openGuardian(null) });
      else othersCount++;
    }
    if (enrollment && fees && !fees.feeRecord) {
      if (can.assignFees) steps.push({ key: "fees", label: c.finish.fees, act: () => setDialog("fees") });
      else othersCount++;
    }
  }

  function openGuardian(g: Guardian | null) {
    setEditingGuardian(g);
    setDialog("guardian");
  }

  return (
    <div className="mx-auto grid max-w-[1240px] gap-4 p-6">
      <BackLink />
      <Header
        record={record}
        data={data}
        left={left}
        inactive={inactive}
        name={name}
        can={can}
        printing={printing}
        onDialog={setDialog}
        onPrint={print}
        collectHref={collectHref}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid min-w-0 content-start gap-4">
          {steps.length > 0 || othersCount > 0 ? (
            <Card title={c.finish.title} action={<span className="text-muted-foreground">{c.finish.lead(steps.length + othersCount)}</span>}>
              <ul className="divide-y">
                {steps.map((s) => (
                  <li key={s.key}>
                    <button
                      type="button"
                      onClick={s.act}
                      className="flex w-full items-center gap-3 px-[18px] py-3 text-left text-[13.5px] font-medium outline-none hover:bg-sunk focus-visible:bg-sunk"
                    >
                      <span className="grid size-6 place-items-center rounded-full border-2 border-dashed border-caution/60" aria-hidden />
                      {s.label}
                      <span className="ml-auto inline-flex items-center gap-1 text-[13px] font-semibold text-primary-strong">
                        {c.finish.doIt}
                        <ChevronRightIcon className="size-4" aria-hidden />
                      </span>
                    </button>
                  </li>
                ))}
                {othersCount > 0 ? <li className="px-[18px] py-3 text-[13px] text-muted-foreground">{c.finish.others(othersCount)}</li> : null}
              </ul>
            </Card>
          ) : null}

          <HeadsUp record={record} data={data} />
          <Tiles data={data} left={left} />
          <HistoryTabs data={data} collectHref={collectHref} canCollect={can.collect && !left} />
        </div>

        <div className="grid content-start gap-4">
          <Family
            studentId={studentId}
            data={data}
            can={can}
            onAdd={() => openGuardian(null)}
            onEdit={(g) => openGuardian(g)}
            refresh={refresh}
          />
          <Details record={record} enrollment={enrollment} onEdit={can.edit ? () => setDialog("edit") : undefined} />
        </div>
      </div>

      {dialog === "edit" ? (
        <EditStudentDialog
          student={record}
          open
          onOpenChange={(o) => !o && setDialog(null)}
          onDeactivated={() => router.push("/students")}
        />
      ) : null}
      {dialog === "leave" && enrollment ? <LeaveDialog enrollment={enrollment} open onOpenChange={(o) => !o && setDialog(null)} /> : null}
      {dialog === "rejoin" ? (
        <RejoinDialog studentId={studentId} classes={data.classes} open onOpenChange={(o) => !o && setDialog(null)} />
      ) : null}
      {dialog === "enrol" || dialog === "place" || dialog === "move" || dialog === "roll" ? (
        <PlaceDialog
          mode={dialog}
          studentId={studentId}
          enrollment={enrollment}
          data={data}
          open
          onOpenChange={(o) => !o && setDialog(null)}
        />
      ) : null}
      {dialog === "guardian" ? (
        <GuardianDialog studentId={studentId} guardian={editingGuardian} firstGuardian={guardians?.length === 0} open onOpenChange={(o) => !o && setDialog(null)} />
      ) : null}
      {dialog === "fees" && enrollment ? (
        <AssignStructureDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          pending={feeMutations.assign.isPending}
          enrollments={[{ id: enrollment.id, label: [data.className, data.sectionName].filter(Boolean).join(" · ") || name }]}
          onSubmit={async (input) => {
            if (!writeScopeArgs()) return;
            await feeMutations.assign.submit(input);
            setDialog(null);
            await refresh();
          }}
        />
      ) : null}
    </div>
  );
}

// ── Header band ──────────────────────────────────────────────────────────────

function Header({
  record,
  data,
  left,
  inactive,
  name,
  can,
  printing,
  onDialog,
  onPrint,
  collectHref,
}: {
  record: StudentRecord;
  data: ProfileData;
  left: boolean;
  inactive: boolean;
  name: string;
  can: Record<string, boolean>;
  printing: null | "slip" | "statement";
  onDialog: (d: DialogName) => void;
  onPrint: (k: "slip" | "statement", layout?: AdmissionSlipLayout) => void;
  collectHref: string;
}) {
  const { organizationId } = useActiveContext();
  const upload = useStudentPhotoUploader();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const enrollment = data.enrollment;
  const src = data.photo?.url ?? null;
  const age = ageOf(record.dateOfBirth);
  const facts = [
    c.header.admNo(record.admissionNumber),
    age != null ? c.header.age(age) : null,
    c.details.genders[record.gender] ?? null,
    record.bloodGroup ? c.header.blood(BLOOD[record.bloodGroup] ?? "") : null,
  ].filter(Boolean);
  const today = data.todayStatus;
  const slate = left || inactive;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      await upload(organizationId, record.id, file);
      toast.success(c.header.photoSaved);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const placeLink = (label: string, mode: PlaceMode) =>
    can.place && !slate ? (
      <button type="button" onClick={() => onDialog(mode)} className="rounded-full border border-dashed border-white/50 px-2.5 text-[12.5px] leading-6 font-semibold text-white hover:bg-white/14">
        {label}
      </button>
    ) : null;

  return (
    <header className={cn("overflow-hidden rounded-[14px] text-white shadow-card", slate ? "bg-neutral" : "bg-primary-strong")}>
      <div className="flex flex-wrap items-center gap-5 px-6 pt-5 pb-4">
        <div className="relative">
          <div className="relative grid size-[88px] place-items-center overflow-hidden rounded-[22px] bg-white/16 font-heading text-3xl font-medium">
            {src ? <img src={src} alt="" width={88} height={88} className="size-[88px] object-cover" /> : <span aria-hidden>{initials(name)}</span>}
            {uploading ? (
              <span role="status" className="absolute inset-0 grid place-items-center bg-black/55 text-[11px] font-semibold">
                <span className="flex flex-col items-center gap-1">
                  <Spinner className="size-5" />
                  {c.header.uploading}
                </span>
              </span>
            ) : null}
          </div>
          {can.edit ? (
            <>
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={uploading}
                title={src ? c.header.changePhoto : c.header.addPhoto}
                aria-label={src ? c.header.changePhoto : c.header.addPhoto}
                className="absolute -right-1.5 -bottom-1.5 grid size-8 place-items-center rounded-full bg-white text-ink-2 shadow-[0_0_0_3px_rgb(0_0_0/0.08)] outline-none hover:bg-sunk focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60"
              >
                {uploading ? <Spinner className="size-4" /> : <CameraIcon className="size-4" aria-hidden />}
              </button>
              <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
            </>
          ) : null}
        </div>

        <div className="min-w-0 flex-1">
          <h1 className="m-0 font-heading text-[28px] leading-[1.1] font-semibold tracking-[-0.01em]">{name}</h1>
          <p className="mt-1 text-[13.5px] text-white/80 tabular-nums">{facts.join(" · ")}</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 tabular-nums">
            {enrollment ? (
              <>
                <span className="rounded-full bg-white/14 px-2.5 text-[12.5px] leading-6 font-medium">{data.className ?? "…"}</span>
                {data.sectionName ? (
                  <span className="rounded-full bg-white/14 px-2.5 text-[12.5px] leading-6 font-medium">{c.header.sectionLine(data.sectionName)}</span>
                ) : (
                  placeLink(c.header.placeInSection, "place")
                )}
                {enrollment.rollNumber ? (
                  <span className="rounded-full bg-white/14 px-2.5 text-[12.5px] leading-6 font-medium">{c.header.roll(enrollment.rollNumber)}</span>
                ) : enrollment.sectionId ? (
                  placeLink(c.header.addRoll, "roll")
                ) : null}
              </>
            ) : data.enrollmentLoading ? null : (
              <span className="rounded-full bg-white/14 px-2.5 text-[12.5px] leading-6 font-medium">{c.header.notEnrolled}</span>
            )}
            {!slate && enrollment?.sectionId && data.attendance.state === "ready" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 text-[12.5px] leading-6 font-semibold text-ink-2">
                <i className={cn("size-2 rounded-full ring-1 ring-black/10", DAY_TONE[today] ?? DAY_TONE.none)} aria-hidden />
                {c.header.todayStatus[today] ?? c.header.todayStatus.none}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {left && enrollment ? (
        <div className="border-t border-white/15 bg-black/10 px-6 py-2.5 text-[13.5px]">
          <b className="font-semibold">
            {c.header.left(c.header.leftKinds[enrollment.enrollmentStatus] ?? capitalize(enrollment.enrollmentStatus), longDate(enrollment.leftOn))}
          </b>
          {enrollment.leavingReason ? <span className="text-white/80">{` · ${c.header.leftReason(enrollment.leavingReason)}`}</span> : null}
        </div>
      ) : null}
      {inactive && !left ? <div className="border-t border-white/15 bg-black/10 px-6 py-2.5 text-[13.5px] font-semibold">{c.header.inactive}</div> : null}

      <div className="flex flex-wrap gap-2 border-t border-white/15 px-6 py-3">
        {can.edit ? (
          <button type="button" className={bandBtn} onClick={() => onDialog("edit")}>
            <PencilIcon aria-hidden />
            {c.actions.edit}
          </button>
        ) : null}
        {can.collect && !slate ? (
          <Link href={collectHref} className={bandBtn}>
            <ReceiptIcon aria-hidden />
            {c.actions.collect}
          </Link>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" className={bandBtn} disabled={printing !== null} />}>
            <PrinterIcon aria-hidden />
            {printing ? c.actions.printing : c.actions.printMenu}
            <ChevronDownIcon aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {can.slip ? (
              <>
                <DropdownMenuItem onClick={() => onPrint("slip")}>
                  <FileTextIcon data-icon="inline-start" />
                  {c.actions.slip}
                </DropdownMenuItem>
                {(["thermal_58", "thermal_80"] as const).map((roll) => (
                  <DropdownMenuItem key={roll} onClick={() => onPrint("slip", roll)}>
                    <ReceiptIcon data-icon="inline-start" />
                    {c.actions.slipRoll(roll === "thermal_58" ? 58 : 80)}
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
            {can.statement && data.yearId && enrollment ? (
              <DropdownMenuItem onClick={() => onPrint("statement")}>
                <FileTextIcon data-icon="inline-start" />
                {c.actions.statement}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem render={<Link href={`/print/id-cards?ids=${record.id}`} />}>
              <PrinterIcon data-icon="inline-start" />
              {c.actions.print}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {can.place && enrollment && !slate ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className={bandBtn} />}>
              <MoreHorizontalIcon aria-hidden />
              {c.actions.more}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => onDialog("move")}>
                <ArrowLeftRightIcon data-icon="inline-start" />
                {c.actions.move}
              </DropdownMenuItem>
              {enrollment.sectionId ? (
                <DropdownMenuItem onClick={() => onDialog("roll")}>
                  <HashIcon data-icon="inline-start" />
                  {c.actions.roll}
                </DropdownMenuItem>
              ) : null}
              {!left && !inactive && can.leave ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => onDialog("leave")}>
                    <LogOutIcon data-icon="inline-start" />
                    {c.actions.leaving}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {can.edit && left ? (
          <button type="button" className={cn(bandBtn, "bg-white text-ink-2 hover:bg-white/90")} onClick={() => onDialog("rejoin")}>
            <RotateCcwIcon aria-hidden />
            {c.actions.rejoin}
          </button>
        ) : null}
      </div>
    </header>
  );
}

// ── Heads up ─────────────────────────────────────────────────────────────────

function HeadsUp({ record, data }: { record: StudentRecord; data: ProfileData }) {
  const lines: { key: string; tone: "danger" | "caution"; text: string }[] = [];
  if (record.medicalConditions) lines.push({ key: "med", tone: "danger", text: c.heads.medical(record.medicalConditions) });
  if (record.medicalConditions && record.emergencyContactName && record.emergencyContactPhone) {
    lines.push({ key: "em", tone: "caution", text: c.heads.emergency(record.emergencyContactName, record.emergencyContactPhone) });
  }
  if (data.fees.state === "ready") {
    const t = data.fees.data.totals;
    if (hasMoney(t.overdue)) lines.push({ key: "fee", tone: "danger", text: c.heads.overdue(rupees(t.overdue)) });
    else if (hasMoney(t.dueNow)) lines.push({ key: "fee", tone: "caution", text: c.heads.dueNow(rupees(t.dueNow)) });
    if (data.fees.data.held) lines.push({ key: "held", tone: "caution", text: c.heads.feesSettling });
  }
  if (data.attendance.state === "ready") {
    const marked = data.attendance.data.days.filter((d) => d.status !== "none").slice(-7);
    const absent = marked.filter((d) => d.status === "absent").length;
    if (absent >= 2) lines.push({ key: "abs", tone: "caution", text: c.heads.absences(absent, marked.length) });
  }
  if (data.result.state === "ready" && data.result.data) {
    const r = data.result.data;
    if (r.failedSubjects.length > 0) lines.push({ key: "res", tone: "danger", text: c.heads.failed(r.failedSubjects.join(", ")) });
    else if (r.percentage != null && r.previousPercentage != null) {
      const drop = Math.round(Number(r.previousPercentage) - Number(r.percentage));
      if (drop >= 5) lines.push({ key: "res", tone: "caution", text: c.heads.dropped(drop) });
    }
  }
  if (lines.length === 0) return null;
  return (
    <Card title={c.heads.title}>
      <ul className="grid gap-2 p-3.5">
        {lines.map((l) => (
          <li
            key={l.key}
            className={cn(
              "flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-[13.5px] font-medium",
              l.tone === "danger" ? "bg-danger-tint text-danger" : "bg-caution-tint text-caution",
            )}
          >
            <AlertTriangleIcon className="mt-0.5 size-4 flex-none" aria-hidden />
            {l.text}
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ── Tiles ────────────────────────────────────────────────────────────────────

function Tile({ label, value, sub, tone, children }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string; children?: ReactNode }) {
  return (
    <div className="rounded-[14px] bg-card px-[18px] py-4 shadow-card">
      <div className="text-xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">{label}</div>
      <div className={cn("mt-2 font-heading text-[26px] leading-none font-medium tabular-nums", tone)}>{value}</div>
      {sub ? <div className="mt-1.5 text-[12.5px] text-muted-foreground">{sub}</div> : null}
      {children}
    </div>
  );
}

function Tiles({ data, left }: { data: ProfileData; left: boolean }) {
  const tiles: ReactNode[] = [];
  if (data.attendance.state !== "hidden") {
    tiles.push(
      <BlockView key="att" block={data.attendance}>
        {(a) => {
          const pct = a.session?.attendancePercentage != null ? Math.round(Number(a.session.attendancePercentage)) : null;
          if (!a.hasSection && pct == null) return <Tile label={c.tiles.attendance} value={c.dash} sub={c.tiles.noSection} />;
          if (pct == null) return <Tile label={c.tiles.attendance} value={c.dash} sub={c.tiles.attendanceNone} />;
          return (
            <Tile
              label={c.tiles.attendance}
              value={c.tiles.attendanceValue(pct)}
              tone={pct < 75 ? "text-danger" : undefined}
              sub={a.session ? c.tiles.attendanceSub(a.session.daysAttended, a.session.workingDays) : undefined}
            >
              <span className="mt-2.5 block h-1.5 overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
                <i className={cn("block h-full", attendanceTone(pct))} style={{ width: `${pct}%` }} />
              </span>
            </Tile>
          );
        }}
      </BlockView>,
    );
  }
  if (data.fees.state !== "hidden") {
    tiles.push(
      <BlockView key="fees" block={data.fees}>
        {(f) => {
          const billed = f.months.filter((m) => m.state !== "none" && m.state !== "planned");
          const paid = billed.filter((m) => m.state === "paid").length;
          if (!f.feeRecord) return <Tile label={c.tiles.fees} value={c.dash} sub={c.tiles.feesNoPlan} />;
          const due = hasMoney(f.totals.dueNow);
          return (
            <Tile
              label={c.tiles.fees}
              value={due ? rupees(f.totals.dueNow) : c.tiles.feesClear}
              tone={due ? "text-danger" : "text-primary-strong"}
              sub={[due ? c.tiles.feesDueSub : null, billed.length > 0 ? c.tiles.monthsPaid(paid, billed.length) : null].filter(Boolean).join(" · ")}
            />
          );
        }}
      </BlockView>,
    );
  }
  if (data.result.state !== "hidden") {
    tiles.push(
      <BlockView key="res" block={data.result}>
        {(r) =>
          r ? (
            <Tile
              label={c.tiles.results}
              value={r.grade ?? (r.percentage != null ? `${Math.round(Number(r.percentage))}%` : c.dash)}
              tone="text-area-exams"
              sub={
                <>
                  {r.percentage != null ? c.tiles.resultLine(r.termName, String(Math.round(Number(r.percentage)))) : c.tiles.resultNoPct(r.termName)}
                  {" · "}
                  <span className={r.isPassed ? undefined : "font-semibold text-danger"}>
                    {r.isPassed ? c.tiles.passed : c.tiles.failedCount(r.subjectsFailedCount)}
                  </span>
                </>
              }
            />
          ) : (
            <Tile label={c.tiles.results} value={c.dash} sub={c.tiles.resultNone} />
          )
        }
      </BlockView>,
    );
  }
  if (data.homework.state !== "hidden" && !left) {
    tiles.push(
      <BlockView key="hw" block={data.homework}>
        {(h) =>
          h.counted === 0 ? (
            <Tile label={c.tiles.homework} value={c.dash} sub={c.tiles.homeworkNone} />
          ) : (
            <Tile label={c.tiles.homework} value={c.tiles.homeworkValue(h.handedIn, h.counted)} sub={c.tiles.homeworkSub(h.missed)} />
          )
        }
      </BlockView>,
    );
  }
  if (tiles.length === 0) return null;
  return <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">{tiles}</div>;
}

// ── History tabs ─────────────────────────────────────────────────────────────

type TabKey = "fees" | "attendance" | "results";

function HistoryTabs({ data, collectHref, canCollect }: { data: ProfileData; collectHref: string; canCollect: boolean }) {
  const available = (["fees", "attendance", "results"] as TabKey[]).filter((t) =>
    t === "fees" ? data.fees.state !== "hidden" : t === "attendance" ? data.attendance.state !== "hidden" : data.result.state !== "hidden",
  );
  const [tab, setTab] = useState<TabKey | null>(null);
  const current = tab && available.includes(tab) ? tab : available[0];
  if (!current) return null;
  return (
    <section className="rounded-[14px] bg-card shadow-card">
      <div role="tablist" className="flex gap-0.5 border-b px-3.5 pt-2.5">
        {available.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={t === current}
            onClick={() => setTab(t)}
            className={cn(
              "relative h-[38px] rounded-t-md px-3 text-[13.5px] font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-primary/20",
              t === current && "text-foreground after:absolute after:inset-x-1.5 after:-bottom-px after:h-0.5 after:rounded-full after:bg-foreground",
            )}
          >
            {c.tabs[t]}
          </button>
        ))}
      </div>
      <div className="p-[18px]">
        {current === "fees" ? <FeesHistory data={data} collectHref={collectHref} canCollect={canCollect} /> : null}
        {current === "attendance" ? <AttendanceHistory data={data} /> : null}
        {current === "results" ? <ResultsHistory data={data} /> : null}
      </div>
    </section>
  );
}

function FeesHistory({ data, collectHref, canCollect }: { data: ProfileData; collectHref: string; canCollect: boolean }) {
  const f = c.feesTab;
  return (
    <BlockView block={data.fees}>
      {(fees) => {
        const months = fees.months.filter((m) => m.state !== "none" && m.state !== "planned");
        return (
          <>
            <div className="mb-3 flex items-center gap-3">
              {fees.feeRecord ? <span className="text-[13.5px] font-medium">{f.plan(fees.feeRecord.structureName)}</span> : null}
              {canCollect ? (
                <Link href={collectHref} className={cn(buttonVariants({ size: "sm" }), "ml-auto")}>
                  <ReceiptIcon aria-hidden />
                  {c.actions.collect}
                </Link>
              ) : null}
            </div>
            {months.length === 0 ? (
              <p className="text-[13px] text-faint">{f.nothing}</p>
            ) : (
              <table className="w-full text-[13.5px] tabular-nums">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 font-medium">{f.month}</th>
                    <th className="py-2 text-right font-medium">{f.billed}</th>
                    <th className="py-2 text-right font-medium">{f.paid}</th>
                    <th className="py-2 text-right font-medium">{f.balance}</th>
                    <th className="py-2 pl-4 font-medium">{f.state}</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => (
                    <tr key={m.month} className="border-b border-dashed last:border-b-0">
                      <td className="py-2 font-medium">{m.label}</td>
                      <td className="py-2 text-right">{rupees(m.net)}</td>
                      <td className="py-2 text-right">{rupees(m.paid)}</td>
                      <td className={cn("py-2 text-right font-semibold", m.state === "overdue" && "text-danger")}>{rupees(m.balance)}</td>
                      <td className="py-2 pl-4">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-xs font-semibold",
                            m.state === "paid" && "bg-primary-tint text-primary-strong",
                            m.state === "overdue" && "bg-danger-tint text-danger",
                            m.state === "due" && "bg-caution-tint text-caution",
                            m.state === "upcoming" && "bg-neutral-tint text-neutral",
                          )}
                        >
                          {f.states[m.state] ?? m.state}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t pt-3 sm:grid-cols-4">
              <Fact label={f.totalPaid} value={rupees(fees.totals.paid)} />
              {hasMoney(fees.totals.concession) ? <Fact label={f.concession} value={rupees(fees.totals.concession)} /> : null}
              {hasMoney(fees.totals.previousDues) ? <Fact label={f.previous} value={rupees(fees.totals.previousDues)} /> : null}
              <Fact label={f.dueNow} value={rupees(fees.totals.dueNow)} />
            </dl>
          </>
        );
      }}
    </BlockView>
  );
}

const MONTH = new Intl.DateTimeFormat(intlLocale, { month: "long", year: "numeric", timeZone: "UTC" });

function AttendanceHistory({ data }: { data: ProfileData }) {
  const a = c.attendanceTab;
  return (
    <BlockView block={data.attendance}>
      {(att) => (
        <div className="grid gap-5">
          {att.hasSection ? (
            <div>
              <h3 className="mb-2 text-xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">{a.last30}</h3>
              <div className="grid grid-cols-[repeat(30,minmax(0,1fr))] gap-1">
                {att.days.map((d) => (
                  <i
                    key={d.date}
                    title={`${shortDate(d.date)} · ${a.legend[d.status] ?? a.legend.none}`}
                    className={cn("block aspect-square rounded-[4px]", DAY_TONE[d.status] ?? DAY_TONE.none)}
                  />
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
                {Object.entries(a.legend).map(([k, label]) => (
                  <span key={k} className="inline-flex items-center gap-1.5">
                    <i className={cn("size-2.5 rounded-[3px]", DAY_TONE[k])} aria-hidden />
                    {label}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          {att.months.length === 0 ? (
            <p className="text-[13px] text-faint">{a.nothing}</p>
          ) : (
            <div className="grid gap-2">
              {[...att.months].reverse().map((m) => {
                const pct = Math.round(Number(m.attendancePercentage ?? 0));
                return (
                  <div key={`${m.year}-${m.month}`} className="grid grid-cols-[160px_1fr_120px_48px] items-center gap-3 text-[13.5px] tabular-nums">
                    <span className="font-medium">{MONTH.format(new Date(Date.UTC(m.year ?? 0, (m.month ?? 1) - 1, 1)))}</span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
                      <i className={cn("block h-full", attendanceTone(pct))} style={{ width: `${pct}%` }} />
                    </span>
                    <span className="text-muted-foreground">{a.days(m.daysAttended, m.workingDays)}</span>
                    <b className="text-right font-semibold">{pct}%</b>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </BlockView>
  );
}

function ResultsHistory({ data }: { data: ProfileData }) {
  const r = c.resultsTab;
  return (
    <BlockView block={data.result}>
      {(result) => {
        if (!result) return <p className="text-[13px] text-faint">{r.none}</p>;
        const subjects = [
          result.best ? { label: r.best, s: result.best } : null,
          result.weakest && result.weakest.subjectId !== result.best?.subjectId ? { label: r.weakest, s: result.weakest } : null,
        ].filter((x): x is NonNullable<typeof x> => x !== null);
        const href = result.examId && result.classId ? `/exams/${result.examId}` : null;
        return (
          <div className="grid gap-4">
            <div className="flex items-center gap-4">
              <span className="grid size-14 flex-none place-items-center rounded-xl bg-area-exams-tint font-heading text-xl font-semibold text-area-exams">
                {result.grade ?? "—"}
              </span>
              <div>
                <div className="text-xs text-muted-foreground">{r.latest}</div>
                <b className="block text-[15px] font-semibold">
                  {result.percentage != null ? c.tiles.resultLine(result.termName, result.percentage) : result.termName}
                </b>
                <span className={cn("text-[13px]", result.isPassed ? "text-muted-foreground" : "text-danger")}>
                  {result.isPassed ? c.tiles.passed : c.heads.failed(result.failedSubjects.join(", "))}
                  {result.previousPercentage != null ? ` · ${r.previous(result.previousPercentage)}` : ""}
                </span>
              </div>
              {href ? (
                <span className="ml-auto">
                  <TextLink href={href}>{r.open}</TextLink>
                </span>
              ) : null}
            </div>
            {subjects.length > 0 ? (
              <div className="grid gap-2">
                {subjects.map(({ label, s }) => {
                  const pct = Math.min(100, Math.round(Number(s.percent)));
                  return (
                    <div key={label} className="grid grid-cols-[120px_160px_1fr_40px] items-center gap-3 text-[13.5px]">
                      <span className="text-muted-foreground">{label}</span>
                      <span className="truncate font-medium">{s.name}</span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
                        <i className="block h-full rounded-full bg-ink-2" style={{ width: `${pct}%` }} />
                      </span>
                      <b className="text-right font-semibold tabular-nums">{pct}</b>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      }}
    </BlockView>
  );
}

// ── Family ───────────────────────────────────────────────────────────────────

function Family({
  studentId,
  data,
  can,
  onAdd,
  onEdit,
  refresh,
}: {
  studentId: string;
  data: ProfileData;
  can: Record<string, boolean>;
  onAdd: () => void;
  onEdit: (g: Guardian) => void;
  refresh: () => Promise<void>;
}) {
  const { scopeArgs } = useActiveContext();
  const { m, school } = useParentMessages();
  const st = data.student.data;
  const studentName = st ? [st.firstName, st.middleName, st.lastName].filter(Boolean).join(" ") : "";
  const [detaching, setDetaching] = useState<Guardian | null>(null);
  const [revoking, setRevoking] = useState<{ g: Guardian; userId: string } | null>(null);
  const [coding, setCoding] = useState<Guardian | null>(null);
  const links = data.portal.state === "ready" ? data.portal.data : [];
  const revoke = trpc.portalAccess.revokeLink.useMutation({
    onSuccess: async () => {
      toast.success(c.family.login.revoked_);
      setRevoking(null);
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const detach = trpc.guardian.detach.useMutation({
    onSuccess: async () => {
      toast.success(c.guardian.detached);
      setDetaching(null);
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Card
      title={c.family.title}
      action={
        can.edit ? (
          <TextLink onClick={onAdd}>
            <span className="inline-flex items-center gap-1">
              <PlusIcon className="size-3.5" aria-hidden />
              {c.family.add}
            </span>
          </TextLink>
        ) : null
      }
    >
      <div className="px-[18px] py-3">
        <BlockView block={data.guardians}>
          {(all) => {
            const list = all.filter((g) => !g.endedOn).sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
            if (list.length === 0) return <p className="py-1 text-[13px] text-faint">{c.family.none}</p>;
            return (
              <ul className="divide-y">
                {list.map((g) => {
                  const gname = [g.firstName, g.lastName].filter(Boolean).join(" ");
                  const link = links.find((l) => l.guardianId === g.id) ?? links.find((l) => l.username === g.phone) ?? null;
                  const status = !g.canAccessPortal
                    ? c.family.login.off
                    : link
                      ? link.revokedAt
                        ? c.family.login.revoked
                        : link.hasCredential && link.isActive
                          ? c.family.login.active(link.username)
                          : link.codeExpiresAt
                            ? c.family.login.codeSent(codeDay(link.codeExpiresAt))
                            : c.family.login.pending
                      : g.portal?.hasCredential
                        ? c.family.login.active(g.portal.username)
                        : c.family.login.none;
                  const liveLink = link && !link.revokedAt ? link : null;
                  return (
                    <li key={g.id} className="py-3 first:pt-1 last:pb-1">
                      <div className="flex items-center gap-3">
                        <span className="grid size-9 flex-none place-items-center rounded-full bg-neutral-tint text-[12px] font-semibold text-neutral" aria-hidden>
                          {initials(gname)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <b className="block truncate font-semibold">{gname}</b>
                          <span className="text-[12.5px] text-muted-foreground tabular-nums">
                            {[c.guardian.relations[g.relation], g.phone].filter(Boolean).join(" · ")}
                          </span>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {g.isPrimary ? <span className="rounded-full bg-primary-tint px-2 text-[11.5px] leading-5 font-semibold text-primary-strong">{c.family.primary}</span> : null}
                            {g.isEmergencyContact ? <span className="rounded-full bg-caution-tint px-2 text-[11.5px] leading-5 font-semibold text-caution">{c.family.emergency}</span> : null}
                          </div>
                        </div>
                        <a
                          href={`tel:${g.phone}`}
                          aria-label={c.family.call(gname)}
                          title={c.family.call(gname)}
                          className="grid size-8 flex-none place-items-center rounded-[9px] bg-primary-tint text-primary-strong hover:bg-primary/15"
                        >
                          <PhoneIcon className="size-4" aria-hidden />
                        </a>
                        <WhatsAppButton
                          look="tile"
                          digits={whatsappDigits(g)}
                          name={gname}
                          text={m?.hello({ parent: gname, child: studentName, school })}
                        />
                      </div>
                      <div className="mt-2 ml-12 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                        {can.portal ? (
                          <span className="inline-flex items-center gap-1 text-muted-foreground">
                            {liveLink?.hasCredential ? <CheckIcon className="size-3.5 text-primary-strong" aria-hidden /> : <LinkIcon className="size-3.5" aria-hidden />}
                            {status}
                          </span>
                        ) : null}
                        {can.portal && g.canAccessPortal ? (
                          <TextLink onClick={() => setCoding(g)}>
                            <span className="inline-flex items-center gap-1">
                              <KeyRoundIcon className="size-3.5" aria-hidden />
                              {liveLink?.hasCredential ? c.family.login.newCode : c.family.login.sendCode}
                            </span>
                          </TextLink>
                        ) : null}
                        {can.revoke && liveLink ? (
                          <button type="button" onClick={() => setRevoking({ g, userId: liveLink.userId })} className="inline-flex items-center gap-1 font-semibold text-danger hover:underline">
                            <ShieldOffIcon className="size-3.5" aria-hidden />
                            {c.family.login.revoke}
                          </button>
                        ) : null}
                        <span className="flex-1" />
                        {can.edit ? (
                          <>
                            <TextLink onClick={() => onEdit(g)}>{c.family.edit}</TextLink>
                            <button type="button" onClick={() => setDetaching(g)} className="inline-flex items-center gap-1 font-semibold text-muted-foreground hover:text-danger">
                              <UserMinusIcon className="size-3.5" aria-hidden />
                              {c.family.detach}
                            </button>
                          </>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            );
          }}
        </BlockView>
      </div>
      {detaching ? (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && setDetaching(null)}
          title={c.guardian.detachTitle(detaching.firstName)}
          body={c.guardian.detachBody}
          confirm={c.guardian.detachConfirm}
          pending={detach.isPending}
          onConfirm={(reason) => detach.mutate({ ...scopeArgs(), id: studentId, guardianId: detaching.id, reason })}
        />
      ) : null}
      {coding ? (
        <FamilyCodeDialog
          studentId={studentId}
          guardianId={coding.id}
          name={[coding.firstName, coding.lastName].filter(Boolean).join(" ")}
          onClose={() => setCoding(null)}
        />
      ) : null}
      {revoking ? (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && setRevoking(null)}
          title={c.guardian.revokeTitle(revoking.g.firstName)}
          body={c.guardian.revokeBody}
          confirm={c.guardian.revokeConfirm}
          pending={revoke.isPending}
          onConfirm={(reason) => revoke.mutate({ ...scopeArgs(), studentId, userId: revoking.userId, reason })}
        />
      ) : null}
    </Card>
  );
}

// ── Details ──────────────────────────────────────────────────────────────────

function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("m-0 font-medium break-words tabular-nums", !value && "text-faint")}>{value ?? c.dash}</dd>
    </div>
  );
}

function Details({ record, enrollment, onEdit }: { record: StudentRecord; enrollment: ProfileData["enrollment"]; onEdit?: () => void }) {
  const f = c.details.fields;
  const address = [record.addressLine1, record.addressLine2, record.city, record.state, record.pincode].filter(Boolean).join(", ") || null;
  const groups: { title: string; facts: [string, string | null][] }[] = [
    {
      title: c.details.groups.school,
      facts: [
        [f.admissionNumber, record.admissionNumber],
        [f.admissionDate, record.admissionDate ? longDate(record.admissionDate) : enrollment && enrollment.isNewAdmission !== false ? longDate(enrollment.enrollmentDate) : null],
        [f.dateOfBirth, longDate(record.dateOfBirth)],
        [f.gender, c.details.genders[record.gender] ?? null],
        [f.aadhaarNumber, maskAadhaar(record.aadhaarNumber)],
      ],
    },
    {
      title: c.details.groups.contact,
      facts: [
        [f.phone, record.phone],
        [f.email, record.email],
        [f.address, address],
      ],
    },
    {
      title: c.details.groups.health,
      facts: [
        [f.bloodGroup, record.bloodGroup ? (BLOOD[record.bloodGroup] ?? null) : null],
        [f.medicalConditions, record.medicalConditions],
        [
          f.emergencyContact,
          record.emergencyContactName || record.emergencyContactPhone
            ? [record.emergencyContactName, record.emergencyContactPhone].filter(Boolean).join(" · ")
            : null,
        ],
      ],
    },
    {
      title: c.details.groups.background,
      facts: [
        [f.nationality, record.nationality],
        [f.religion, record.religion],
        [f.category, record.category],
        [f.motherTongue, record.motherTongue],
      ],
    },
  ];
  const empty = groups.flatMap((g) => g.facts).filter(([, v]) => !v).length;
  return (
    <Card title={c.details.title} action={onEdit ? <TextLink onClick={onEdit}>{c.details.edit}</TextLink> : null}>
      <div className="grid gap-4 px-[18px] py-3.5">
        {groups.map((g) => (
          <div key={g.title}>
            <h3 className="mb-2 text-[12.5px] font-semibold text-ink-2">{g.title}</h3>
            <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[13.5px]">
              {g.facts.map(([label, value]) => (
                <div key={label} className={label === f.address || label === f.medicalConditions ? "col-span-2" : undefined}>
                  <Fact label={label} value={value} />
                </div>
              ))}
            </dl>
          </div>
        ))}
        {empty > 0 ? (
          <p className="flex items-center gap-2 rounded-lg bg-sunk px-3 py-2 text-[12.5px] text-muted-foreground">
            {c.details.stillEmpty(empty)}
            {onEdit ? (
              <Button variant="link" size="xs" className="ml-auto" onClick={onEdit}>
                {c.details.edit}
              </Button>
            ) : null}
          </p>
        ) : null}
      </div>
    </Card>
  );
}

/** A joining code's last day, in the school's time. */
function codeDay(iso: string): string {
  return new Date(iso).toLocaleDateString(intlLocale, { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}
