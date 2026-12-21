/**
 * ID card editor strings that live in this folder (most are in lib/copy.ts
 * under `idCards`). Starter design names stay English: adopting a starter
 * stores its name as the school's template name. Everything printed on the
 * card itself stays English for now. Bangla twin in `copy.bn.ts`.
 */
import { pickCopy } from "@/lib/i18n";

import { idCardCopyBn } from "./copy.bn";

const idCardCopyEn = {
  starterDescriptions: {
    "classic-blue": "Photo left, details right, school header. The safe default.",
    "portrait-compact": "54×86mm lanyard card — photo on top, QR at the back-bottom.",
    "modern-dark": "Dark band on the left, light details panel on the right.",
    "minimal-lines": "Type-first: no photo frame box, generous whitespace.",
    "guardian-emphasis": "Emergency-first: guardian and mother lines get the space.",
  },
};

export type IdCardCopyEn = typeof idCardCopyEn;

export const idCardCopy = pickCopy(idCardCopyEn, idCardCopyBn);
