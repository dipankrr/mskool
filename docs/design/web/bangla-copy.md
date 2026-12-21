# Bangla copy for the web desk

How the desk's Bangla is written. Every Bangla string follows this page. The
mechanism (cookie, `pickCopy`, Latin digits) is in `apps/web/src/lib/i18n.ts`.

## Who it is for

A clerk, accountant or teacher in a private school in West Bengal. They speak
Kolkata Bangla mixed with English, and read English school words every day on
registers, receipts and ID cards. Write the way they talk at the office desk.

## Rules

1. **Indian (West Bengal) Bangla, everyday, never "pure".** No Bangladeshi
   usage, no সাধু ভাষা, no Sanskrit-heavy words. If a word sounds like a
   government notice or a textbook, it is wrong.
2. **English words stay English, written in Bangla letters,** wherever people
   already say them: সেভ, ক্যানসেল, অ্যাড, এডিট, ডিলিট, প্রিন্ট, ডাউনলোড,
   আপলোড, সার্চ, ফিল্টার, লগইন, সেটিংস, ক্লাস, সেকশন, স্টাফ, রোল নং.
   When unsure between a Bangla-origin word and the English one in Bangla
   letters, pick the English one.
3. **Buttons are short, mostly without করুন.** "সেভ", not "সেভ করুন". Keep
   করুন (or দিন, নিন, খুলুন) only where the line reads wrong without it, such as
   an instruction under a field or a tooltip sentence.
4. **আপনি, never তুমি.** But avoid "অনুগ্রহ করে" and "please" entirely.
5. **Latin digits everywhere** (12,500, রোল 14, 25 ডিসেম্বর). Write
   `${n}` as is; never convert to ০-৯.
6. **Counters:** people take জন (`${n} জন`), things take টি with a space (`${n} টি ক্লাস`).
   Bangla nouns do not change for plural after a number, so a `n === 1 ? … : …`
   branch usually collapses to one string.
7. **Whole sentences, not stitched pieces.** Rewrite the sentence around the
   values in Bangla word order; never translate fragments and join them.
8. **Never translate what the school typed:** class, section, subject, fee
   head, exam, holiday and branch names, people's names.
9. **Keep it as short as the English or shorter.** Desk tables and buttons are
   tight; Bangla script is taller and wider.
10. **Read it back** as that clerk would before moving on. If it is stiff,
    formal or would make them pause, rewrite it.

## Words to avoid → use instead

| Avoid | Use |
|---|---|
| সংরক্ষণ করুন | সেভ |
| বাতিল | ক্যানসেল |
| যোগ করুন | অ্যাড |
| সম্পাদনা | এডিট |
| মুছে ফেলুন | ডিলিট |
| নিশ্চিত করুন | কনফার্ম |
| অনুসন্ধান | সার্চ |
| নির্বাচন করুন | বেছে নিন |
| তালিকা | লিস্ট |
| বিবরণ | ডিটেলস |
| শ্রেণি | ক্লাস |
| বিভাগ | সেকশন |
| শিক্ষার্থী / ছাত্রছাত্রী | স্টুডেন্ট |
| শিক্ষক | টিচার |
| কর্মী | স্টাফ |
| প্রবেশপত্র | অ্যাডমিট কার্ড |
| প্রাপ্তিস্বীকারপত্র | রসিদ |
| ক্রমিক সংখ্যা | রোল নং |
| উপস্থিত / অনুপস্থিত | প্রেজেন্ট / অ্যাবসেন্ট |
| বকেয়া শুল্ক | ফি বাকি |
| ঐচ্ছিক | না দিলেও চলবে / অপশনাল |
| প্রক্রিয়াকরণ | (say what is happening: "চলছে…") |
| সফলভাবে সম্পন্ন | হয়ে গেছে |
| ত্রুটি | সমস্যা |

## Glossary

| English | Bangla |
|---|---|
| Student / Students | স্টুডেন্ট |
| Teacher | টিচার |
| Staff | স্টাফ |
| Class | ক্লাস |
| Section | সেকশন |
| Subject | বিষয় |
| Roll no. | রোল নং |
| Admission | ভর্তি |
| Admission no. | ভর্তি নং |
| Session | সেশন |
| Term | টার্ম |
| Branch | ব্রাঞ্চ |
| School | স্কুল |
| Trust | ট্রাস্ট |
| Attendance | হাজিরা |
| Present / Absent / Late | প্রেজেন্ট / অ্যাবসেন্ট / লেট |
| Leave / Holiday | ছুটি |
| Mark attendance | হাজিরা নিন |
| Register | রেজিস্টার |
| Timetable | রুটিন |
| Fees / Fee | ফি |
| Fee head | ফি-র খাত |
| Due / Dues | বাকি |
| Paid | জমা হয়েছে |
| Collect fee | ফি জমা নিন |
| Receipt | রসিদ |
| Payment | পেমেন্ট |
| Concession | ছাড় |
| Late fee / Fine | লেট ফি / জরিমানা |
| Refund | রিফান্ড |
| Ledger | লেজার |
| Exam | পরীক্ষা |
| Marks | নম্বর |
| Result | রেজাল্ট |
| Report card | রিপোর্ট কার্ড |
| Admit card | অ্যাডমিট কার্ড |
| ID card | আইডি কার্ড |
| Salary / Payroll | বেতন |
| Advance | অ্যাডভান্স |
| Guardian | অভিভাবক |
| Father / Mother | বাবা / মা |
| Date of birth | জন্ম তারিখ |
| Address | ঠিকানা |
| Phone | ফোন |
| Photo | ছবি |
| Total | মোট |
| Today / This month | আজ / এই মাস |
| Overview | এক নজরে |
| Settings | সেটিংস |
| Save / Cancel / Add / Edit / Delete | সেভ / ক্যানসেল / অ্যাড / এডিট / ডিলিট |
| Close (a dialog) | বন্ধ |
| Closed (a record) | বন্ধ |
| Active | চালু |
| Back / Next | পিছনে / পরের ধাপ |
| Done / OK | হয়ে গেছে / ঠিক আছে |
| Confirm | কনফার্ম |
| Search / Filter | সার্চ / ফিল্টার |
| Print / Download / Upload | প্রিন্ট / ডাউনলোড / আপলোড |
| Loading… | লোড হচ্ছে… |
| Try again | আবার চেষ্টা করুন |
| Something went wrong | কিছু একটা গোলমাল হয়েছে |
| Sign in / Sign out | লগইন / লগআউট |
| Profile | প্রোফাইল |
