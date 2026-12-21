jest.mock("../../env", () => ({ env: { EXPO_PUBLIC_API_URL: "http://api.test" } }));

import { codeDigits, formatPhone, isPhone, phoneDigits } from "./sign-in";

describe("family sign-in helpers", () => {
  it("keeps the last 10 digits of a typed phone", () => {
    expect(phoneDigits("+91 98765-43210")).toBe("9876543210");
    expect(isPhone("98765 43210")).toBe(true);
    expect(isPhone("98765")).toBe(false);
    expect(formatPhone("9876543210")).toBe("98765 43210");
  });

  it("keeps the six digits of a typed or pasted code", () => {
    expect(codeDigits("123 456")).toBe("123456");
    expect(codeDigits("Code: 042-917")).toBe("042917");
    expect(codeDigits("1234567")).toBe("123456");
  });
});
