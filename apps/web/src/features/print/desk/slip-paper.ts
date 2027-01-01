import type { AdmissionSlipFees, AdmissionSlipLayout } from "@repo/contracts";
import { useEffect, useState } from "react";

/** A choice remembered on this computer. A browser that stores nothing starts on the first one. */
function useKept<T extends string>(key: string, all: readonly T[], first: T): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(first);
  useEffect(() => {
    try {
      const saved = all.find((one) => one === localStorage.getItem(key));
      if (saved) setValue(saved);
    } catch {
      /* ignore */
    }
  }, [key, all]);
  return [
    value,
    (next) => {
      setValue(next);
      try {
        localStorage.setItem(key, next);
      } catch {
        /* ignore */
      }
    },
  ];
}

/** The admission slip's paper: a desk has one printer. */
export const SLIP_PAPERS = ["a4", "thermal_58", "thermal_80"] as const;
export type SlipPaper = (typeof SLIP_PAPERS)[number];

export const paperOf = (layout: AdmissionSlipLayout): SlipPaper => (layout === "two" || layout === "one" ? "a4" : layout);

export const useSlipPaper = () => useKept<SlipPaper>("mskool.slip.paper.v1", SLIP_PAPERS, "a4");

/** What the slip says about fees: a school prints them all the same way. */
export const SLIP_FEES = ["admission_only", "admission", "instalments", "none"] as const satisfies readonly AdmissionSlipFees[];

const OFF_ON = ["off", "on"] as const;

/** "Admission fees only" with the first month's fees as well. */
export function useSlipFirstMonth(): [boolean, (on: boolean) => void] {
  const [kept, keep] = useKept("mskool.slip.first-month.v1", OFF_ON, "off");
  return [kept === "on", (on) => keep(on ? "on" : "off")];
}

export const useSlipFees = () => useKept<AdmissionSlipFees>("mskool.slip.fees.v1", SLIP_FEES, "admission");
