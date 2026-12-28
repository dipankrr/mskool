"use client";

import { ArrowRightIcon, ClipboardPasteIcon, FileSpreadsheetIcon, MoreHorizontalIcon, PencilLineIcon, PlusIcon, ScrollTextIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useState } from "react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Card, Crumbs, Empty, NoAccess, NoSession, PageHead, Skeleton, Tag, btn, td, th } from "@/features/exams/desk/ui";
import { cn } from "@/lib/utils";

import { addManyCopy as c } from "./copy";
import { useAddManyBase, useBoard, type BoardClass } from "./data";
import { ago, savedHref, sheetHref } from "./links";
import { StartDialog, type StartTarget } from "./start-dialog";

/**
 * ADD MANY — THE BOARD (ADR-084). Every class and section of the session with
 * what is saved and what is still a draft. A draft continues where it was
 * left (by anyone on the staff); Start asks three short questions and opens
 * the sheet. Saved students of a section open as a sheet too, to correct
 * them in bulk or add more.
 */
export function AddManyBoard() {
  const { has, ready, session } = useAddManyBase();
  const router = useRouter();
  const board = useBoard();
  const [filter, setFilter] = useState<string | null>(null);
  const [start, setStart] = useState<StartTarget | null>(null);
  const canEditSaved = has("student:update");

  const classes = useMemo(() => (board.data?.classes ?? []).filter((x) => !filter || x.classId === filter), [board.data, filter]);
  const drafts = useMemo(
    () =>
      (board.data?.classes ?? []).flatMap((k) =>
        k.sections.filter((s) => s.draft > 0).map((s) => ({ klass: k, section: s })),
      ),
    [board.data],
  );

  if (!has("student:create")) return <NoAccess />;

  const head = (
    <>
      <Crumbs items={[{ label: c.back, href: "/students" }, { label: c.title }]} />
      <PageHead
        title={c.title}
        sub={board.data ? c.board.totals(board.data.saved, board.data.draft) : c.sub}
        right={
          <Link href="/students/new" className={btn.ghost}>
            {c.ui.admitOne}
          </Link>
        }
      />
    </>
  );

  if (!session) return (
    <>
      {head}
      <NoSession />
    </>
  );
  if (!ready || board.isLoading) {
    return (
      <>
        {head}
        <Card className="space-y-3 p-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </Card>
      </>
    );
  }
  if (board.isError) {
    return (
      <>
        {head}
        <Empty title={c.ui.boardFailed} body={board.error.message} action={<button className={btn.sec} onClick={() => void board.refetch()}>{c.ui.retry}</button>} />
      </>
    );
  }
  if (!board.data || board.data.classes.length === 0) {
    return (
      <>
        {head}
        <Empty title={c.noClasses} body={c.noClassesBody} action={<Link href="/classes" className={btn.sec}>{c.ui.classesLink}</Link>} />
      </>
    );
  }

  const openStart = (k: BoardClass, sectionId: string | null) =>
    setStart({ classId: k.classId, className: k.className, sections: k.sections.map((s) => ({ id: s.sectionId, name: s.sectionName })), sectionId });

  return (
    <>
      {head}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          {drafts.length > 0 ? (
            <Card className="overflow-hidden">
              <div className="flex items-center gap-2 px-[18px] pt-4 pb-2">
                <span className="size-2 rounded-full bg-caution" />
                <h3 className="text-sm font-semibold">{c.board.waiting}</h3>
                <span className="text-[12.5px] text-muted-foreground">
                  {c.board.waitingBody(board.data.draft, new Set(drafts.map((d) => d.klass.classId)).size)}
                </span>
              </div>
              <div className="flex gap-2.5 overflow-x-auto px-[18px] pb-4">
                {drafts.map(({ klass, section }) => (
                  <Link
                    key={section.sectionId}
                    href={sheetHref(klass.classId, section.sectionId)}
                    className="group min-w-[200px] rounded-[12px] bg-caution-tint/60 px-3.5 py-2.5 shadow-[inset_0_0_0_1px_#F3D49A] transition-shadow hover:shadow-[inset_0_0_0_1px_#E2B355]"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">
                        {klass.className} · {section.sectionName}
                      </span>
                      <ArrowRightIcon className="ml-auto size-3.5 text-caution transition-transform group-hover:translate-x-0.5" />
                    </div>
                    <div className="mt-0.5 text-[12.5px] text-[#7A4A03]">
                      {c.board.draftN(section.draft)}
                      {section.editedAt ? ` · ${ago(section.editedAt)}` : ""}
                    </div>
                    {section.editedBy ? <div className="truncate text-xs text-[#7A4A03]/70">{section.editedBy}</div> : null}
                  </Link>
                ))}
              </div>
            </Card>
          ) : null}

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-1.5 border-b px-[18px] py-3">
              {[{ classId: null as string | null, className: c.board.allClasses }, ...board.data.classes].map((k) => (
                <button
                  key={k.classId ?? "all"}
                  type="button"
                  aria-pressed={filter === k.classId}
                  onClick={() => setFilter(k.classId)}
                  className={cn(
                    "h-7 rounded-full px-3 text-[12.5px] font-semibold text-ink-2 hover:bg-foreground/5",
                    filter === k.classId && "bg-foreground text-white hover:bg-foreground",
                  )}
                >
                  {k.className}
                </button>
              ))}
            </div>
            <table className="w-full border-separate border-spacing-0 text-[13.5px]">
              <thead>
                <tr>
                  <th className={cn(th, "w-[34%] pl-[18px]")}>{c.board.klass}</th>
                  <th className={cn(th, "w-[14%]")}>{c.board.saved}</th>
                  <th className={cn(th, "w-[22%]")}>{c.board.draft}</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody>
                {classes.map((k) => {
                  const saved = k.sections.reduce((n, s) => n + s.saved, 0);
                  const draft = k.sections.reduce((n, s) => n + s.draft, 0);
                  const multi = k.sections.length > 1;
                  return (
                    <Fragment key={k.classId}>
                      <tr className="bg-sunk/60">
                        <td className={cn(td, "pl-[18px] font-heading text-[15px] font-semibold")}>{k.className}</td>
                        <td className={cn(td, "font-semibold tabular-nums")}>{saved}</td>
                        <td className={td}>{draft > 0 ? <Tag tone="cau" dot>{c.board.draftN(draft)}</Tag> : null}</td>
                        <td className={cn(td, "pr-[18px] text-right")}>
                          {multi ? (
                            <div className="flex justify-end gap-1.5">
                              {draft > 0 ? (
                                <button type="button" className={btn.ghostSm} onClick={() => router.push(sheetHref(k.classId))}>
                                  {c.board.wholeClass}: {c.board.continueDraft.toLowerCase()}
                                </button>
                              ) : null}
                              <button type="button" className={btn.secSm} onClick={() => openStart(k, null)}>
                                <PlusIcon />
                                {c.board.startClass}
                              </button>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                      {k.sections.map((s) => (
                        <tr key={s.sectionId} className="group hover:bg-sunk/40">
                          <td className={cn(td, "pl-[34px]")}>
                            <span className="font-medium">{multi ? `${c.board.section} ${s.sectionName}` : s.sectionName}</span>
                          </td>
                          <td className={cn(td, "tabular-nums", s.saved === 0 && "text-faint")}>{s.saved}</td>
                          <td className={td}>
                            {s.draft > 0 ? (
                              <div className="flex items-center gap-2">
                                <Tag tone="cau">{c.board.draftN(s.draft)}</Tag>
                                {s.editedAt ? <span className="truncate text-xs text-muted-foreground">{[s.editedBy, ago(s.editedAt)].filter(Boolean).join(" · ")}</span> : null}
                              </div>
                            ) : (
                              <span className="text-faint">—</span>
                            )}
                          </td>
                          <td className={cn(td, "pr-[18px]")}>
                            <div className="flex items-center justify-end gap-1.5">
                              {s.draft > 0 ? (
                                <Link href={sheetHref(k.classId, s.sectionId)} className={btn.secSm}>
                                  <PencilLineIcon />
                                  {c.board.continueDraft}
                                </Link>
                              ) : (
                                <button type="button" className={cn(btn.secSm, "opacity-80 group-hover:opacity-100")} onClick={() => openStart(k, s.sectionId)}>
                                  <PlusIcon />
                                  {c.board.start}
                                </button>
                              )}
                              {canEditSaved ? (
                                <DropdownMenu>
                                  <DropdownMenuTrigger className={cn(btn.iconSm, "data-[popup-open]:bg-foreground/5")} aria-label={c.ui.moreFor(`${k.className} ${s.sectionName}`)}>
                                    <MoreHorizontalIcon />
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="min-w-52">
                                    {s.draft > 0 ? <DropdownMenuItem onClick={() => openStart(k, s.sectionId)}>Add more to the draft…</DropdownMenuItem> : null}
                                    {s.saved > 0 ? (
                                      <DropdownMenuItem onClick={() => router.push(savedHref(k.classId, s.sectionId))}>{c.board.editSaved} ({s.saved})</DropdownMenuItem>
                                    ) : null}
                                    <DropdownMenuItem onClick={() => router.push(savedHref(k.classId, s.sectionId, true))}>{c.board.addSaved}</DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </div>

        <aside className="space-y-3">
          <Card className="p-[18px]">
            <h3 className="text-sm font-semibold">{c.board.how.title}</h3>
            <ul className="mt-3 space-y-3.5">
              {[
                { icon: ClipboardPasteIcon, t: c.board.how.type, b: c.board.how.typeBody, tone: "bg-area-students-tint text-area-students" },
                { icon: FileSpreadsheetIcon, t: c.board.how.excel, b: c.board.how.excelBody, tone: "bg-primary-tint text-primary-strong" },
                { icon: ScrollTextIcon, t: c.board.how.paper, b: c.board.how.paperBody, tone: "bg-area-exams-tint text-area-exams" },
              ].map((x) => (
                <li key={x.t} className="flex gap-3">
                  <span className={cn("grid size-8 shrink-0 place-items-center rounded-[9px]", x.tone)}>
                    <x.icon className="size-4" />
                  </span>
                  <div>
                    <div className="text-[13.5px] font-semibold">{x.t}</div>
                    <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground">{x.b}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-4 border-t pt-3 text-[12.5px] leading-snug text-muted-foreground">
              A draft saves itself as you type and anyone on the staff can pick it up. Nothing becomes a student until you press Save.
            </p>
          </Card>
        </aside>
      </div>

      {start ? <StartDialog target={start} onClose={() => setStart(null)} /> : null}
    </>
  );
}
