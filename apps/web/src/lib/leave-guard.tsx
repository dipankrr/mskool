"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * ASK BEFORE LOSING TYPED WORDS. The router has no hook for "may I leave", so
 * this watches the ways out of a page: links, the browser's Back, closing the
 * tab, and code that calls `leaveThen` (Ctrl K, the bell).
 */
let guard: ((go: () => void) => void) | null = null;

/** Goes at once, or after the person says yes on a page with unsaved words. */
export function leaveThen(go: () => void): void {
  if (guard) guard(go);
  else go();
}

/**
 * While `dirty`, leaving waits and `asking` is true; answer it with `leave` or
 * `stay`. Call `release` before moving on after a save.
 */
export function useLeaveGuard(dirty: boolean) {
  const [asking, setAsking] = useState<(() => void) | null>(null);
  /** An extra history entry for this same page, so Back lands here first. */
  const buffered = useRef(false);
  const off = useRef(false);

  useEffect(() => {
    if (!dirty || off.current) return;
    const ask = (go: () => void) => setAsking(() => go);
    guard = ask;
    if (!buffered.current) {
      window.history.pushState(window.history.state, "", window.location.href);
      buffered.current = true;
    }

    const onClick = (e: MouseEvent) => {
      if (off.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.origin !== window.location.origin) return;
      if (link.pathname === window.location.pathname) return;
      // Before React's own listener, which would already be on its way.
      e.preventDefault();
      e.stopImmediatePropagation();
      ask(() => link.click());
    };
    const onBack = () => {
      if (off.current || !buffered.current) return;
      buffered.current = false;
      ask(() => window.history.back());
    };
    const onClose = (e: BeforeUnloadEvent) => {
      if (!off.current) e.preventDefault();
    };

    window.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onBack);
    window.addEventListener("beforeunload", onClose);
    return () => {
      if (guard === ask) guard = null;
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onBack);
      window.removeEventListener("beforeunload", onClose);
    };
  }, [dirty]);

  const stay = useCallback(() => {
    setAsking(null);
    if (!buffered.current) {
      window.history.pushState(window.history.state, "", window.location.href);
      buffered.current = true;
    }
  }, []);

  /** Stops asking and takes the extra history entry away. */
  const release = useCallback(async () => {
    off.current = true;
    guard = null;
    if (!buffered.current) return;
    buffered.current = false;
    await new Promise<void>((done) => {
      window.addEventListener("popstate", () => done(), { once: true });
      window.history.back();
    });
  }, []);

  const leave = useCallback(async () => {
    const go = asking;
    setAsking(null);
    await release();
    go?.();
  }, [asking, release]);

  return { asking: asking !== null, stay, leave, release };
}
