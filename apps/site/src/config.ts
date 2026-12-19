// Site-wide settings that are still open. Fill these in before launch.

/** WhatsApp number in international form, digits only (e.g. "9198XXXXXXXX"). Empty = links stay inert. */
export const WHATSAPP_NUMBER = "919735868805";

/** Public address of the site, used for canonical and language links. */
export const SITE_URL = "https://mskool.in";

export function whatsappHref(text?: string): string {
  if (!WHATSAPP_NUMBER) return "#apply";
  const q = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${WHATSAPP_NUMBER}${q}`;
}

/**
 * Company details shown on the legal and support pages. Empty values show as a visible
 * "[to be added]" marker on the page, so fill every one before launch and before
 * submitting the apps to Play Store or App Store.
 */
export const COMPANY = {
  brand: "mSkool",
  /** Registered name of the business, e.g. "Example EdTech Private Limited" or the proprietor's name. */
  legalName: "",
  /** Registered postal address (payment gateways and Play Store ask for it). */
  address: "",
  /** City whose courts handle disputes, e.g. "Kolkata, West Bengal". */
  jurisdiction: "",
  supportEmail: "support@mskool.in",
  privacyEmail: "privacy@mskool.in",
  /** Grievance Officer under the IT Rules 2011 and the DPDP Act 2023. */
  grievanceName: "",
  grievanceEmail: "grievance@mskool.in",
  /** Support hours shown on the support page. */
  hours: "Monday to Saturday, 10 am to 6 pm IST",
  /** Date the legal pages were last changed (YYYY-MM-DD). */
  legalUpdated: "2026-12-19",
};
