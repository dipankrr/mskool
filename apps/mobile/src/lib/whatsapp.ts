import { Linking } from "react-native";

import { whatsappLink } from "@repo/contracts/whatsapp";

import { Alert } from "./alert";

/**
 * WhatsApp to a parent (ADR-096): opens the staff member's own WhatsApp on
 * the parent's chat with the text filled in. mskool sends nothing. The text is
 * the branch's own (`useParentMessages`, ADR-102).
 */

export const WHATSAPP_GREEN = "#1DA851";

export const whatsappCopy = {
  label: (name: string) => (name ? `WhatsApp ${name}` : "WhatsApp the parent"),
  failed: "WhatsApp didn't open. Is it installed on this phone?",
  families: "WhatsApp families",
  absentFamilies: "WhatsApp absent families",
  receipt: "WhatsApp receipt",
  result: "WhatsApp result",
  tellFamily: "WhatsApp the family",
  open: "Open chat",
  openedOne: "Opened",
  opened: (done: number, all: number) => `${done} of ${all} opened`,
  oneAtATime: "WhatsApp opens one chat at a time. Send, come back, and open the next.",
  /** The class's earlier payments are still being added, so its amounts aren't final (ADR-113). */
  feesNotFinal: "Earlier payments are still being added for this class, so don't ask yet",
  noNumber: "No WhatsApp number saved",
  done: "Done",
};

/** Their own WhatsApp with the text ready: they pick the group and press Send. */
export function shareOnWhatsapp(text: string): void {
  Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`).catch(() => Alert.alert(whatsappCopy.failed));
}

export function openWhatsapp(digits: string, text?: string): void {
  Linking.openURL(whatsappLink(digits, text)).catch(() => Alert.alert(whatsappCopy.failed));
}
