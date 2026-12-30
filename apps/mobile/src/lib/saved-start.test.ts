import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient } from "@tanstack/react-query";

import { forgetStart, keepStart, putBack, snapshot } from "./saved-start";

const mockStore = new Map<string, string>();
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  removeItem: jest.fn(async (k: string) => void mockStore.delete(k)),
}));

jest.mock("expo-updates", () => ({ updateId: "b1", runtimeVersion: "r1" }));

const ME = [["me", "get"], { type: "query" }];
const KIDS = [["portal", "children", "list"], { type: "query" }];
const FEES = [["portalFees", "summary"], { input: { studentId: "s1" }, type: "query" }];
const OTHER = [["portalHomework", "get"], { input: { studentId: "s1" }, type: "query" }];
const YEARS = [["academic", "year", "list"], { input: { schoolId: "b1" }, type: "query" }];
const teacher = { user: { id: "u1" }, memberships: [{ permissions: ["student:read"] }], portal: null };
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
  await forgetStart();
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

  it("keeps only who and the sessions for staff, even staff with a child here", () => {
    for (const me of [teacher, { ...teacher, portal: { studentIds: ["s1"] } }]) {
      const from = client(me);
      from.setQueryData(YEARS, [{ id: "y1" }]);
      const to = empty();
      expect(putBack(to, JSON.stringify(snapshot(from, "u1", DEC)), "u1", new Date(2027, 0, 1))).toBe(true);
      expect(to.getQueryData(ME)).toEqual(me);
      expect(to.getQueryData(YEARS)).toEqual([{ id: "y1" }]);
      expect(to.getQueryCache().getAll()).toHaveLength(2);
    }
  });

  it("keeps nothing with no access, a password to set, or another login", () => {
    expect(snapshot(client({ ...teacher, memberships: [] }), "u1", DEC)).toBeNull();
    expect(snapshot(client({ ...teacher, user: { id: "u1", mustChangePassword: true } }), "u1", DEC)).toBeNull();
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
    // Kept by another build of the app.
    expect(putBack(to, raw().replace('"build":"b1"', '"build":"b0"'), "u1", DEC)).toBe(false);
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
    const stop = keepStart(first, "u1");
    await flush();
    first.setQueryData(FEES, { due: "50.00" });
    await flush();
    expect(mockStore.size).toBe(1);
    stop();

    const next = empty();
    keepStart(next, "u1");
    await flush();
    expect(next.getQueryData(FEES)).toEqual({ due: "50.00" });
  });

  it("signing out deletes it, and a write still waiting never lands", async () => {
    const c = client();
    keepStart(c, "u1");
    await flush();
    c.setQueryData(FEES, { due: "50.00" });
    await flush();
    c.setQueryData(FEES, { due: "25.00" });
    await forgetStart();
    await flush();
    expect(mockStore.size).toBe(0);
    expect(AsyncStorage.removeItem).toHaveBeenCalled();
  });

  it("access taken away deletes it, so the next launch does not open on it", async () => {
    const c = client(teacher);
    keepStart(c, "u1");
    await flush();
    c.setQueryData(ME, { ...teacher, memberships: [{ permissions: [] }] });
    await flush();
    expect(mockStore.size).toBe(1);
    c.setQueryData(ME, { ...teacher, memberships: [] });
    await flush();
    expect(mockStore.size).toBe(0);
  });

  it("another login's copy is deleted, not shown", async () => {
    mockStore.set("family.saved", JSON.stringify(snapshot(client(), "u1", DEC)));
    const c = empty();
    keepStart(c, "u2");
    await flush();
    expect(c.getQueryCache().getAll()).toHaveLength(0);
    expect(mockStore.size).toBe(0);
  });
});
