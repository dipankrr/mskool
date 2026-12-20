import type { RelativeTime } from "./push-data";
import { formatReadableDate } from "./format";

/** Staff copy for the bell, the inbox and the push prompt (plan: .kilo/plans/2026-11-09-notifications.md). */
export const notificationsCopy = {
  bell: "Notifications",
  bellCount: (n: number) => `Notifications, ${n} unread`,
  title: "Notifications",
  markAllRead: "Mark all read",
  markAllFailed: "Couldn't mark them read. Try again.",
  emptyTitle: "You're all caught up",
  emptyBody: "Questions from families and handed-in work show up here.",
  unread: "Unread",
  loadMore: "Show older",
  off: {
    title: "Notifications are off",
    body: "Turn them on in phone settings to hear when families ask a question or hand in work.",
    action: "Open settings",
  },
  prompt: {
    title: "Turn on notifications",
    body: "Hear when a family asks a question or a student hands in work.",
    turnOn: "Turn on",
    notNow: "Not now",
  },
  ago(r: RelativeTime): string {
    switch (r.kind) {
      case "now":
        return "Just now";
      case "minutes":
        return `${r.count} min ago`;
      case "hours":
        return `${r.count} hr ago`;
      case "yesterday":
        return "Yesterday";
      case "date":
        return formatReadableDate(r.day);
    }
  },
};
