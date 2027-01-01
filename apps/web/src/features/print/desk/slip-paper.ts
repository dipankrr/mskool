import type { AdmissionSlipLayout } from "@repo/contracts";
import { useEffect, useState } from "react";

const KEY = "mskool.slip.paper.v1";

/** The admission slip's paper, remembered on this computer: a desk has one printer. */
export const SLIP_PAPERS = ["a4", "thermal_58", "thermal_80"] as const;
export type SlipPaper = (typeof SLIP_PAPERS)[number];

export const paperOf = (layout: AdmissionSlipLayout): SlipPaper => (layout === "two" || layout === "one" ? "a4" : layout);

export function useSlipPaper(): [SlipPaper, (paper: SlipPaper) => void] {
  const [paper, setPaper] = useState<SlipPaper>("a4");
  useEffect(() => {
    try {
      const saved = SLIP_PAPERS.find((one) => one === localStorage.getItem(KEY));
      if (saved) setPaper(saved);
    } catch {
      /* A browser that stores nothing starts on A4. */
    }
  }, []);
  return [
    paper,
    (next) => {
      setPaper(next);
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* ignore */
      }
    },
  ];
}
