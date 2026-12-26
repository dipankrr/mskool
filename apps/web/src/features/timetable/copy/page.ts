import { pickCopy } from "@/lib/i18n";

import { pageCopyBn } from "./page.bn";

const pageCopyEn = {
  title: "Timetable",
  byClass: "By class",
  byTeacher: "By teacher",
  wholeSchool: "Whole school",
  cover: "Cover",
  timings: "School timings",
  print: "Print",
  undo: "Undo (Ctrl Z)",
  redo: "Redo (Ctrl Y)",
  publish: "Publish",
  publishChanges: "Publish changes",
  draft: "Draft · only the office sees it",
  liveSince: (date: string) => `Running since ${date}`,
  startsOn: (date: string) => `Starts ${date}`,
  notPublished: "Changes not published",
  saving: "Saving…",
  saved: "Saved",
  offline: "Not saved yet. Trying again…",
  stoppedTitle: "Your last changes were not saved",
  reload: "Reload",
  clashes: (n: number) => (n === 1 ? "1 clash" : `${n} clashes`),
  noClashes: "No clashes",
  onDate: "Showing",
  now: "Now",
  fromDate: (date: string) => `From ${date}`,
  noneTitle: "No timetable yet",
  noneBody: "It shows here once the office publishes it.",
  noSections: "Add classes and sections first. The timetable is made section by section.",
  goClasses: "Open Classes",
  failed: "The timetable didn't load.",
  retry: "Try again",
};

export type PageCopy = typeof pageCopyEn;
export const pageCopy = pickCopy(pageCopyEn, pageCopyBn);
