"use client";

import type { PublicSiteContent, SectionKey, SiteLanguage, SiteSection } from "@repo/contracts";
import {
  ArrowLeftIcon, CopyIcon, ExternalLinkIcon, EyeIcon, EyeOffIcon, FileTextIcon, GripVerticalIcon, InboxIcon, MonitorIcon, MoreHorizontalIcon,
  PlusIcon, Redo2Icon, SettingsIcon, SmartphoneIcon, Trash2Icon, TriangleAlertIcon, Undo2Icon,
} from "lucide-react";
import Link from "@/components/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { DeskDialog } from "@/features/academics/desk/ui";
import { btn, Card, Seg, Tag } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { siteOrigin } from "@/lib/sites/hosts";
import { refreshSite } from "@/lib/sites/refresh-site";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { siteIssues, type Place, type SiteIssue } from "./check";
import { siteCopy as t } from "./copy";
import { DesignPanel } from "./design-panel";
import { EditingProvider, Fields, useDragOrder, type Focus } from "./field-editor";
import { fieldLabel, FOOTER_FIELDS, HEADER_FIELDS, NAV_FIELDS, SECTION_FIELDS, SEO_FIELDS, type Field } from "./fields";
import { freeId, getAt, move, pagesOf, renamePage, same, sectionName, sectionsOf, sectionsPath, setAt, slugify, withoutPage, withSections } from "./model";
import type { CanvasTarget, FromCanvas } from "./preview";
import { SiteFrame, type SiteFrameHandle } from "./site-frame";
import { anchorFor, BLANK_FACTS, sectionStarter } from "./templates";
import { useEditor } from "./use-editor";
import { useFacts, useSiteArgs } from "./use-site";

type Tab = "sections" | "design" | "details";
type Detail = "header" | "nav" | "footer" | "seo";
/** What the left panel has open. */
type Open = { kind: "section"; index: number } | { kind: "detail"; detail: Detail } | { kind: "page" } | null;
type Ask = { kind: "add"; at: number } | { kind: "newPage" } | { kind: "remove"; index: number } | { kind: "removePage" } | { kind: "publish" } | { kind: "unpublish" } | { kind: "revert" } | null;

const DETAILS: Record<Detail, Field[]> = { header: HEADER_FIELDS, nav: NAV_FIELDS, footer: FOOTER_FIELDS, seo: SEO_FIELDS };
const SECTION_LIMIT = 24;
const PAGE_LIMIT = 10;

export type SiteRow = { draftContent: PublicSiteContent; publishedContent: PublicSiteContent | null; updatedAt: string; isActive: boolean };

