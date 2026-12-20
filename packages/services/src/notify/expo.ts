import { env } from "../env";

/**
 * Expo's push relay (free; 600 a second, 100 per request). Plain HTTPS, no
 * SDK: the two calls we need are small. Swapping to Firebase directly later
 * changes this file only.
 */

const SEND_URL = "https://exp.host/--/api/v2/push/send";
const RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";

export type ExpoMessage = {
  to: string;
  title: string;
  body: string;
  data: Record<string, string>;
  channelId: string;
  priority: "high";
  sound: "default";
};

export type ExpoTicket =
  | { status: "ok"; id: string }
  | { status: "error"; message?: string; details?: { error?: string } };

export type ExpoReceipt = { status: "ok" } | { status: "error"; message?: string; details?: { error?: string } };

function headers(): Record<string, string> {
  const h: Record<string, string> = {
    accept: "application/json",
    "accept-encoding": "gzip, deflate",
    "content-type": "application/json",
  };
  if (env.EXPO_ACCESS_TOKEN) h.authorization = `Bearer ${env.EXPO_ACCESS_TOKEN}`;
  return h;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Expo answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/** At most 100 messages. Tickets come back in the same order. */
export async function sendToExpo(messages: ExpoMessage[]): Promise<ExpoTicket[]> {
  if (messages.length === 0) return [];
  const out = await post<{ data: ExpoTicket[] }>(SEND_URL, messages);
  return out.data;
}

/** At most 1000 ticket ids. */
export async function expoReceipts(ids: string[]): Promise<Record<string, ExpoReceipt>> {
  if (ids.length === 0) return {};
  const out = await post<{ data: Record<string, ExpoReceipt> }>(RECEIPTS_URL, { ids });
  return out.data;
}

/** Expo's tokens look like ExponentPushToken[...]; anything else is refused at registration. */
export function isExpoToken(token: string): boolean {
  return /^Expo(nent)?PushToken\[[^\]]{10,200}\]$/.test(token);
}
