import { Linking } from "react-native";

import { whatsappLink } from "@repo/contracts/whatsapp";

import { Alert } from "./alert";

/**
 * WhatsApp to a parent (ADR-096): opens the staff member's own WhatsApp on
 * the parent's chat with the text filled in. mskool sends nothing.
 */

export const whatsappCopy = {
  label: (name: string) => (name ? `WhatsApp ${name}` : "WhatsApp the parent"),
  failed: "WhatsApp didn't open. Is it installed on this phone?",
  dues: (p: { parent: string; student: string; school: string; amount: string; since: string | null }) =>
    `Namaste${p.parent ? ` ${p.parent}` : ""},\nA reminder from ${p.school}: ${p.student}'s fees of ${p.amount} are due${p.since ? ` (since ${p.since})` : ""}. Please pay at the school office or tell us if you have already paid.\nThank you.`,
  absent: (p: { parent: string; student: string; school: string; date: string; days: number | null }) =>
    `Namaste${p.parent ? ` ${p.parent}` : ""},\n${p.student} is absent from ${p.school} today, ${p.date}${p.days && p.days > 1 ? ` (${p.days} days in a row)` : ""}. Please let the class teacher know the reason.\nThank you.`,
  hello: (p: { parent: string; student: string; school: string }) =>
    `Namaste${p.parent ? ` ${p.parent}` : ""},\nThis is ${p.school}, about ${p.student}.\n`,
};

export function openWhatsapp(digits: string, text?: string): void {
  Linking.openURL(whatsappLink(digits, text)).catch(() => Alert.alert(whatsappCopy.failed));
}
