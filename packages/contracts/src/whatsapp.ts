/**
 * WhatsApp click-to-chat (ADR-096). No WhatsApp API: a link opens the staff
 * member's own WhatsApp with the parent's chat and the text filled in, and the
 * staff member presses Send. No imports, so web and phone both run it
 * ("@repo/contracts/whatsapp").
 */

/** The ten digits of an Indian mobile number, or null (landline, too short, foreign). */
export function mobileDigits(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

/**
 * The number to WhatsApp a parent on: their own WhatsApp number when one is
 * kept, else their phone. Null when neither is an Indian mobile.
 */
export function whatsappDigits(parent: {
  phone: string | null | undefined;
  whatsappPhone?: string | null | undefined;
}): string | null {
  return mobileDigits(parent.whatsappPhone) ?? mobileDigits(parent.phone);
}

/**
 * A wa.me link for those digits. Works on a phone (opens the WhatsApp app) and
 * on a computer (opens WhatsApp Desktop or WhatsApp Web).
 */
export function whatsappLink(digits: string, text?: string): string {
  const base = `https://wa.me/91${digits}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
