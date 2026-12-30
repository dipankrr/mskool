import type { NoticeState } from "@repo/contracts";

import type { Tone } from "../../theme/brand-admin";

/** A sent notice needs no pill: that is what a notice is. */
export const STATE_TONE: Partial<Record<NoticeState, Tone>> = {
  waiting: "caution",
  returned: "critical",
  scheduled: "neutral",
  taken_back: "neutral",
};
