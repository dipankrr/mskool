"use client";

import { useRef, useState, type ReactNode } from "react";

import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

import { noticesCopy as t } from "./copy";
import { fmtWhen, useReplyKey, type Message } from "./data";
import { REPLY_MAX } from "./lib";
import { btn } from "./ui";

/** Writing one message. The words stay until the server has them. */
export function ReplyBox({
  value,
  onChange,
  onSend,
  placeholder,
  sendLabel,
  aside,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: (input: { clientKey: string; body: string }) => Promise<unknown>;
  placeholder: string;
  sendLabel: string;
  aside?: ReactNode;
}) {
  const keyFor = useReplyKey();
  const busy = useRef(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const body = value.trim();

  const send = async () => {
    if (busy.current || !body) return;
    busy.current = true;
    setSending(true);
    setError(null);
    try {
      await onSend({ clientKey: keyFor(body), body });
      onChange("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  return (
    <div className="grid gap-2.5">
      <Textarea
        value={value}
        maxLength={REPLY_MAX}
        disabled={sending}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send();
        }}
        className="max-h-60 min-h-[76px] rounded-[10px] border-line-strong text-[14px] md:text-[14px]"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn.pri} disabled={!body || sending} onClick={() => void send()}>
          {sending ? <Spinner /> : null}
          {sendLabel}
        </button>
        {aside}
        {REPLY_MAX - value.length <= 100 ? <span className="ml-auto text-xs text-muted-foreground tabular-nums">{t.form.left(REPLY_MAX - value.length)}</span> : null}
      </div>
      {error ? (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A conversation. `side` is whose messages sit on the right. */
export function Messages({ messages, side }: { messages: readonly Message[]; side: "school" | "other" }) {
  return (
    <ol className="grid gap-3">
      {messages.map((m) => {
        const right = m.fromSchool === (side === "school");
        return (
          <li key={m.id} className={cn("grid max-w-[82%] gap-1", right ? "justify-self-end" : "justify-self-start")}>
            <p className={cn("rounded-xl px-3.5 py-2.5 text-[14px] leading-relaxed break-words whitespace-pre-wrap", right ? "bg-primary-tint" : "bg-neutral-tint")}>{m.body}</p>
            <span className={cn("px-1 text-xs text-muted-foreground tabular-nums", right && "text-right")}>
              {m.mine ? t.replies.you : m.authorName} · {fmtWhen(m.at)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
