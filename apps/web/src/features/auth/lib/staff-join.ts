/**
 * Staff sign-in on the web (ADR-068), the same two public routes the phone
 * app uses (apps/mobile/src/lib/staff-sign-in.ts). Phone first; the server
 * answers `password` (has joined) or `code` (everyone else, unknown numbers
 * too). Joining sets the password with the office's 6-digit code, and the
 * same path re-sets a forgotten one. The login's username is `staff.` + the
 * 10 digits, added here so nobody ever types it.
 *
 * The routes reach the API through the `/api/*` rewrite in next.config.
 */

export type StaffSecondStep = "password" | "code";
export type StaffState = StaffSecondStep | "paused" | "tooMany" | "network";
export type JoinFailure = "mismatch" | "tooMany" | "network" | "password";

export const STAFF_MIN_PASSWORD = 8;

export function staffUsername(digits: string): string {
  return `staff.${digits}`;
}

/** The last 10 digits of whatever was typed (+91, spaces and dashes dropped). */
export function phoneDigits(value: string): string {
  return value.replace(/\D/g, "").slice(-10);
}

/** 98765 43210 */
export function formatPhone(digits: string): string {
  return digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
}

function post(path: string, body: unknown) {
  return fetch(`/api${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Which second step this phone gets; fails closed to `code`. */
export async function staffAccountState(digits: string): Promise<StaffState> {
  try {
    const res = await post("/staff/account-status", { phone: digits });
    if (res.status === 429) return "tooMany";
    const body = (await res.json().catch(() => ({}))) as { state?: string };
    if (body.state === "paused") return "paused";
    return body.state === "password" ? "password" : "code";
  } catch {
    return "network";
  }
}

/** Phone + code + new password. On success the caller signs in with it. */
export async function joinWithCode(input: {
  phone: string;
  code: string;
  password: string;
}): Promise<{ ok: true; firstJoin: boolean } | { ok: false; reason: JoinFailure }> {
  try {
    const res = await post("/staff/join", input);
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { firstJoin?: boolean };
      return { ok: true, firstJoin: body.firstJoin === true };
    }
    if (res.status === 429) return { ok: false, reason: "tooMany" };
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (body.error && /characters/.test(body.error)) return { ok: false, reason: "password" };
    return { ok: false, reason: "mismatch" };
  } catch {
    return { ok: false, reason: "network" };
  }
}
