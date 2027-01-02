import { pickCopy } from "@/lib/i18n";

import { publishCopyBn } from "./publish.bn";

const periods = (n: number) => (n === 1 ? "1 period" : `${n} periods`);
const publishCopyEn = {
  title: "Publish the timetable",
  body: "Teachers see it from the day it starts. Until then nothing changes for them.",
  startsOn: "Starts on",
  confirm: "Publish",
  notYet: "Not yet",
  checking: "Checking…",
  saveFirst: "Your last changes aren't saved yet, so this can't be published. Check your internet and open this again.",
  noClashes: "No clashes",
  noClashesBody: "Every teacher is in one place at a time.",
  clashes: (n: number) => (n === 1 ? "1 clash to fix first" : `${n} clashes to fix first`),
  clashesBody: "A teacher can't be in two classes at once.",
  showClashes: "Show them",
  unstaffed: (n: number) => (n === 1 ? "1 period has no teacher" : `${n} periods have no teacher`),
  unstaffedBody: "You can publish now and choose teachers later.",
  empty: (n: number) => (n === 1 ? "1 empty period" : `${n} empty periods`),
  emptyBody: "They show as free. You can fill them later.",
  blank: (names: string, more: number) => (more ? `${names} and ${more} more have no timetable yet` : `No timetable yet for ${names}`),
  adds: (n: number) => `${n} added to Teaching`,
  addsBody: "They can then enter marks and homework for these classes.",
  teaches: (name: string, subject: string, cls: string) => `${name}: ${subject}, ${cls}`,
  left: "No periods any more",
  leftBody: "Do they still teach this class?",
  keep: "Yes, keep",
  end: "No, remove",
  idle: (n: number) => (n === 1 ? "1 teacher has a class but no periods" : `${n} classes with a teacher but no periods`),
  due: (n: number) => (n === 1 ? "1 teacher will be due at another time" : `${n} teachers will be due at another time`),
  dueBody: "For phone check-in. Staff times come from the timetable.",
  dueLine: (name: string, times: string) => `${name}: ${times}`,
  dueWas: (days: string, now: string, was: string) => `${days} ${now}, was ${was}`,
  more: (n: number) => `${n} more`,
  less: "Show fewer",
  published: (date: string) => `Published. It starts ${date}.`,
  publishedNow: "Published. Teachers can see it now.",
  waiting: (date: string) => `Already published, starts ${date}`,
  replaces: "Publishing for the same day or earlier replaces it.",
  cancelIt: "Cancel it",
  cancelled: "Cancelled. The one running now stays.",
  discard: "Undo all changes",
  discardAsk: "Go back to the published timetable? Every change since then is lost.",
  discardYes: "Yes, go back",
  discardNo: "Keep my changes",
  discarded: "Back to the published timetable",
  periods,
};

export type PublishCopy = typeof publishCopyEn;
export const publishCopy = pickCopy(publishCopyEn, publishCopyBn);
