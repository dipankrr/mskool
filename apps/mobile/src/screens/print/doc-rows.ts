import { router } from "expo-router";

import { printCopy as c } from "../../lib/print-copy";
import { colors } from "../../theme/brand-admin";
import type { DocRow } from "./sheets";

export type PrintDoc = "admit" | "id" | "report" | "slip";

/**
 * The "What to print" menu (ADR-077). Admit cards and ID cards print on this
 * screen; the fee documents open the screens that already print them.
 */
export function docRows({
  has,
  closeSheet,
  onSwitch,
}: {
  has: (permission: string) => boolean;
  closeSheet: () => void;
  onSwitch: (doc: PrintDoc) => void;
}): DocRow[] {
  const go = (run: () => void) => () => {
    closeSheet();
    run();
  };
  const out: DocRow[] = [];
  // Slips are about the student, not one exam: first under Students (ADR-083).
  if (has("student:update")) {
    out.push({ key: "slip", label: c.docs.slips, meta: c.docs.slipsMeta, icon: "profileCard", hue: { fg: "#6941C6", bg: "#F4EBFF" }, group: "students", onPress: go(() => onSwitch("slip")) });
  }
  out.push(
    { key: "admit", label: c.docs.admit, meta: c.docs.admitMeta, icon: "admitCard", hue: colors.area.exams, group: "students", onPress: go(() => onSwitch("admit")) },
  );
  if (has("id_card:print")) {
    out.push({ key: "id", label: c.docs.idCards, meta: c.docs.idCardsMeta, icon: "profileCard", hue: { fg: "#1D58B8", bg: "#EAF2FF" }, group: "students", onPress: go(() => onSwitch("id")) });
  }
  if (has("report_card:read")) {
    out.push({ key: "report", label: c.docs.reportCards, meta: c.docs.reportCardsMeta, icon: "reportCard", hue: { fg: "#6D3FC0", bg: "#F1EAFE" }, group: "students", onPress: go(() => onSwitch("report")) });
  }
  if (has("fee_report:read")) {
    out.push(
      { key: "notices", label: c.docs.notices, meta: c.docs.noticesMeta, icon: "dueNotice", hue: colors.tone.caution, group: "fees", onPress: go(() => router.push("/fees")) },
      { key: "owes", label: c.docs.whoOwes, meta: c.docs.whoOwesMeta, icon: "ledger", hue: colors.tone.caution, group: "fees", onPress: go(() => router.push("/fees")) },
      { key: "nodues", label: c.docs.noDues, meta: c.docs.noDuesMeta, icon: "grade", hue: colors.tone.positive, group: "fees", onPress: go(() => router.push("/fees")) },
    );
  }
  return out;
}
