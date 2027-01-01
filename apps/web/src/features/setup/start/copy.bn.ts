import type { Translation } from "@/lib/i18n";

import type { StartCopyEn } from "./copy";

/** Bangla first-login setup strings. Wording rules: docs/design/web/bangla-copy.md. */
export const startCopyBn: Translation<StartCopyEn> = {
  steps: {
    after: "যেকোনো সময় বেরিয়ে যেতে পারেন। কিছুই সেভ হবে না, যতক্ষণ না",
    afterEnd: " চাপছেন।",
  },

  title: "আপনার স্কুল এখন কোথায় আছে?",
  lead: "বেশিরভাগ স্কুল সেশনের মাঝপথে আসে, তাতে কোনো অসুবিধা নেই। আপনার উত্তর দেখে ঠিক হবে কোন ধাপগুলো দেখবেন।",

  session: {
    heading: "আপনার সেশন",
    which: "কোন সেশনের জন্য সেট করছেন?",
    whichHint: "mskool-এ যে সেশনটা আগে চালাবেন সেটা বাছুন। তারিখ পরে বদলানো যাবে।",
    span: (from: string, to: string) => `${from} থেকে ${to}`,
    name: "সেশন",
    nameHint: "রিপোর্ট কার্ড আর রসিদে যেমন দেখাবে।",
    running: "সেশন",
    starts: "সেশন শুরু",
    ends: "সেশন শেষ",
    endsEarly: "সেশন শুরুর আগেই শেষ হচ্ছে। তারিখগুলো দেখে নিন।",
    change: "বদলান",
    firstDay: "mskool-এ প্রথম দিন",
    firstDayHint: "আজ, যদি না পরে শুরু করেন।",
    pickDay: "mskool-এ আপনার প্রথম দিন বেছে নিন",
  },

  money: {
    heading: "mskool-এর আগের টাকা",
    owe: "গত সেশনের কোনো টাকা কি কোনো পরিবারের এখনও বাকি আছে?",
    oweHint: (start: string) => `শুধু ${start}-এর আগের বাকি। এই সেশনের আগের মাসগুলো পরে ফি-র শিটে আসবে। জানা নেই? হ্যাঁ বাছুন।`,
    oweHintStart: (start: string) => `শুধু ${start}-এর আগের বাকি। জানা নেই? হ্যাঁ বাছুন।`,
    collected: (session: string) => `${session}-এর কোনো ফি কি আগেই নেওয়া হয়ে গেছে?`,
    collectedHint: (month: string) => `অনেক স্কুল সেশন শুরুর আগে, ${month} মাসেই ভর্তি আর বার্ষিক ফি নিয়ে নেয়`,
  },

  gap: {
    heading: (day: string) => `${day}-এর আগে`,
    days: (n: number) => `মোটামুটি ${n} দিন স্কুল খোলা`,
    attendance: "এ পর্যন্ত হাজিরা",
    attendanceHint: "কাগজের রেজিস্টার থেকে: প্রতিটা দিন, বা শুধু প্রতি মাসের মোট",
    attendanceOptions: { import: "রেজিস্টার ইমপোর্ট", totals: "শুধু মোট", leave: "বাদ দিন", later: "পরে ঠিক করব" },
    importNote: "রেজিস্টারের পেজের ছবি তুলুন, নিজের চ্যাটবটকে পড়তে বলুন, তার উত্তর রেজিস্টারে পেস্ট করুন, একবারে একটা সেকশনের এক মাস। সেভের আগে আপনি দেখে নেবেন।",
    totalsNote: "প্রত্যেক স্টুডেন্ট মাসে কত দিন প্রেজেন্ট ছিল লিখুন। কোন দিনগুলো অ্যাবসেন্ট, mskool বেছে নেবে আর “মোট থেকে ভরা” লেবেল দেবে।",
    leaveNote: (day: string) => `হাজিরা শুরু ${day} থেকে। আগের দিনগুলো কারও হিসেবে ধরা হবে না।`,
    laterNote: "এটা আপনার সেটআপ লিস্টে থাকবে। রেজিস্টার থেকে যখন খুশি একটা সেকশন নিয়ে আসতে পারবেন।",
    exams: "যে পরীক্ষা হয়ে গেছে",
    examOptions: { yes: "টার্ম 1", no: "কোনোটা না" },
    marks: "টার্ম 1-এর নম্বর",
    marksHint: "‘পরে’ দিলে ফাইনাল রেজাল্ট পর্যন্ত সেটআপ লিস্টে থাকবে",
    marksOptions: { now: "এখনই আনুন", later: "পরে", never: "কখনও না" },
  },

  yes: "হ্যাঁ",
  no: "না",

  foot: "সব উত্তর পরে সেটআপ পেজ থেকে বদলানো যাবে।",
  left: (n: number) => `এগোতে আরও ${n} টি প্রশ্নের উত্তর দিন।`,
  readOnly: "উত্তরগুলো দেখতে পারবেন কিন্তু বদলাতে পারবেন না।",
  save: "সেভ করে সেটআপে যান",
  saveNext: "সেভ করে এগোন",
  saving: "সেভ হচ্ছে…",

  live: {
    heading: "আপনার সেটআপে থাকবে",
    foot: "উত্তর দেওয়ার সাথে সাথে এই লিস্ট বদলাবে।",
    basics: "ক্লাস, বিষয়, টার্ম আর গ্রেডিং",
    basicsHint: "আপনার দেখার জন্য ড্রাফট করা",
    oldDues: "পুরনো বাকি",
    oldDuesHint: "ফি সেটআপে একজন একজন করে লেখা হবে",
    oldDuesOnSheet: "একই শিটে স্টুডেন্টের পাশে লেখা হবে",
    feesPaid: "আগেই জমা হওয়া ফি",
    feesPaidHint: "প্রতি ক্লাসে একটা শিট: কোন পরিবার কী জমা দিয়েছে টিক দিন, সেটা আর চাওয়া হবে না",
    workingDays: (day: string) => `${day} থেকে স্কুল খোলার দিন`,
    workingDaysHint: "আগের দিনগুলো ধরা হবে না",
    imported: (start: string) => `${start} থেকে কাগজের রেজিস্টার`,
    importedHint: "রেজিস্টারে আনা হবে, একবারে একটা সেকশনের এক মাস",
    totals: (start: string) => `${start} থেকে মাসের মোট`,
    totalsHint: "দিনগুলো ভরে “মোট থেকে ভরা” লেবেল দেওয়া হবে",
    attLater: "mskool-এর আগের হাজিরা, পরে",
    attLaterHint: "ঠিক না করা পর্যন্ত সেটআপ লিস্টে থাকবে",
    leftOut: (day: string) => `${day}-এর আগের হাজিরা বাদ`,
    leftOutHint: "রিপোর্ট কার্ডে ওই দিনগুলো ধরা হবে না",
    marksNow: "টার্ম 1-এর নম্বর",
    marksNowHint: "পরীক্ষা-তে পেপার ধরে ধরে দেওয়া হবে",
    marksLater: "টার্ম 1-এর নম্বর, পরে",
    marksLaterHint: "ফাইনাল রেজাল্ট পর্যন্ত সেটআপ লিস্টে থাকবে",
    marksNever: "টার্ম 1-এর নম্বর নেই",
    marksNeverHint: "ফাইনাল রেজাল্ট শুধু টার্ম 2 দিয়ে হবে",
    billing: (month: string) => `${month} থেকে বিল`,
    billingHint: "শুধু আপনার প্রথম দিন থেকে মাসগুলো",
    billingSheet: "একটা একটা ক্লাস করে বিল",
    billingSheetHint: "ক্লাসের শিট থেকে শুরু না করা পর্যন্ত কারও বিল হবে না",
  },
};
