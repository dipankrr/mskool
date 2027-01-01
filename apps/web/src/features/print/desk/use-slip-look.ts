import type { FamilySlipLook } from "@repo/contracts";
import { useEffect, useState } from "react";

import { locale } from "@/lib/i18n";

const KEY = "mskool.print.familyCodes.look";
const SIZES = [4, 6, 8, 10, 12];

/** The last slip look on this browser. Slips start in the desk's own language. */
export function useSlipLook() {
  const [look, setLook] = useState<FamilySlipLook>({ language: locale, perSheet: 8, colour: false, features: true, list: true });
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<FamilySlipLook> | null;
      if (!saved) return;
      setLook((now) => ({
        language: saved.language === "bn" || saved.language === "en" ? saved.language : now.language,
        perSheet: saved.perSheet && SIZES.includes(saved.perSheet) ? saved.perSheet : now.perSheet,
        colour: saved.colour ?? now.colour,
        features: saved.features ?? now.features,
        list: saved.list ?? now.list,
        paper: saved.paper === "thermal_58" || saved.paper === "thermal_80" ? saved.paper : undefined,
      }));
    } catch {
      // Unreadable or blocked storage: the defaults stand.
    }
  }, []);
  const change = (next: Partial<FamilySlipLook>) => {
    const all = { ...look, ...next };
    setLook(all);
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      // Not remembered, still used.
    }
  };
  return [look, change] as const;
}
