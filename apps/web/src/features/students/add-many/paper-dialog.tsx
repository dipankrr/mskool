"use client";

import { DRAFT_FIELDS, chatbotQuestion, missingLines, parseChatbotAnswer, type DraftFieldKey } from "@repo/contracts/student-draft";
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Note, Tick, btn } from "@/features/exams/desk/ui";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

import { paperRows, sectionFinder, type ImportRow } from "./cells";
import { addManyCopy as c } from "./copy";

const BOTS = [
  { name: "ChatGPT", href: "https://chatgpt.com/" },
  { name: "Gemini", href: "https://gemini.google.com/" },
  { name: "Claude", href: "https://claude.ai/new" },
];

/**
 * READ A PAPER REGISTER (ADR-084). No AI inside mskool: we write a question
 * made for this class, the clerk sends it with photos of the pages to their
 * own chatbot, and pastes the reply back. We read its code block (or a plain
 * table), count what each page should hold, and add the rows, with empty rows
 * for lines the chatbot skipped.
 */
export function PaperDialog({
  target,
  className,
  sections,
  sectionId,
  school,
  isNew,
  lastPosition,
  onImport,
  onClose,
}: {
  target: string;
  className: string;
  sections: { id: string; name: string }[];
  sectionId: string | null;
  school: { schoolName: string; schoolCode: string; sessionName: string } | null;
  isNew?: string;
  lastPosition: number;
  onImport: (rows: ImportRow[], replacePages: number[]) => Promise<unknown>;
  onClose: () => void;
}) {
  const [fields, setFields] = useState<DraftFieldKey[]>(() => DRAFT_FIELDS.filter((f) => f.chatbot).map((f) => f.key));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const sectionName = sectionId ? (sections.find((s) => s.id === sectionId)?.name ?? null) : null;

  const question = useMemo(
    () =>
      chatbotQuestion({
        schoolName: school?.schoolName ?? "our school",
        schoolCode: school?.schoolCode ?? "",
        className,
        sectionName,
        sectionNames: sections.map((s) => s.name),
        session: school?.sessionName ?? "",
        fields: DRAFT_FIELDS.map((f) => f.key).filter((k) => fields.includes(k)),
      }),
    [school, className, sectionName, sections, fields],
  );

  const block = useMemo(() => (text.trim() ? parseChatbotAnswer(text) : null), [text]);
  const plan = useMemo(() => {
    if (!block) return null;
    const find = sectionFinder(sections);
    return paperRows(block, {
      sectionFor: (name) => (sectionId ? sectionId : find(name)),
      fallbackSection: sectionId ?? sections[0]?.id ?? "",
      isNew,
      lastPosition,
    });
  }, [block, sections, sectionId, isNew, lastPosition]);
  const students = plan ? plan.rows.filter((r) => !r.missingLine).length : 0;
  const gaps = block ? missingLines(block).length : 0;
  const unclear = block ? block.rows.reduce((n, r) => n + r.unsure.length, 0) : 0;
  const pages = block ? new Set(block.rows.map((r) => r.page ?? 1)).size : 0;
  const expected = `${className}${sectionName ? `-${sectionName}` : ""}`.toLowerCase().replace(/\s+/g, "");
  const otherClass = block?.classSection && block.classSection.toLowerCase().replace(/\s+/g, "") !== expected ? block.classSection : null;

  const copy = async () => {
    await navigator.clipboard.writeText(question);
    setCopied(true);
    toast.success(c.paper.copied);
    setTimeout(() => setCopied(false), 2000);
  };

  const put = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      await onImport(plan.rows, plan.replacePages);
      toast.success(`${students} added to the sheet`, gaps > 0 ? { description: c.paper.missing(gaps) } : undefined);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => (!o && !busy ? onClose() : undefined)}>
      <DialogContent className="gap-4 sm:max-w-[980px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-semibold">{c.paper.title(target)}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-5 md:grid-cols-2">
          <section className="min-w-0">
            <h4 className="flex items-center gap-2 text-[13.5px] font-semibold">
              <span className="grid size-5 place-items-center rounded-full bg-foreground text-[11px] text-white">1</span>
              {c.paper.step1}
            </h4>
            <p className="mt-1 text-[12.5px] text-muted-foreground">{c.paper.step1Body}</p>
            <div className="mt-2.5">
              <div className="mb-1.5 text-xs font-semibold text-muted-foreground">{c.paper.cols}</div>
              <div className="flex flex-wrap gap-1">
                {DRAFT_FIELDS.filter((f) => f.key !== "isNewAdmission").map((f) => {
                  const on = fields.includes(f.key);
                  return (
                    <button
                      key={f.key}
                      type="button"
                      disabled={f.key === "name"}
                      onClick={() => setFields((all) => (on ? all.filter((k) => k !== f.key) : [...all, f.key]))}
                      className={cn(
                        "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:bg-foreground/5 disabled:opacity-70",
                        on && "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1px_#BFE7D3]",
                      )}
                    >
                      <Tick on={on} className="size-3.5 rounded-[4px]" />
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <pre className="mt-3 h-[230px] overflow-auto rounded-[12px] bg-sunk p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-ink-2">{question}</pre>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button type="button" className={btn.pri} onClick={() => void copy()}>
                {copied ? <CheckIcon /> : <CopyIcon />}
                {c.paper.copy}
              </button>
              {BOTS.map((b) => (
                <a key={b.name} href={b.href} target="_blank" rel="noreferrer" className={btn.ghostSm}>
                  {b.name}
                  <ExternalLinkIcon />
                </a>
              ))}
            </div>
            <p className="mt-2 text-xs text-faint">{c.paper.privacy}</p>
          </section>

          <section className="flex min-w-0 flex-col">
            <h4 className="flex items-center gap-2 text-[13.5px] font-semibold">
              <span className="grid size-5 place-items-center rounded-full bg-foreground text-[11px] text-white">2</span>
              {c.paper.step2}
            </h4>
            <p className="mt-1 text-[12.5px] text-muted-foreground">{c.paper.step2Body}</p>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={c.paper.placeholder}
              spellCheck={false}
              className="mt-2.5 min-h-[260px] flex-1 resize-none rounded-[12px] border border-line-strong bg-card p-3 font-mono text-[12px] outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15"
            />
            <div className="mt-2.5 space-y-2">
              {text.trim() && !block ? <Note tone="cri">{c.paper.notFound}</Note> : null}
              {block ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[12px] bg-primary-tint px-3.5 py-2.5 text-[13px] text-primary-strong">
                  <span className="font-semibold">{c.paper.found(students)}</span>
                  {pages > 1 ? <span>{c.paper.pages(pages)}</span> : null}
                  {unclear > 0 ? <span className="text-caution">{c.paper.unclear(unclear)}</span> : null}
                </div>
              ) : null}
              {otherClass ? <Note tone="cau">{c.paper.otherClass(otherClass)}</Note> : null}
              {gaps > 0 ? <Note tone="cau">{c.paper.missing(gaps)}</Note> : null}
              {plan && plan.unknownSection > 0 && !sectionId ? <Note tone="cau">{c.paper.noSection(plan.unknownSection)}</Note> : null}
              {plan && plan.replacePages.length > 0 ? <p className="text-xs text-muted-foreground">{c.paper.replace}</p> : null}
              {error ? <Note tone="cri">{error}</Note> : null}
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" className={btn.ghost} onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button type="button" className={btn.pri} disabled={!plan || students === 0 || busy} onClick={() => void put()}>
                {busy ? <Spinner /> : null}
                {c.paper.put(students)}
              </button>
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
