import type { Translation } from "@/lib/i18n";

import type { NotificationsCopyEn } from "./copy";

/** Bangla bell strings. Wording rules: docs/design/web/bangla-copy.md. */
export const notificationsCopyBn: Translation<NotificationsCopyEn> = {
  title: "নোটিফিকেশন",
  open: (n: number) => (n > 0 ? `নোটিফিকেশন, ${n > 99 ? "99+" : n} টি পড়া হয়নি` : "নোটিফিকেশন"),
  markAllRead: "সব পড়া হয়েছে",
  loadMore: "আরও দেখুন",
  empty: "নতুন কিছু নেই।",
  failed: "নোটিফিকেশন লোড হয়নি।",
  retry: "আবার চেষ্টা করুন",
  unread: "পড়া হয়নি",
  phoneOnly: "এটা দেখতে mskool অ্যাপ খুলুন।",
  when: {
    justNow: "এইমাত্র",
    minAgo: (n: number) => `${n} মিনিট আগে`,
    hAgo: (n: number) => `${n} ঘণ্টা আগে`,
    yesterday: "গতকাল",
  },
};
