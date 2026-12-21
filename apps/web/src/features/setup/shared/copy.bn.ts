import type { Translation } from "@/lib/i18n";

import type { SetupFlowCopyEn } from "./copy";

/** Bangla setup-flow strings. Wording rules: docs/design/web/bangla-copy.md. */
export const setupFlowCopyBn: Translation<SetupFlowCopyEn> = {
  messageUs: "আটকে গেছেন? আমাদের মেসেজ করুন",
  leave: "পরে শেষ করব",
  messageUsHref: "mailto:support@mskool.in?subject=School%20setup",

  steps: {
    title: "চলুন, আপনার স্কুল রেডি করি",
    lead: "কয়েকটা প্রশ্ন, মোটামুটি 10 মিনিট। বাকিটা পরে নিজের সময়মতো সেটআপ পেজ থেকে করবেন।",
    labels: ["এখন আপনি কোথায়", "আপনার স্কুল কেমন", "ড্রাফট মিলিয়ে নিন"],
    done: "হয়ে গেছে",
  },

  noSession: {
    title: "আগে সেশন তৈরি করুন",
    body: "সেটআপের প্রশ্নগুলো চালু সেশন নিয়ে: কবে শুরু হয়েছে আর আপনি কবে যোগ দিলেন। সেশন অ্যাড করে এখানে ফিরে আসুন।",
    action: "সেশন-এ যান",
  },
  loadError: "আপনার সেটআপ লোড হয়নি।",
  retry: "আবার চেষ্টা করুন",
};