export function SiteEditor({ site }: { site: SiteRow }) {
  const { has } = useActiveContext();
  const canEdit = has("public_site:edit");
  const canPublish = has("public_site:publish");
  const args = useSiteArgs();
  const facts = useFacts();
  const editor = useEditor(site.draftContent, new Date(site.updatedAt), canEdit);
  const { content, change, state } = editor;

  const enquiries = trpc.publicSite.enquiryCounts.useQuery(args);
  const waiting = enquiries.data?.new ?? 0;

  const [live, setLive] = useState(site.isActive ? site.publishedContent : null);
  const [lastPublished, setLastPublished] = useState(site.publishedContent);
  const [tab, setTab] = useState<Tab>("sections");
  const [page, setPage] = useState("");
  const [open, setOpen] = useState<Open>(null);
  const [focus, setFocus] = useState<Focus>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [conflictSeen, setConflictSeen] = useState(false);
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [mobileView, setMobileView] = useState<"edit" | "page">("edit");
  const frame = useRef<SiteFrameHandle>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Undo can take away the page or section that is open.
  const pages = pagesOf(content);
  const here = pages.some((p) => p.slug === page) ? page : "";
  const sections = sectionsOf(content, here);
  const opened = open?.kind === "section" && !sections[open.index] ? null : open?.kind === "page" && !here ? null : open;
  const slug = facts.data?.slug ?? "";
  const origin = slug ? siteOrigin(slug) : "";
  const address = origin.replace("https://", "");
  const pending = live !== null && !same(live, content);

  /** Opens a field in the panel; `grab` also puts the cursor there. */
  const point = useCallback((path: string, grab: boolean) => {
    setFocus((f) => ({ path, n: (f?.n ?? 0) + 1 }));
    // Two frames: the list row holding the field opens in the first.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      let at = path;
      while (at) {
        const el = panel.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(at)}"]`);
        if (el) {
          el.scrollIntoView({ block: "center" });
          if (grab) el.focus();
          else {
            el.dataset.pointed = "";
            setTimeout(() => delete el.dataset.pointed, 1200);
          }
          return;
        }
        at = at.includes(".") ? at.slice(0, at.lastIndexOf(".")) : "";
      }
    }));
  }, []);

  const pathOf = useCallback((target: CanvasTarget): (string | number)[] | null => {
    if (target.root === "section") return target.index === undefined ? null : [...sectionsPath(content, here), target.index, "content"];
    if (target.root === "page") return ["pages", pages.findIndex((p) => p.slug === here)];
    return [target.root];
  }, [content, here, pages]);

  const goTo = useCallback((place: Place | null, path: string | undefined, grab: boolean) => {
    setMobileView("edit");
    if (!place) {
      const root = (path ?? "chrome").split(".")[0];
      setTab("details");
      setOpen({ kind: "detail", detail: root === "nav" ? "nav" : root === "footer" ? "footer" : root === "seo" ? "seo" : "header" });
      if (path) point(path, grab);
      return;
    }
    setPage(place.page);
    setTab("sections");
    setOpen({ kind: "section", index: place.index });
    if (path !== undefined) point([...sectionsPath(content, place.page), place.index, "content", ...(path ? [path] : [])].join("."), grab);
    requestAnimationFrame(() => frame.current?.goTo(place.index));
  }, [content, point]);

  // Undoing an add, a copy or a move puts another section in this place: close it then.
  const step = (to: PublicSiteContent | null) => {
    if (!to || open?.kind !== "section") return;
    const [was, now] = [sections[open.index], sectionsOf(to, here)[open.index]];
    if (sectionsOf(to, here).length !== sections.length || was?.id !== now?.id || was?.key !== now?.key) setOpen(null);
  };
  const undo = () => step(editor.undo());
  const redo = () => step(editor.redo());
  const keys = useRef({ undo, redo });
  useEffect(() => {
    keys.current = { undo, redo };
  });

  const editSections = (fn: (list: SiteSection[]) => SiteSection[]) => change((c) => withSections(c, here, fn));
  const moveSection = (from: number, to: number) => {
    if (to < 0 || to >= sections.length) return;
    editSections((l) => move(l, from, to));
    setOpen((o) => (o?.kind === "section" && o.index === from ? { kind: "section", index: to } : o?.kind === "section" ? null : o));
    setTimeout(() => frame.current?.goTo(to), 120);
  };
  const toggleSection = (i: number) => {
    const showing = Boolean(sections[i]?.hidden);
    editSections((l) => l.map((s, x) => (x === i ? { ...s, hidden: showing ? undefined : true } : s)));
    if (showing) setTimeout(() => frame.current?.goTo(i), 160);
  };
  const copySection = (i: number) => {
    if (sections.length >= SECTION_LIMIT) return void toast.error(t.sectionLimit);
    editSections((l) => [...l.slice(0, i + 1), { ...structuredClone(l[i]!), id: freeId(l, l[i]!.id || anchorFor(l[i]!.key)) }, ...l.slice(i + 1)]);
    setOpen({ kind: "section", index: i + 1 });
  };
  const addSection = (key: SectionKey, at: number) => {
    const section: SiteSection = { key, id: freeId(sections, anchorFor(key) ?? "top-part"), content: sectionStarter(key, facts.data ?? { ...BLANK_FACTS, orgName: content.chrome.orgName }, content.language ?? "en", content.theme.look) };
    editSections((l) => [...l.slice(0, at), section, ...l.slice(at)]);
    setAsk(null);
    setTab("sections");
    setOpen({ kind: "section", index: at });
    setTimeout(() => frame.current?.goTo(at), 160);
  };
  const askToAdd = (at: number) => {
    if (sections.length >= SECTION_LIMIT) toast.error(t.sectionLimit);
    else setAsk({ kind: "add", at });
  };

  function onCanvas(message: FromCanvas) {
    if (message.type === "mskool:key") return message.key === "undo" ? undo() : redo();
    if (message.type === "mskool:select") {
      const { target } = message;
      if (target.root === "section" && target.index !== undefined) {
        setTab("sections");
        setOpen({ kind: "section", index: target.index });
      } else if (target.root === "page") {
        setTab("sections");
        setOpen({ kind: "page" });
      } else {
        setTab("details");
        setOpen({ kind: "detail", detail: target.root === "nav" ? "nav" : target.root === "footer" ? "footer" : "header" });
      }
      const base = pathOf(target);
      if (base && target.path) point([...base, target.path].join("."), false);
      return;
    }
    if (!canEdit) return;
    if (message.type === "mskool:type") {
      const base = pathOf(message.target);
      if (!base || !message.target.path) return;
      const path = [...base, ...message.target.path.split(".").map((k) => (/^\d+$/.test(k) ? Number(k) : k))];
      if (typeof getAt(content, path) === "string") change((c) => setAt(c, path, message.value), path.join("."));
      return;
    }
    if (message.type === "mskool:action") {
      const i = message.index;
      if (message.action === "up") moveSection(i, i - 1);
      if (message.action === "down") moveSection(i, i + 1);
      if (message.action === "hide") toggleSection(i);
      if (message.action === "copy") copySection(i);
      if (message.action === "remove") setAsk({ kind: "remove", index: i });
      if (message.action === "add") askToAdd(i + 1);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) keys.current.redo();
      else keys.current.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const publish = trpc.publicSite.publish.useMutation();
  const unpublish = trpc.publicSite.unpublish.useMutation();
  const [publishing, setPublishing] = useState(false);
  async function doPublish() {
    setPublishing(true);
    try {
      if (!(await editor.flush())) return void toast.error(t.publishFirst);
      const sent = editor.content;
      await publish.mutateAsync({ ...args, baseUpdatedAt: editor.version() });
      // The site is live either way; without this it shows up to ten minutes later.
      if (slug) await refreshSite(slug).catch(() => undefined);
      const first = live === null;
      setLive(sent);
      setLastPublished(sent);
      setAsk(null);
      toast.success(first ? t.publishedTitle : t.published, { action: { label: t.viewSite, onClick: () => window.open(viewUrl, "_blank", "noopener") } });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPublishing(false);
    }
  }
  async function doUnpublish() {
    try {
      await unpublish.mutateAsync(args);
      if (slug) await refreshSite(slug).catch(() => undefined);
      setLive(null);
      setAsk(null);
      toast.success(t.unpublished);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  // Our own address always works; the school's own needs its DNS (docs/DEPLOYMENT.md).
  const viewUrl = `/sites/${slug}${here ? `/${here}` : ""}`;
  const issues = useMemo(() => (ask?.kind === "publish" ? siteIssues(content) : []), [ask, content]);
  const section = opened?.kind === "section" ? sections[opened.index] : undefined;
  const removing = ask?.kind === "remove" ? sections[ask.index] : undefined;

  return (
    <EditingProvider value={{ content, page: here, focus, readOnly: !canEdit, change }}>
      <div className="flex h-[calc(100dvh-74px)] min-h-[540px] flex-col gap-3 -mb-14">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="font-heading text-[22px] font-semibold tracking-[-0.01em]">{t.title}</h1>
          {live ? pending ? <Tag tone="cau">{t.changes}</Tag> : <Tag tone="pos" dot>{t.live}</Tag> : <Tag tone="neu">{t.offline}</Tag>}
          {canEdit ? <SaveStatus editor={editor} content={content} onFix={(path) => goToIssuePath(path, goTo, content)} /> : <span className="text-[13px] text-muted-foreground">{t.readOnly}</span>}
          <div className="ml-auto flex items-center gap-1.5">
            {canEdit ? (
              <>
                <button type="button" className={btn.iconSm} aria-label={t.undo} title={`${t.undo} (Ctrl Z)`} disabled={!editor.canUndo} onClick={undo}><Undo2Icon /></button>
                <button type="button" className={btn.iconSm} aria-label={t.redo} title={`${t.redo} (Ctrl Y)`} disabled={!editor.canRedo} onClick={redo}><Redo2Icon /></button>
              </>
            ) : null}
            <Link href="/site/enquiries" className={cn(btn.sec, "max-sm:hidden")}><InboxIcon /> {t.enquiries}{waiting > 0 ? <Tag tone="cau">{t.enq.waiting(waiting)}</Tag> : null}</Link>
            {live && slug ? <a href={viewUrl} target="_blank" rel="noopener" className={cn(btn.sec, "max-md:hidden")}><ExternalLinkIcon /> {t.viewSite}</a> : null}
            {canPublish ? <button type="button" className={btn.pri} disabled={live !== null && !pending} onClick={() => setAsk({ kind: "publish" })}>{t.publish}</button> : null}
            <DropdownMenu>
              <DropdownMenuTrigger className={btn.iconSm} aria-label={t.more}><MoreHorizontalIcon /></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {live && slug ? <DropdownMenuItem className="md:hidden" onClick={() => window.open(viewUrl, "_blank", "noopener")}><ExternalLinkIcon /> {t.viewSite}</DropdownMenuItem> : null}
                <DropdownMenuItem disabled={!origin} onClick={() => void navigator.clipboard.writeText(origin).then(() => toast.success(t.copied))}><CopyIcon /> {t.copyAddress}</DropdownMenuItem>
                {canEdit && lastPublished ? <DropdownMenuItem disabled={same(lastPublished, content)} onClick={() => setAsk({ kind: "revert" })}><Undo2Icon /> {t.revert}</DropdownMenuItem> : null}
                {canPublish && live ? <DropdownMenuItem variant="destructive" onClick={() => setAsk({ kind: "unpublish" })}><EyeOffIcon /> {t.unpublish}</DropdownMenuItem> : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="lg:hidden">
          <Seg value={mobileView} label={t.panel} onChange={setMobileView} options={[{ value: "edit", label: t.edit }, { value: "page", label: t.see }]} />
        </div>

        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[348px_minmax(0,1fr)]">
          <Card className={cn("flex min-h-0 flex-col overflow-hidden", mobileView === "page" && "max-lg:hidden")}>
            <div role="tablist" aria-label={t.panel} className="flex shrink-0 border-b px-2">
              {(["sections", "design", "details"] as const).map((v) => (
                <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => { setTab(v); setOpen(null); }} className={cn("flex-1 border-b-2 py-2.5 text-[13.5px] font-semibold", tab === v ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.tabs[v]}</button>
              ))}
            </div>
            <div ref={panel} className="min-h-0 flex-1 overflow-y-auto p-3.5 [&_[data-pointed]]:ring-2 [&_[data-pointed]]:ring-primary">
              {tab === "design" ? <DesignPanel content={content} change={change} readOnly={!canEdit} /> : null}

              {tab === "sections" && !opened ? (
                <div className="grid gap-3">
                  <div className="flex items-center gap-1.5">
                    <select aria-label={t.page} value={here} onChange={(e) => (e.target.value === "+" ? setAsk({ kind: "newPage" }) : (setPage(e.target.value), setOpen(null)))} className="h-9 min-w-0 flex-1 rounded-[10px] border border-line-strong bg-card px-2.5 text-sm font-medium">
                      <option value="">{t.homePage}</option>
                      {pages.map((p) => <option key={p.slug} value={p.slug}>{p.title}{p.hidden ? ` (${t.hiddenTag})` : ""}</option>)}
                    </select>
                    {here ? <button type="button" className={btn.iconSm} aria-label={t.pageSettings} title={t.pageSettings} onClick={() => setOpen({ kind: "page" })}><SettingsIcon /></button> : null}
                    {canEdit ? <button type="button" className={btn.secSm} onClick={() => (pages.length >= PAGE_LIMIT ? toast.error(t.pageLimit) : setAsk({ kind: "newPage" }))}><FileTextIcon /> {t.addPage}</button> : null}
                  </div>
                  {sections.length === 0 ? <p className="rounded-[10px] bg-sunk px-3 py-6 text-center text-[13px] text-muted-foreground">{t.emptyPage}</p> : null}
                  <SectionList
                    sections={sections}
                    canEdit={canEdit}
                    onOpen={(i) => { setOpen({ kind: "section", index: i }); frame.current?.goTo(i); }}
                    onMove={moveSection}
                    onToggle={toggleSection}
                    onCopy={copySection}
                    onRemove={(i) => setAsk({ kind: "remove", index: i })}
                  />
                  {canEdit ? <button type="button" className={cn(btn.sec, "w-full border-dashed")} onClick={() => askToAdd(sections.length)}><PlusIcon /> {t.addSection}</button> : null}
                </div>
              ) : null}

              {tab === "sections" && opened?.kind === "section" && section ? (
                <Drill title={t.sections[section.key][0]!} onBack={() => setOpen(null)}
                  right={canEdit ? <button type="button" className={btn.ghostSm} onClick={() => toggleSection(opened.index)}>{section.hidden ? <EyeIcon /> : <EyeOffIcon />}{section.hidden ? t.show : t.hide}</button> : null}>
                  {section.hidden ? <p className="mb-3 rounded-[10px] bg-caution-tint px-3 py-2 text-[12.5px] text-caution">{t.hiddenNote}</p> : null}
                  <Fields key={`${here}-${opened.index}-${section.key}`} root={[...sectionsPath(content, here), opened.index, "content"]} fields={SECTION_FIELDS[section.key]} />
                </Drill>
              ) : null}

              {tab === "sections" && opened?.kind === "page" ? (
                <Drill title={t.pageSettings} onBack={() => setOpen(null)}>
                  <PageSettings key={here} content={content} slug={here} readOnly={!canEdit} change={change} onSlug={setPage} onDelete={() => setAsk({ kind: "removePage" })} />
                </Drill>
              ) : null}

              {tab === "details" && opened?.kind !== "detail" ? (
                <div className="grid gap-4">
                  <ul className="overflow-hidden rounded-[10px] border">
                    {(["header", "nav", "footer", "seo"] as const).map((d) => (
                      <li key={d} className="border-b last:border-b-0"><button type="button" onClick={() => setOpen({ kind: "detail", detail: d })} className="w-full px-3 py-3 text-left text-[13.5px] font-medium hover:bg-sunk">{t.details[d]}</button></li>
                    ))}
                  </ul>
                  <label className="grid gap-1.5 text-[13px] font-semibold">
                    {t.details.language}
                    <select className="h-9 rounded-[10px] border border-line-strong bg-card px-2.5 text-sm font-normal" value={content.language ?? "en"} disabled={!canEdit} onChange={(e) => change((c) => ({ ...c, language: e.target.value as SiteLanguage }))}>
                      <option value="en">English</option>
                      <option value="bn">বাংলা</option>
                    </select>
                    <span className="text-[12.5px] font-normal text-muted-foreground">{t.details.languageHint}</span>
                  </label>
                </div>
              ) : null}
              {tab === "details" && opened?.kind === "detail" ? (
                <Drill title={t.details[opened.detail]} onBack={() => setOpen(null)}>
                  {opened.detail === "seo" ? <GoogleLook content={content} address={address} /> : null}
                  <Fields key={opened.detail} root={[]} fields={DETAILS[opened.detail]} />
                </Drill>
              ) : null}
            </div>
          </Card>

          <div className={cn("flex min-h-0 flex-col overflow-hidden rounded-[14px] bg-card shadow-card", mobileView === "edit" && "max-lg:hidden")}>
            <div className="flex h-11 shrink-0 items-center gap-3 border-b px-3">
              <span className="min-w-0 truncate rounded-lg bg-sunk px-3 py-1 text-[12.5px] text-muted-foreground">{address}{here ? `/${here}` : ""}</span>
              {canEdit ? <span className="truncate text-[12.5px] text-muted-foreground max-xl:hidden">{t.clickHint}</span> : null}
              <span className="ml-auto max-sm:hidden">
                <Seg value={device} label={t.viewAs} onChange={setDevice} options={[
                  { value: "desktop", label: <span className="flex items-center gap-1.5"><MonitorIcon className="size-3.5" />{t.desktop}</span> },
                  { value: "phone", label: <span className="flex items-center gap-1.5"><SmartphoneIcon className="size-3.5" />{t.phone}</span> },
                ]} />
              </span>
            </div>
            <div className={cn("min-h-0 flex-1 bg-sunk", device === "phone" && "flex items-center justify-center p-4")}>
              <SiteFrame ref={frame} title={t.frame} content={content} page={here} width={device === "phone" ? 390 : 1280} edit={canEdit} onMessage={onCanvas} className={device === "phone" ? "aspect-[390/844] h-full max-h-[844px] max-w-full rounded-[22px] ring-4 ring-foreground" : "size-full"} />
            </div>
          </div>
        </div>
      </div>

      {ask?.kind === "add" ? <AddSection onClose={() => setAsk(null)} onPick={(key) => addSection(key, ask.at)} /> : null}
      {ask?.kind === "newPage" ? (
        <NewPage
          taken={pages.map((p) => p.slug)}
          onClose={() => setAsk(null)}
          onAdd={(title, newSlug, inMenu) => {
            change((c) => ({
              ...c,
              pages: [...pagesOf(c), { slug: newSlug, title, sections: [] }],
              nav: inMenu && c.nav.length < 10 ? [...c.nav, { label: title, href: `/${newSlug}` }] : c.nav,
            }));
            setPage(newSlug);
            setOpen(null);
            setTab("sections");
            setAsk({ kind: "add", at: 0 });
          }}
        />
      ) : null}
      {ask?.kind === "remove" && removing ? (
        <DeskDialog title={t.removeTitle(sectionName(removing, t.sections))} body={t.removeBody} confirm={t.remove} danger pending={false} onClose={() => setAsk(null)} onSubmit={() => { editSections((l) => l.filter((_, i) => i !== ask.index)); setOpen(null); setAsk(null); }} />
      ) : null}
      {ask?.kind === "removePage" && here ? (
        <DeskDialog title={t.deletePageTitle(pages.find((p) => p.slug === here)!.title)} body={t.deletePageBody} confirm={t.remove} danger pending={false} onClose={() => setAsk(null)} onSubmit={() => { change((c) => withoutPage(c, here)); setPage(""); setOpen(null); setAsk(null); }} />
      ) : null}
      {ask?.kind === "revert" && lastPublished ? (
        <DeskDialog title={t.revertTitle} body={t.revertBody} confirm={t.revert} pending={false} onClose={() => setAsk(null)} onSubmit={() => { change(() => lastPublished); setOpen(null); setAsk(null); }} />
      ) : null}
      {ask?.kind === "unpublish" ? <DeskDialog title={t.unpublishTitle} body={t.unpublishBody} confirm={t.unpublish} danger pending={unpublish.isPending} onClose={() => setAsk(null)} onSubmit={() => void doUnpublish()} /> : null}
      {ask?.kind === "publish" ? (
        <DeskDialog title={t.publishTitle} body={live ? t.publishAgain : t.publishBody(address)} confirm={issues.length > 0 ? t.publishAnyway : t.publish} pending={publishing} onClose={() => setAsk(null)} onSubmit={() => void doPublish()} wide>
          {issues.length > 0 ? (
            <Issues
              issues={issues}
              content={content}
              onOpen={(issue) => { setAsk(null); goTo(issue.place, issue.path, true); }}
              onHide={(place) => change((c) => withSections(c, place.page, (l) => l.map((s, i) => (i === place.index ? { ...s, hidden: true } : s))))}
            />
          ) : null}
        </DeskDialog>
      ) : null}
      {state.kind === "conflict" && !conflictSeen ? <DeskDialog title={t.conflict} body={t.conflictBody} confirm={t.reload} pending={false} onClose={() => setConflictSeen(true)} onSubmit={() => window.location.reload()} /> : null}
    </EditingProvider>
  );
}

/** A path from the content rules ("sections.2.content.title") to a place on screen. */
function goToIssuePath(path: (string | number)[], goTo: (place: Place | null, path: string | undefined, grab: boolean) => void, content: PublicSiteContent) {
  const at = path.indexOf("content");
  if (at < 0) return goTo(null, path.join("."), true);
  const page = path[0] === "pages" ? (pagesOf(content)[Number(path[1])]?.slug ?? "") : "";
  goTo({ page, index: Number(path[at - 1]) }, path.slice(at + 1).join("."), true);
}

function SaveStatus({ editor, content, onFix }: { editor: ReturnType<typeof useEditor>; content: PublicSiteContent; onFix: (path: (string | number)[]) => void }) {
  const { state } = editor;
  const quiet = "text-[13px] text-muted-foreground";
  if (state.kind === "invalid") return <button type="button" className="text-[13px] font-semibold text-danger underline underline-offset-2" onClick={() => onFix(state.path)}>{t.fixToSave(fieldLabel(content, state.path))}</button>;
  if (state.kind === "error") return <span role="alert" className="text-[13px] text-danger">{t.notSaved}: {state.message} <button type="button" className="font-semibold underline" onClick={() => void editor.flush()}>{t.retry}</button></span>;
  if (state.kind === "conflict") return <span role="alert" className="text-[13px] text-danger">{t.conflict} <button type="button" className="font-semibold underline" onClick={() => window.location.reload()}>{t.reload}</button></span>;
  if (state.kind === "saving") return <span className={cn(quiet, "inline-flex items-center gap-1.5")}><Spinner className="size-3.5" /> {t.saving}</span>;
  return <span className={quiet} role="status">{state.kind === "saved" ? t.saved : t.unsaved}</span>;
}

function Drill({ title, onBack, right, children }: { title: string; onBack: () => void; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-3 flex items-center gap-1">
        <button type="button" className={btn.iconSm} aria-label={t.back} onClick={onBack}><ArrowLeftIcon /></button>
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{title}</h2>
        {right}
      </div>
      {children}
    </div>
  );
}

function SectionList({ sections, canEdit, onOpen, onMove, onToggle, onCopy, onRemove }: {
  sections: SiteSection[]; canEdit: boolean; onOpen: (i: number) => void; onMove: (from: number, to: number) => void; onToggle: (i: number) => void; onCopy: (i: number) => void; onRemove: (i: number) => void;
}) {
  const drag = useDragOrder(onMove);
  return (
    <ul className="grid gap-1.5">
      {sections.map((s, i) => {
        const name = sectionName(s, t.sections);
        const kind = t.sections[s.key][0];
        return (
          <li key={i} {...drag.target(i)} className={cn("flex items-center rounded-[10px] border bg-card pr-1.5", drag.over === i && "border-primary ring-1 ring-primary")}>
            {canEdit ? <span {...drag.handle(i)} title={t.drag} className="grid h-11 w-6 shrink-0 cursor-grab place-items-center text-faint"><GripVerticalIcon className="size-4" /></span> : null}
            <button type="button" onClick={() => onOpen(i)} className={cn("min-w-0 flex-1 py-2 text-left", !canEdit && "pl-3")}>
              <span className={cn("block truncate text-[13.5px] font-medium", s.hidden && "text-muted-foreground")}>{name}</span>
              {name !== kind || s.hidden ? <span className="block truncate text-xs text-muted-foreground">{[name !== kind ? kind : "", s.hidden ? t.hiddenTag : ""].filter(Boolean).join(" · ")}</span> : null}
            </button>
            {canEdit ? (
              <>
                <button type="button" className={btn.iconSm} aria-label={`${s.hidden ? t.show : t.hide}: ${name}`} title={s.hidden ? t.show : t.hide} onClick={() => onToggle(i)}>{s.hidden ? <EyeOffIcon className="text-faint" /> : <EyeIcon />}</button>
                <DropdownMenu>
                  <DropdownMenuTrigger className={btn.iconSm} aria-label={t.itemMenu(name)}><MoreHorizontalIcon /></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem disabled={i === 0} onClick={() => onMove(i, i - 1)}>{t.moveUp}</DropdownMenuItem>
                    <DropdownMenuItem disabled={i === sections.length - 1} onClick={() => onMove(i, i + 1)}>{t.moveDown}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onCopy(i)}><CopyIcon /> {t.duplicate}</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => onRemove(i)}><Trash2Icon /> {t.remove}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function AddSection({ onClose, onPick }: { onClose: () => void; onPick: (key: SectionKey) => void }) {
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="max-h-[88svh] overflow-y-auto sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-semibold">{t.addTitle}</DialogTitle>
          <DialogDescription>{t.addWhere}</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(t.sections) as SectionKey[]).map((key) => (
            <li key={key}>
              <button type="button" onClick={() => onPick(key)} className="h-full w-full rounded-[10px] border px-3.5 py-2.5 text-left hover:border-primary hover:bg-primary-tint">
                <span className="block text-sm font-semibold">{t.sections[key][0]}</span>
                <span className="block text-[12.5px] text-muted-foreground">{t.sections[key][1]}</span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** `/api` and `/trpc` go to the server on every address (next.config.mjs). */
const OURS = ["api", "trpc"];
const slugProblem = (slug: string, taken: string[]) => (!SLUG.test(slug) || slug.length > 40 ? t.slugBad : taken.includes(slug) || OURS.includes(slug) ? t.slugTaken : "");

function NewPage({ taken, onClose, onAdd }: { taken: string[]; onClose: () => void; onAdd: (title: string, slug: string, inMenu: boolean) => void }) {
  const [title, setTitle] = useState("");
  const [own, setOwn] = useState<string | null>(null);
  const [menu, setMenu] = useState(true);
  let free = slugify(title);
  if (title.trim() && !free) {
    // A Bangla name has no English letters to make an address from.
    let n = taken.length + 1;
    while (taken.includes(`page-${n}`)) n++;
    free = `page-${n}`;
  }
  const slug = own ?? free;
  const problem = title.trim() ? slugProblem(slug, taken) : "";
  return (
    <DeskDialog title={t.newPageTitle} body={t.newPageBody} confirm={t.addPage} pending={false} disabled={!title.trim() || problem !== ""} onClose={onClose} onSubmit={() => onAdd(title.trim(), slug, menu)}>
      <label className="grid gap-1.5 text-[13px] font-semibold">{t.f.pageTitle}<Input autoFocus value={title} maxLength={80} placeholder={t.newPagePh} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="grid gap-1.5 text-[13px] font-semibold">{t.f.pageSlug}<Input value={slug} maxLength={40} aria-invalid={problem ? true : undefined} onChange={(e) => setOwn(e.target.value.toLowerCase())} />{problem ? <span className="text-[12.5px] font-normal text-danger">{problem}</span> : null}</label>
      <label className="flex items-center gap-2.5 text-sm"><Checkbox checked={menu} onCheckedChange={(on) => setMenu(Boolean(on))} /> {t.addToMenu}</label>
    </DeskDialog>
  );
}

function PageSettings({ content, slug, readOnly, change, onSlug, onDelete }: { content: PublicSiteContent; slug: string; readOnly: boolean; change: ReturnType<typeof useEditor>["change"]; onSlug: (slug: string) => void; onDelete: () => void }) {
  const at = pagesOf(content).findIndex((p) => p.slug === slug);
  const page = pagesOf(content)[at]!;
  const [typed, setTyped] = useState(slug);
  const problem = typed === slug ? "" : slugProblem(typed, pagesOf(content).map((p) => p.slug));
  return (
    <div className="grid gap-4">
      <label className="grid gap-1.5 text-[13px] font-semibold">{t.f.pageTitle}<Input data-field={`pages.${at}.title`} value={page.title} maxLength={80} disabled={readOnly} aria-invalid={!page.title.trim() || undefined} onChange={(e) => change((c) => setAt(c, ["pages", at, "title"], e.target.value), `page-title-${at}`)} /></label>
      <label className="grid gap-1.5 text-[13px] font-semibold">
        {t.f.pageSlug}
        <Input value={typed} maxLength={40} disabled={readOnly} aria-invalid={problem ? true : undefined} onChange={(e) => setTyped(e.target.value.toLowerCase())} onBlur={() => {
          if (typed === slug || problem) return;
          change((c) => renamePage(c, slug, typed));
          onSlug(typed);
        }} />
        {problem ? <span className="text-[12.5px] font-normal text-danger">{problem}</span> : null}
      </label>
      <label className="flex items-center gap-2.5 text-sm"><Checkbox checked={Boolean(page.hidden)} disabled={readOnly} onCheckedChange={(on) => change((c) => setAt(c, ["pages", at, "hidden"], on ? true : undefined))} /> {t.f.pageHidden}</label>
      {readOnly ? null : <button type="button" className={cn(btn.secSm, "w-fit text-danger")} onClick={onDelete}><Trash2Icon /> {t.deletePage}</button>}
    </div>
  );
}

function GoogleLook({ content, address }: { content: PublicSiteContent; address: string }) {
  const hero = content.sections.find((s) => s.key === "hero")?.content as { subtitle?: string } | undefined;
  return (
    <figure className="mb-4">
      <figcaption className="mb-1.5 text-[12.5px] text-muted-foreground">{t.seoPreview}</figcaption>
      <div className="rounded-[10px] border p-3">
        <div className="truncate text-xs text-muted-foreground">{address}</div>
        <div className="truncate text-[17px] text-[#1a0dab]">{content.seo?.title || content.chrome.orgName}</div>
        <div className="line-clamp-2 text-[13px] text-ink-2">{content.seo?.description || hero?.subtitle}</div>
      </div>
    </figure>
  );
}

function Issues({ issues, content, onOpen, onHide }: { issues: SiteIssue[]; content: PublicSiteContent; onOpen: (issue: SiteIssue) => void; onHide: (place: Place) => void }) {
  const nameOf = (place: Place | null) => {
    if (!place) return t.inHeader;
    const section = sectionsOf(content, place.page)[place.index];
    const page = pagesOf(content).find((p) => p.slug === place.page)?.title;
    return [page, section ? sectionName(section, t.sections) : ""].filter(Boolean).join(": ");
  };
  return (
    <div className="grid gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><TriangleAlertIcon className="size-4 text-caution" /> {t.notReady}</h3>
      <ul className="max-h-[40svh] overflow-y-auto rounded-[10px] border">
        {issues.map((issue, i) => (
          <li key={i} className="flex items-center gap-2 border-b px-3 py-2 last:border-b-0">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">{nameOf(issue.place)}</span>
              <span className="block truncate text-[12.5px] text-muted-foreground">{t.issue[issue.kind]}{issue.detail ? `: ${issue.detail}` : ""}</span>
            </span>
            {issue.place ? <button type="button" className={btn.ghostSm} onClick={() => onHide(issue.place!)}>{t.hideIt}</button> : null}
            <button type="button" className={btn.secSm} onClick={() => onOpen(issue)}>{t.fix}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
