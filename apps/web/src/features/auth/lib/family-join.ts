import type { JoinFailure, StaffSecondStep } from "./staff-join";
import { isApiReply, watched } from "@/lib/connection";

/**
 * Family sign-in on the web (ADR-097), the same two public routes the phone
 * app uses (apps/mobile/src/family/lib/sign-in.ts). Phone first; the server
 * answers `password` (has joined) or `code` (everyone else, unknown numbers
 * too). Joining sets the password with the 6-digit code the school sent,
 * and the same path re-sets a forgotten one. The username is the 10 digits.
 */

function post(path: string, body: unknown) {
  return watched(
    fetch(`/api${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

/** Which second step this phone gets; fails closed to `code`. */
export async function familyAccountState(digits: string): Promise<StaffSecondStep | "tooMany" | "network"> {
  try {
    const res = await post("/portal/account-status", { phone: digits });
    if (res.status === 429) return "tooMany";
    if (!isApiReply(res) || res.status >= 500) return "network";
    const body = (await res.json().catch(() => ({}))) as { state?: string };
    return body.state === "password" ? "password" : "code";
  } catch {
    return "network";
  }
}

/** Phone + code + new password. On success the caller signs in with it. */
export async function familyJoinWithCode(input: {
  phone: string;
  code: string;
  password: string;
}): Promise<{ ok: true; firstJoin: boolean } | { ok: false; reason: JoinFailure }> {
  try {
    const res = await post("/portal/join", input);
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { firstJoin?: boolean };
      return { ok: true, firstJoin: body.firstJoin === true };
    }
    if (res.status === 429) return { ok: false, reason: "tooMany" };
    if (!isApiReply(res) || res.status >= 500) return { ok: false, reason: "network" };
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (body.error && /characters/.test(body.error)) return { ok: false, reason: "password" };
    return { ok: false, reason: "mismatch" };
  } catch {
    return { ok: false, reason: "network" };
  }
}
