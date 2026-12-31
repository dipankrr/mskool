"use client";

import { useSyncExternalStore } from "react";

/*
 * Whether the app can reach mskool, and if not, whose side it is on (ADR-130).
 *
 * `offline`: this device has no internet. `server`: the internet works and the
 * API doesn't answer. Requests report what happened to them (`noteReply`,
 * `noteLost`); one lost request proves nothing, so a small health check
 * decides. The check repeats, further and further apart, only while something
 * is wrong and the app is open. Nothing is asked while all is well.
 *
 * Port of apps/mobile/src/lib/connection.ts. Change both.
 */
export type ConnectionStatus = "ok" | "offline" | "server";

/** True when the API itself answered. Must settle by itself: bring a deadline. */
type Probe = () => Promise<boolean>;

/** A phone moving from Wi-Fi to mobile data has no network for a moment. */
export const DROP_MS = 1_500;
/** A request this old gets the server asked about, long before its own deadline. */
export const SLOW_MS = 6_000;
const FIRST_WAIT_MS = 3_000;
const LONGEST_WAIT_MS = 30_000;

export function createConnection() {
  let status: ConnectionStatus = "ok";
  let probe: Probe | null = null;
  /** What the device says. `internet: false` is a Wi-Fi that leads nowhere. */
  let link = { connected: true, internet: true };
  let awake = true;
  let tries = 0;
  let replies = 0;
  let checking: Promise<void> | null = null;
  let next: ReturnType<typeof setTimeout> | null = null;
  let drop: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();

  const stopTimers = () => {
    if (next) clearTimeout(next);
    if (drop) clearTimeout(drop);
    next = drop = null;
  };

  const set = (to: ConnectionStatus) => {
    if (to === "ok") {
      tries = 0;
      stopTimers();
    }
    if (to === status) return;
    status = to;
    for (const listener of [...listeners]) listener();
  };

  const planNext = () => {
    if (!awake || status === "ok") return;
    if (next) clearTimeout(next);
    // Spread out, so a server coming back isn't met by every phone at once.
    const wait = Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** tries) * (0.75 + Math.random() * 0.5);
    tries += 1;
    next = setTimeout(() => void check(), wait);
  };

  const check = (): Promise<void> => {
    if (checking) return checking;
    if (!probe) return Promise.resolve();
    if (next) clearTimeout(next);
    next = null;
    const before = replies;
    checking = probe()
      .catch(() => false)
      .then((answered) => {
        checking = null;
        // A real answer that came in meanwhile beats a failed check.
        if (answered || replies !== before) return set("ok");
        set(link.connected && link.internet ? "server" : "offline");
        planNext();
      });
    return checking;
  };

  const linkDown = () => {
    if (drop || status === "offline") return;
    drop = setTimeout(() => {
      drop = null;
      set("offline");
      planNext();
    }, DROP_MS);
  };

  return {
    get: () => status,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setProbe(run: Probe) {
      probe = run;
    },
    /** The API answered something, a refusal included. */
    noteReply() {
      replies += 1;
      set("ok");
    },
    /** No answer from the API: no network, a timeout, or a proxy's error page. */
    noteLost() {
      if (!link.connected) set("offline");
      void check();
    },
    /** The device's own word on its network. */
    setLink(connected: boolean, internet: boolean) {
      link = { connected, internet };
      if (!awake) return;
      if (!connected) return linkDown();
      if (drop) clearTimeout(drop);
      drop = null;
      if (status !== "ok") {
        tries = 0;
        void check();
      }
    },
    /** Nothing is asked from the background; coming back asks at once. */
    setAwake(now: boolean) {
      if (awake === now) return;
      awake = now;
      if (!now) return stopTimers();
      if (!link.connected) linkDown();
      if (status !== "ok") {
        tries = 0;
        void check();
      }
    },
    /** The person asked: check now. */
    checkNow() {
      tries = 0;
      return check();
    },
  };
}

export const connection = createConnection();

export function useConnection(): ConnectionStatus {
  return useSyncExternalStore(connection.subscribe, connection.get, connection.get);
}

/**
 * An answer the API wrote: always JSON. A host whose app is down sends its own
 * error page, and a Wi-Fi that wants a login sends its login page.
 */
export function isApiReply(response: Response): boolean {
  return (response.headers.get("content-type") ?? "").includes("json");
}

/** Reports how a request went, and passes its result on. `stopped`: we gave it up ourselves. */
export async function watched(request: Promise<Response>, stopped?: () => boolean): Promise<Response> {
  // Slow is not lost: a report can take this long, and the check then says all is well.
  const slow = setTimeout(() => {
    if (!stopped?.() && connection.get() === "ok") void connection.checkNow();
  }, SLOW_MS);
  try {
    const response = await request;
    if (isApiReply(response)) connection.noteReply();
    else connection.noteLost();
    return response;
  } catch (cause) {
    if (!stopped?.()) connection.noteLost();
    throw cause;
  } finally {
    clearTimeout(slow);
  }
}

/** The health check. Any answer of the API's own counts, "too many requests" too. */
export async function askHealth(url: string, timeoutMs = 8_000): Promise<boolean> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    const response = await fetch(`${url}?t=${Date.now()}`, { signal: stop.signal, credentials: "omit", cache: "no-store" });
    return response.status < 500 && isApiReply(response);
  } finally {
    clearTimeout(timer);
  }
}
