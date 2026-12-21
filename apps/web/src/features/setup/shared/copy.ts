/**
 * Words shared by the full-screen setup steps (ADR-087): first login, what the
 * school looks like, and the draft. Mockup: docs/design/web/prototype/setup-v4.html,
 * frames "start", "school" and "draft".
 */
import { pickCopy } from "@/lib/i18n";

import { setupFlowCopyBn } from "./copy.bn";

const setupFlowCopyEn = {
  messageUs: "Stuck? Message us",
  leave: "Finish later",
  messageUsHref: "mailto:support@mskool.in?subject=School%20setup",

  steps: {
    title: "Let's get your school ready",
    lead: "A few questions, about 10 minutes. The rest you do at your own pace from the Setup page.",
    labels: ["Where you are now", "What your school looks like", "Check the draft"],
    done: "Done",
  },

  noSession: {
    title: "Create your session first",
    body: "The setup questions are about your running session: when it started and when you joined. Add the session, then come back here.",
    action: "Go to Sessions",
  },
  loadError: "Couldn't load your setup.",
  retry: "Try again",
} as const;

export type SetupFlowCopyEn = typeof setupFlowCopyEn;

export const setupFlowCopy = pickCopy(setupFlowCopyEn, setupFlowCopyBn);
