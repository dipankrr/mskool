"use client";

import { ExternalLinkIcon } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

/**
 * Open the school's own chatbot with our question already in it (ADR-084).
 * ChatGPT and Claude take the question in the link; Gemini can't, so its
 * button copies the question for a paste. Every button also copies it, so
 * it's there if the chatbot drops it (a sign-in page loses the link's text).
 * ChatGPT sends the question at once, before any photo: the question itself
 * asks the chatbot to wait for the photos.
 */
const BOTS = [
  { name: "ChatGPT", link: (q: string) => (q ? `https://chatgpt.com/?q=${encodeURIComponent(q)}` : "https://chatgpt.com/"), filled: true },
  { name: "Claude", link: (q: string) => (q ? `https://claude.ai/new?q=${encodeURIComponent(q)}` : "https://claude.ai/new"), filled: true },
  { name: "Gemini", link: () => "https://gemini.google.com/app", filled: false },
];

/** Past this the link is too long for some browsers; the question is pasted instead. */
const MAX_LINK = 7500;

export function ChatbotButtons({ question, className, buttonClassName }: { question: string; className?: string; buttonClassName: string }) {
  const open = (bot: (typeof BOTS)[number]) => {
    const url = bot.link(question);
    const inLink = bot.filled && url.length <= MAX_LINK;
    void navigator.clipboard.writeText(question).catch(() => undefined);
    window.open(inLink ? url : bot.link(""), "_blank", "noopener,noreferrer");
    toast.success(
      inLink
        ? `${bot.name} opened with the question. Attach the photo there.`
        : `Question copied. In ${bot.name}, paste it (Ctrl V) and attach the photo.`,
    );
  };
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {BOTS.map((b) => (
        <button key={b.name} type="button" className={buttonClassName} onClick={() => open(b)}>
          Ask {b.name}
          <ExternalLinkIcon />
        </button>
      ))}
    </div>
  );
}
