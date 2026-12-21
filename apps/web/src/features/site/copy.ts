/**
 * Website editor strings. The editing UI only: the website's own content
 * (template-starter.ts, what the school types) is the school's and is never
 * translated. Bangla twin in `copy.bn.ts`; `pickCopy` picks (lib/i18n.ts).
 */
import { pickCopy } from "@/lib/i18n";

import { siteCopyBn } from "./copy.bn";

const siteCopyEn = {
  removeItem: "Remove item",
  removeItemN: (n: number) => `Remove item ${n}`,
  addItem: "+ Add item",
  imageUnreadable: "This browser can't read that image. Use a JPEG, PNG or WebP.",
  imageUploaded: "Image uploaded — remember to publish.",
  imagePlaceholder: "Upload an image, or paste its URL",
  uploading: "Uploading…",
  uploadImage: "Upload image",
  clear: "Clear",
  chooseImage: "Choose an image to upload",
  videoPlaceholder: "YouTube video ID or link — e.g. dQw4w9WgXcQ",
  videoLabel: "Video:",
  watchOnYoutube: "watch on YouTube",
  videoEmpty: "Empty shows no video. Paste a link or an 11-character ID.",
  videoInvalid: "Not a recognizable YouTube ID or link — saving will refuse it.",
  previewOnly:
    "This is the live preview canvas. Open it from the Website editor to see, click, and type on your draft.",
  published: "Published — the live site is updated.",
  unpublished: "Unpublished — the public site is offline. The draft is untouched.",
  draftSaved: "Draft saved.",
};

export type SiteCopyEn = typeof siteCopyEn;

export const siteCopy = pickCopy(siteCopyEn, siteCopyBn);
