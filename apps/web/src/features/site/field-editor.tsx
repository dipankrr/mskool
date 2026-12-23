"use client";

import type { PublicSiteContent, SiteSection } from "@repo/contracts";
import { ChevronRightIcon, GripVerticalIcon, ImagePlusIcon, MoreHorizontalIcon, PlusIcon, Trash2Icon, UsersIcon, XIcon } from "lucide-react";
import { createContext, useContext, useId, useRef, useState, type DragEvent, type ReactNode } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { btn } from "@/features/fees/desk/ui";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

import { siteCopy as t } from "./copy";
import { KEEP_EMPTY, type Field } from "./fields";
import { linkKind, linkValue, videoId, webAddress, type LinkKind } from "./links";
import { getAt, move, pagesOf, sectionName, sectionsOf, setAt, type Path } from "./model";
import { StaffPicker } from "./staff-picker";
import { mapFor } from "./templates";
import { IMAGE_TYPES, useUploads } from "./uploads";
import { useFacts, useSiteArgs } from "./use-site";

/** The field the page view or the publish check points at. `n` makes a repeat count. */
export type Focus = { path: string; n: number } | null;

type Editing = {
  content: PublicSiteContent;
  page: string;
  focus: Focus;
  readOnly: boolean;
  change: (fn: (c: PublicSiteContent) => PublicSiteContent, tag?: string) => void;
};
const EditingContext = createContext<Editing | null>(null);
export const EditingProvider = EditingContext.Provider;
function useEditing() {
  const value = useContext(EditingContext);
  if (!value) throw new Error("EditingProvider is missing");
  return value;
}

const native = "h-9 w-full rounded-[10px] border border-line-strong bg-card px-2.5 text-sm outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25 disabled:opacity-60";

