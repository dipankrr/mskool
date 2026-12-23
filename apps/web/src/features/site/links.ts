import { mobileDigits, whatsappLink } from "@repo/contracts/whatsapp";

/** A link as people think of it, not as it is stored. */
export type LinkKind = "inside" | "phone" | "whatsapp" | "email" | "web";

export function linkKind(href: string): LinkKind {
  if (/^tel:/i.test(href)) return "phone";
  if (/^mailto:/i.test(href)) return "email";
  if (/^https:\/\/wa\.me\//i.test(href)) return "whatsapp";
  if (/^https?:/i.test(href)) return "web";
  return "inside";
}

/** What to store for what was typed. Always a link the server accepts. */
export function linkValue(kind: LinkKind, typed: string): string {
  const v = typed.trim();
  if (kind === "phone") return `tel:${v.replace(/[^\d+]/g, "")}`;
  if (kind === "email") return `mailto:${v.replace(/\s/g, "")}`;
  if (kind === "whatsapp") {
    const mobile = mobileDigits(v);
    return mobile ? whatsappLink(mobile) : `https://wa.me/${v.replace(/\D/g, "")}`;
  }
  if (kind === "web") return /^https?:\/\//i.test(v) ? v : `https://${v.replace(/^[a-z]+:\/*/i, "").replace(/^\/+/, "")}`;
  return v;
}

/** The stored link back as it was typed. */
export function webAddress(kind: LinkKind, href: string): string {
  if (kind === "phone") return href.replace(/^tel:/i, "");
  if (kind === "email") return href.replace(/^mailto:/i, "");
  if (kind === "whatsapp") return href.replace(/^https:\/\/wa\.me\/(91(?=\d{10}$))?/i, "");
  if (kind === "web") return href === "https://" ? "" : href;
  return href;
}

/** A link that was started and never finished. */
export const isEmptyLink = (href: string) => /^(tel:|mailto:|https?:\/\/|https:\/\/wa\.me\/)$/i.test(href);

const VIDEO = /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/;
/** The 11-character id in a YouTube link, or in a bare id. */
export function videoId(raw: string): string | null {
  const value = raw.trim();
  return /^[A-Za-z0-9_-]{11}$/.test(value) ? value : (value.match(VIDEO)?.[1] ?? null);
}
