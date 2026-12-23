import { describe, expect, it } from "vitest";

import { siteOrigin, slugFromHost } from "./hosts";

describe("slugFromHost", () => {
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
  it("ignores deeper names, other domains and look-alikes", () => {
    for (const h of ["a.b.mskool.in", "ujjwal.example.com", "ujjwal.notmskool.in", "mskool.in.evil.com", "", null]) {
      expect(slugFromHost(h)).toBeNull();
    }
  });
});

it("gives a too-long slug an address that still works", () => {
  expect(siteOrigin("ujjwal")).toBe("https://ujjwal.mskool.in");
  expect(siteOrigin("a".repeat(70))).toBe(`https://web.mskool.in/sites/${"a".repeat(70)}`);
});