function Labelled({ label, htmlFor, hint, children, right }: { label: string; htmlFor?: string; hint?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex min-h-5 items-center justify-between gap-2">
        {htmlFor ? <label htmlFor={htmlFor} className="text-[13px] font-semibold">{label}</label> : <span className="text-[13px] font-semibold">{label}</span>}
        {right}
      </div>
      {children}
      {hint ? <p className="text-[12.5px] leading-snug text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Draws a list of fields for the object at `root`. */
export function Fields({ root, fields }: { root: Path; fields: Field[] }) {
  return (
    <div className="grid gap-4">
      {fields.map((field) => (
        <OneField key={"name" in field ? field.name : field.k} root={root} field={field} />
      ))}
    </div>
  );
}

function OneField({ root, field }: { root: Path; field: Field }) {
  const { content, change, readOnly } = useEditing();
  const id = useId();
  if (field.k === "table") return <TableField root={root} />;

  const path: Path = [...root, ...field.name.split(".")];
  const key = path.join(".");
  const value = getAt(content, path);
  const text = typeof value === "string" ? value : "";
  const set = (next: unknown, tag = "") => change((c) => setAt(c, path, next), tag);
  const optional = (next: string) => (next === "" && !("required" in field && field.required) && !KEEP_EMPTY.has(String(path[path.length - 1])) ? undefined : next);

  switch (field.k) {
    case "text": {
      const props = {
        id,
        "data-field": key,
        value: text,
        maxLength: field.max,
        disabled: readOnly,
        placeholder: field.placeholder,
        "aria-invalid": field.required && !text.trim() ? true : undefined,
        onChange: (e: { target: { value: string } }) => {
          // An announcement with no words is no announcement.
          if (field.name === "chrome.announcement.text" && !e.target.value) return change((c) => setAt(c, ["chrome", "announcement"], undefined), key);
          set(optional(e.target.value), key);
        },
      };
      return (
        <Labelled label={field.label} htmlFor={id} hint={field.hint}>
          {field.long ? <Textarea {...props} className="field-sizing-content max-h-72 min-h-[68px] text-sm" /> : <Input {...props} type={field.type ?? "text"} className="h-9 text-sm" />}
        </Labelled>
      );
    }
    case "date":
      return (
        <Labelled label={field.label} htmlFor={id}>
          <input id={id} data-field={key} type="date" className={native} value={text} disabled={readOnly} onChange={(e) => set(e.target.value || undefined)} />
        </Labelled>
      );
    case "select":
      return (
        <Labelled label={field.label} htmlFor={id}>
          <select id={id} data-field={key} className={native} value={text} disabled={readOnly} onChange={(e) => set(e.target.value || undefined)}>
            {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Labelled>
      );
    case "video":
      return <VideoField key={text} id={id} dataField={key} field={field} value={text} onChange={(v) => set(v || undefined)} />;
    case "map": {
      const address = String(getAt(content, [...root, "address"]) ?? "");
      return (
        <label className="flex items-start gap-2.5">
          <Checkbox className="mt-0.5" checked={Boolean(text)} disabled={readOnly || (!text && !address.trim())} onCheckedChange={(on) => set(on ? mapFor(address) : "")} />
          <span className="grid gap-0.5">
            <span className="text-[13px] font-semibold">{field.label}</span>
            <span className="text-[12.5px] leading-snug text-muted-foreground">{field.hint}</span>
          </span>
        </label>
      );
    }
    case "image":
      return <ImageField field={field} dataField={key} value={text} onChange={(v) => set(v || undefined)} />;
    case "images":
      return <ImagesField field={field} path={path} />;
    case "link":
      return <LinkField label={field.label} dataField={key} value={text} required={field.required} onChange={(v, typing) => {
        // Announcement needs its words first; the link alone has nowhere to sit.
        if (field.name === "chrome.announcement.href" && !getAt(content, ["chrome", "announcement"])) return;
        set(v || undefined, typing ? key : "");
      }} />;
    case "strings":
      return <StringsField field={field} path={path} />;
    case "list":
      return <ListField field={field} path={path} />;
  }
}

function VideoField({ id, dataField, field, value, onChange }: { id: string; dataField: string; field: { label: string; hint?: string }; value: string; onChange: (v: string) => void }) {
  const { readOnly } = useEditing();
  const [typed, setTyped] = useState(value ? `https://youtu.be/${value}` : "");
  const bad = typed.trim() !== "" && !videoId(typed);
  return (
    <Labelled label={field.label} htmlFor={id} hint={bad ? undefined : field.hint}>
      <Input
        id={id}
        data-field={dataField}
        className="h-9 text-sm"
        placeholder="https://youtu.be/…"
        value={typed}
        disabled={readOnly}
        aria-invalid={bad || undefined}
        onChange={(e) => {
          setTyped(e.target.value);
          const found = videoId(e.target.value);
          if (found && found !== value) onChange(found);
          if (!e.target.value.trim() && value) onChange("");
        }}
      />
      {bad ? <p className="text-[12.5px] text-danger">{t.f.videoBad}</p> : null}
    </Labelled>
  );
}

const isSample = (url: string) => /^\/(site-templates|sites\/placeholders)\//.test(url);
const shown = (url: string) => url.replace(/^\/sites\/placeholders\//, "/site-templates/");

function Thumb({ url, className }: { url: string; className?: string }) {
  return (
    <span className={cn("relative grid place-items-center overflow-hidden rounded-[10px] border bg-sunk text-faint", className)}>
      {/* A small editing thumbnail; the optimiser would only add a wait. */}
      {url ? <img src={shown(url)} alt="" className="size-full object-cover" loading="lazy" /> : <ImagePlusIcon className="size-5" />}
      {url && isSample(url) ? <span className="absolute inset-x-0 bottom-0 bg-foreground/75 text-center text-[11px] font-semibold text-white">{t.sample}</span> : null}
    </span>
  );
}

function ImageField({ field, dataField, value, onChange }: { field: Extract<Field, { k: "image" }>; dataField: string; value: string; onChange: (v: string) => void }) {
  const { readOnly } = useEditing();
  const { upload, progress } = useUploads();
  const input = useRef<HTMLInputElement>(null);
  const pick = async (files: File[]) => {
    const [url] = await upload(files.slice(0, 1));
    if (url) onChange(url);
  };
  return (
    <Labelled label={field.label} hint={field.hint}>
      <div
        className="flex items-center gap-3"
        data-field={dataField}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!readOnly) void pick(imagesIn(e));
        }}
      >
        <Thumb url={value} className="size-16 shrink-0" />
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={btn.secSm} disabled={readOnly || Boolean(progress)} onClick={() => input.current?.click()}>
            {progress ? <Spinner /> : <ImagePlusIcon />}
            {progress ? t.uploading(progress.done, progress.all) : value ? t.replace : t.upload}
          </button>
          {value && !progress ? <button type="button" className={btn.ghostSm} disabled={readOnly} onClick={() => onChange("")}>{t.remove}</button> : null}
          {field.logo && !value ? <SchoolLogos onPick={onChange} /> : null}
        </div>
      </div>
      <input ref={input} type="file" accept={IMAGE_TYPES} className="hidden" tabIndex={-1} aria-label={field.label} onChange={(e) => {
        const files = [...(e.target.files ?? [])];
        e.target.value = "";
        void pick(files);
      }} />
    </Labelled>
  );
}

function SchoolLogos({ onPick }: { onPick: (url: string) => void }) {
  const args = useSiteArgs();
  const facts = useFacts();
  const use = trpc.publicSite.useSchoolLogo.useMutation({ onSuccess: ({ url }) => onPick(url), onError: (e) => toast.error(errorMessage(e)) });
  return (facts.data?.schools ?? []).filter((s) => s.hasLogo).slice(0, 4).map((s) => (
    <button key={s.id} type="button" className={cn(btn.secSm, "h-auto min-h-[30px] whitespace-normal py-1 text-left")} disabled={use.isPending} onClick={() => use.mutate({ ...args, logoOfSchoolId: s.id })}>
      {t.useLogo(s.name)}
    </button>
  ));
}

const imagesIn = (e: DragEvent) => [...e.dataTransfer.files].filter((file) => IMAGE_TYPES.includes(file.type) && file.type);

/** Moving things by dragging, with the row under the pointer marked. */
function useDragOrder(onMove: (from: number, to: number) => void) {
  const [from, setFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const end = () => {
    setFrom(null);
    setOver(null);
  };
  return {
    over: from === null ? null : over,
    handle: (i: number) => ({
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(i));
        setFrom(i);
      },
      onDragEnd: end,
    }),
    target: (i: number) => ({
      onDragOver: (e: DragEvent) => {
        if (from === null) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(i);
      },
      onDrop: (e: DragEvent) => {
        if (from === null) return;
        e.preventDefault();
        e.stopPropagation();
        if (from !== i) onMove(from, i);
        end();
      },
    }),
  };
}
export { useDragOrder };

type Picture = { url: string; alt: string };

function ImagesField({ field, path }: { field: Extract<Field, { k: "images" }>; path: Path }) {
  const { content, change, readOnly, focus } = useEditing();
  const list = (getAt(content, path) as Picture[] | undefined) ?? [];
  const key = path.join(".");
  const { upload, progress } = useUploads();
  const input = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [seen, setSeen] = useState(0);
  if (focus && focus.n !== seen) {
    setSeen(focus.n);
    const at = focus.path.startsWith(`${key}.`) ? Number(focus.path.slice(key.length + 1).split(".")[0]) : NaN;
    if (Number.isInteger(at)) setOpen(at);
  }
  const edit = (fn: (l: Picture[]) => Picture[], tag = "") => change((c) => setAt(c, path, fn((getAt(c, path) as Picture[] | undefined) ?? [])), tag);
  const drag = useDragOrder((from, to) => {
    edit((l) => move(l, from, to));
    setOpen(to);
  });
  const add = async (files: File[]) => {
    const urls = await upload(files.slice(0, field.max - list.filter((p) => !isSample(p.url)).length));
    // The first real photos push the sample ones out.
    if (urls.length > 0) edit((l) => [...l.filter((p) => !isSample(p.url)), ...urls.map((url) => ({ url, alt: "" }))].slice(0, field.max));
  };
  const chosen = open === null ? undefined : list[open];
  const full = list.filter((p) => !isSample(p.url)).length >= field.max;
  return (
    <Labelled label={field.label} right={<span className="text-[12.5px] text-muted-foreground tabular-nums">{list.length}</span>}>
      <div
        data-field={key}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const files = imagesIn(e);
          if (files.length > 0 && !readOnly) void add(files);
        }}
      >
        {list.length > 0 ? (
          <ul className="mb-2 grid max-h-80 grid-cols-4 gap-1.5 overflow-y-auto p-0.5">
            {list.map((p, i) => (
              <li key={`${p.url}-${i}`} {...drag.target(i)} className={cn("rounded-[10px]", drag.over === i && "ring-2 ring-primary")}>
                <button type="button" data-field={`${key}.${i}`} {...(readOnly ? {} : drag.handle(i))} aria-label={`${t.f.photo} ${i + 1}`} aria-pressed={open === i} onClick={() => setOpen(open === i ? null : i)} className={cn("block w-full rounded-[10px]", open === i && "ring-2 ring-primary")}>
                  <Thumb url={p.url} className="aspect-square w-full" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {chosen && open !== null ? (
          <div className="mb-2 grid gap-2 rounded-[10px] bg-sunk p-2.5">
            <Labelled label={t.caption} hint={t.captionHint}>
              <Input aria-label={t.caption} className="h-9 bg-card text-sm" value={chosen.alt} maxLength={300} disabled={readOnly} onChange={(e) => edit((l) => setAt(l, [open, "alt"], e.target.value), `${key}.${open}.alt`)} />
            </Labelled>
            <div className="flex flex-wrap gap-1">
              <button type="button" className={btn.secSm} disabled={readOnly || Boolean(progress)} onClick={() => replaceInput.current?.click()}>{t.replace}</button>
              <button type="button" className={btn.ghostSm} disabled={readOnly || open === 0} onClick={() => { edit((l) => move(l, open, open - 1)); setOpen(open - 1); }}>{t.moveUp}</button>
              <button type="button" className={btn.ghostSm} disabled={readOnly || open === list.length - 1} onClick={() => { edit((l) => move(l, open, open + 1)); setOpen(open + 1); }}>{t.moveDown}</button>
              <button type="button" className={cn(btn.ghostSm, "text-danger")} disabled={readOnly || (list.length === 1 && field.max === 200)} onClick={() => { edit((l) => l.filter((_, x) => x !== open)); setOpen(null); }}>{t.remove}</button>
            </div>
          </div>
        ) : null}
        <button type="button" disabled={readOnly || Boolean(progress) || full} onClick={() => input.current?.click()} className="flex w-full items-center justify-center gap-2 rounded-[10px] border border-dashed border-line-strong px-3 py-3 text-[13px] font-semibold hover:bg-sunk disabled:opacity-60">
          {progress ? <Spinner /> : <ImagePlusIcon className="size-4" />}
          {progress ? t.uploading(progress.done, progress.all) : <>{t.uploadMany} <span className="font-normal text-muted-foreground max-lg:hidden">{t.dropHere}</span></>}
        </button>
      </div>
      <input ref={input} type="file" multiple accept={IMAGE_TYPES} className="hidden" tabIndex={-1} aria-label={t.uploadMany} onChange={(e) => {
        const files = [...(e.target.files ?? [])];
        e.target.value = "";
        void add(files);
      }} />
      <input ref={replaceInput} type="file" accept={IMAGE_TYPES} className="hidden" tabIndex={-1} aria-label={t.replace} onChange={async (e) => {
        const files = [...(e.target.files ?? [])];
        e.target.value = "";
        const [url] = await upload(files.slice(0, 1));
        if (url && open !== null) edit((l) => setAt(l, [open, "url"], url));
      }} />
    </Labelled>
  );
}

function LinkField({ label, dataField, value, required, onChange }: { label: string; dataField: string; value: string; required?: boolean; onChange: (href: string, typing?: boolean) => void }) {
  const { content, page, readOnly } = useEditing();
  const id = useId();
  const kind = linkKind(value);
  const names = t.sections;
  const here = sectionsOf(content, page).filter((s) => s.id);
  const home = page ? sectionsOf(content, "").filter((s) => s.id) : [];
  const pages = pagesOf(content);
  const fixed = new Set(["", "#top", "/", ...here.map((s) => `#${s.id}`), ...home.map((s) => `/#${s.id}`), ...pages.map((p) => `/${p.slug}`)]);
  const typed: LinkKind[] = ["phone", "whatsapp", "email", "web"];
  const choice = typed.includes(kind) ? `kind:${kind}` : value;
  const optionOf = (s: SiteSection, prefix: string) => <option key={prefix + s.id} value={`${prefix}${s.id}`}>{sectionName(s, names)}</option>;
  return (
    <Labelled label={label} htmlFor={id}>
      <select
        id={id}
        data-field={dataField}
        className={native}
        value={choice}
        disabled={readOnly}
        onChange={(e) => {
          const v = e.target.value;
          onChange(v.startsWith("kind:") ? linkValue(v.slice(5) as LinkKind, "") : v);
        }}
      >
        {!required || !value ? <option value="">{t.link.none}</option> : null}
        {!fixed.has(value) && !typed.includes(kind) ? <option value={value}>{t.link.missing}</option> : null}
        <option value="#top">{t.link.top}</option>
        {here.length > 0 ? <optgroup label={page ? (pages.find((p) => p.slug === page)?.title ?? t.page) : t.link.onHome}>{here.map((s) => optionOf(s, "#"))}</optgroup> : null}
        {home.length > 0 ? <optgroup label={t.link.onHome}>{home.map((s) => optionOf(s, "/#"))}</optgroup> : null}
        {pages.length > 0 ? <optgroup label={t.link.pages}>{page ? <option value="/">{t.link.onHome}</option> : null}{pages.map((p) => <option key={p.slug} value={`/${p.slug}`}>{p.title}</option>)}</optgroup> : null}
        <option value="kind:phone">{t.link.phone}</option>
        <option value="kind:whatsapp">{t.link.whatsapp}</option>
        <option value="kind:email">{t.link.email}</option>
        <option value="kind:web">{t.link.web}</option>
      </select>
      {typed.includes(kind) ? <TypedLink key={kind} kind={kind} href={value} label={label} onChange={(v) => onChange(v, true)} /> : null}
    </Labelled>
  );
}

/** The number or address behind a link, typed the way people write it. */
function TypedLink({ kind, href, label, onChange }: { kind: LinkKind; href: string; label: string; onChange: (href: string) => void }) {
  const { readOnly } = useEditing();
  const from = webAddress(kind, href);
  const [typed, setTyped] = useState(from);
  const [last, setLast] = useState(href);
  if (href !== last) {
    // Changed from outside (undo): show what is stored now.
    setLast(href);
    if (linkValue(kind, typed) !== href) setTyped(from);
  }
  const hint = { phone: t.link.phonePh, whatsapp: t.link.phonePh, email: t.link.emailPh, web: t.link.webPh } as Record<string, string>;
  return (
    <Input
      aria-label={`${label}: ${t.link[kind as "phone"]}`}
      className="h-9 text-sm"
      type={kind === "email" ? "email" : kind === "web" ? "text" : "tel"}
      placeholder={hint[kind]}
      value={typed}
      disabled={readOnly}
      onChange={(e) => {
        setTyped(e.target.value);
        onChange(linkValue(kind, e.target.value));
      }}
    />
  );
}

function StringsField({ field, path }: { field: Extract<Field, { k: "strings" }>; path: Path }) {
  const { content, change, readOnly } = useEditing();
  const list = (getAt(content, path) as string[] | undefined) ?? [];
  const key = path.join(".");
  return (
    <Labelled label={field.label}>
      <div className="grid gap-1.5" data-field={key}>
        {list.map((value, i) => (
          <div key={i} className="flex gap-1">
            <Input aria-label={`${field.item} ${i + 1}`} data-field={`${key}.${i}`} type={field.type ?? "text"} className="h-9 text-sm" value={value} maxLength={field.itemMax} disabled={readOnly} aria-invalid={!value.trim() || undefined} onChange={(e) => change((c) => setAt(c, [...path, i], e.target.value), `${key}.${i}`)} />
            <button type="button" className={cn(btn.iconSm, "mt-[3px] shrink-0")} aria-label={`${t.remove}: ${value || field.item}`} disabled={readOnly} onClick={() => change((c) => setAt(c, path, list.filter((_, x) => x !== i)))}><XIcon /></button>
          </div>
        ))}
        {list.length < field.max ? (
          <button type="button" className={cn(btn.secSm, "w-fit")} disabled={readOnly} onClick={() => change((c) => setAt(c, path, [...list, ""]))}><PlusIcon /> {t.addItem(field.item)}</button>
        ) : null}
      </div>
    </Labelled>
  );
}

type Item = Record<string, unknown>;

function ListField({ field, path }: { field: Extract<Field, { k: "list" }>; path: Path }) {
  const { content, change, readOnly, focus } = useEditing();
  const list = (getAt(content, path) as Item[] | undefined) ?? [];
  const key = path.join(".");
  const [open, setOpen] = useState<number | null>(null);
  const [staff, setStaff] = useState(false);
  const [seen, setSeen] = useState(0);
  if (focus && focus.n !== seen) {
    setSeen(focus.n);
    const at = focus.path.startsWith(`${key}.`) ? Number(focus.path.slice(key.length + 1).split(".")[0]) : NaN;
    if (Number.isInteger(at)) setOpen(at);
  }
  const edit = (fn: (l: Item[]) => Item[]) => change((c) => setAt(c, path, fn((getAt(c, path) as Item[] | undefined) ?? [])));
  const moveTo = (from: number, to: number) => {
    edit((l) => move(l, from, to));
    setOpen((o) => (o === from ? to : o));
  };
  const drag = useDragOrder(moveTo);
  return (
    <Labelled label={field.label} right={<span className="text-[12.5px] text-muted-foreground tabular-nums">{list.length}</span>}>
      <div data-field={key} className="grid gap-1.5">
        {list.map((item, i) => {
          const name = String(item[field.title] ?? "").trim() || t.untitled;
          const expanded = open === i;
          const picture = typeof item.imageUrl === "string" ? item.imageUrl : "";
          return (
            <div key={i} {...drag.target(i)} data-field={`${key}.${i}`} className={cn("rounded-[10px] border bg-card", drag.over === i && "border-primary ring-1 ring-primary")}>
              <div className="flex items-center gap-1 pr-1.5">
                {readOnly ? null : <span {...drag.handle(i)} title={t.drag} className="grid h-10 w-6 shrink-0 cursor-grab place-items-center text-faint"><GripVerticalIcon className="size-4" /></span>}
                <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : i)} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-[13.5px] font-medium">
                  {picture ? <Thumb url={picture} className="size-7 rounded-md" /> : null}
                  <span className="truncate">{name}</span>
                  <ChevronRightIcon className={cn("ml-auto size-4 shrink-0 text-faint transition-transform", expanded && "rotate-90")} />
                </button>
                {readOnly ? null : (
                  <DropdownMenu>
                    <DropdownMenuTrigger className={btn.iconSm} aria-label={t.itemMenu(name)}><MoreHorizontalIcon /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem disabled={i === 0} onClick={() => moveTo(i, i - 1)}>{t.moveUp}</DropdownMenuItem>
                      <DropdownMenuItem disabled={i === list.length - 1} onClick={() => moveTo(i, i + 1)}>{t.moveDown}</DropdownMenuItem>
                      <DropdownMenuItem disabled={list.length >= field.max} onClick={() => edit((l) => [...l.slice(0, i + 1), structuredClone(item), ...l.slice(i + 1)])}>{t.duplicate}</DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" disabled={list.length <= (field.min ?? 0)} onClick={() => { edit((l) => l.filter((_, x) => x !== i)); setOpen(null); }}><Trash2Icon /> {t.remove}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              {expanded ? <div className="border-t p-3"><Fields root={[...path, i]} fields={field.fields} /></div> : null}
            </div>
          );
        })}
        {list.length < field.max && !readOnly ? (
          <div className="flex flex-wrap gap-1.5">
            {field.staff ? <button type="button" className={btn.secSm} onClick={() => setStaff(true)}><UsersIcon /> {t.pickStaff}</button> : null}
            <button type="button" className={btn.secSm} onClick={() => { edit((l) => [...l, structuredClone(field.blank)]); setOpen(list.length); }}><PlusIcon /> {t.addItem(field.item)}</button>
          </div>
        ) : null}
        {staff ? (
          <StaffPicker
            room={field.max}
            onClose={() => setStaff(false)}
            onAdd={(people) => {
              // Someone already on the page is not added twice, and sample rows go.
              edit((l) => {
                const kept = l.filter((m) => !/^\[|^Sample /.test(String(m.name)));
                const names = new Set(kept.map((m) => m.name));
                return [...kept, ...people.filter((p) => !names.has(p.name))].slice(0, field.max);
              });
              setStaff(false);
            }}
          />
        ) : null}
      </div>
    </Labelled>
  );
}

type Grid = { columns: string[]; rows: string[][] };

function TableField({ root }: { root: Path }) {
  const { content, change, readOnly } = useEditing();
  const { columns, rows } = getAt(content, root) as Grid;
  const put = (next: Partial<Grid>, tag = "") => change((c) => setAt(c, root, { ...(getAt(c, root) as Grid), ...next }), tag);
  const wide = (row: string[], n: number) => Array.from({ length: n }, (_, i) => row[i] ?? "");

  /** A block copied from Excel fills the cells from here on. */
  const paste = (text: string, r: number, c: number): boolean => {
    const block = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t"));
    if (block.length === 1 && block[0]!.length === 1) return false;
    const n = Math.min(6, Math.max(columns.length, c + Math.max(...block.map((b) => b.length))));
    const cols = wide(columns, n);
    const next = rows.map((row) => wide(row, n));
    block.forEach((line, dr) => {
      const at = r + dr;
      if (at >= 60) return;
      if (at >= 0) while (next.length <= at) next.push(wide([], n));
      line.forEach((cell, dc) => {
        if (c + dc >= n) return;
        if (at < 0) cols[c + dc] = cell.trim().slice(0, 80);
        else next[at]![c + dc] = cell.trim().slice(0, 300);
      });
    });
    put({ columns: cols, rows: next });
    return true;
  };
  const cell = "h-8 w-full min-w-24 bg-transparent px-2 text-[13px] outline-none focus:bg-primary-tint";
  return (
    <Labelled label={t.f.table} hint={t.tableHint}>
      <div className="overflow-x-auto rounded-[10px] border" data-field={[...root, "rows"].join(".")}>
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-sunk">
              {columns.map((name, c) => (
                <th key={c} className="border-b border-r p-0">
                  <input aria-label={`${t.f.column} ${c + 1}`} data-field={[...root, "columns", c].join(".")} className={cn(cell, "font-semibold")} value={name} maxLength={80} disabled={readOnly} onChange={(e) => put({ columns: columns.map((x, i) => (i === c ? e.target.value : x)) }, `col${c}`)} onPaste={(e) => { if (paste(e.clipboardData.getData("text/plain"), -1, c)) e.preventDefault(); }} />
                </th>
              ))}
              <th className="w-8 border-b" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {columns.map((_, c) => (
                  <td key={c} className="border-r border-b p-0">
                    <input aria-label={t.cell(r + 1, c + 1)} data-field={[...root, "rows", r, c].join(".")} className={cell} value={row[c] ?? ""} maxLength={300} disabled={readOnly} onChange={(e) => put({ rows: rows.map((x, i) => (i === r ? wide(x, columns.length).map((v, j) => (j === c ? e.target.value : v)) : x)) }, `cell${r}.${c}`)} onPaste={(e) => { if (paste(e.clipboardData.getData("text/plain"), r, c)) e.preventDefault(); }} />
                  </td>
                ))}
                <td className="border-b p-0 text-center">
                  <button type="button" aria-label={t.removeRow(r + 1)} title={t.removeRow(r + 1)} disabled={readOnly || rows.length === 1} className="grid size-8 place-items-center text-faint hover:text-danger disabled:opacity-30" onClick={() => put({ rows: rows.filter((_, i) => i !== r) })}><XIcon className="size-3.5" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={btn.secSm} disabled={readOnly || rows.length >= 60} onClick={() => put({ rows: [...rows, wide([], columns.length)] })}><PlusIcon /> {t.addRow}</button>
        <button type="button" className={btn.secSm} disabled={readOnly || columns.length >= 6} onClick={() => put({ columns: [...columns, ""], rows: rows.map((r) => wide(r, columns.length + 1)) })}><PlusIcon /> {t.addColumn}</button>
        {columns.length > 1 ? <button type="button" className={btn.ghostSm} disabled={readOnly} onClick={() => put({ columns: columns.slice(0, -1), rows: rows.map((r) => wide(r, columns.length - 1)) })}>{t.removeColumn(columns.length)}</button> : null}
      </div>
    </Labelled>
  );
}

