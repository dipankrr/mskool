import type { Translation } from "@/lib/i18n";

import type { AuthCopyEn } from "./copy";

/** Bangla sign-in strings. Wording rules: docs/design/web/bangla-copy.md. */
export const authCopyBn: Translation<AuthCopyEn> = {
  phoneTenDigits: "ফোন নম্বর 10 সংখ্যার হয়।",
  phoneNumber: "ফোন নম্বর",

  heroTitle: "পুরো স্কুল, এক ডেস্কে।",
  heroLead: "স্টুডেন্ট, হাজিরা, ফি, পরীক্ষা আর স্টাফ, স্কুল অফিসের সব কাজ এক জায়গায়।",
  peekAttendance: "হাজিরা",
  peekAttendanceNote: "Class 8 A নেওয়া হয়েছে",
  peekFees: "ফি",
  peekFeesNote: "রসিদ তৈরি",
  peekResults: "রেজাল্ট",
  peekResultsNote: "নম্বর বেরিয়েছে",
  alsoOnPhone: "ফোনেও পাবেন",
  playTop: "ডাউনলোড করুন",
  playName: "Google Play",
  webAppTop: "ব্রাউজারে খুলুন",

  staffTitle: "লগইন",
  staffLead: "স্কুলে আপনার যে ফোন নম্বর দেওয়া আছে, সেটা দিন।",
  continue: "এগিয়ে যান",
  newHere: "নতুন? স্কুল অফিস আপনাকে 6 সংখ্যার একটা জয়েনিং কোড দেবে। পরের ধাপে সেটা চাওয়া হবে।",

  welcomeBack: "আবার স্বাগত",
  change: "বদলান",
  password: "পাসওয়ার্ড",
  showPassword: "পাসওয়ার্ড দেখুন",
  hidePassword: "পাসওয়ার্ড লুকান",
  forgot: "পাসওয়ার্ড ভুলে গেছেন?",
  forgotBody: "স্কুল অফিস থেকে নতুন জয়েনিং কোড নিন। সেটা দিয়ে নতুন পাসওয়ার্ড সেট করবেন।",
  haveCode: "অফিস থেকে কোড পেয়েছি",
  signIn: "লগইন",
  signingIn: "লগইন হচ্ছে…",

  stepOf: (at, of) => `ধাপ ${at} / ${of}`,
  codeTitle: "জয়েনিং কোড দিন",
  codeLead: "স্কুল অফিস যে 6 সংখ্যার কোড পাঠিয়েছে।",
  codeLabel: "জয়েনিং কোড",
  codeHint: "কোড একবারই চলে, 7 দিন পর্যন্ত।",
  next: "পরের ধাপ",
  newPasswordTitle: "পাসওয়ার্ড বানান",
  newPasswordLead: "প্রতিবার লগইনের সময় ফোন নম্বরের সাথে এটা লাগবে।",
  newPassword: "নতুন পাসওয়ার্ড",
  again: "আবার লিখুন",
  ruleLength: (n) => `অন্তত ${n} অক্ষর`,
  ruleNumber: "অন্তত একটা সংখ্যা",
  ruleMatch: "দুটো মিলছে",
  setPassword: "পাসওয়ার্ড সেট করে লগইন",
  back: "পিছনে",

  paused: "স্কুল আপনার অ্যাক্সেস বন্ধ রেখেছে। অফিসে কথা বলুন।",
  wrongPassword: "এই ফোন নম্বরের সাথে পাসওয়ার্ড মিলছে না।",
  badCode: "কোডটা এই ফোন নম্বরের সাথে মিলছে না, বা মেয়াদ শেষ। স্কুল অফিস থেকে নতুন কোড নিন।",
  tooMany: "অনেকবার চেষ্টা হয়েছে। একটু পরে আবার চেষ্টা করুন।",
  network: "স্কুলের সাথে যোগাযোগ হচ্ছে না। ইন্টারনেট দেখে আবার চেষ্টা করুন।",
  passwordRule: (n) => `অন্তত ${n} অক্ষর দিন।`,

  familyDoorTitle: "অভিভাবক বা স্টুডেন্ট?",
  familyDoorBody: "বাচ্চার সাথে যুক্ত ফোন নম্বর দিয়ে লগইন করুন।",
  familyTitle: "পরিবারের লগইন",
  backToStaff: "স্টাফ লগইন",

  footer: "অ্যাকাউন্ট স্কুল থেকে দেওয়া হয়। নিজে সাইন-আপ করা যায় না।",
};
