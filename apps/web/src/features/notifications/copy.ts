/** Bell and inbox panel strings. Whole phrases; anything with a number is a function. */
import { pickCopy } from "@/lib/i18n";

import { notificationsCopyBn } from "./copy.bn";

const notificationsCopyEn = {
  title: "Notifications",
  open: (n: number) => (n > 0 ? `Notifications, ${n > 99 ? "99+" : n} unread` : "Notifications"),
  markAllRead: "Mark all read",
  loadMore: "Load more",
  empty: "You're all caught up.",
  failed: "Couldn't load notifications.",
  retry: "Try again",
  unread: "Unread",
  phoneOnly: "Open the mskool app to see this.",
  when: {
    justNow: "just now",
    minAgo: (n: number) => `${n} min ago`,
    hAgo: (n: number) => `${n} h ago`,
    yesterday: "yesterday",
  },
} as const;

export type NotificationsCopyEn = typeof notificationsCopyEn;

export const notificationsCopy = pickCopy(notificationsCopyEn, notificationsCopyBn);
