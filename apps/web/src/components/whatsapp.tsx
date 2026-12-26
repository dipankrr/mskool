"use client";

import { parentMessages, type ParentMessages } from "@repo/contracts/parent-messages";
import { whatsappLink } from "@repo/contracts/whatsapp";
import { CheckIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { useActiveContext } from "@/features/session/active-context";
import { pickCopy, type Translation } from "@/lib/i18n";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

/**
 * WhatsApp to a parent (ADR-096): a wa.me link that opens the staff member's
 * own WhatsApp (Desktop or Web) on the parent's chat, the text filled in.
 * Nothing is sent by mskool; the staff member presses Send. What the message
 * says comes from the branch (`useParentMessages`), never from this screen's
 * language.
 */

const waEn = {
  label: (name: string) => (name ? `WhatsApp ${name}` : "WhatsApp the parent"),
  short: "WhatsApp",
  all: (n: number) => `WhatsApp ${n} ${n === 1 ? "family" : "families"}`,
  allBody:
    "WhatsApp opens one chat at a time. Open each family's chat, press Send there, then come back for the next. Ticks show who you have opened.",
  open: "Open chat",
  opened: "Opened",
  noNumber: "No WhatsApp number",
  done: (opened: number, total: number) => `${opened} of ${total} opened`,
};

const waBn: Translation<typeof waEn> = {
  label: (name: string) => (name ? `${name}-কে হোয়াটসঅ্যাপ` : "অভিভাবককে হোয়াটসঅ্যাপ"),
  short: "হোয়াটসঅ্যাপ",
  all: (n) => `${n}টি পরিবারকে হোয়াটসঅ্যাপ`,
  allBody:
    "হোয়াটসঅ্যাপে একবারে একটাই চ্যাট খোলে। একেকটা পরিবারের চ্যাট খুলে সেখানে সেন্ড টিপুন, তারপর এখানে ফিরে পরেরটা। টিক দেখে বুঝবেন কাকে খোলা হয়েছে।",
  open: "চ্যাট খুলুন",
  opened: "খোলা হয়েছে",
  noNumber: "হোয়াটসঅ্যাপ নম্বর নেই",
  done: (opened, total) => `${total}টির মধ্যে ${opened}টি খোলা হয়েছে`,
};

export const waCopy = pickCopy(waEn, waBn);

/** The branch's name, for the message's "from". */
export function useSchoolName(): string {
  const { schools, schoolId } = useActiveContext();
  return schools.find((s) => s.id === schoolId)?.name ?? "";
}

/**
 * The branch's messages to parents, in its language and its words (ADR-102).
 * `m` is null until they arrive or when they can't be read: the chat then
 * opens empty rather than in the wrong language.
 */
export function useParentMessages(): { m: ParentMessages | null; school: string } {
  const { organizationId, schoolId, has } = useActiveContext();
  const school = useSchoolName();
  const q = trpc.parentMessage.get.useQuery(
    { organizationId, schoolId: schoolId ?? "" },
    { enabled: Boolean(schoolId) && has("student:read"), staleTime: 5 * 60_000 },
  );
  const m = useMemo(() => (q.data ? parentMessages(q.data) : null), [q.data]);
  return { m, school };
}

/** Main parents of these students, by student id, for screens whose own data has no parent. */
export function useParentContacts(academicYearId: string, studentIds: readonly string[], enabled = true) {
  const { organizationId, schoolId, has } = useActiveContext();
  const ids = useMemo(() => [...new Set(studentIds)].sort().slice(0, 500), [studentIds]);
  const q = trpc.student.parentContacts.useQuery(
    { organizationId, schoolId: schoolId ?? "", academicYearId, studentIds: ids },
    { enabled: enabled && ids.length > 0 && Boolean(schoolId && academicYearId) && has("student:read"), staleTime: 60_000 },
  );
  return useMemo(() => new Map((q.data ?? []).map((c) => [c.studentId, c])), [q.data]);
}

/** WhatsApp's own glyph, so the button reads as WhatsApp at a glance. */
export function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M12.04 2a9.9 9.9 0 0 0-8.5 14.98L2 22l5.16-1.5A9.92 9.92 0 1 0 12.04 2Zm0 18.13c-1.5 0-2.96-.4-4.24-1.16l-.3-.18-3.06.89.9-2.98-.2-.31a8.2 8.2 0 1 1 6.9 3.74Zm4.5-6.13c-.25-.12-1.46-.72-1.69-.8-.23-.08-.39-.12-.55.12-.16.25-.63.8-.78.97-.14.16-.29.18-.53.06a6.7 6.7 0 0 1-3.34-2.92c-.25-.43.25-.4.72-1.34.08-.16.04-.3-.02-.42-.06-.12-.55-1.33-.76-1.82-.2-.48-.4-.41-.55-.42h-.47a.9.9 0 0 0-.65.3 2.74 2.74 0 0 0-.86 2.04 4.76 4.76 0 0 0 1 2.53 10.9 10.9 0 0 0 4.18 3.69c1.56.67 2.17.73 2.95.61.47-.07 1.46-.6 1.67-1.17.2-.58.2-1.07.14-1.17-.06-.1-.22-.16-.47-.28Z" />
    </svg>
  );
}

