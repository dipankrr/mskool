import { describe, expect, it } from "vitest";

import { stuckOn } from "./platform-stuck";
import { SETUP_STEPS } from "./setup-steps";

type State = "done" | "next" | "todo" | "wait" | "def" | "skip";
const school = (open: Record<string, State>) =>
  SETUP_STEPS.map((s) => ({ key: s.key, state: open[s.key] ?? ("done" as State), fact: "", optional: false, later: false }));

describe("where a school is stuck", () => {
  it("is the step others wait for, not the first one left open", () => {
    const at = stuckOn(school({ "school.details": "next", "session.terms": "todo", "fees.heads": "todo", "fees.plans": "wait", "fees.billing": "wait" }));
    expect(at).toMatchObject({ key: "fees.heads", title: "Fee types", holdsUp: 2 });
  });
  it("follows the list when nothing waits, and leaves the address for last", () => {
    expect(stuckOn(school({ "school.details": "next", "session.terms": "todo", "session.calendar": "todo" }))?.key).toBe("session.terms");
    expect(stuckOn(school({ "school.details": "next" }))?.key).toBe("school.details");
  });
  it("is nothing for a school that has finished, skipped steps included", () => {
    expect(stuckOn(school({ "golive.families": "skip", "fees.settings": "def" }))).toBeNull();
  });
});
