import type { Translation } from "@/lib/i18n";

import type { IdCardCopyEn } from "./copy";

/** Bangla ID card editor strings. Wording rules: docs/design/web/bangla-copy.md. */
export const idCardCopyBn: Translation<IdCardCopyEn> = {
  starterDescriptions: {
    "classic-blue": "বাঁদিকে ছবি, ডানদিকে ডিটেলস, উপরে স্কুলের নাম। নিরাপদ ডিফল্ট।",
    "portrait-compact": "54×86mm ফিতের কার্ড — উপরে ছবি, পিছনে নিচে QR।",
    "modern-dark": "বাঁদিকে গাঢ় পট্টি, ডানদিকে হালকা ডিটেলস প্যানেল।",
    "minimal-lines": "লেখাই আসল: ছবির ফ্রেম নেই, অনেকটা ফাঁকা জায়গা।",
    "guardian-emphasis": "ইমার্জেন্সির জন্য: অভিভাবক আর মায়ের লাইনে বেশি জায়গা।",
  },
};