/**
 * The button. Renders nothing without a WhatsApp-able number, so a screen can
 * place it beside Call without its own check. `icon` is the 30px square used
 * beside Call icons, `tile` the tinted 32px one beside the tinted Call tiles,
 * `labelled` the small secondary button with the word. With `why` the button
 * stays in its place, greyed, and says why the family can't be messaged yet.
 */
export function WhatsAppButton({
  digits,
  text,
  name = "",
  look = "icon",
  why,
  className,
}: {
  digits: string | null | undefined;
  text?: string;
  name?: string;
  look?: "icon" | "labelled" | "tile";
  why?: string;
  className?: string;
}) {
  if (!digits) return null;
  const label = waCopy.label(name);
  if (why) {
    return (
      // aria-disabled, not disabled: the reason must still show on hover.
      <button
        type="button"
        aria-disabled
        title={why}
        aria-label={why}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "inline-flex shrink-0 cursor-not-allowed items-center justify-center gap-1.5 font-medium text-faint",
          look === "icon"
            ? "size-[30px] rounded-lg [&_svg]:size-[17px]"
            : look === "tile"
              ? "size-8 rounded-[9px] bg-sunk [&_svg]:size-[17px]"
              : "h-[30px] rounded-lg border border-line-strong bg-card px-2.5 text-[12.5px] [&_svg]:size-3.5",
          className,
        )}
      >
        <WhatsAppIcon />
        {look === "labelled" ? waCopy.short : null}
      </button>
    );
  }
  return (
    <a
      href={whatsappLink(digits, text)}
      target="_blank"
      rel="noreferrer"
      title={label}
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 font-medium text-[#128C4A] transition-colors",
        look === "icon"
          ? "size-[30px] rounded-lg hover:bg-[#25D366]/12 [&_svg]:size-[17px]"
          : look === "tile"
            ? "size-8 rounded-[9px] bg-[#25D366]/12 hover:bg-[#25D366]/20 [&_svg]:size-[17px]"
            : "h-[30px] rounded-lg border border-line-strong bg-card px-2.5 text-[12.5px] hover:bg-[#25D366]/10 [&_svg]:size-3.5",
        className,
      )}
    >
      <WhatsAppIcon />
      {look === "labelled" ? waCopy.short : null}
    </a>
  );
}

export type WhatsAppQueueItem = {
  key: string;
  /** The student, as the row's title. */
  student: string;
  /** Who the chat is with, shown under the student. */
  parent: string;
  digits: string | null;
  text: string | undefined;
};

/**
 * Many families at once (ADR-096). WhatsApp has no "send to many" link, so
 * this lists each family with its own Open chat; a tick marks the ones opened
 * since the dialog opened.
 */
export function WhatsAppQueue({
  open,
  onOpenChange,
  items,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: WhatsAppQueueItem[];
}) {
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const reachable = items.filter((i) => i.digits);
  // Who can be told comes first; the rest are for the record.
  const inOrder = [...reachable, ...items.filter((i) => !i.digits)];
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setOpened(new Set());
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[85svh] overflow-hidden p-0 sm:max-w-[520px]">
        <DialogHeader className="px-5 pt-5">
          <DialogTitle>{waCopy.all(reachable.length)}</DialogTitle>
          <DialogDescription>{waCopy.allBody}</DialogDescription>
        </DialogHeader>
        <div className="px-5 text-[12.5px] font-medium text-muted-foreground tabular-nums">
          {waCopy.done(reachable.filter((i) => opened.has(i.key)).length, reachable.length)}
        </div>
        <ul className="max-h-[56svh] overflow-y-auto px-3 pb-4">
          {inOrder.map((item) => {
            const isOpened = opened.has(item.key);
            return (
              <li key={item.key} className="flex items-center gap-3 rounded-[10px] px-2 py-2 hover:bg-sunk">
                <span
                  className={cn(
                    "grid size-6 flex-none place-items-center rounded-full",
                    isOpened ? "bg-[#25D366] text-white" : "bg-sunk text-faint",
                  )}
                  aria-hidden
                >
                  {isOpened ? <CheckIcon className="size-3.5" /> : <WhatsAppIcon className="size-3.5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-[13.5px] font-semibold">{item.student}</b>
                  <span className="block truncate text-[12.5px] text-muted-foreground">
                    {item.digits ? `${item.parent ? `${item.parent} · ` : ""}${item.digits}` : waCopy.noNumber}
                  </span>
                </div>
                {item.digits ? (
                  <a
                    href={whatsappLink(item.digits, item.text)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setOpened((now) => new Set(now).add(item.key))}
                    className={cn(
                      "inline-flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-semibold [&_svg]:size-3.5",
                      isOpened
                        ? "border border-line-strong bg-card text-muted-foreground hover:bg-sunk"
                        : "bg-[#25D366] text-white hover:bg-[#1FB958]",
                    )}
                  >
                    <WhatsAppIcon />
                    {isOpened ? waCopy.opened : waCopy.open}
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
