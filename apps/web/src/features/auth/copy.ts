/**
 * Sign-in strings that live in this folder (the family steps still read a few
 * from lib/copy.ts under `auth`). Bangla twin in `copy.bn.ts`; `pickCopy`
 * picks (lib/i18n.ts). Staff wording follows the phone app's staff sign-in
 * (apps/mobile/src/screens/auth/staff-sign-in.tsx) so both say the same thing.
 */
import { pickCopy } from "@/lib/i18n";

import { authCopyBn } from "./copy.bn";

const authCopyEn = {
  phoneTenDigits: "A phone number is 10 digits.",
  phoneNumber: "Phone number",
  digitsLeft: (n: number) => (n === 1 ? "1 more digit" : `${n} more digits`),

  // The brand side of the page.
  heroTitle: "Your whole school, on one desk.",
  heroLead: "Students, attendance, fees, exams and staff, all in one place for the school office.",
  peekAttendance: "Attendance",
  peekAttendanceNote: "Class 8 A marked",
  peekFees: "Fees",
  peekFeesNote: "Receipt ready",
  peekResults: "Results",
  peekResultsNote: "Marks are out",
  alsoOnPhone: "Also on your phone",
  playTop: "Get it on",
  playName: "Google Play",
  webAppTop: "Open in a browser",

  // Staff: phone step.
  staffTitle: "Sign in",
  staffLead: "Use the phone number your school has for you.",
  continue: "Continue",
  newHereTitle: "New here?",
  newHere: "The school office gives you a 6-digit joining code. We'll ask for it next.",

  // Staff: password step.
  welcomeBack: "Welcome back",
  change: "Change",
  password: "Password",
  showPassword: "Show password",
  hidePassword: "Hide password",
  forgot: "Forgot password?",
  forgotBody: "Ask your school office for a new joining code. You'll set a new password with it.",
  haveCode: "I have a code from the office",
  signIn: "Sign in",
  signingIn: "Signing in…",

  // Staff: code and new password steps.
  stepOf: (at: number, of: number) => `Step ${at} of ${of}`,
  codeTitle: "Enter your joining code",
  codeLead: "The 6-digit code your school office sent you.",
  codeLabel: "Joining code",
  codeHint: "A code works once and lasts 7 days.",
  next: "Next",
  newPasswordTitle: "Choose a password",
  newPasswordLead: "You'll use it with your phone number every time you sign in.",
  newPassword: "New password",
  again: "Type it again",
  ruleLength: (n: number) => `${n} or more characters`,
  ruleNumber: "At least one number",
  ruleMatch: "Both match",
  setPassword: "Set password and sign in",
  back: "Back",

  // Staff: what can go wrong.
  paused: "Your school has paused your access. Talk to the office.",
  wrongPassword: "That password doesn't match this phone number.",
  badCode:
    "That code doesn't match this phone number, or it has expired. Ask your school office for a new code.",
  tooMany: "Too many tries. Wait a while, then try again.",
  network: "Couldn't reach mskool. Try again in a moment.",
  passwordRule: (n: number) => `Use at least ${n} characters.`,

  // The family door.
  familyDoorTitle: "Parent or student?",
  familyDoorBody: "Sign in with the phone number linked to your child.",
  familyTitle: "Family sign in",
  backToStaff: "Staff sign in",
  // Family steps (ADR-097): the same as staff, with a code from the school.
  familyLead: "Use the phone number you gave your child's school.",
  familyNewHereTitle: "First time?",
  familyNewHere: "Your child's school sends you a 6-digit code, often on WhatsApp. We'll ask for it next.",
  familyForgotBody: "Ask your child's school for a new code. You'll set a new password with it.",
  familyHaveCode: "I have a code from the school",
  familyCodeLead: "The 6-digit code your child's school sent you.",
  familyCodeHint: "A code works once and lasts 60 days.",
  familyBadCode:
    "That code doesn't match this phone number, or it has expired. Ask your child's school for a new code.",

  footer: "Accounts are made by your school. There is no sign-up.",
};

export type AuthCopyEn = typeof authCopyEn;

export const authCopy = pickCopy(authCopyEn, authCopyBn);
