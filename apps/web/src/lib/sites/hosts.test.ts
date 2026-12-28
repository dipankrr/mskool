import { describe, expect, it } from "vitest";

import { RESERVED_SITE_SLUGS } from "@repo/contracts/site-hosts";

import { RESERVED, schoolHost } from "./host-rewrites.mjs";
import { siteOrigin } from "./hosts";

/** As Next compares a `has: host` rule: lower case, no port, the whole name. */
const slugFromHost = (host: string) =>
  host.toLowerCase().split(":")[0]!.match(new RegExp(`^${schoolHost("mskool.in")}$`))?.groups?.slug ?? null;

describe("schoolHost", () => {
  it("reads a school's slug from its host", () => {
    expect(slugFromHost("ujjwal.mskool.in")).toBe("ujjwal");
    expect(slugFromHost("Demo-Trust.mskool.in:443")).toBe("demo-trust");
    expect(slugFromHost("ujjwal.localhost:3000")).toBe("ujjwal");
  });
  it("leaves our own hosts alone", () => {
    for (const h of ["web.mskool.in", "app.mskool.in", "api.mskool.in", "www.mskool.in", "mskool.in", "localhost:3000", "127.0.0.1"]) {
      expect(slugFromHost(h)).toBeNull();
    }
  });
  it("reserves the same names as the API", () => {
    expect([...RESERVED].sort()).toEqual([...RESERVED_SITE_SLUGS].sort());
    expect(slugFromHost("webster.mskool.in")).toBe("webster");
  });
  it("ignores deeper names, other domains and look-alikes", () => {
    for (const h of ["a.b.mskool.in", "ujjwal.example.com", "ujjwal.notmskool.in", "mskool.in.evil.com", ""]) {
      expect(slugFromHost(h)).toBeNull();
    }
  });
});

it("gives a too-long slug an address that still works", () => {
  expect(siteOrigin("ujjwal")).toBe("https://ujjwal.mskool.in");
  expect(siteOrigin("a".repeat(70))).toBe(`https://web.mskool.in/sites/${"a".repeat(70)}`);
});
