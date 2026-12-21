/**
 * Sign-in strings that live in this folder (the rest are in lib/copy.ts
 * under `auth`). Bangla twin in `copy.bn.ts`; `pickCopy` picks (lib/i18n.ts).
 */
import { pickCopy } from "@/lib/i18n";

import { authCopyBn } from "./copy.bn";

const authCopyEn = {
  phoneTenDigits: "A phone number is 10 digits.",
  phoneNumber: "Phone number",
  forgotPassword: "Forgot it? Ask the office for a new code.",
};

export type AuthCopyEn = typeof authCopyEn;

export const authCopy = pickCopy(authCopyEn, authCopyBn);
