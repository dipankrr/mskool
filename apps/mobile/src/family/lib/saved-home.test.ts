import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient } from "@tanstack/react-query";

import { forgetHome, keepHome, putBack, snapshot } from "./saved-home";

const mockStore = new Map<string, string>();
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  removeItem: jest.fn(async (k: string) => void mockStore.delete(k)),
}));

const ME = [["me", "get"], { type: "query" }];
const KIDS = [["portal", "children", "list"], { type: "query" }];
const FEES = [["portalFees", "summary"], { input: { studentId: "s1" }, type: "query" }];
const OTHER = [["portalHomework", "get"], { input: { studentId: "s1" }, type: "query" }];
const parent = { user: { id: "u1" }, memberships: [], portal: { studentIds: ["s1"] } };
const DEC = new Date(2026, 11, 28);

const clients: QueryClient[] = [];
function client(me: unknown = parent) {
  const c = new QueryClient();
  clients.push(c);
  c.setQueryData(ME, me);
  c.setQueryData(KIDS, [{ studentId: "s1" }]);
  c.setQueryData(FEES, { due: "100.00" });
  c.setQueryData(OTHER, { title: "x" });
  return c;
}
const empty = () => {
  const c = new QueryClient();
  clients.push(c);
  return c;
};
const flush = () => jest.advanceTimersByTimeAsync(5_000);

beforeEach(() => {
  jest.useFakeTimers();
  mockStore.clear();
});
afterEach(async () => {
  await forgetHome();
  clients.splice(0).forEach((c) => c.clear());
  jest.useRealTimers();
});

describe("what is kept", () => {
  it("keeps who and Home, nothing else, with the time it was read", () => {
    const from = client();
    const raw = JSON.stringify(snapshot(from, "u1", DEC));
    const to = empty();
    expect(putBack(to, raw, "u1", DEC)).toBe(true);
    expect(to.getQueryData(FEES)).toEqual({ due: "100.00" });
    expect(to.getQueryData(KIDS)).toEqual([{ studentId: "s1" }]);
    expect(to.getQueryState(ME)?.dataUpdatedAt).toBe(from.getQueryState(ME)?.dataUpdatedAt);
    expect(to.getQueryData(OTHER)).toBeUndefined();
  });

  it("keeps nothing for staff, or for a login other than the one signed in", () => {
    expect(snapshot(client({ ...parent, memberships: [{}] }), "u1", DEC)).toBeNull();
    expect(snapshot(client({ ...parent, portal: null }), "u1", DEC)).toBeNull();
    expect(snapshot(client(), "u2", DEC)).toBeNull();
    expect(snapshot(empty(), "u1", DEC)).toBeNull();
  });
});

describe("putting it back", () => {
  const raw = () => JSON.stringify(snapshot(client(), "u1", DEC));

  it("never shows one login another's Home, nor a broken copy", () => {
    const to = empty();
    expect(putBack(to, raw(), "u2", DEC)).toBe(false);
    expect(putBack(to, "{", "u1", DEC)).toBe(false);
    expect(putBack(to, "null", "u1", DEC)).toBe(false);
    expect(to.getQueryCache().getAll()).toHaveLength(0);
  });

  it("in a new month brings back only who", () => {
    const to = empty();
    expect(putBack(to, raw(), "u1", new Date(2027, 0, 1))).toBe(true);
    expect(to.getQueryData(KIDS)).toBeDefined();
    expect(to.getQueryData(FEES)).toBeUndefined();
  });

  it("leaves a newer answer alone", () => {
    const to = empty();
    to.setQueryData(FEES, { due: "0.00" });
    putBack(to, raw(), "u1", DEC);
    expect(to.getQueryData(FEES)).toEqual({ due: "0.00" });
  });
});

describe("over a visit", () => {
  it("saves what lands, and shows it next time", async () => {
    const first = client();
    const stop = keepHome(first, "u1");
    await flush();
    first.setQueryData(FEES, { due: "50.00" });
    await flush();
    expect(mockStore.size).toBe(1);
    stop();

    const next = empty();
    keepHome(next, "u1");
    await flush();
    expect(next.getQueryData(FEES)).toEqual({ due: "50.00" });
  });

  it("signing out deletes it, and a write still waiting never lands", async () => {
    const c = client();
    keepHome(c, "u1");
    await flush();
    c.setQueryData(FEES, { due: "50.00" });
    await flush();
    c.setQueryData(FEES, { due: "25.00" });
    await forgetHome();
    await flush();
    expect(mockStore.size).toBe(0);
    expect(AsyncStorage.removeItem).toHaveBeenCalled();
  });

  it("another login's copy is deleted, not shown", async () => {
    mockStore.set("family.saved", JSON.stringify(snapshot(client(), "u1", DEC)));
    const c = empty();
    keepHome(c, "u2");
    await flush();
    expect(c.getQueryCache().getAll()).toHaveLength(0);
    expect(mockStore.size).toBe(0);
  });
});
