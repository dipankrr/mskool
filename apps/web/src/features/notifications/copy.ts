/** Bell and inbox panel strings. Whole phrases; anything with a number is a function. */
export const notificationsCopy = {
  title: "Notifications",
  open: (n: number) => (n > 0 ? `Notifications, ${n > 99 ? "99+" : n} unread` : "Notifications"),
  markAllRead: "Mark all read",
  loadMore: "Load more",
  empty: "You're all caught up.",
  failed: "Couldn't load notifications.",
  retry: "Try again",
  unread: "Unread",
  phoneOnly: "Open the mskool app to see this.",
} as const;
