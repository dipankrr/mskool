"use client";

import type { PublicSiteContent } from "@repo/contracts";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

import { cn } from "@/lib/utils";

import type { FromCanvas, ToCanvas } from "./preview";

export type SiteFrameHandle = { goTo: (index: number) => void };

/**
 * The website in a frame at a real screen width, scaled to fit the space it is
 * given, so "computer" and "phone" show what those screens show. It scrolls
 * inside itself, like the real thing.
 */
export function SiteFrame({
  content,
  page = "",
  width,
  edit = false,
  onMessage,
  title,
  className,
  ref,
}: {
  content: PublicSiteContent;
  page?: string;
  width: number;
  edit?: boolean;
  onMessage?: (message: FromCanvas) => void;
  title: string;
  className?: string;
  ref?: Ref<SiteFrameHandle>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [ready, setReady] = useState(false);
  const zoom = size.w ? Math.min(1, size.w / width) : 0;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const post = useCallback((message: ToCanvas) => frame.current?.contentWindow?.postMessage(message, window.location.origin), []);
  useImperativeHandle(ref, () => ({ goTo: (index) => post({ type: "mskool:goto", index }) }), [post]);

  const listener = useRef(onMessage);
  useEffect(() => {
    listener.current = onMessage;
  }, [onMessage]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      const message = e.data as FromCanvas;
      if (message?.type === "mskool:ready") setReady(true);
      else if (typeof message?.type === "string") listener.current?.(message);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);

  useEffect(() => {
    if (!ready || !zoom) return;
    const timer = setTimeout(() => post({ type: "mskool:draft", content, page, edit, zoom }), 60);
    return () => clearTimeout(timer);
  }, [content, page, edit, zoom, ready, post]);

  return (
    <div ref={box} className={cn("relative overflow-hidden bg-card", className)}>
      {zoom ? (
        <iframe
          ref={frame}
          src="/sites/preview"
          title={title}
          tabIndex={edit ? 0 : -1}
          className="absolute left-1/2 top-0 origin-top border-0 bg-white"
          style={{ width, height: size.h / zoom, transform: `translateX(-50%) scale(${zoom})` }}
        />
      ) : null}
    </div>
  );
}
