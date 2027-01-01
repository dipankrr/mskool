"use client";

import { branchNamed, registeredNameFor } from "@repo/contracts/branch-name";
import { intlLocale, monthStyle } from "@/lib/i18n";
import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { Building2Icon, MailIcon, MapPinIcon, PencilIcon, PhoneIcon, PlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/features/academics/desk/classes/dialogs";
import { Card, DeskDialog, Field, NoAccess, PageHead, RowMenu, Skeleton, Tag, btn, inputClass } from "@/features/academics/desk/ui";
import { SchoolLogo } from "@/components/school-logo";
import { LogoPicker } from "@/features/settings/hub/logo-dialog";
import { LoadFailed, readFailed } from "@/components/load-failed";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { useCreateParam } from "@/lib/use-create-param";
import { cn } from "@/lib/utils";

import { settingsCopy } from "./copy";

const c = settingsCopy.branches;
type Branch = inferRouterOutputs<AppRouter>["school"]["list"][number];
type Board = Branch["board"];

const DATE = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, year: "numeric", timeZone: "UTC" });

/**
 * BRANCHES — the trust's schools as cards: name, board, code, principal and
 * how to reach them. The one being worked in says so; another can be switched
 * to from its card. Adding and editing is one dialog in three parts.
 */
export function BranchesPage() {
  const router = useRouter();
  const { organizationId, schoolId, schools, has, membership, selectSchool } = useActiveContext();

  /** A new branch starts empty, so it opens straight into its setup. */
  const openSetup = async (id: string) => {
    await utils.me.invalidate();
    selectSchool(id);
    router.push("/setup/start");
  };
  const [dialog, setDialog] = useState<{ kind: "add" } | { kind: "edit"; row: Branch; contact?: boolean } | { kind: "close"; row: Branch } | null>(null);
  const list = trpc.school.list.useQuery({ organizationId }, { enabled: has("school:read"), staleTime: 60_000 });
  const utils = trpc.useUtils();
  const close = trpc.school.deactivate.useMutation();

  // ?create=1 adds a branch; ?create=details fills in the one being worked in (the setup hub's link).
  useCreateParam(Boolean(list.data), (what) => {
    const mine = list.data?.find((b) => b.id === schoolId);
    if (what === "details" && mine && has("school:update")) setDialog({ kind: "edit", row: mine, contact: true });
    else if (what !== "details" && has("school:create")) setDialog({ kind: "add" });
  });

  const rows = useMemo(() => [...(list.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [list.data]);
  if (!has("school:read")) return <NoAccess />;

  return (
    <div className="pb-16">
      <PageHead
        title={c.title}
        sub={list.data ? c.sub(membership.organization.name, rows.length) : " "}
        right={
          has("school:create") ? (
            <button type="button" className={btn.pri} onClick={() => setDialog({ kind: "add" })}>
              <PlusIcon />
              {c.add}
            </button>
          ) : null
        }
      />
      {list.isLoading ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          <Skeleton className="h-48 rounded-[14px]" />
          <Skeleton className="h-48 rounded-[14px]" />
        </div>
      ) : readFailed(list) ? (
        <Card><LoadFailed of={[list]} /></Card>
      ) : rows.length === 0 ? (
        <Card className="px-6 py-12 text-center text-muted-foreground">{c.empty}</Card>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          {rows.map((b) => {
            const here = b.id === schoolId;
            const address = [b.addressLine1, b.addressLine2, b.city, b.state, b.pincode].filter(Boolean).join(", ");
            return (
              <Card key={b.id} className={cn("flex flex-col px-5 py-4", here && "ring-2 ring-primary/30")}>
                <div className="flex items-start gap-3">
                  <SchoolLogo
                    url={schools.find((s) => s.id === b.id)?.logo?.url}
                    className="size-10 rounded-[11px]"
                    fallback={
                      <span className="grid size-10 shrink-0 place-items-center rounded-[11px] bg-neutral-tint text-ink-2">
                        <Building2Icon className="size-5" />
                      </span>
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <h2 className="font-heading text-[18px] leading-tight font-semibold">{b.name}</h2>
                    <p className="truncate text-[12.5px] text-muted-foreground">{b.legalName}</p>
                  </div>
                  {here ? <Tag tone="pos" dot>{c.youAreHere}</Tag> : null}
                  <RowMenu
                    items={[
                      has("school:update") ? { label: c.edit, onClick: () => setDialog({ kind: "edit", row: b }) } : null,
                      !here ? { label: c.switchTo, onClick: () => selectSchool(b.id) } : null,
                      has("school:delete") ? "sep" : null,
                      has("school:delete") ? { label: c.close, danger: true, onClick: () => setDialog({ kind: "close", row: b }) } : null,
                    ]}
                  />
                </div>
                <dl className="mt-4 grid grid-cols-3 gap-x-4 gap-y-2.5 text-[13px]">
                  <Fact label={c.board} value={c.boards[b.board] ?? b.board} />
                  <Fact label={c.code} value={b.code} />
                  <Fact label={c.principal} value={b.principalName} />
                  <Fact label={c.udise} value={b.udiseCode} />
                  <Fact label={c.affiliation} value={b.affiliationNumber} />
                  <Fact label={c.established} value={b.establishedOn ? DATE.format(new Date(`${b.establishedOn}T00:00:00Z`)) : null} />
                </dl>
                <div className="mt-4 grid gap-1.5 border-t pt-3 text-[13px] text-ink-2">
                  {b.phone ? (
                    <span className="flex items-center gap-2">
                      <PhoneIcon className="size-3.5 text-muted-foreground" />
                      {b.phone}
                    </span>
                  ) : null}
                  {b.email ? (
                    <span className="flex items-center gap-2">
                      <MailIcon className="size-3.5 text-muted-foreground" />
                      {b.email}
                    </span>
                  ) : null}
                  {address ? (
                    <span className="flex items-start gap-2">
                      <MapPinIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      {address}
                    </span>
                  ) : null}
                  {!b.phone && !b.email && !address && has("school:update") ? (
                    <button type="button" className={cn(btn.link, "justify-self-start text-[13px]")} onClick={() => setDialog({ kind: "edit", row: b })}>
                      <PencilIcon className="mr-1 inline size-3.5" />
                      {c.sections.contact}
                    </button>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {dialog?.kind === "add" ? <BranchDialog row={null} all={rows} onClose={() => setDialog(null)} onMade={has("academic_year:create") ? openSetup : undefined} /> : null}
      {dialog?.kind === "edit" ? <BranchDialog row={dialog.row} all={rows} contact={dialog.contact} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "close" ? (
        <ConfirmDialog
          title={c.closeTitle(dialog.row.name)}
          body={c.closeBody}
          confirm={c.close}
          danger
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await close.mutateAsync({ organizationId, id: dialog.row.id });
            await Promise.all([utils.school.invalidate(), utils.me.invalidate()]);
            toast.success(c.closed(dialog.row.name));
          }}
        />
      ) : null}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11.5px] font-medium text-muted-foreground">{label}</dt>
      <dd className="truncate font-medium">{value || <span className="text-faint">{settingsCopy.none}</span>}</dd>
    </div>
  );
}

type Form = {
  name: string;
  legalName: string;
  code: string;
  board: Board;
  principalName: string;
  establishedOn: string;
  affiliationNumber: string;
  udiseCode: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pincode: string;
};

function formOf(b: Branch | null): Form {
  return {
    name: b?.name ?? "",
    legalName: b?.legalName ?? "",
    code: b?.code ?? "",
    board: b?.board ?? "cbse",
    principalName: b?.principalName ?? "",
    establishedOn: b?.establishedOn ?? "",
    affiliationNumber: b?.affiliationNumber ?? "",
    udiseCode: b?.udiseCode ?? "",
    email: b?.email ?? "",
    phone: b?.phone ?? "",
    addressLine1: b?.addressLine1 ?? "",
    addressLine2: b?.addressLine2 ?? "",
    city: b?.city ?? "",
    state: b?.state ?? "",
    pincode: b?.pincode ?? "",
  };
}

/** "Sunrise Public School" → "SPS"; one word gives its first letters. */
function codeFrom(name: string): string {
  const words = name.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  return words.length > 1 ? words.map((w) => w[0]).join("").slice(0, 6) : (words[0] ?? "").slice(0, 4);
}

function validate(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  if (f.name.trim().length < 2) e.name = c.errors.name;
  if (f.legalName.trim().length < 2) e.legalName = c.errors.name;
  if (!/^[A-Z0-9-]+$/.test(f.code.trim())) e.code = c.errors.code;
  if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = c.errors.email;
  if (f.phone.trim() && (f.phone.trim().length < 10 || f.phone.trim().length > 20)) e.phone = c.errors.phone;
  if (f.pincode.trim() && !/^[1-9][0-9]{5}$/.test(f.pincode.trim())) e.pincode = c.errors.pincode;
  if (f.udiseCode.trim() && !/^[0-9]{11}$/.test(f.udiseCode.trim())) e.udiseCode = c.errors.udise;
  return e;
}

function BranchDialog({ row, all, contact, onClose, onMade }: { row: Branch | null; /** Every branch of the trust, to notice a repeated name. */ all: readonly Branch[]; contact?: boolean; onClose: () => void; onMade?: (id: string) => Promise<void> }) {
  const { organizationId, schoolId } = useActiveContext();
  const utils = trpc.useUtils();
  const create = trpc.school.create.useMutation();
  const update = trpc.school.update.useMutation();
  const [f, setF] = useState<Form>(() => formOf(row));
  const [tried, setTried] = useState(false);
  const [opening, setOpening] = useState(false);
  const errors = tried ? validate(f) : {};
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const [sending, setSending] = useState(false);
  const busy = create.isPending || update.isPending;

  /** A new branch's registered name and code follow its name until they're typed over. */
  const setName = (name: string) =>
    setF((p) => ({
      ...p,
      name,
      ...(!row && p.legalName === registeredNameFor(all, p.name) ? { legalName: registeredNameFor(all, name) } : {}),
      ...(!row && p.code === codeFrom(p.name) ? { code: codeFrom(name) } : {}),
    }));

  async function save() {
    setTried(true);
    if (Object.keys(validate(f)).length) return;
    // Empty optional fields are left out: the server takes them as "no change".
    const opt = (v: string) => (v.trim() ? v.trim() : undefined);
    const data = {
      name: f.name.trim(),
      legalName: f.legalName.trim(),
      code: f.code.trim(),
      board: f.board,
      principalName: opt(f.principalName),
      establishedOn: opt(f.establishedOn),
      affiliationNumber: opt(f.affiliationNumber),
      udiseCode: opt(f.udiseCode),
      email: opt(f.email),
      phone: opt(f.phone),
      addressLine1: opt(f.addressLine1),
      addressLine2: opt(f.addressLine2),
      city: opt(f.city),
      state: opt(f.state),
      pincode: opt(f.pincode),
    };
    try {
      if (row) {
        await update.mutateAsync({ organizationId, schoolId: schoolId ?? undefined, id: row.id, data });
        toast.success(c.saved);
      } else {
        const made = await create.mutateAsync({ organizationId, data });
        toast.success(c.added(made.name));
        void utils.school.invalidate();
        // Inside the dialog's wait, so there's no flash of the old branch first.
        setOpening(true);
        if (onMade) await onMade(made.id);
      }
      void Promise.all([utils.school.invalidate(), utils.me.invalidate()]);
      onClose();
    } catch (e) {
      setOpening(false);
      toast.error(errorMessage(e));
    }
  }

  const fl = c.fields;
  const twin = branchNamed(all, f.name, row?.id);
  const basicsPart = (
    <Section title={c.sections.basics}>
      <Field label={fl.name} hint={twin ? <span className="text-caution">{c.sameName(twin.name)}</span> : fl.nameHint} error={errors.name}>
        <input autoFocus={!contact} className={inputClass} value={f.name} onChange={(e) => setName(e.target.value)} maxLength={255} />
      </Field>
      <Field label={fl.legalName} hint={fl.legalNameHint} error={errors.legalName}>
        <input className={inputClass} value={f.legalName} onChange={(e) => set("legalName", e.target.value)} maxLength={255} />
      </Field>
      <div className="grid grid-cols-2 items-start gap-3">
        <Field label={fl.code} hint={fl.codeHint} error={errors.code}>
          <input className={inputClass} value={f.code} onChange={(e) => set("code", e.target.value.toUpperCase())} maxLength={50} />
        </Field>
        <Field label={fl.board}>
          <select className={inputClass} value={f.board} onChange={(e) => set("board", e.target.value as Board)}>
            {Object.entries(c.boards).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={fl.principal}>
          <input className={inputClass} value={f.principalName} onChange={(e) => set("principalName", e.target.value)} maxLength={255} />
        </Field>
        <Field label={fl.established}>
          <input type="date" className={inputClass} value={f.establishedOn} onChange={(e) => set("establishedOn", e.target.value)} />
        </Field>
      </div>
    </Section>
  );
  const contactPart = (
    <Section title={c.sections.contact}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={fl.phone} error={errors.phone}>
          <input autoFocus={contact} className={inputClass} inputMode="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} maxLength={20} />
        </Field>
        <Field label={fl.email} error={errors.email}>
          <input type="email" className={inputClass} value={f.email} onChange={(e) => set("email", e.target.value)} maxLength={255} />
        </Field>
      </div>
      <Field label={fl.address1}>
        <input className={inputClass} value={f.addressLine1} onChange={(e) => set("addressLine1", e.target.value)} maxLength={255} />
      </Field>
      <input className={inputClass} aria-label={fl.address2} placeholder={fl.address2} value={f.addressLine2} onChange={(e) => set("addressLine2", e.target.value)} maxLength={255} />
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Field label={fl.city}>
          <input className={inputClass} value={f.city} onChange={(e) => set("city", e.target.value)} maxLength={100} />
        </Field>
        <Field label={fl.state}>
          <input className={inputClass} value={f.state} onChange={(e) => set("state", e.target.value)} maxLength={100} />
        </Field>
        <Field label={fl.pincode} error={errors.pincode}>
          <input className={inputClass} inputMode="numeric" value={f.pincode} onChange={(e) => set("pincode", e.target.value)} maxLength={6} />
        </Field>
      </div>
    </Section>
  );
  return (
    <DeskDialog title={row ? c.editTitle(row.name) : c.addTitle} confirm={row || !onMade ? settingsCopy.save : c.addAndSetUp} pending={busy || opening || sending} wide onClose={onClose} onSubmit={() => void save()}>
      <div className="-mx-1 grid max-h-[64vh] grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto px-1 pb-1">
        {/* A new branch has nowhere to keep one yet: its setup page asks for it. */}
        {row ? (
          <Section title={c.sections.logo}>
            <LogoPicker schoolId={row.id} busy={sending} setBusy={setSending} small />
            <p className="text-[12.5px] text-muted-foreground">{c.logoHint}</p>
          </Section>
        ) : null}
        {/* Setup asks for the phone and address, so there they come first. */}
        {contact ? contactPart : basicsPart}
        {contact ? basicsPart : contactPart}
        <Section title={c.sections.records}>
          <div className="grid grid-cols-2 gap-3">
            <Field label={fl.udise} hint={fl.udiseHint} error={errors.udiseCode}>
              <input className={inputClass} inputMode="numeric" value={f.udiseCode} onChange={(e) => set("udiseCode", e.target.value)} maxLength={11} />
            </Field>
            <Field label={fl.affiliation}>
              <input className={inputClass} value={f.affiliationNumber} onChange={(e) => set("affiliationNumber", e.target.value)} maxLength={100} />
            </Field>
          </div>
        </Section>
      </div>
    </DeskDialog>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-3">
      <b className="text-[11.5px] font-semibold tracking-wide text-faint uppercase">{title}</b>
      {children}
    </div>
  );
}
