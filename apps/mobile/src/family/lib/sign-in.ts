import { env } from "../../env";
import { isApiReply, watched } from "../../lib/connection";
import { withTimeout } from "../../lib/with-timeout";

/**
 * The family sign-in flow (ADR-097, global phone identity per ADR-037), as
 * pure helpers plus the two public endpoints. The server decides the second
 * step from the phone alone and refuses every miss with one answer, so
 * nothing here tells which part was wrong.
 */

export type SecondStep = "password" | "code";

/** The last 10 digits of whatever was typed (+91, spaces, dashes allowed). */
export function phoneDigits(value: string): string {
  return value.replace(/\D/g, "").slice(-10);
}

export function isPhone(value: string): boolean {
  return /^\d{10}$/.test(phoneDigits(value));
}

/** "98765 43210" for display. */
export function formatPhone(digits: string): string {
  return digits.length === 10 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
}

/** The six digits of a typed or pasted code ("123 456" too), at most six. */
export function codeDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, 6);
}

export const MIN_PASSWORD = 8;

/** Why a join failed, for the screen to word. */
export type JoinFailure = "mismatch" | "tooMany" | "network" | "password";

async function post(path: string, body: unknown, signal: AbortSignal) {
  return watched(
    fetch(`${env.EXPO_PUBLIC_API_URL}/api${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    }),
  );
}

/**
 * Which second step this phone gets. Fails closed to `code`, as the server
 * does: an unknown number looks exactly like a first-time one.
 */
export async function accountStatus(phone: string): Promise<SecondStep | "tooMany" | "network"> {
  try {
    const res = await withTimeout((signal) => post("/portal/account-status", { phone }, signal));
    if (res.status === 429) return "tooMany";
    if (!isApiReply(res) || res.status >= 500) return "network";
    const body = (await res.json().catch(() => ({}))) as { state?: string };
    return body.state === "password" ? "password" : "code";
  } catch {
    return "network";
  }
}

/** First join and forgotten password are the same call: the code sets the password. */
export async function join(input: {
  phone: string;
  code: string;
  password: string;
}): Promise<{ ok: true } | { ok: false; reason: JoinFailure }> {
  try {
    const res = await withTimeout((signal) => post("/portal/join", input, signal));
    if (res.ok) return { ok: true };
    if (res.status === 429) return { ok: false, reason: "tooMany" };
    if (!isApiReply(res) || res.status >= 500) return { ok: false, reason: "network" };
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    // The server's only other refusal is the password length rule.
    if (body.error && /characters/.test(body.error)) return { ok: false, reason: "password" };
    return { ok: false, reason: "mismatch" };
  } catch {
    return { ok: false, reason: "network" };
  }
}
