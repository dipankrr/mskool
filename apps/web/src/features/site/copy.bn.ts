import type { Translation } from "@/lib/i18n";

import type { SiteCopyEn } from "./copy";

/** Bangla website-editor strings. Wording rules: docs/design/web/bangla-copy.md. */
export const siteCopyBn: Translation<SiteCopyEn> = {
  removeItem: "আইটেম সরান",
  removeItemN: (n) => `আইটেম ${n} সরান`,
  addItem: "+ আইটেম অ্যাড",
  imageUnreadable: "এই ব্রাউজার ছবিটা খুলতে পারছে না। JPEG, PNG বা WebP দিন।",
  imageUploaded: "ছবি আপলোড হয়েছে — পাবলিশ করতে ভুলবেন না।",
  imagePlaceholder: "ছবি আপলোড করুন, বা লিংক পেস্ট করুন",
  uploading: "আপলোড হচ্ছে…",
  uploadImage: "ছবি আপলোড",
  clear: "মুছুন",
  chooseImage: "আপলোডের জন্য ছবি বেছে নিন",
  videoPlaceholder: "YouTube ভিডিও ID বা লিংক — যেমন dQw4w9WgXcQ",
  videoLabel: "ভিডিও:",
  watchOnYoutube: "YouTube-এ দেখুন",
  videoEmpty: "ফাঁকা রাখলে ভিডিও দেখাবে না। লিংক বা 11 অক্ষরের ID পেস্ট করুন।",
  videoInvalid: "এটা ঠিক YouTube ID বা লিংক নয় — সেভ হবে না।",
  previewOnly:
    "এটা লাইভ প্রিভিউ। ড্রাফট দেখতে, ক্লিক করতে আর লিখতে ওয়েবসাইট এডিটর থেকে খুলুন।",
  published: "পাবলিশ হয়ে গেছে — লাইভ সাইট আপডেট হয়েছে।",
  unpublished: "আনপাবলিশ হয়েছে — পাবলিক সাইট এখন বন্ধ। ড্রাফট যেমন ছিল তেমনই আছে।",
  draftSaved: "ড্রাফট সেভ হয়েছে।",
};
