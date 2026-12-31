import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { connection, createConnection, DROP_MS, SLOW_MS, watched } from "./connection";

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(answers: boolean) {
  const c = createConnection();
  const state = { answers };
  const probe = vi.fn(async () => state.answers);
  c.setProbe(probe);
  return { c, state, probe };
}

describe("connection", () => {
  it("asks nothing while requests are answered", () => {
    const { c, probe } = setup(true);
    c.noteReply();
    vi.advanceTimersByTime(600_000);
    expect(probe).not.toHaveBeenCalled();
    expect(c.get()).toBe("ok");
  });

  it("stays ok when one request is lost but the server answers the check", async () => {
    const { c } = setup(true);
    c.noteLost();
    await settle();
    expect(c.get()).toBe("ok");
  });

  it("blames the server when the internet works, then recovers by itself", async () => {
    const { c, state, probe } = setup(false);
    const heard = vi.fn();
    c.subscribe(heard);
    c.noteLost();
    await settle();
    expect(c.get()).toBe("server");
    state.answers = true;
    vi.advanceTimersByTime(4_000);
    await settle();
    expect(c.get()).toBe("ok");
    expect(heard).toHaveBeenCalledTimes(2);
    probe.mockClear();
    vi.advanceTimersByTime(600_000);
    expect(probe).not.toHaveBeenCalled();
  });

  it("says offline for a Wi-Fi that leads nowhere", async () => {
    const { c } = setup(false);
    c.setLink(true, false);
    c.noteLost();
    await settle();
    expect(c.get()).toBe("offline");
  });

  it("ignores a short gap between networks, and reports a longer one", () => {
    const { c } = setup(false);
    c.setLink(false, false);
    vi.advanceTimersByTime(DROP_MS - 100);
    c.setLink(true, true);
    vi.advanceTimersByTime(DROP_MS);
    expect(c.get()).toBe("ok");
    c.setLink(false, false);
    vi.advanceTimersByTime(DROP_MS);
    expect(c.get()).toBe("offline");
  });

  it("checks at once when the network is back", async () => {
    const { c, state } = setup(false);
    c.setLink(false, false);
    c.noteLost();
    await settle();
    expect(c.get()).toBe("offline");
    state.answers = true;
    c.setLink(true, true);
    await settle();
    expect(c.get()).toBe("ok");
  });

  it("waits longer between checks, up to about half a minute", async () => {
    const { c, probe } = setup(false);
    c.noteLost();
    for (let i = 0; i < 600; i += 1) {
      vi.advanceTimersByTime(1_000);
      await settle();
    }
    expect(probe.mock.calls.length).toBeGreaterThan(14);
    expect(probe.mock.calls.length).toBeLessThan(35);
  });

  it("is silent in the background and asks on return", async () => {
    const { c, state, probe } = setup(false);
    c.noteLost();
    await settle();
    c.setAwake(false);
    probe.mockClear();
    vi.advanceTimersByTime(600_000);
    await settle();
    expect(probe).not.toHaveBeenCalled();
    state.answers = true;
    c.setAwake(true);
    await settle();
    expect(c.get()).toBe("ok");
  });

  it("believes a real answer over a check that failed meanwhile", async () => {
    const c = createConnection();
    let fail: () => void = () => undefined;
    c.setProbe(() => new Promise((_, reject) => (fail = () => reject(new Error("timeout")))));
    c.noteLost();
    c.noteReply();
    fail();
    await settle();
    expect(c.get()).toBe("ok");
  });
});

describe("watched", () => {
  const json = () => ({ headers: new Headers({ "content-type": "application/json" }) }) as Response;

  it("asks about the server when a request is slow, and only then", async () => {
    const probe = vi.fn(async () => false);
    connection.setProbe(probe);
    await watched(Promise.resolve(json()));
    vi.advanceTimersByTime(SLOW_MS);
    expect(probe).not.toHaveBeenCalled();

    let answer: (r: Response) => void = () => undefined;
    const slow = watched(new Promise<Response>((resolve) => (answer = resolve)));
    vi.advanceTimersByTime(SLOW_MS);
    await settle();
    expect(probe).toHaveBeenCalledTimes(1);
    expect(connection.get()).toBe("server");
    answer(json());
    await slow;
    expect(connection.get()).toBe("ok");
  });
});
