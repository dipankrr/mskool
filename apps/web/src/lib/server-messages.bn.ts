/**
 * BANGLA FOR THE SENTENCES THE SERVER WRITES.
 *
 * `lib/errors.ts` passes some server messages straight to the screen
 * (CONFLICT, BAD_REQUEST and an allowlisted FORBIDDEN). The server only
 * writes English, so in Bangla this file swaps a known sentence for its
 * Bangla twin. A message not listed here stays English: a less local
 * screen, never a wrong one.
 *
 * Sources: `packages/trpc/src/errors.ts`, `refuse(...)` and `TRPCError`
 * messages in `packages/services`, `packages/trpc`, `apps/api`, zod messages
 * in `packages/contracts`, and better-auth's sign-in refusals. When a server
 * sentence is reworded its entry here stops matching and the screen falls
 * back to the English, so reword both together.
 *
 * Values inside a sentence (names, dates, amounts) are captured by the
 * patterns and put back as they came. Wording rules:
 * docs/design/web/bangla-copy.md.
 */

/** Whole sentences, matched exactly. */
export const SERVER_MESSAGES_BN: Readonly<Record<string, string>> = {
  "That upload was not found. Upload the file again.":
    "আপলোডটা পাওয়া গেল না। ফাইলটা আবার আপলোড করুন।",
  "The file hasn't finished uploading. Try again.":
    "ফাইলটা পুরো আপলোড হয়নি। আবার চেষ্টা করুন।",
  // Notices (ADR-119)
  "Choose who gets this notice.":
    "নোটিশ কারা পাবেন বেছে নিন।",
  "Choose at least one class.":
    "অন্তত একটা ক্লাস বেছে নিন।",
  "This notice was already sent.":
    "এই নোটিশ আগেই পাঠানো হয়েছে।",
  "This notice was taken back. Write a new one.":
    "এই নোটিশ ফিরিয়ে নেওয়া হয়েছে। নতুন করে লিখুন।",
  "This notice has already gone out, so who gets it can't change. Take it back and send a new one.":
    "এই নোটিশ চলে গেছে, তাই কারা পাবেন আর বদলানো যাবে না। এটা ফিরিয়ে নিয়ে নতুন করে পাঠান।",
  "This notice was approved and sent, so it can't change. You can take it back and write a new one.":
    "এই নোটিশ অ্যাপ্রুভ হয়ে চলে গেছে, তাই আর বদলানো যাবে না। ফিরিয়ে নিয়ে নতুন করে লিখতে পারেন।",
  "Someone has already decided on this notice.":
    "এই নোটিশ আগেই কেউ দেখে দিয়েছেন।",
  "This notice was taken back, so nobody would see your answer.":
    "এই নোটিশ ফিরিয়ে নেওয়া হয়েছে, তাই আপনার উত্তর কেউ দেখতে পাবেন না।",
  "This is your own reply. Someone else has to answer it.":
    "এটা আপনার নিজের লেখা। উত্তর অন্য কেউ দেবেন।",
  "This is your own notice.":
    "এটা আপনার নিজের নোটিশ।",
  "Choose a time within the next year.":
    "এক বছরের মধ্যে কোনো সময় দিন।",
  "That time has passed. Choose a later one.":
    "এই সময় পেরিয়ে গেছে। পরের কোনো সময় দিন।",
  "You can't write to all staff. Choose your classes.":
    "আপনি সব স্টাফকে নোটিশ পাঠাতে পারবেন না। নিজের ক্লাস বেছে নিন।",
  "You can't write to the whole school. Choose your classes.":
    "আপনি পুরো স্কুলে নোটিশ পাঠাতে পারবেন না। নিজের ক্লাস বেছে নিন।",
  "No session is running, so there are no classes to write to.":
    "এখন কোনো সেশন চালু নেই, তাই পাঠানোর মতো ক্লাসও নেই।",
  "One of these classes isn't yours to write to. Choose the classes again.":
    "এর মধ্যে একটা ক্লাসে আপনি নোটিশ পাঠাতে পারবেন না। আবার ক্লাস বেছে নিন।",
  "The school is not taking replies to this notice.":
    "এই নোটিশে উত্তর দেওয়া বন্ধ আছে।",
  "You have sent many replies. Wait a while, or call the school.":
    "আপনি অনেকগুলো উত্তর পাঠিয়েছেন। একটু পরে লিখুন, বা স্কুলে ফোন করুন।",
  "Too many attempts. Try again later.":
    "অনেকবার চেষ্টা হয়েছে। একটু পরে আবার চেষ্টা করুন।",
  "Invalid email or password":
    "ইমেল বা পাসওয়ার্ড ভুল",
  "Invalid username or password":
    "ইউজারনেম বা পাসওয়ার্ড ভুল",
  "Invalid phone number or password":
    "ফোন নম্বর বা পাসওয়ার্ড ভুল",
  "You are not the assigned teacher for this paper.":
    "এই পেপারের দায়িত্ব আপনার নয়।",
  "Something went wrong. Please try again.":
    "কিছু একটা গোলমাল হয়েছে। আবার চেষ্টা করুন।",
  "That conflicts with something already saved. Check the details and try again.":
    "এটা আগে সেভ করা কিছুর সাথে মিলছে না। ডিটেলস দেখে আবার চেষ্টা করুন।",
  "An employee with that code already exists in this organisation. Employee codes are unique — check the existing record first.":
    "এই কোডের একজন এমপ্লয়ি আগেই আছে। এমপ্লয়ি কোড একটাই হয় — আগের রেকর্ডটা দেখে নিন।",
  "This branch already has a session with that name. Pick a different name.":
    "এই ব্রাঞ্চে এই নামে সেশন আগেই আছে। অন্য নাম দিন।",
  "Another session is already the running session. Refresh the page and try again.":
    "অন্য একটা সেশন এখন চালু আছে। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।",
  "A session cannot end before it starts. Check the end date.":
    "সেশন শুরুর আগে শেষ হতে পারে না। শেষের তারিখটা দেখুন।",
  "A class with that name already exists at this branch. Pick a different name.":
    "এই ব্রাঞ্চে এই নামে ক্লাস আগেই আছে। অন্য নাম দিন।",
  "Another class already uses that position in the class order. Each class can appear only once at a branch.":
    "ক্লাসের ক্রমে এই জায়গায় অন্য ক্লাস আছে। এক ব্রাঞ্চে একটা ক্লাস একবারই থাকে।",
  "This class already has a section with that name this session. Pick a different name.":
    "এই সেশনে এই ক্লাসে এই নামে সেকশন আগেই আছে। অন্য নাম দিন।",
  "That code is already used by another branch. Pick a different code.":
    "এই কোড অন্য ব্রাঞ্চ ব্যবহার করছে। অন্য কোড দিন।",
  "That admission number is already used at this branch. Admission numbers are never reused.":
    "এই ভর্তি নং এই ব্রাঞ্চে আগেই দেওয়া হয়েছে। ভর্তি নং আবার ব্যবহার হয় না।",
  "This branch already has a template with that name. Pick a different name.":
    "এই ব্রাঞ্চে এই নামে টেমপ্লেট আগেই আছে। অন্য নাম দিন।",
  "A term's dates must sit inside its session's dates. Check the term's start and end date against the session.":
    "টার্মের তারিখ সেশনের তারিখের মধ্যে হতে হবে। টার্মের শুরু আর শেষের তারিখ সেশনের সাথে মিলিয়ে দেখুন।",
  "Choose a branch first — this has to be saved against one branch.":
    "আগে ব্রাঞ্চ বেছে নিন — এটা একটা ব্রাঞ্চেই সেভ হবে।",
  "That class is not at this branch. Choose a class from the branch you are working in.":
    "এই ক্লাস এই ব্রাঞ্চের নয়। যে ব্রাঞ্চে কাজ করছেন সেখানকার ক্লাস বেছে নিন।",
  "That session is not at this branch. Choose a session from the branch you are working in.":
    "এই সেশন এই ব্রাঞ্চের নয়। যে ব্রাঞ্চে কাজ করছেন সেখানকার সেশন বেছে নিন।",
  "That subject is not at this branch. Choose a subject from the branch you are working in.":
    "এই বিষয় এই ব্রাঞ্চের নয়। যে ব্রাঞ্চে কাজ করছেন সেখানকার বিষয় বেছে নিন।",
  "That section is not at this branch. Choose a section from the branch you are working in.":
    "এই সেকশন এই ব্রাঞ্চের নয়। যে ব্রাঞ্চে কাজ করছেন সেখানকার সেকশন বেছে নিন।",
  "That section belongs to a different session. Enroll into the session the section belongs to.":
    "এই সেকশন অন্য সেশনের। সেকশনটা যে সেশনের, সেখানেই ভর্তি করুন।",
  "That section belongs to a different class. Enroll under the class the section teaches.":
    "এই সেকশন অন্য ক্লাসের। সেকশনটা যে ক্লাসের, সেখানেই ভর্তি করুন।",
  "That session does not match the section's session. Choose the session the section belongs to.":
    "এই সেশন সেকশনের সেশনের সাথে মিলছে না। সেকশনটা যে সেশনের, সেটা বেছে নিন।",
  "This assignment has already been ended. Refresh to see the current assignments.":
    "এই দায়িত্ব আগেই শেষ হয়ে গেছে। রিফ্রেশ করে এখনকার অবস্থা দেখুন।",
  "That student is not at this branch. Choose a student from the branch you are working in.":
    "এই স্টুডেন্ট এই ব্রাঞ্চের নয়। যে ব্রাঞ্চে কাজ করছেন সেখানকার স্টুডেন্ট বেছে নিন।",
  "That section belongs to a different class. Choose a section of the class you are billing.":
    "এই সেকশন অন্য ক্লাসের। যে ক্লাসের ফি নিচ্ছেন, তার সেকশন বেছে নিন।",
  "This enrollment already has a section. Moving a student mid-year needs a transfer — that flow is not built yet.":
    "এই ভর্তির সেকশন আগেই দেওয়া আছে। বছরের মাঝে সেকশন বদলাতে ট্রান্সফার লাগবে — সেটা এখনও তৈরি হয়নি।",
  "Choose a leaving date between the day they joined and today.":
    "ভর্তির দিন থেকে আজকের মধ্যে ছেড়ে যাওয়ার তারিখ দিন।",
  "This student is already with the school. Refresh to see their current state.":
    "এই স্টুডেন্ট এখন স্কুলেই আছে। রিফ্রেশ করে এখনকার অবস্থা দেখুন।",
  "A graduated student can't rejoin from here.":
    "পাস করে বেরিয়ে যাওয়া স্টুডেন্ট এখান থেকে আবার যোগ দিতে পারবে না।",
  "Only an enrollment still in the admission flow can be assigned a section. This one has already moved on.":
    "শুধু ভর্তির মাঝপথে থাকা স্টুডেন্টকেই সেকশন দেওয়া যায়। এটা আগেই এগিয়ে গেছে।",
  "That date is outside the session's dates. Pick a date the session covers.":
    "এই তারিখ সেশনের বাইরে। সেশনের মধ্যের তারিখ দিন।",
  "There is no calendar entry for that date. Generate the year's calendar first, then mark attendance.":
    "এই তারিখের জন্য ক্যালেন্ডারে কিছু নেই। আগে বছরের ক্যালেন্ডার তৈরি করুন, তারপর হাজিরা নিন।",
  "That date is a holiday — attendance cannot be marked on it.":
    "এই দিনটা ছুটি — এদিন হাজিরা নেওয়া যাবে না।",
  "That date is a weekend — attendance cannot be marked on it.":
    "এই দিনটা উইকেন্ড — এদিন হাজিরা নেওয়া যাবে না।",
  "One of the students marked is not on this section's roster. Attendance can only be marked for the section's own students.":
    "একজন স্টুডেন্ট এই সেকশনের লিস্টে নেই। শুধু এই সেকশনের স্টুডেন্টদেরই হাজিরা নেওয়া যায়।",
  "This branch marks daily attendance — attendance is marked for the whole day, not per period.":
    "এই ব্রাঞ্চে সারাদিনের হাজিরা হয় — পিরিয়ড ধরে নয়।",
  "Choose the period this attendance is for.":
    "কোন পিরিয়ডের হাজিরা, বেছে নিন।",
  "That period belongs to a different section. Pick one of this section's own periods.":
    "এই পিরিয়ড অন্য সেকশনের। এই সেকশনের পিরিয়ড বেছে নিন।",
  "That status change is not allowed right now. Refresh to see the enrollment's current state.":
    "এই মুহূর্তে এই বদল করা যাবে না। রিফ্রেশ করে এখনকার অবস্থা দেখুন।",
  "Schedule at least one subject for this exam before scheduling it.":
    "পরীক্ষা শিডিউল করার আগে অন্তত একটা বিষয় শিডিউল করুন।",
  "Every scheduled paper needs its parts (e.g. Theory, Internal) before the exam can be scheduled.":
    "পরীক্ষা শিডিউল করার আগে প্রতিটা পেপারের ভাগ (যেমন থিওরি, ইন্টারনাল) দিতে হবে।",
  "Some marks are still missing — every student needs every part entered (or marked absent) before publishing.":
    "কিছু নম্বর এখনও বাকি — পাবলিশের আগে প্রত্যেক স্টুডেন্টের সব ভাগে নম্বর (বা অ্যাবসেন্ট) দিতে হবে।",
  "Some subjects this class teaches are missing from the exam. Every counted subject must be scheduled.":
    "এই ক্লাসের কিছু বিষয় পরীক্ষায় নেই। যে বিষয় গোনা হয়, সেগুলো শিডিউল করতেই হবে।",
  "This term's counting exams now weigh more than 100 in total. Adjust the weightages first.":
    "এই টার্মে গোনা পরীক্ষাগুলোর মোট ওয়েটেজ 100-র বেশি হয়ে গেছে। আগে ওয়েটেজ ঠিক করুন।",
  "That state change is not allowed. The exam's current state decides what comes next.":
    "এই বদল করা যাবে না। পরীক্ষা এখন যে অবস্থায় আছে, তার পরের ধাপই শুধু হবে।",
  "Marks exist for this exam — its blueprint can no longer be restructured.":
    "এই পরীক্ষায় নম্বর দেওয়া হয়ে গেছে — এর কাঠামো আর বদলানো যাবে না।",
  "A class can't be both removed and saved in one pass — remove it, then add its papers separately.":
    "একই সাথে একটা ক্লাস সরানো আর সেভ করা যায় না — আগে সরান, তারপর আলাদা করে পেপার অ্যাড করুন।",
  "This subject has term-grade entries for the class - the entries must be removed before the mapping can be.":
    "এই বিষয়ে এই ক্লাসের টার্ম-গ্রেড এন্ট্রি আছে — আগে সেগুলো সরাতে হবে।",
  "This subject still has exam papers in this branch — end the papers before removing the mapping.":
    "এই ব্রাঞ্চে এই বিষয়ের পরীক্ষার পেপার এখনও আছে — আগে পেপারগুলো শেষ করুন।",
  "That subject is assessed by exams — its grades come from marks, not term-grade entry.":
    "এই বিষয়ের মূল্যায়ন পরীক্ষায় হয় — গ্রেড আসে নম্বর থেকে, টার্ম-গ্রেড এন্ট্রি থেকে নয়।",
  "Marks entry has begun on this paper — its components are locked.":
    "এই পেপারে নম্বর দেওয়া শুরু হয়ে গেছে — এর ভাগগুলো এখন লক।",
  "Component weightages must add up to exactly 100. Adjust the parts so they total 100.":
    "ভাগগুলোর ওয়েটেজ মিলে ঠিক 100 হতে হবে।",
  "Marks entry is not open for this exam yet.":
    "এই পরীক্ষার নম্বর দেওয়া এখনও খোলেনি।",
  "This entry is locked. Corrections go through the revision window after publication.":
    "এই এন্ট্রি লক করা। পাবলিশের পরে সংশোধন রিভিশন উইন্ডো দিয়ে হয়।",
  "Someone else saved this cell while you were typing — refresh the cell and reapply.":
    "আপনি লেখার সময় অন্য কেউ এই ঘর সেভ করেছেন — রিফ্রেশ করে আবার দিন।",
  "Some marks are still missing — every student needs every part entered (or marked absent) before results.":
    "কিছু নম্বর এখনও বাকি — রেজাল্টের আগে প্রত্যেক স্টুডেন্টের সব ভাগে নম্বর (বা অ্যাবসেন্ট) দিতে হবে।",
  "Checking can't change once results are open.":
    "রেজাল্ট খোলার পরে চেকিং আর বদলানো যায় না।",
  "Some marks are not checked yet — this exam asks for every mark to be checked before results.":
    "কিছু নম্বর এখনও চেক হয়নি — এই পরীক্ষায় রেজাল্টের আগে সব নম্বর চেক করতে হয়।",
  "An empty entry cannot be verified — enter a value or mark it absent first.":
    "ফাঁকা এন্ট্রি ভেরিফাই করা যায় না — আগে নম্বর দিন বা অ্যাবসেন্ট দিন।",
  "The exam must be in verification before results can be published.":
    "রেজাল্ট পাবলিশের আগে পরীক্ষাকে ভেরিফিকেশনে আনতে হবে।",
  "Marks changed after the last compute — recompute the results before publishing.":
    "শেষবার হিসেবের পরে নম্বর বদলেছে — পাবলিশের আগে আবার রেজাল্ট হিসেব করুন।",
  "The correction window decides when marks can change after publication — open it first.":
    "পাবলিশের পরে কখন নম্বর বদলানো যাবে, তা ঠিক হয় সংশোধন উইন্ডো দিয়ে — আগে সেটা খুলুন।",
  "This class's results are already published.":
    "এই ক্লাসের রেজাল্ট আগেই পাবলিশ হয়ে গেছে।",
  "That term is not at this branch. Choose a term from the branch you are working in.":
    "এই টার্ম এই ব্রাঞ্চের নয়। যে ব্রাঞ্চে কাজ করছেন সেখানকার টার্ম বেছে নিন।",
  "This exam already has marks — its weight in the term can no longer change.":
    "এই পরীক্ষায় নম্বর দেওয়া হয়ে গেছে — টার্মে এর ওয়েট আর বদলানো যাবে না।",
  "This exam already has marks — negative marking can no longer be switched on or off.":
    "এই পরীক্ষায় নম্বর দেওয়া হয়ে গেছে — নেগেটিভ মার্কিং আর চালু বা বন্ধ করা যাবে না।",
  "This exam is published — recompute is closed. Correct it through a revision window instead.":
    "এই পরীক্ষা পাবলিশ হয়ে গেছে — আবার হিসেব আর হবে না। রিভিশন উইন্ডো দিয়ে ঠিক করুন।",
  "Grading bands must sit side by side from 0 to 100 with no gaps or overlaps.":
    "গ্রেডের ভাগগুলো 0 থেকে 100 পর্যন্ত পাশাপাশি হতে হবে, মাঝে ফাঁক বা ওভারল্যাপ ছাড়া।",
  "This is already in use — its policy is locked. Create a new one to change it.":
    "এটা ব্যবহার হচ্ছে — এর নিয়ম লক। বদলাতে নতুন একটা তৈরি করুন।",
  "This subject type already has assessment data — its flags are locked. Assign a different type instead.":
    "এই বিষয়ের ধরনে আগেই মূল্যায়নের ডেটা আছে — এর সেটিংস লক। অন্য ধরন দিন।",
  "This staff member already has a login. Reset the password instead of creating another.":
    "এই স্টাফের আগেই লগইন আছে। নতুন না বানিয়ে পাসওয়ার্ড রিসেট করুন।",
  "Logins are provisioned for active staff only. Reactivate the record first if this is a mistake.":
    "লগইন শুধু চালু স্টাফদের দেওয়া হয়। ভুল হলে আগে রেকর্ডটা আবার চালু করুন।",
  "The employee code contains characters a login cannot use — letters, digits, dots, hyphens, and underscores only.":
    "এমপ্লয়ি কোডে এমন অক্ষর আছে যা লগইনে চলে না — শুধু অক্ষর, সংখ্যা, ডট, হাইফেন আর আন্ডারস্কোর।",
  "That login name is already taken. Check the employee code — two staff members may share a code.":
    "এই লগইন নাম আগেই নেওয়া। এমপ্লয়ি কোডটা দেখুন — দুজন স্টাফের একই কোড হতে পারে।",
  "This staff member has no login yet. Create one first.":
    "এই স্টাফের এখনও লগইন নেই। আগে একটা তৈরি করুন।",
  "Add an email address to this staff record first — staff sign in with email.":
    "আগে এই স্টাফের রেকর্ডে ইমেল দিন — স্টাফরা ইমেল দিয়ে লগইন করেন।",
  "That code doesn't match this phone number, or it has expired. Ask your child's school for a new code.":
    "কোডটা এই ফোন নম্বরের সাথে মিলছে না, বা মেয়াদ শেষ। বাচ্চার স্কুল থেকে নতুন কোড নিন।",
  "That parent is not linked to this student.": "এই অভিভাবক এই স্টুডেন্টের সাথে যুক্ত নেই।",
  "Add the parent's 10-digit phone number first.": "আগে অভিভাবকের 10 সংখ্যার ফোন নম্বর দিন।",
  "These parents have joined or already have a code. Refresh the list and try again.":
    "এই অভিভাবকরা জয়েন করেছেন বা তাঁদের কোড আছে। লিস্ট রিফ্রেশ করে আবার চেষ্টা করুন।",
  "Only a current student's family can be sent a code.": "শুধু এখনকার স্টুডেন্টের পরিবারকেই কোড পাঠানো যায়।",
  "Portal access is switched off for this guardian.": "এই অভিভাবকের অ্যাপ লগইন বন্ধ আছে।",
  "That guardian is not linked to this student. Link the guardian first.":
    "এই অভিভাবক এই স্টুডেন্টের সাথে লিংক করা নেই। আগে অভিভাবককে লিংক করুন।",
  "Portal access is switched off for this guardian. Switch it on before linking a login.":
    "এই অভিভাবকের পোর্টাল বন্ধ আছে। লগইন লিংক করার আগে চালু করুন।",
  "Nothing to update — change at least one field.":
    "আপডেট করার কিছু নেই — অন্তত একটা ঘর বদলান।",
  "This staff record is already active.":
    "এই স্টাফ রেকর্ড আগেই চালু আছে।",
  "An organisation-scoped role is granted at the organisation itself — leave the branch empty for org-wide roles.":
    "পুরো ট্রাস্টের রোল ট্রাস্টেই দেওয়া হয় — ব্রাঞ্চ ফাঁকা রাখুন।",
  "That scope does not exist in this organisation, or does not match the chosen scope type.":
    "এই স্কোপ এই ট্রাস্টে নেই, বা বেছে নেওয়া ধরনের সাথে মিলছে না।",
  "That user holds no staff record in this organisation. Create the staff record before assigning roles.":
    "এই ইউজারের এই ট্রাস্টে স্টাফ রেকর্ড নেই। রোল দেওয়ার আগে স্টাফ রেকর্ড তৈরি করুন।",
  "This role is already granted to this person at this scope. Revoke the existing grant first.":
    "এই মানুষটিকে এই স্কোপে এই রোল আগেই দেওয়া আছে। আগে পুরনোটা তুলে নিন।",
  "The organisation admin role cannot be edited — it is the bootstrap role. Grant another role instead.":
    "ট্রাস্ট অ্যাডমিন রোল এডিট করা যায় না — এটা মূল রোল। অন্য রোল দিন।",
  "You hold this role yourself — have a colleague with the permission make this change.":
    "এই রোল আপনার নিজেরই আছে — এই বদলটা অনুমতি থাকা অন্য কোনো সহকর্মীকে দিয়ে করান।",
  "That is not a permission this system knows. Refresh the editor and try again.":
    "এই পারমিশন সিস্টেম চেনে না। এডিটর রিফ্রেশ করে আবার চেষ্টা করুন।",
  "That permission is both added and removed in the same save — refresh the editor and re-apply the change.":
    "একই সেভে এই পারমিশন অ্যাড আর রিমুভ দুটোই হয়েছে — এডিটর রিফ্রেশ করে আবার করুন।",
  "That file is too large. Resize or compress it first — the app resizes photos before upload.":
    "ফাইলটা খুব বড়। আগে ছোট বা কমপ্রেস করুন — অ্যাপ আপলোডের আগে ছবি ছোট করে নেয়।",
  "That file is empty — choose a photo and try again.":
    "ফাইলটা ফাঁকা — একটা ছবি বেছে আবার চেষ্টা করুন।",
  "That branch is not in your organisation. Choose a branch you work in.":
    "এই ব্রাঞ্চ আপনার ট্রাস্টের নয়। যে ব্রাঞ্চে কাজ করেন সেটা বেছে নিন।",
  "The section or subject named does not match this homework.":
    "যে সেকশন বা বিষয় দেওয়া হয়েছে, তা এই হোমওয়ার্কের সাথে মিলছে না।",
  "That homework is in a state where this action is not possible.":
    "হোমওয়ার্কটা এখন যে অবস্থায় আছে, তাতে এটা করা যাবে না।",
  "Pick the classes again.":
    "আবার ক্লাসগুলো বেছে নিন।",
  "Save a draft before publishing.":
    "পাবলিশের আগে ড্রাফট সেভ করুন।",
  "Pick classes, not a whole school.":
    "ক্লাস বেছে নিন, পুরো স্কুল নয়।",
  "Billing has already started from your first day on mskool, so that day can't change now.":
    "mskool-এ আপনার প্রথম দিন থেকে ফি নেওয়া শুরু হয়ে গেছে, তাই সেই দিন এখন আর বদলানো যাবে না।",
  "This session is closed. Reopen it before making it current.":
    "এই সেশন বন্ধ। চালু করার আগে আবার খুলুন।",
  "This class still has sections this session. Retire its sections first.":
    "এই সেশনে এই ক্লাসে এখনও সেকশন আছে। আগে সেকশনগুলো বন্ধ করুন।",
  "This class is retired. Bring the class back before adding a section to it.":
    "এই ক্লাস বন্ধ। সেকশন অ্যাড করার আগে ক্লাসটা আবার চালু করুন।",
  "This section's class is retired. Bring the class back first, then this section.":
    "এই সেকশনের ক্লাস বন্ধ। আগে ক্লাসটা চালু করুন, তারপর সেকশন।",
  "The first day must come before the last.":
    "প্রথম দিন শেষ দিনের আগে হতে হবে।",
  "Printing a joining code needs access to family logins.":
    "জয়েনিং কোড প্রিন্ট করতে ফ্যামিলি লগইনের অনুমতি লাগে।",
  "Printing fees on the slip needs access to fee reports.":
    "স্লিপে ফি প্রিন্ট করতে ফি রিপোর্ট দেখার অনুমতি লাগে।",
  "Couldn't find a free admission number in this school's sequence. Type the admission number.":
    "এই স্কুলের নম্বরের ক্রমে খালি ভর্তি নং পাওয়া গেল না। ভর্তি নং টাইপ করুন।",
  "Type the admission number. This school gives admission numbers by hand.":
    "ভর্তি নং টাইপ করুন। এই স্কুলে ভর্তি নং হাতে দেওয়া হয়।",
  "Choose a class.":
    "ক্লাস বেছে নিন।",
  "This class is too large to print at once. Choose one section.":
    "এই ক্লাস একবারে প্রিন্ট করার পক্ষে খুব বড়। একটা সেকশন বেছে নিন।",
  "Printing due notices or amounts needs access to fee reports.":
    "ফি বাকির নোটিস বা টাকার অঙ্ক প্রিন্ট করতে ফি রিপোর্ট দেখার অনুমতি লাগে।",
  "Tick the students to print first.":
    "আগে যাদের প্রিন্ট করবেন, তাদের টিক দিন।",
  "Nothing to print with these choices.":
    "এই বাছাইয়ে প্রিন্ট করার কিছু নেই।",
  "This class is retired. Bring the class back before adding subjects to it.":
    "এই ক্লাস বন্ধ। বিষয় অ্যাড করার আগে ক্লাসটা আবার চালু করুন।",
  "That subject type isn't available in this school.":
    "এই বিষয়ের ধরন এই স্কুলে নেই।",
  "Only current staff can be given classes.":
    "শুধু এখনকার স্টাফদেরই ক্লাস দেওয়া যায়।",
  "This school doesn't use class teachers. Turn them on in Teaching settings first.":
    "এই স্কুলে ক্লাস টিচার নেই। আগে টিচিং সেটিংসে চালু করুন।",
  "A substitute's last day can't be in the past.":
    "বদলি টিচারের শেষ দিন অতীতে হতে পারে না।",
  "This section is retired. Bring the section back before giving it a teacher.":
    "এই সেকশন বন্ধ। টিচার দেওয়ার আগে সেকশনটা আবার চালু করুন।",
  "Pick a start date inside this session.":
    "এই সেশনের মধ্যে শুরুর তারিখ দিন।",
  "Pick dates inside this session, the end on or after the start.":
    "এই সেশনের মধ্যে তারিখ দিন, শেষের তারিখ শুরুর দিন বা তার পরে।",
  "A session always keeps one week structure.":
    "একটা সেশনে সবসময় একটা সপ্তাহের কাঠামো থাকে।",
  "This session has no week structure yet. Set up the calendar first.":
    "এই সেশনে এখনও সপ্তাহের কাঠামো নেই। আগে ক্যালেন্ডার সেট করুন।",
  "There are no marks to save.":
    "সেভ করার মতো কোনো নম্বর নেই।",
  "One of these students isn't in this section.":
    "এদের একজন এই সেকশনে নেই।",
  "This school marks attendance period by period, so a register can't be brought in as whole days.":
    "এই স্কুলে পিরিয়ড ধরে হাজিরা হয়, তাই রেজিস্টার পুরো দিন হিসেবে আনা যাবে না।",
  "That is before they came back.": "ফিরে আসার আগের তারিখ দেওয়া হয়েছে।",
  "That is after they left.": "ছেড়ে যাওয়ার পরের তারিখ দেওয়া হয়েছে।",
  "A suspension can't start after today.": "সাসপেনশন আজকের পরে শুরু হতে পারে না।",
  "They weren't working here on that day.": "ওই দিন উনি এখানে কাজ করতেন না।",
  "The day they are back can't be after today.": "ফেরার দিন আজকের পরে হতে পারে না।",
  "They are back after their last day, not on it or before.": "ফেরার দিন শেষ কাজের দিনের পরে হতে হবে।",
  "They already work at this branch.": "উনি এই ব্রাঞ্চেই কাজ করেন।",
  "Only current staff can be moved.": "শুধু এখনকার স্টাফকে অন্য ব্রাঞ্চে পাঠানো যায়।",
  "Days after today can't be brought in.":
    "আজকের পরের দিন আনা যাবে না।",
  "One of these students isn't in this section on those days.":
    "এদের একজন ওই দিনগুলোতে এই সেকশনে ছিল না।",
  "Two parts have the same name.":
    "দুটো ভাগের একই নাম।",
  "A grading scale on these parts isn't this school's.":
    "এই ভাগগুলোর একটা গ্রেডিং স্কেল এই স্কুলের নয়।",
  "A subject can't be made from itself.":
    "একটা বিষয় নিজেকে দিয়ে তৈরি হতে পারে না।",
  "Every member must be a subject of the same class and year.":
    "সব সদস্য বিষয় একই ক্লাস আর বছরের হতে হবে।",
  "This subject has papers of its own. A combined subject gets its marks only from its members.":
    "এই বিষয়ের নিজের পেপার আছে। কম্বাইন্ড বিষয়ের নম্বর আসে শুধু তার সদস্য বিষয়গুলো থেকে।",
  "A combined subject can't be a member of another.":
    "একটা কম্বাইন্ড বিষয় অন্যটার সদস্য হতে পারে না।",
  "This subject is already part of another combined subject.":
    "এই বিষয় আগেই অন্য একটা কম্বাইন্ড বিষয়ের অংশ।",
  "A member is already part of another combined subject.":
    "একটা সদস্য বিষয় আগেই অন্য কম্বাইন্ড বিষয়ের অংশ।",
  "A subject isn't one of this class's subjects.":
    "একটা বিষয় এই ক্লাসের বিষয় নয়।",
  "A student isn't studying in this class this year. Children who have left can't have their subjects changed.":
    "একজন স্টুডেন্ট এই বছর এই ক্লাসে পড়ছে না। যারা চলে গেছে তাদের বিষয় বদলানো যায় না।",
  "A student isn't studying in this class this year. Children who have left can't have their stream changed.":
    "একজন স্টুডেন্ট এই বছর এই ক্লাসে পড়ছে না। যারা চলে গেছে তাদের স্ট্রিম বদলানো যায় না।",
  "This student has left the school. Bring them back from their record before placing them in a class.":
    "এই স্টুডেন্ট স্কুল ছেড়ে গেছে। ক্লাসে দেওয়ার আগে তার রেকর্ড থেকে ফিরিয়ে আনুন।",
  "That class has been retired. Choose a class the school still runs.":
    "এই ক্লাস বন্ধ হয়ে গেছে। স্কুলে এখনও চলে এমন ক্লাস বেছে নিন।",
  "That section has been closed. Choose another section, or decide the section later.":
    "এই সেকশন বন্ধ হয়ে গেছে। অন্য সেকশন বেছে নিন, বা সেকশন পরে ঠিক করুন।",
  "That section has been closed. Choose another section.":
    "এই সেকশন বন্ধ হয়ে গেছে। অন্য সেকশন বেছে নিন।",
  "Only a student who is studying can be moved. Bring them back first.":
    "শুধু পড়ছে এমন স্টুডেন্টকেই সরানো যায়। আগে ফিরিয়ে আনুন।",
  "This student is already on this class's fees. Correcting the class would leave their fees wrong.":
    "এই স্টুডেন্টের এই ক্লাসের ফি চালু আছে। শুধু ক্লাস বদলালে ফি ভুল থেকে যাবে।",
  "This student already has marks in this class. Correcting the class would strand them.":
    "এই ক্লাসে এর নম্বর তোলা হয়ে গেছে, তাই ক্লাস আর বদলানো যাবে না।",
  "This student already has a report card in this class.":
    "এই ক্লাসে এর রিপোর্ট কার্ড হয়ে গেছে, তাই ক্লাস আর বদলানো যাবে না।",
  "Something changed since you looked, maybe a payment or another price. Check the list again.":
    "আপনি দেখার পরে কিছু বদলেছে, হয়তো কোনো পেমেন্ট বা অন্য রেট। লিস্টটা আবার দেখে নিন।",
  "Something changed since you looked, maybe a payment. Check the new amounts again.":
    "আপনি দেখার পরে কিছু বদলেছে, হয়তো কোনো পেমেন্ট। নতুন টাকার অঙ্ক আবার দেখে নিন।",
  "This student's billing is stopped. Start it again before changing their plan.":
    "এই স্টুডেন্টের বিলিং বন্ধ আছে। প্ল্যান বদলানোর আগে আবার চালু করুন।",
  "The two plans never begin a month or term on the same day after what is already paid, so this student can't be moved part-way.":
    "যা জমা হয়ে গেছে তার পরে দুটো প্ল্যানের মাস বা টার্ম একই দিনে শুরু হয় না, তাই মাঝপথে প্ল্যান বদলানো যাবে না।",
  "The new plan can't start on that day any more. Choose the start again.":
    "ওই দিন থেকে নতুন প্ল্যান আর শুরু করা যাবে না। শুরুর সময় আবার বেছে নিন।",
  "They are already in that class and section.":
    "এ আগেই ওই ক্লাস আর সেকশনে আছে।",
  "That section belongs to another session.":
    "এই সেকশন অন্য সেশনের।",
  "That section belongs to a different class.":
    "এই সেকশন অন্য ক্লাসের।",
  "This student changed a moment ago. Refresh and try again.":
    "এই স্টুডেন্টের ডেটা এইমাত্র বদলেছে। রিফ্রেশ করে আবার চেষ্টা করুন।",
  "A grade can't count in the total. Turn off 'counts' or use marks.":
    "গ্রেড মোটে গোনা যায় না। 'counts' বন্ধ করুন বা নম্বর দিন।",
  "Enter the school's UPI ID, or turn the QR off.":
    "স্কুলের UPI ID দিন, বা QR বন্ধ করুন।",
  "Upload the QR image, or turn the QR off.":
    "QR-এর ছবি আপলোড করুন, বা QR বন্ধ করুন।",
  "Nobody here owes anything right now.":
    "এখন কারও কিছু বাকি নেই।",
  "This session is closed. Fees can be viewed, but nothing new can be collected, billed or changed.":
    "এই সেশন বন্ধ। ফি দেখা যাবে, কিন্তু নতুন করে ফি জমা, বিল বা কোনো বদল হবে না।",
  "This session is closing. Its fees can still be collected, but nothing new can be billed in it.":
    "এই সেশন বন্ধ হচ্ছে। ফি এখনও জমা নেওয়া যাবে, কিন্তু নতুন করে বিল হবে না।",
  "This class has no active fee structure for the session, so there is nothing to bill.":
    "এই সেশনে এই ক্লাসের কোনো চালু ফি স্ট্রাকচার নেই, তাই বিল করার কিছু নেই।",
  "That fee structure is not for this student's class.":
    "এই ফি স্ট্রাকচার এই স্টুডেন্টের ক্লাসের নয়।",
  "This class has more than one fee structure. Choose which one this student is on.":
    "এই ক্লাসের একাধিক ফি স্ট্রাকচার আছে। এই স্টুডেন্ট কোনটায়, বেছে নিন।",
  "Add at least one fee to this structure before billing starts.":
    "বিল শুরুর আগে এই স্ট্রাকচারে অন্তত একটা ফি অ্যাড করুন।",
  "Class not found in this school.":
    "এই স্কুলে ক্লাসটা পাওয়া গেল না।",
  "Academic year not found in this school.":
    "এই স্কুলে সেশনটা পাওয়া গেল না।",
  "Section not found in this school.":
    "এই স্কুলে সেকশনটা পাওয়া গেল না।",
  "The section is not in the class being billed.":
    "সেকশনটা যে ক্লাসের বিল হচ্ছে সেই ক্লাসে নেই।",
  "An opening balance cannot originate from the year it lands in.":
    "আগের বাকি যে বছরে আসছে, সেই বছর থেকেই তৈরি হতে পারে না।",
  "Enter an amount above zero.":
    "শূন্যের বেশি টাকা দিন।",
  "Student not found in this school.":
    "এই স্কুলে স্টুডেন্টটিকে পাওয়া গেল না।",
  "This student already has previous dues recorded. Cancel that entry to correct it.":
    "এই স্টুডেন্টের আগের বাকি আগেই লেখা আছে। ঠিক করতে সেই এন্ট্রি ক্যানসেল করুন।",
  "This entry was already cancelled.":
    "এই এন্ট্রি আগেই ক্যানসেল হয়ে গেছে।",
  "Money was already paid on this entry. Refund that payment before cancelling it.":
    "এই এন্ট্রিতে আগেই টাকা জমা হয়েছে। ক্যানসেলের আগে সেই পেমেন্ট রিফান্ড করুন।",
  "Fee type not found in this school.":
    "এই স্কুলে ফি-র ধরনটা পাওয়া গেল না।",
  "The charge's date has to be inside the session.":
    "চার্জের তারিখ সেশনের মধ্যে হতে হবে।",
  "Couldn't set up one-off charges for this school. Please try again.":
    "এই স্কুলের জন্য এককালীন চার্জ সেট করা গেল না। আবার চেষ্টা করুন।",
  "Only a due with no payment on it can be cancelled. Refund the payment first.":
    "শুধু যে বাকিতে কোনো পেমেন্ট নেই, সেটাই ক্যানসেল করা যায়। আগে পেমেন্ট রিফান্ড করুন।",
  "Say why this due is owed again.":
    "এই বাকি আবার কেন দিতে হবে, লিখুন।",
  "This due isn't cancelled.":
    "এই বাকি ক্যানসেল করা নয়।",
  "This due was cancelled automatically (the student left, was paused, stopped a service, or isn't a new admission). Undo that instead.":
    "এই বাকি নিজে থেকে ক্যানসেল হয়েছিল (স্টুডেন্ট চলে গেছে, পজ হয়েছে, কোনো সার্ভিস বন্ধ করেছে, বা নতুন ভর্তি নয়)। সেটাই আগে আনডু করুন।",
  "The student was away for all of this period, so it isn't owed.":
    "স্টুডেন্ট এই পুরো সময়টা ছিল না, তাই এটা বাকি নয়।",
  "A fee for new students already has money on it (or was waived), so this can't change. Refund it first.":
    "নতুন স্টুডেন্টদের ফি-তে আগেই টাকা জমা হয়েছে (বা ছাড় দেওয়া হয়েছে), তাই এটা বদলানো যাবে না। আগে রিফান্ড করুন।",
  "Fees are already being billed in this session, so its start date can't move and it can't be made shorter. You can still extend its end.":
    "এই সেশনে ফি-র বিল শুরু হয়ে গেছে, তাই শুরুর তারিখ সরানো বা সেশন ছোট করা যাবে না। শেষের তারিখ বাড়াতে পারেন।",
  "Those months are not all in this session.":
    "এই মাসগুলোর সবকটা এই সেশনের নয়।",
  "Those fee heads are not all in this school.":
    "এই ফি-র খাতগুলোর সবকটা এই স্কুলের নয়।",
  "Receipts have already been issued past that number. Choose a higher one.":
    "এই নম্বরের পরেও রসিদ দেওয়া হয়ে গেছে। আরও বড় নম্বর দিন।",
  "Dues are already being created. Wait for that to finish.":
    "বাকি তৈরি হচ্ছে। শেষ হওয়া পর্যন্ত অপেক্ষা করুন।",
  "This student already has this same concession. To give more, withdraw it and add one for the full amount.":
    "এই স্টুডেন্টের এই একই ছাড় আগেই আছে। বেশি দিতে হলে আগেরটা তুলে নিয়ে পুরো টাকার একটা ছাড় দিন।",
  "An installment can appear only once in a payment.":
    "একটা পেমেন্টে একটা কিস্তি একবারই থাকতে পারে।",
  "An installment can be discounted only once in a payment.":
    "একটা পেমেন্টে একটা কিস্তিতে একবারই ডিসকাউন্ট দেওয়া যায়।",
  "A discount must be an amount above zero.":
    "ডিসকাউন্ট শূন্যের বেশি হতে হবে।",
  "Add a short reason for the discount.":
    "ডিসকাউন্টের ছোট একটা কারণ লিখুন।",
  "A payment must allocate a positive amount.":
    "পেমেন্টে শূন্যের বেশি টাকা ভাগ করতে হবে।",
  "Each opening balance allocation must be a positive amount.":
    "আগের বাকির প্রতিটা ভাগ শূন্যের বেশি হতে হবে।",
  "An opening balance can appear only once in a payment.":
    "একটা পেমেন্টে আগের বাকি একবারই থাকতে পারে।",
  "One of the installments does not exist in this school.":
    "একটা কিস্তি এই স্কুলে নেই।",
  "Every allocated installment must belong to the paying student.":
    "সব কিস্তি যে স্টুডেন্ট টাকা দিচ্ছে তারই হতে হবে।",
  "Every allocated installment must belong to the payment's academic year.":
    "সব কিস্তি পেমেন্টের সেশনেরই হতে হবে।",
  "One of these months was waived or cancelled, so it can't be paid. Check the dues and try again.":
    "এই মাসগুলোর একটায় ছাড় দেওয়া হয়েছে বা ক্যানসেল হয়েছে, তাই টাকা নেওয়া যাবে না। বাকি দেখে আবার চেষ্টা করুন।",
  "One of the opening balances does not exist in this school.":
    "আগের বাকির একটা এই স্কুলে নেই।",
  "Every opening balance paid must belong to the paying student.":
    "আগের বাকি যে স্টুডেন্ট টাকা দিচ্ছে তারই হতে হবে।",
  "An opening balance is paid in the academic year it was carried into.":
    "আগের বাকি সেই সেশনে জমা হয়, যে সেশনে সেটা টেনে আনা হয়েছে।",
  "These previous dues were waived or cancelled, so they can't be paid. Check the dues and try again.":
    "এই আগের বাকিতে ছাড় দেওয়া হয়েছে বা ক্যানসেল হয়েছে, তাই টাকা নেওয়া যাবে না। বাকি দেখে আবার চেষ্টা করুন।",
  "This payment already has a refund against it, so it can't be marked bounced. Recover the refund first, then reverse the payment.":
    "এই পেমেন্টে আগেই রিফান্ড হয়েছে, তাই বাউন্স দেখানো যাবে না। আগে রিফান্ডের টাকা ফেরত নিন, তারপর পেমেন্ট উল্টে দিন।",
  "Part of this receipt was already given back as money back only, so it can't be reversed. Record what is still owed as previous dues instead.":
    "এই রসিদের কিছুটা আগেই শুধু টাকা ফেরত হিসেবে দেওয়া হয়েছে, তাই এটা উল্টানো যাবে না। যা এখনও বাকি, সেটা আগের বাকি হিসেবে লিখুন।",
  "The refund date can't be in the future.":
    "রিফান্ডের তারিখ ভবিষ্যতের হতে পারে না।",
  "The refund date can't be before the payment date.":
    "রিফান্ডের তারিখ পেমেন্টের তারিখের আগে হতে পারে না।",
  "Enter a refund amount above zero.":
    "শূন্যের বেশি রিফান্ডের টাকা দিন।",
  "\"Money back only\" is for a closed session. In an open session the dues it came off are owed again; cancel or waive them if they shouldn't be.":
    "\"শুধু টাকা ফেরত\" বন্ধ সেশনের জন্য। চালু সেশনে যে বাকি থেকে কাটা হয়েছিল তা আবার বাকি হয়; দরকার না থাকলে ক্যানসেল বা ছাড় দিন।",
  "This due is already waived.":
    "এই বাকি আগেই মাফ হয়ে গেছে।",
  "This due was cancelled, so there is nothing to waive.":
    "এই বাকি ক্যানসেল হয়েছে, তাই মাফ করার কিছু নেই।",
  "There is nothing left to waive on this due.":
    "এই বাকিতে মাফ করার মতো আর কিছু নেই।",
  "Nothing is waived on this due.":
    "এই বাকিতে কিছু মাফ করা নেই।",
  "Say why this is owed again.":
    "কেন আবার বাকি, লিখুন।",
  "This isn't owed any more: the student was away for all of it, or has moved to another fee plan.":
    "এটা আর বাকি নয়: স্টুডেন্ট পুরো সময়টা ছিল না, বা অন্য ফি প্ল্যানে চলে গেছে।",
  "This was not saved. This student's fees would not add up after it, so nothing was changed. Please contact mskool support.":
    "এটা সেভ হয়নি। সেভ হলে এই স্টুডেন্টের ফি-র হিসেব মিলত না, তাই কিছুই বদলানো হয়নি। mskool সাপোর্টে জানান।",
  "The payment exceeds the student's outstanding dues, which the portal does not accept.":
    "পেমেন্ট স্টুডেন্টের মোট বাকির চেয়ে বেশি, পোর্টাল তা নেয় না।",
  "There is no running session to record this in. Make a session current first.":
    "এটা লেখার মতো কোনো চালু সেশন নেই। আগে একটা সেশন চালু করুন।",
  "This session is already closed.":
    "এই সেশন আগেই বন্ধ হয়ে গেছে।",
  "Only a session that is closing can be closed. Make the next session current first.":
    "শুধু বন্ধ হতে থাকা সেশনই বন্ধ করা যায়। আগে পরের সেশন চালু করুন।",
  "Make the next session current before closing this one.":
    "এটা বন্ধ করার আগে পরের সেশন চালু করুন।",
  "Say why the session is being reopened.":
    "সেশন কেন আবার খোলা হচ্ছে, লিখুন।",
  "This session isn't closed.":
    "এই সেশন বন্ধ নয়।",
  "Money was already collected on the fees this session carried forward, so it can't be reopened.":
    "এই সেশন থেকে টেনে আনা ফি-তে আগেই টাকা জমা হয়েছে, তাই আবার খোলা যাবে না।",
  "This fee type is already in use, so its kind can't change. Create a new fee type instead.":
    "এই ফি-র ধরন ব্যবহার হচ্ছে, তাই এর রকম বদলানো যাবে না। নতুন ফি-র ধরন তৈরি করুন।",
  "Those periods are not all in this session.":
    "এই পিরিয়ডগুলোর সবকটা এই সেশনের নয়।",
  "Choose at least one period for this fee.":
    "এই ফি-র জন্য অন্তত একটা সময় বেছে নিন।",
  "This is an optional fee type. Students join it as a service, so it cannot also sit on a fee structure.":
    "এটা অপশনাল ফি। স্টুডেন্টরা এটা সার্ভিস হিসেবে নেয়, তাই এটা ফি স্ট্রাকচারে রাখা যাবে না।",
  "This fee already has dues, so how often it's charged can't change. You can still change its price or months.":
    "এই ফি-তে আগেই বাকি তৈরি হয়েছে, তাই কতদিন পরপর নেওয়া হবে তা বদলানো যাবে না। দাম বা মাস বদলাতে পারেন।",
  "Those sections are not all in this structure's class.":
    "এই সেকশনগুলোর সবকটা এই স্ট্রাকচারের ক্লাসের নয়।",
  "One of those sections is already on another fee structure.":
    "এই সেকশনগুলোর একটা আগেই অন্য ফি স্ট্রাকচারে আছে।",
  "Only optional-category fee heads can be subscribed to.":
    "শুধু অপশনাল ফি-র খাতেই নাম লেখানো যায়।",
  "This student is already on this service.":
    "এই স্টুডেন্ট আগেই এই সার্ভিসে আছে।",
  "That fee head is not part of the assigned structure, so the concession has nothing to apply to.":
    "এই ফি-র খাত দেওয়া স্ট্রাকচারে নেই, তাই ছাড় দেওয়ার কিছু নেই।",
  "Nothing is left for this concession to apply to: those dues are already paid or fall outside its dates.":
    "এই ছাড় দেওয়ার মতো কিছু বাকি নেই: সেই বাকি আগেই জমা হয়েছে বা তারিখের বাইরে।",
  "A percentage concession can be at most 100%.":
    "শতাংশ ছাড় 100%-এর বেশি হতে পারে না।",
  "Only a quiz takes questions.":
    "শুধু কুইজেই প্রশ্ন থাকে।",
  "The time for this quiz is over.":
    "এই কুইজের সময় শেষ।",
  "This quiz has already been handed in.":
    "এই কুইজ আগেই জমা হয়ে গেছে।",
  "This type of homework can't come back that way.":
    "এই ধরনের হোমওয়ার্ক এভাবে ফেরত আসে না।",
  "Only work that comes back to you can be graded.":
    "শুধু যে কাজ আপনার কাছে ফেরত আসে, তাতেই গ্রেড দেওয়া যায়।",
  "This type of homework can't be graded that way.":
    "এই ধরনের হোমওয়ার্কে এভাবে গ্রেড দেওয়া যায় না।",
  "Say what the marks are out of.":
    "কত নম্বরের মধ্যে, লিখুন।",
  "That date isn't valid.":
    "এই তারিখ ঠিক নয়।",
  "One of the classes could not be found.":
    "একটা ক্লাস পাওয়া গেল না।",
  "All the classes must be from the same year.":
    "সব ক্লাস একই বছরের হতে হবে।",
  "The school has no grade letters set up yet. Use marks or a remark instead.":
    "স্কুলে এখনও গ্রেড সেট করা নেই। নম্বর বা মন্তব্য দিন।",
  "One of the students is not in these classes.":
    "একজন স্টুডেন্ট এই ক্লাসগুলোর কোনোটায় নেই।",
  "Add questions before giving the quiz.":
    "কুইজ দেওয়ার আগে প্রশ্ন অ্যাড করুন।",
  "The due time has already passed. Pick a later one.":
    "জমার সময় পেরিয়ে গেছে। পরের কোনো সময় দিন।",
  "These classes have no students yet, so there is nobody to give it to.":
    "এই ক্লাসগুলোতে এখনও স্টুডেন্ট নেই, তাই কাউকে দেওয়ার নেই।",
  "Late work can't end before the due time.":
    "লেট জমার সময় জমার সময়ের আগে শেষ হতে পারে না।",
  "It can't be given after it is due.":
    "জমার সময়ের পরে দেওয়া যাবে না।",
  "That subject could not be found.":
    "বিষয়টা পাওয়া গেল না।",
  "This homework is no longer open, so it can't be edited.":
    "এই হোমওয়ার্ক আর খোলা নেই, তাই এডিট করা যাবে না।",
  "Work has already come back, so the classes, how it comes back and grading are fixed now.":
    "কাজ জমা পড়ে গেছে, তাই ক্লাস, জমার ধরন আর গ্রেডিং এখন আর বদলাবে না।",
  "It has been given already. Give it to another class instead.":
    "এটা আগেই দেওয়া হয়ে গেছে। অন্য ক্লাসকে দিন।",
  "The new due time has already passed.":
    "নতুন জমার সময় আগেই পেরিয়ে গেছে।",
  "This homework has already been given.":
    "এই হোমওয়ার্ক আগেই দেওয়া হয়ে গেছে।",
  "This homework is not just given, so it can't be undone.":
    "এই হোমওয়ার্ক এইমাত্র দেওয়া হয়নি, তাই আনডু করা যাবে না।",
  "It's too late to undo. Cancel the homework instead.":
    "আনডু করার সময় পেরিয়ে গেছে। হোমওয়ার্কটা ক্যানসেল করুন।",
  "A student has already started on it. Cancel the homework instead.":
    "একজন স্টুডেন্ট আগেই শুরু করে দিয়েছে। হোমওয়ার্কটা ক্যানসেল করুন।",
  "Only a homework that was never given can be deleted. Cancel it instead.":
    "শুধু কখনো না দেওয়া হোমওয়ার্কই ডিলিট করা যায়। এটা ক্যানসেল করুন।",
  "It was never given. Delete the draft instead.":
    "এটা কখনো দেওয়াই হয়নি। ড্রাফটটা ডিলিট করুন।",
  "Only a given homework can be closed.":
    "শুধু দেওয়া হোমওয়ার্কই বন্ধ করা যায়।",
  "Edit the draft to change its due time.":
    "জমার সময় বদলাতে ড্রাফট এডিট করুন।",
  "That class was not given this homework.":
    "এই ক্লাসকে এই হোমওয়ার্ক দেওয়া হয়নি।",
  "Give the draft first, then give it to another class.":
    "আগে ড্রাফটটা দিন, তারপর অন্য ক্লাসকে দিন।",
  "That week isn't valid.":
    "এই সপ্তাহ ঠিক নয়।",
  "Give the homework before checking it.":
    "চেক করার আগে হোমওয়ার্কটা দিন।",
  "That grade isn't one of the school's.":
    "এই গ্রেড স্কুলের গ্রেডের মধ্যে নেই।",
  "Only a given homework can be checked.":
    "শুধু দেওয়া হোমওয়ার্কই চেক করা যায়।",
  "Nothing comes back for this homework, so there is nothing to check.":
    "এই হোমওয়ার্কে কিছু জমা পড়ে না, তাই চেক করার কিছু নেই।",
  "Only work sent in the app can be sent back.":
    "শুধু অ্যাপে পাঠানো কাজই ফেরত পাঠানো যায়।",
  "This homework was cancelled.":
    "এই হোমওয়ার্ক ক্যানসেল হয়েছে।",
  "Nothing has been sent yet, so there is nothing to send back.":
    "এখনও কিছু জমা পড়েনি, তাই ফেরত পাঠানোর কিছু নেই।",
  "This homework isn't ticked off.":
    "এই হোমওয়ার্কে টিক দেওয়া হয়নি।",
  "It's past the time to tick this one.":
    "এটায় টিক দেওয়ার সময় পেরিয়ে গেছে।",
  "This tick can't be undone any more.":
    "এই টিক আর আনডু করা যাবে না।",
  "This homework isn't taking work now.":
    "এই হোমওয়ার্ক এখন কাজ নিচ্ছে না।",
  "This has been checked already.":
    "এটা আগেই চেক হয়ে গেছে।",
  "No one on this list can get a card. Cards print for students who have a class this session.":
    "এই লিস্টের কেউ কার্ড পাবে না। এই সেশনে যাদের ক্লাস আছে, শুধু তাদের কার্ড প্রিন্ট হয়।",
  "This ID card design can't be printed. Open it on the web and save it again.":
    "এই আইডি কার্ড ডিজাইন প্রিন্ট করা যাবে না। ওয়েবে খুলে আবার সেভ করুন।",
  "Marks entry is not open for this exam.":
    "এই পরীক্ষার নম্বর দেওয়া খোলা নেই।",
  "Write a title.":
    "একটা টাইটেল লিখুন।",
  "Pick another branch.":
    "অন্য ব্রাঞ্চ বেছে নিন।",
  "The date paid can't be in the future.":
    "টাকা দেওয়ার তারিখ ভবিষ্যতের হতে পারে না।",
  "The same month is in the list twice.":
    "একই মাস লিস্টে দুবার আছে।",
  "That payment is already cancelled.":
    "এই পেমেন্ট আগেই ক্যানসেল হয়েছে।",
  "This old amount was closed after the payment, so the payment can't be cancelled.":
    "পেমেন্টের পরে এই পুরনো বাকি বন্ধ হয়েছে, তাই পেমেন্ট ক্যানসেল করা যাবে না।",
  "That old amount is already closed.":
    "এই পুরনো বাকি আগেই বন্ধ হয়ে গেছে।",
  "Something is already paid from this. Close it with a reason and type the right amount again.":
    "এর থেকে আগেই কিছু টাকা দেওয়া হয়েছে। কারণ লিখে বন্ধ করুন, তারপর ঠিক টাকাটা আবার লিখুন।",
  "Pick a month in this year or the next.":
    "এই বছরের বা পরের বছরের একটা মাস বেছে নিন।",
  "The date given can't be in the future.":
    "দেওয়ার তারিখ ভবিষ্যতের হতে পারে না।",
  "The monthly amount is more than the advance.":
    "মাসিক টাকা অ্যাডভান্সের চেয়ে বেশি।",
  "Nothing is owed on that advance any more.":
    "এই অ্যাডভান্সে আর কিছু বাকি নেই।",
  "The date can't be in the future.":
    "তারিখ ভবিষ্যতের হতে পারে না।",
  "That is before the advance was given.":
    "এটা অ্যাডভান্স দেওয়ার আগের তারিখ।",
  "Nobody has pay to finalise.":
    "ফাইনাল করার মতো কারও বেতন নেই।",
  "An advance this month took back from was closed after it, so it has to stay as it is. Put it right in the next month.":
    "এই মাসে যে অ্যাডভান্স থেকে কাটা হয়েছিল তা পরে বন্ধ হয়েছে, তাই এটা যেমন আছে তেমনই থাকবে। পরের মাসে ঠিক করুন।",
  "This role is given for one branch. Pick a branch.":
    "এই রোল একটা ব্রাঞ্চের জন্য। একটা ব্রাঞ্চ বাছুন।",
  "This role is for one branch, so it can't be given something that changes every branch.":
    "এই রোল একটা ব্রাঞ্চের জন্য, তাই সব ব্রাঞ্চ বদলে যায় এমন কিছু একে দেওয়া যায় না।",
  "Only an Org admin can give, change or take away this role.":
    "এই রোল শুধু অর্গ অ্যাডমিন দিতে, বদলাতে বা সরাতে পারেন।",
  "They are an Org admin or School admin. Only an Org admin can change this.":
    "উনি অর্গ অ্যাডমিন বা স্কুল অ্যাডমিন। এটা শুধু অর্গ অ্যাডমিন বদলাতে পারেন।",
  "You can't change your own pay. Ask the org admin.":
    "নিজের বেতন নিজে বদলানো যায় না। ট্রাস্ট অ্যাডমিনকে বলুন।",
  "Payroll isn't set up in this branch yet.":
    "এই ব্রাঞ্চে এখনও বেতন সেট করা হয়নি।",
  "Payroll is already set up in this branch.":
    "এই ব্রাঞ্চে বেতন আগেই সেট করা আছে।",
  "Start with last month, this month or next month. Type older unpaid salary as an amount owed.":
    "গত মাস, এই মাস বা পরের মাস থেকে শুরু করুন। পুরনো বাকি বেতন বাকি টাকা হিসেবে লিখুন।",
  "A month has already been added, so the first month can't change.":
    "একটা মাস আগেই অ্যাড হয়ে গেছে, তাই প্রথম মাস আর বদলানো যাবে না।",
  "Staff attendance isn't started in this branch yet, so unpaid days have to be typed.":
    "এই ব্রাঞ্চে স্টাফ হাজিরা এখনও শুরু হয়নি, তাই বিনা বেতনের দিন টাইপ করতে হবে।",
  "PF and tax come to more than the salary.":
    "PF আর ট্যাক্স মিলে বেতনের চেয়ে বেশি হয়ে যাচ্ছে।",
  "Start this from the 1st of a month. Only a monthly salary can change part way through one.":
    "মাসের 1 তারিখ থেকে শুরু করুন। শুধু মাসিক বেতনই মাসের মাঝে বদলানো যায়।",
  "Type the days worked.":
    "কাজের দিন টাইপ করুন।",
  "Say why the amount is different.":
    "টাকা কেন আলাদা, লিখুন।",
  "Those days can't be worked out.":
    "এই দিনগুলো হিসেব করা যাচ্ছে না।",
  "This is already paid, so there is nothing to hold.":
    "এটা আগেই দেওয়া হয়ে গেছে, তাই আটকানোর কিছু নেই।",
  "That month is outside the session.":
    "এই মাস সেশনের বাইরে।",
  "Another design already has that name.":
    "এই নামে অন্য ডিজাইন আগেই আছে।",
  "Every card here is held back.":
    "এখানে সব কার্ড আটকে রাখা আছে।",
  "No published cards to print here.":
    "এখানে প্রিন্ট করার মতো পাবলিশ করা কার্ড নেই।",
  "That's more than 200 cards. Print a section or pick students.":
    "এটা 200-র বেশি কার্ড। একটা সেকশন বা কিছু স্টুডেন্ট বেছে নিন।",
  "A student isn't in this class this year.":
    "একজন স্টুডেন্ট এই বছর এই ক্লাসে নেই।",
  "An adjustment of 0 changes nothing. Remove it instead.":
    "0-র অ্যাডজাস্টমেন্টে কিছু বদলায় না। এটা সরিয়ে দিন।",
  "Grace needs a per-subject cap above 0, and a total cap at least as large.":
    "গ্রেসে প্রতি বিষয়ে 0-র বেশি লিমিট লাগবে, আর মোট লিমিট অন্তত ততটা।",
  "A must-pass subject isn't one of this school's subjects.":
    "একটা অবশ্যই-পাস বিষয় এই স্কুলের বিষয় নয়।",
  "Every exam must belong to this academic year.":
    "সব পরীক্ষা এই সেশনের হতে হবে।",
  "Every term must belong to this academic year.":
    "সব টার্ম এই সেশনের হতে হবে।",
  "A term result uses only that term's exams.":
    "টার্মের রেজাল্টে শুধু সেই টার্মের পরীক্ষাই থাকে।",
  "Marks or the rules changed after you opened this. Look again, then publish.":
    "আপনি খোলার পরে নম্বর বা নিয়ম বদলেছে। আবার দেখে তারপর পাবলিশ করুন।",
  "This exam is locked. Unlock it to change its results.":
    "এই পরীক্ষা লক করা। রেজাল্ট বদলাতে আনলক করুন।",
  "Publish every exam this result uses first.":
    "এই রেজাল্টে যত পরীক্ষা আছে, আগে সেগুলো পাবলিশ করুন।",
  "Publish every term this result uses first.":
    "এই রেজাল্টে যত টার্ম আছে, আগে সেগুলো পাবলিশ করুন।",
  "Marks changed while publishing. Look again, then publish.":
    "পাবলিশের সময় নম্বর বদলে গেছে। আবার দেখে তারপর পাবলিশ করুন।",
  "Say why the mark changed.":
    "নম্বর কেন বদলাল, লিখুন।",
  "This exam is locked. Unlock it to correct a mark.":
    "এই পরীক্ষা লক করা। নম্বর ঠিক করতে আনলক করুন।",
  "This mark isn't published yet. Change it in marks entry.":
    "এই নম্বর এখনও পাবলিশ হয়নি। নম্বর দেওয়ার পেজে বদলান।",
  "Give a mark, a grade, Absent or Exempt.":
    "নম্বর, গ্রেড, অ্যাবসেন্ট বা ছাড় — একটা দিন।",
  "Only a published exam can be locked.":
    "শুধু পাবলিশ হওয়া পরীক্ষাই লক করা যায়।",
  "Say why the exam is being unlocked.":
    "পরীক্ষা কেন আনলক হচ্ছে, লিখুন।",
  "This exam isn't locked.":
    "এই পরীক্ষা লক করা নয়।",
  "Teachers get their access from what they teach. Give them classes in Teaching instead.":
    "টিচারদের অ্যাক্সেস আসে তাঁরা যা পড়ান তা থেকে। টিচিং-এ ক্লাস দিন।",
  "They have left. Bring them back first.":
    "উনি চলে গেছেন। আগে ফিরিয়ে আনুন।",
  "They already have this role.":
    "ওঁর এই রোল আগেই আছে।",
  "Teacher roles follow Teaching. Change it there.":
    "টিচারের রোল টিচিং থেকে ঠিক হয়। ওখানে বদলান।",
  "Create the session first: classes and subjects belong to a session.":
    "আগে সেশন তৈরি করুন: ক্লাস আর বিষয় একটা সেশনের মধ্যে থাকে।",
  "That branch has no classes to copy.":
    "ওই ব্রাঞ্চে কপি করার মতো ক্লাস নেই।",
  "Create the session first: fee plans belong to a session.":
    "আগে সেশন তৈরি করুন: ফি প্ল্যান একটা সেশনের মধ্যে থাকে।",
  "A change of week falls outside the session.":
    "সপ্তাহের একটা বদল সেশনের বাইরে পড়ছে।",
  "Two classes in the draft have the same name.":
    "ড্রাফটে দুটো ক্লাসের একই নাম।",
  "Two classes in the draft sit at the same position.":
    "ড্রাফটে দুটো ক্লাস একই জায়গায় আছে।",
  "Create the session first, then set your first day on mskool.":
    "আগে সেশন তৈরি করুন, তারপর mskool-এ আপনার প্রথম দিন দিন।",
  "This step can't be skipped: the rest of setup needs it.":
    "এই ধাপ বাদ দেওয়া যাবে না: সেটআপের বাকিটা এর উপর নির্ভর করে।",
  "Setup can't start over once students or payments are in.":
    "স্টুডেন্ট বা পেমেন্ট ঢুকে গেলে সেটআপ আবার গোড়া থেকে শুরু করা যায় না।",
  "Staff attendance isn't started in this branch yet.":
    "এই ব্রাঞ্চে স্টাফ হাজিরা এখনও শুরু হয়নি।",
  "Staff attendance starts after this day.":
    "স্টাফ হাজিরা এই দিনের পরে শুরু।",
  "This day hasn't come yet. Only leave can be entered.":
    "এই দিন এখনও আসেনি। শুধু ছুটি দেওয়া যাবে।",
  "Staff attendance is already started in this branch.":
    "এই ব্রাঞ্চে স্টাফ হাজিরা আগেই শুরু হয়ে গেছে।",
  "That is too long ago. Pick a day in this school year or the last one.":
    "এটা অনেক আগের। এই স্কুল বছর বা গত বছরের একটা দিন বেছে নিন।",
  "Pick a day in the next three months.":
    "পরের তিন মাসের মধ্যে একটা দিন বেছে নিন।",
  "Days before that are already marked, so it can only move earlier.":
    "এর আগের দিনগুলোতে হাজিরা নেওয়া হয়ে গেছে, তাই শুধু আরও আগে সরানো যাবে।",
  "The last day is before the first day.":
    "শেষ দিন প্রথম দিনের আগে পড়ছে।",
  "That is more than a year.":
    "এটা এক বছরের বেশি।",
  "Staff attendance starts after the first of these days.":
    "স্টাফ হাজিরা এই দিনগুলোর প্রথমটার পরে শুরু।",
  "Staff already work these days like that, so there is nothing to change.":
    "স্টাফরা এই দিনগুলোতে আগেই এভাবে কাজ করেন, তাই বদলানোর কিছু নেই।",
  "Keep at least one working day.":
    "অন্তত একটা কাজের দিন রাখুন।",
  "This one is needed, so it can't be removed. You can rename it.":
    "এটা দরকারি, তাই সরানো যাবে না। নাম বদলাতে পারেন।",
  "Someone is on this leave now or has it planned. Change that first.":
    "কেউ এখন এই ছুটিতে আছেন বা নেওয়ার কথা। আগে সেটা বদলান।",
  "The phone isn't sure where it is. Go near a window or outside and try again.":
    "ফোন ঠিক বুঝতে পারছে না কোথায় আছে। জানলার কাছে বা বাইরে গিয়ে আবার চেষ্টা করুন।",
  "Your school marks attendance itself now. You don't need to check in.":
    "আপনার স্কুল এখন নিজেরাই হাজিরা নেয়। আপনাকে চেক-ইন করতে হবে না।",
  "That check-in is too old to send. Ask the office to mark that day.":
    "এই চেক-ইন পাঠানোর পক্ষে অনেক পুরনো। ওই দিনের হাজিরা অফিসকে দিতে বলুন।",
  "You aren't on the staff list for this day. Ask the office.":
    "এই দিনের স্টাফ লিস্টে আপনি নেই। অফিসে জিজ্ঞেস করুন।",
  "Someone has already answered this.":
    "এর উত্তর আগেই কেউ দিয়ে দিয়েছেন।",
  "Set where the school is first.":
    "আগে স্কুলের লোকেশন সেট করুন।",
  "A phone number is 10 digits.":
    "ফোন নম্বর 10 সংখ্যার হয়।",
  "They are suspended. Lift the suspension first.":
    "উনি সাসপেন্ড আছেন। আগে সাসপেনশন তুলুন।",
  "Only current staff can be invited. Bring them back first.":
    "শুধু এখনকার স্টাফকেই ইনভাইট করা যায়। আগে ফিরিয়ে আনুন।",
  "Add their 10-digit phone number first.":
    "আগে ওঁর 10 সংখ্যার ফোন নম্বর দিন।",
  "The date they are back can't be before today.":
    "ফেরার তারিখ আজকের আগে হতে পারে না।",
  "Too many uploads are in progress. Wait for them to finish, then try again.":
    "অনেকগুলো আপলোড চলছে। শেষ হলে আবার চেষ্টা করুন।",
  "That file is empty. Choose a photo and try again.":
    "ফাইলটা ফাঁকা। একটা ছবি বেছে আবার চেষ্টা করুন।",
  "That file is too large. Choose a smaller one.":
    "ফাইলটা খুব বড়। ছোট একটা বেছে নিন।",
  "One of the files can't be used here. Upload it again and retry.":
    "একটা ফাইল এখানে চলবে না। আবার আপলোড করে চেষ্টা করুন।",
  "This is an old .xls file. Open it in Excel and save it as .xlsx, then choose it again.":
    "এটা পুরনো .xls ফাইল। Excel-এ খুলে .xlsx হিসেবে সেভ করুন, তারপর আবার বেছে নিন।",
  "We couldn't open this file. Save it as .xlsx or .csv and try again.":
    "ফাইলটা খোলা গেল না। .xlsx বা .csv হিসেবে সেভ করে আবার চেষ্টা করুন।",
  "This file has no rows.":
    "এই ফাইলে কোনো লাইন নেই।",
  "Choose an Excel (.xlsx) or .csv file.":
    "Excel (.xlsx) বা .csv ফাইল বেছে নিন।",
  "We couldn't find a header row in this file.":
    "এই ফাইলে হেডারের লাইন পাওয়া গেল না।",
  "This class has no sections yet.":
    "এই ক্লাসে এখনও কোনো সেকশন নেই।",
  "A row names a section not in this class.":
    "একটা লাইনে এমন সেকশন আছে যা এই ক্লাসে নেই।",
  "A row names another section.":
    "একটা লাইনে অন্য সেকশনের নাম আছে।",
  "Phone isn't 10 digits.":
    "ফোন 10 সংখ্যার নয়।",
  "Relation isn't one we know.":
    "এই সম্পর্ক আমাদের জানা নেই।",
  "A new guardian needs a name and a phone.":
    "নতুন অভিভাবকের নাম আর ফোন লাগবে।",
  "The date of birth can't be in the future. Check the year.":
    "জন্ম তারিখ ভবিষ্যতের হতে পারে না। সালটা দেখুন।",
  "The admission date can't be in the future.":
    "ভর্তির তারিখ ভবিষ্যতের হতে পারে না।",
  "Enter the admission number.":
    "ভর্তি নং দিন।",
  "That is already their admission number.":
    "এটাই ওর ভর্তি নং।",
  "Their old class has been retired. Choose the class they are joining.":
    "ওর পুরনো ক্লাস বন্ধ হয়ে গেছে। যে ক্লাসে যোগ দিচ্ছে সেটা বেছে নিন।",
  "This exam is published. Its term grades can't move now.":
    "এই পরীক্ষা পাবলিশ হয়ে গেছে। এর টার্ম গ্রেড এখন আর সরানো যাবে না।",
  "Term grades were already typed in this exam. Clear them first, or keep the toggle on.":
    "এই পরীক্ষায় আগেই টার্ম গ্রেড টাইপ হয়েছে। আগে সেগুলো মুছুন, বা টগলটা চালু রাখুন।",
  "Use an ISO date: YYYY-MM-DD.":
    "তারিখ এভাবে দিন: YYYY-MM-DD।",
  "The year cannot end before it starts.":
    "বছর শুরুর আগে শেষ হতে পারে না।",
  "Use a 24-hour time: HH:MM or HH:MM:SS.":
    "24 ঘণ্টার সময় দিন: HH:MM বা HH:MM:SS।",
  "Half-day weekdays must be among the working weekdays.":
    "হাফ-ডের দিনগুলো কাজের দিনের মধ্যেই হতে হবে।",
  "Pick at least one day the school is open.":
    "স্কুল খোলা থাকে এমন অন্তত একটা দিন বেছে নিন।",
  "A range must end on or after it starts.":
    "শেষের তারিখ শুরুর দিন বা তার পরে হতে হবে।",
  "A period cannot end before it starts.":
    "পিরিয়ড শুরুর আগে শেষ হতে পারে না।",
  "Use a month: YYYY-MM.":
    "মাস এভাবে দিন: YYYY-MM।",
  "The history range must start on or before it ends.":
    "শুরুর তারিখ শেষের তারিখের আগে বা একই দিনে হতে হবে।",
  "Attendance history is limited to a 45-day range.":
    "হাজিরার হিস্ট্রি একবারে 45 দিনের বেশি দেখা যায় না।",
  "The range must start on or before it ends.":
    "শুরুর তারিখ শেষের তারিখের আগে বা একই দিনে হতে হবে।",
  "Day lists are limited to 31 days.":
    "একবারে 31 দিনের বেশি দেখা যায় না।",
  "Name is required":
    "নাম দিতে হবে",
  "Invalid email address":
    "ইমেল ঠিক নয়",
  "Password must be at least 8 characters long":
    "পাসওয়ার্ড অন্তত 8 অক্ষরের হতে হবে",
  "Confirm Password must be at least 8 characters long":
    "কনফার্ম পাসওয়ার্ড অন্তত 8 অক্ষরের হতে হবে",
  "Use a decimal like 62 or 62.5.":
    "62 বা 62.5-এর মতো সংখ্যা দিন।",
  "Use a percentage between 0 and 100.":
    "0 থেকে 100-র মধ্যে শতাংশ দিন।",
  "Weightage must be above 0.":
    "ওয়েটেজ 0-র বেশি হতে হবে।",
  "A band cannot end before it starts.":
    "গ্রেডের ভাগ শুরুর আগে শেষ হতে পারে না।",
  "A scale needs at least one band.":
    "স্কেলে অন্তত একটা ভাগ লাগবে।",
  "A compartment policy needs a subject cap.":
    "কম্পার্টমেন্ট নিয়মে বিষয়ের লিমিট লাগবে।",
  "Allowing grace marks needs both caps — per subject and total.":
    "গ্রেস নম্বর দিতে দুটো লিমিটই লাগবে — প্রতি বিষয়ে আর মোট।",
  "A supplementary or improvement exam must link the exam it redeems.":
    "সাপ্লিমেন্টারি বা ইমপ্রুভমেন্ট পরীক্ষায় আসল পরীক্ষাটা লিংক করতে হবে।",
  "Use HH:MM (24-hour).":
    "HH:MM (24 ঘণ্টা) দিন।",
  "Pass marks cannot exceed the maximum.":
    "পাস নম্বর ফুল মার্কসের বেশি হতে পারে না।",
  "An exemption needs its type.":
    "ছাড়ের ধরন দিন।",
  "That date does not exist.":
    "এই তারিখ হয় না।",
  "Use a decimal amount like 1250.00.":
    "1250.00-এর মতো টাকা দিন।",
  "A taxable fee head needs a tax percentage.":
    "ট্যাক্স লাগে এমন ফি-র খাতে ট্যাক্সের শতাংশ দিন।",
  "The structure needs a name.":
    "স্ট্রাকচারের একটা নাম দিন।",
  "Change the amount or the due date.":
    "টাকা বা জমার তারিখ বদলান।",
  "Use letters and numbers only.":
    "শুধু অক্ষর আর সংখ্যা দিন।",
  "The rule cannot end before it starts.":
    "নিয়ম শুরুর আগে শেষ হতে পারে না।",
  "The subscription cannot end before it starts.":
    "সার্ভিস শুরুর আগে শেষ হতে পারে না।",
  "The concession cannot end before it starts.":
    "ছাড় শুরুর আগে শেষ হতে পারে না।",
  "A cheque needs its number and bank.":
    "চেকের নম্বর আর ব্যাংক দিন।",
  "Keep each line to 80 characters.":
    "প্রতি লাইনে 80 অক্ষরের মধ্যে রাখুন।",
  "Keep this to three lines.":
    "তিন লাইনের মধ্যে রাখুন।",
  "Enter a UPI ID like school@bank.":
    "school@bank-এর মতো UPI ID দিন।",
  "Say why — the reason is recorded.":
    "কারণ লিখুন — এটা রেকর্ডে থাকবে।",
  "Use a number with up to 2 decimals":
    "দশমিকের পরে 2 ঘর পর্যন্ত সংখ্যা দিন",
  "Write a title":
    "একটা টাইটেল লিখুন",
  "Name the book":
    "বইয়ের নাম দিন",
  "Say what to fix":
    "কী ঠিক করতে হবে, লিখুন",
  "Add a photo or type your answer":
    "ছবি দিন বা উত্তর টাইপ করুন",
  "MCQ questions need at least two options":
    "MCQ প্রশ্নে অন্তত দুটো অপশন লাগবে",
  "Use a #rrggbb hex color.":
    "#rrggbb হেক্স রং দিন।",
  "Pick a class, a section, or at least one student.":
    "একটা ক্লাস, সেকশন বা অন্তত একজন স্টুডেন্ট বেছে নিন।",
  "Use lowercase letters, numbers, and hyphens only.":
    "শুধু ছোট হাতের অক্ষর, সংখ্যা আর হাইফেন দিন।",
  "Invalid PAN.":
    "PAN ঠিক নয়।",
  "Invalid pincode.":
    "পিনকোড ঠিক নয়।",
  "Use uppercase letters, numbers, and hyphens only.":
    "শুধু বড় হাতের অক্ষর, সংখ্যা আর হাইফেন দিন।",
  "UDISE code is 11 digits.":
    "UDISE কোড 11 সংখ্যার।",
  "Type whole rupees, like 32000.":
    "পুরো টাকায় লিখুন, যেমন 32000।",
  "Type an amount above zero.":
    "শূন্যের বেশি টাকা টাইপ করুন।",
  "Type a short reason.":
    "ছোট একটা কারণ লিখুন।",
  "Type what it is for.":
    "কীসের জন্য, লিখুন।",
  "At least 8 characters.":
    "অন্তত 8 অক্ষর।",
  "Pick a month.":
    "একটা মাস বেছে নিন।",
  "Pick a term.":
    "একটা টার্ম বেছে নিন।",
  "Use a #rrggbb colour.":
    "#rrggbb রং দিন।",
  "Give the design a name.":
    "ডিজাইনের একটা নাম দিন।",
  "A percentage like 33 or 33.5":
    "33 বা 33.5-এর মতো শতাংশ",
  "Marks like 5 or 2.5":
    "5 বা 2.5-এর মতো নম্বর",
  "Expiry must be in the future.":
    "মেয়াদ শেষের তারিখ ভবিষ্যতের হতে হবে।",
  "Use whole or half days.":
    "পুরো দিন বা হাফ দিন দিন।",
  "Use a time like 09:00.":
    "09:00-এর মতো সময় দিন।",
  "Type a name.":
    "একটা নাম টাইপ করুন।",
  "A pincode is 6 digits.":
    "পিনকোড 6 সংখ্যার।",
  "End the prefix with a letter or symbol, not a number.":
    "প্রিফিক্স অক্ষর বা চিহ্ন দিয়ে শেষ করুন, সংখ্যা দিয়ে নয়।",
  "Use letters, numbers, / - _ . or spaces.":
    "অক্ষর, সংখ্যা, / - _ . বা স্পেস দিন।",
  "Choose how many digits the number has.":
    "নম্বরে কত সংখ্যা থাকবে, বেছে নিন।",
  "The term cannot end before it starts.":
    "টার্ম শুরুর আগে শেষ হতে পারে না।",
  "Amounts go down to the paisa.":
    "টাকা পয়সা পর্যন্ত দেওয়া যায়।",
  "A week change ends before it starts.":
    "সপ্তাহের বদল শুরুর আগেই শেষ হচ্ছে।",
  "A holiday ends before it starts.":
    "ছুটি শুরুর আগেই শেষ হচ্ছে।",
  "Two subject types have the same name.":
    "দুটো বিষয়ের ধরনের একই নাম।",
  "A grade can't count toward the result.":
    "গ্রেড রেজাল্টে গোনা যায় না।",
  "The grades must run from 0 to 100 with no gaps.":
    "গ্রেড 0 থেকে 100 পর্যন্ত ফাঁক ছাড়া হতে হবে।",
  "Grace marks in all can't be less than for one subject.":
    "মোট গ্রেস নম্বর এক বিষয়ের গ্রেসের চেয়ে কম হতে পারে না।",
  "Two fee types have the same name.":
    "দুটো ফি-র ধরনের একই নাম।",
};

/**
 * Sentences with values in them. `{1}`, `{2}`… in the Bangla are the
 * captured groups, in order. Checked top to bottom; first match wins.
 */
export const SERVER_PATTERNS_BN: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(\d+) fees? of (.+), ₹(.+) in all, (?:was|were) never charged, because automatic billing is off\. .+ Close without them\?$/, "{2}-এর {1}টা ফি, মোট ₹{3}, কখনো ধরা হয়নি, কারণ অটোমেটিক বিলিং বন্ধ আছে। ধরতে হলে আগে অটোমেটিক বিলিং চালু করুন। এগুলো ছাড়াই বন্ধ করবেন?"],
  [/^(.+) has (.+) of fees up to this month that were never charged\. Charge them first\.$/, "{1}-এর এই মাস পর্যন্ত {2} ফি কখনো ধরা হয়নি। আগে সেটা ধরুন।"],
  [/^(.+) still owes (.+) from (\d{4}.*)\.$/, "{1}-এর {3}-এর {2} এখনো বাকি।"],
  [/^Concessions don't cover services like transport\. Stop the service and start it again at the lower price\.$/, "ট্রান্সপোর্টের মতো সার্ভিসে ছাড় হয় না। সার্ভিস বন্ধ করে কম দামে আবার চালু করুন।"],
  [/^This fee is only for new students\. Mark the student as a new admission first\.$/, "এই ফি শুধু নতুন স্টুডেন্টদের জন্য। আগে স্টুডেন্টকে নতুন ভর্তি হিসেবে মার্ক করুন।"],
  [/^₹(.+) was already taken from this student just now \(receipt (.+)\)\. Take it again\?$/, "এই স্টুডেন্টের থেকে ₹{1} এইমাত্র নেওয়া হয়েছে (রসিদ {2})। আবার নেবেন?"],
  [/^₹(.+) was already taken from this student (\d+) min ago \(receipt (.+)\)\. Take it again\?$/, "এই স্টুডেন্টের থেকে ₹{1} {2} মিনিট আগে নেওয়া হয়েছে (রসিদ {3})। আবার নেবেন?"],
  // Who marks attendance (ADR-105)
  [/^You can't mark this section's attendance that day\. Ask the office if you need to\.$/, "সেদিন এই সেকশনের হাজিরা আপনি নিতে পারবেন না। দরকার হলে অফিসে বলুন।"],
  [/^(.+?) marks? this section's attendance that day\. Ask the office if you need to\.$/, "সেদিন এই সেকশনের হাজিরা নেবেন {1}। দরকার হলে অফিসে বলুন।"],
  [/^(.+) can already mark every section\.$/, "{1} এমনিতেই সব সেকশনের হাজিরা নিতে পারেন।"],
  [/^You can already mark (.+) that day\.$/, "সেদিন {1}-এর হাজিরা আপনি এমনিতেই নিতে পারেন।"],
  [/^(.+) has not joined the app yet\.$/, "{1} এখনও অ্যাপে জয়েন করেননি।"],
  [/^(.+) has no classes yet\. Add one in Teaching first\.$/, "{1}-কে এখনও কোনো ক্লাস দেওয়া হয়নি। আগে টিচিং পেজে অ্যাড করুন।"],
  [/^Choose today or a later day\.$/, "আজ বা তার পরের দিন বেছে নিন।"],
  [/^Choose days inside this session\.$/, "এই সেশনের মধ্যের দিন বেছে নিন।"],
  [/^The last day is before the first day\.$/, "শেষ দিনটা প্রথম দিনের আগে হয়ে গেছে।"],
  [/^This request was already answered or taken back\.$/, "এই রিকোয়েস্টের উত্তর আগেই দেওয়া হয়েছে, বা টিচার ফেরত নিয়েছেন।"],
  [/^Those days have passed\.$/, "ওই দিনগুলো পেরিয়ে গেছে।"],
  [/^That section is not in this branch\.$/, "ওই সেকশন এই ব্রাঞ্চে নেই।"],
  [/^That teacher is not in this branch\.$/, "ওই টিচার এই ব্রাঞ্চে নেই।"],
  [/^They are already on (.+)\.$/, "এ আগেই {1} প্ল্যানে আছে।"],
  [
    /^(.+) hasn't started billing yet\. Press Start billing on that plan first\.$/,
    "{1} প্ল্যানে এখনও বিলিং শুরু হয়নি। আগে ওই প্ল্যানে বিলিং শুরু করুন।",
  ],
  [
    /^(\d+) (?:child|children) still study in this class\. Move them to another class first\.$/,
    "এই ক্লাসে এখনও {1} জন পড়ছে। আগে তাদের অন্য ক্লাসে সরান।",
  ],
  [
    /^(\d+) (?:child|children) still study in this section\. Move them to another section first\.$/,
    "এই সেকশনে এখনও {1} জন পড়ছে। আগে তাদের অন্য সেকশনে সরান।",
  ],
  [
    /^(\d+) students? (?:is|are) billed from this fee structure, so it can't be retired\. Their dues would keep coming from it\.$/,
    "{1} জন স্টুডেন্টের বিল এই ফি স্ট্রাকচার থেকে হয়, তাই এটা বন্ধ করা যাবে না। নইলে তাদের বাকি এখান থেকেই আসতে থাকবে।",
  ],
  [
    /^(\d+) students? still ha(?:s|ve) marks missing\.$/,
    "{1} জন স্টুডেন্টের নম্বর এখনও বাকি।",
  ],
  [
    /^(\d+) marks? (?:is|are) not checked yet\.$/,
    "{1} টি নম্বর এখনও চেক হয়নি।",
  ],
  [
    /^(\d+) things? needs? fixing before (.+) can be finalised\.$/,
    "{2} ফাইনাল করার আগে {1} টি জিনিস ঠিক করতে হবে।",
  ],
  [
    /^(.+) ha(?:s|ve) no marks typed yet\.$/,
    "{1}-এ এখনও নম্বর টাইপ হয়নি।",
  ],
  [
    /^That's (\d+) notices\. Choose one class at a time\.$/,
    "এটা {1} টি নোটিস। একবারে একটা ক্লাস বেছে নিন।",
  ],
  [
    /^(\d+) payments? (?:is|are) still waiting to clear \(cheque, DD or NEFT\)\. Clear or bounce (?:it|them) before closing\.$/,
    "{1} টি পেমেন্ট এখনও ক্লিয়ার হয়নি (চেক, DD বা NEFT)। বন্ধ করার আগে ক্লিয়ার বা বাউন্স করুন।",
  ],
  [
    /^This school still has (\d+) (?:child|children) on its books\. Move them or mark them as left before closing it\.$/,
    "এই স্কুলের খাতায় এখনও {1} জন স্টুডেন্ট আছে। বন্ধ করার আগে তাদের সরান বা চলে গেছে বলে দেখান।",
  ],
  [
    /^The calendar changed, and this is a day off for (.+) now\. Open the day again\.$/,
    "ক্যালেন্ডার বদলেছে, এখন এটা {1}-এর ছুটির দিন। দিনটা আবার খুলুন।",
  ],
  [
    /^The calendar changed, and this is a working day for (.+) now\. Open the day again\.$/,
    "ক্যালেন্ডার বদলেছে, এখন এটা {1}-এর কাজের দিন। দিনটা আবার খুলুন।",
  ],
  [
    /^An employee with code (.+?) already exists in this organisation\. Employee codes are unique — check the existing record first\.$/,
    "{1} কোডের একজন এমপ্লয়ি আগেই আছে। এমপ্লয়ি কোড একটাই হয় — আগের রেকর্ডটা দেখে নিন।",
  ],
  [
    /^These dates overlap (.+?)\. Change the start or end date so the two do not share a day\.$/,
    "এই তারিখগুলো {1}-এর সাথে মিলে যাচ্ছে। শুরু বা শেষের তারিখ বদলান, যাতে দুটো একই দিনে না পড়ে।",
  ],
  [
    /^This branch already has a session named (.+?)\. Pick a different name\.$/,
    "এই ব্রাঞ্চে {1} নামে সেশন আগেই আছে। অন্য নাম দিন।",
  ],
  [
    /^(.+?) already exists at this branch\. Pick a different name\.$/,
    "{1} এই ব্রাঞ্চে আগেই আছে। অন্য নাম দিন।",
  ],
  [
    /^This class already has a Section (.+?) this session\. Pick a different name\.$/,
    "এই সেশনে এই ক্লাসে সেকশন {1} আগেই আছে। অন্য নাম দিন।",
  ],
  [
    /^Code (.+?) is already used by another branch\. Pick a different code\.$/,
    "কোড {1} অন্য ব্রাঞ্চ ব্যবহার করছে। অন্য কোড দিন।",
  ],
  [
    /^Admission number (.+?) is already used at this branch\. Admission numbers are never reused — check the record, or issue the next number\.$/,
    "ভর্তি নং {1} এই ব্রাঞ্চে আগেই দেওয়া হয়েছে। ভর্তি নং আবার ব্যবহার হয় না — রেকর্ডটা দেখুন, বা পরের নম্বর দিন।",
  ],
  [
    /^This branch already has a template named (.+?)\. Pick a different name\.$/,
    "এই ব্রাঞ্চে {1} নামে টেমপ্লেট আগেই আছে। অন্য নাম দিন।",
  ],
  [
    /^Attendance is saved on (.+?), which would fall outside the session\. Keep those days inside it\.$/,
    "{1} তারিখে হাজিরা সেভ আছে, যা সেশনের বাইরে পড়ে যাবে। ওই দিনগুলো সেশনের মধ্যে রাখুন।",
  ],
  [
    /^The first day on mskool \((.+?)\) would fall outside the session with these dates\. Move that day first, or keep the session around it\.$/,
    "এই তারিখে mskool-এ প্রথম দিন ({1}) সেশনের বাইরে পড়ে যাবে। আগে ওই দিনটা সরান, বা সেশন তার চারপাশে রাখুন।",
  ],
  [
    /^(.+?) would fall outside the session with these dates\. Change the term dates first, or keep the session around them\.$/,
    "এই তারিখে {1} সেশনের বাইরে পড়ে যাবে। আগে টার্মের তারিখ বদলান, বা সেশন সেগুলোর চারপাশে রাখুন।",
  ],
  [
    /^(.+?) is retired\. Bring the subject back before adding it to a class\.$/,
    "{1} বন্ধ। ক্লাসে অ্যাড করার আগে বিষয়টা আবার চালু করুন।",
  ],
  [
    /^(.+?) has exam papers for this class this session, so it can't be taken off the list\. Remove those papers first; if marks are already entered, keep the subject\.$/,
    "এই সেশনে এই ক্লাসে {1}-এর পরীক্ষার পেপার আছে, তাই লিস্ট থেকে সরানো যাবে না। আগে পেপারগুলো সরান; নম্বর দেওয়া হয়ে থাকলে বিষয়টা রেখে দিন।",
  ],
  [
    /^(.+?) has marks added to results for this class this session, so it can't be taken off the list\. Remove those changes first\.$/,
    "এই সেশনে এই ক্লাসের রেজাল্টে {1}-এর নম্বর যোগ হয়েছে, তাই লিস্ট থেকে সরানো যাবে না। আগে সেই বদলগুলো সরান।",
  ],
  [
    /^(.+?) has parts used by exam papers, so it can't be taken off the list\. Remove those papers first\.$/,
    "{1}-এর কিছু ভাগ পরীক্ষার পেপারে ব্যবহার হচ্ছে, তাই লিস্ট থেকে সরানো যাবে না। আগে পেপারগুলো সরান।",
  ],
  [
    /^(.+?) isn't on this class's subject list this session\. Add it to the class first, then choose its teacher\.$/,
    "এই সেশনে {1} এই ক্লাসের বিষয়ের লিস্টে নেই। আগে ক্লাসে অ্যাড করুন, তারপর টিচার বেছে নিন।",
  ],
  [
    /^"(.+?)" falls outside this session \((.+?) to (.+?)\)\.$/,
    "\"{1}\" এই সেশনের বাইরে ({2} থেকে {3})।",
  ],
  [
    /^(.+?) is outside this session \((.+?) to (.+?)\)\.$/,
    "{1} এই সেশনের বাইরে ({2} থেকে {3})।",
  ],
  [
    /^(.+?) is outside this session \((.+?) to (.+?)\)\. Attendance can only be marked inside the session\.$/,
    "{1} এই সেশনের বাইরে ({2} থেকে {3})। হাজিরা শুধু সেশনের মধ্যেই নেওয়া যায়।",
  ],
  [
    /^(.+?) isn't in (.+?)\. Import one month at a time\.$/,
    "{1} {2}-এর মধ্যে নেই। একবারে এক মাস ইমপোর্ট করুন।",
  ],
  [
    /^(.+?) already has marks in (.+?), so a total can't be filled in there\.$/,
    "{1}-এর {2}-এ আগেই হাজিরা আছে, তাই সেখানে মোট লেখা যাবে না।",
  ],
  [
    /^(.+?) can't be present (.+?) days in (.+?): it has (.+?) school days\.$/,
    "{1} {3}-এ {2} দিন প্রেজেন্ট হতে পারে না: স্কুল খোলা ছিল {4} দিন।",
  ],
  [
    /^Attendance can only be brought in inside the session \((.+?) to (.+?)\)\.$/,
    "হাজিরা শুধু সেশনের মধ্যেই আনা যায় ({1} থেকে {2})।",
  ],
  [
    /^(.+?) is used by a paper, so it can't be removed\. Rename it instead\.$/,
    "{1} একটা পেপারে ব্যবহার হচ্ছে, তাই সরানো যাবে না। বরং নাম বদলান।",
  ],
  [
    /^The joining date is before session (.+?) starts \((.+?)\)\. Choose a date in the session\.$/,
    "ভর্তির তারিখ সেশন {1} শুরুর ({2}) আগে। সেশনের মধ্যের তারিখ দিন।",
  ],
  [
    /^The joining date is after session (.+?) ends \((.+?)\)\. Choose a date in the session\.$/,
    "ভর্তির তারিখ সেশন {1} শেষের ({2}) পরে। সেশনের মধ্যের তারিখ দিন।",
  ],
  [
    /^Roll number (.+?) is already used by (.+?) (.+?) in this section\. Choose another number\.$/,
    "রোল নং {1} এই সেকশনে {2} {3}-কে আগেই দেওয়া আছে। অন্য নম্বর দিন।",
  ],
  [
    /^(.+?) still owes (.+?)\.$/,
    "{1}-এর এখনও {2} বাকি।",
  ],
  [
    /^(.+?) has (.+?) of dues later this session\. Cancel the ones that no longer apply first\.$/,
    "{1}-এর এই সেশনে পরে {2} বাকি আছে। যেগুলো আর লাগবে না, আগে সেগুলো ক্যানসেল করুন।",
  ],
  [
    /^(.+?) has a payment still waiting to clear\.$/,
    "{1}-এর একটা পেমেন্ট এখনও ক্লিয়ার হয়নি।",
  ],
  [
    /^One of these months has only ₹(.+?) left to pay; it may have just been paid elsewhere\. Check the dues and try again\.$/,
    "এই মাসগুলোর একটায় আর মাত্র ₹{1} বাকি; হয়তো এইমাত্র অন্য কোথাও জমা হয়েছে। বাকি দেখে আবার চেষ্টা করুন।",
  ],
  [
    /^The previous dues have only ₹(.+?) left to pay; they may have just been paid elsewhere\. Check the dues and try again\.$/,
    "আগের বাকিতে আর মাত্র ₹{1} বাকি; হয়তো এইমাত্র অন্য কোথাও জমা হয়েছে। বাকি দেখে আবার চেষ্টা করুন।",
  ],
  [
    /^The refund exceeds what this payment still holds\. Refundable: (.+?)\.$/,
    "রিফান্ড এই পেমেন্টে যা আছে তার চেয়ে বেশি। রিফান্ড করা যাবে: {1}।",
  ],
  [
    /^This session runs until (.+?)\. It can be closed from the day after\.$/,
    "এই সেশন {1} পর্যন্ত চলবে। তার পরের দিন থেকে বন্ধ করা যাবে।",
  ],
  [
    /^The fees this session carried forward are in (.+?), which is closed too\. Reopen (.+?) first\.$/,
    "এই সেশন থেকে টেনে আনা ফি আছে {1}-এ, সেটাও বন্ধ। আগে {2} আবার খুলুন।",
  ],
  [
    /^A flat concession covers (.+?) for a student on this fee\. Keep that period, or void the concession and give it again after the change\.$/,
    "এই ফি-তে একজন স্টুডেন্টের ফ্ল্যাট ছাড় {1} সময়টা ধরে আছে। সেই সময়টা রাখুন, বা ছাড় ক্যানসেল করে বদলের পরে আবার দিন।",
  ],
  [
    /^The concession cannot exceed what is left to pay on those dues\. The most it can be is (.+?)\.$/,
    "ছাড় ওই বাকিতে যা দিতে বাকি তার বেশি হতে পারে না। সবচেয়ে বেশি হতে পারে {1}।",
  ],
  [
    /^(.+?) is already linked to this child\.$/,
    "{1} আগেই এই বাচ্চার সাথে লিংক করা আছে।",
  ],
  [
    /^Marks can't be more than (.+?)\.$/,
    "নম্বর {1}-এর বেশি হতে পারে না।",
  ],
  [
    /^This list has (.+?) cards\. Print up to (.+?) at a time, for example one class\.$/,
    "এই লিস্টে {1} টি কার্ড আছে। একবারে {2} টি পর্যন্ত প্রিন্ট করুন, যেমন একটা ক্লাস।",
  ],
  [
    /^Keep the title under (.+?) letters\.$/,
    "টাইটেল {1} অক্ষরের মধ্যে রাখুন।",
  ],
  [
    /^Keep the message under (.+?) letters\.$/,
    "মেসেজ {1} অক্ষরের মধ্যে রাখুন।",
  ],
  [
    /^(.+?) hasn't left, so there is nothing to settle\.$/,
    "{1} এখনও চলে যাননি, তাই মেটানোর কিছু নেই।",
  ],
  [
    /^Payroll here starts with (.+?)\. Pick a later date\.$/,
    "এখানে বেতন শুরু {1} থেকে। পরের কোনো তারিখ বেছে নিন।",
  ],
  [
    /^(.+?) is on hold\. Remove the hold first\.$/,
    "{1} আটকে রাখা আছে। আগে সেটা তুলুন।",
  ],
  [
    /^(.+?)'s old amount is closed\.$/,
    "{1}-এর পুরনো বাকি বন্ধ হয়ে গেছে।",
  ],
  [
    /^(.+?) is already paid\.$/,
    "{1} আগেই দেওয়া হয়ে গেছে।",
  ],
  [
    /^(.+?) has (.+?) left to pay\. Record anything extra as an advance\.$/,
    "{1}-এর {2} দেওয়া বাকি। বাড়তি কিছু দিলে অ্যাডভান্স হিসেবে লিখুন।",
  ],
  [
    /^Start taking it back with (.+?) or later\.$/,
    "{1} বা তার পর থেকে কাটা শুরু করুন।",
  ],
  [
    /^(.+?) has left, so there is no pay to take it back from\.$/,
    "{1} চলে গেছেন, তাই কাটার মতো বেতন নেই।",
  ],
  [
    /^Only (.+?) is still owed\.$/,
    "শুধু {1} এখনও বাকি।",
  ],
  [
    /^(.+?) isn't open yet\.$/,
    "{1} এখনও খোলেনি।",
  ],
  [
    /^(.+?) only tracks payments\. Change the amount instead\.$/,
    "{1}-এ শুধু পেমেন্ট ট্র্যাক হয়। বরং টাকাটা বদলান।",
  ],
  [
    /^(.+?)'s pay for (.+?) is finalised\.$/,
    "{2}-এর জন্য {1}-এর বেতন ফাইনাল হয়ে গেছে।",
  ],
  [
    /^Type up to (.+?) days for (.+?)\.$/,
    "{2}-এর জন্য {1} দিন পর্যন্ত লিখুন।",
  ],
  [
    /^(.+?) isn't final yet\. Change it there\.$/,
    "{1} এখনও ফাইনাল হয়নি। ওখানেই বদলান।",
  ],
  [
    /^(.+?) is already finalised\.$/,
    "{1} আগেই ফাইনাল হয়ে গেছে।",
  ],
  [
    /^Finalise (.+?) first\.$/,
    "আগে {1} ফাইনাল করুন।",
  ],
  [
    /^(.+?) only tracks payments, so there is nothing to finalise\.$/,
    "{1}-এ শুধু পেমেন্ট ট্র্যাক হয়, তাই ফাইনাল করার কিছু নেই।",
  ],
  [
    /^(.+?) can be finalised from (.+?)\.$/,
    "{1} ফাইনাল করা যাবে {2} থেকে।",
  ],
  [
    /^(.+?) isn't finalised yet\.$/,
    "{1} এখনও ফাইনাল হয়নি।",
  ],
  [
    /^(.+?) is paid by another branch for (.+?)\.$/,
    "{2}-এর জন্য {1}-এর বেতন অন্য ব্রাঞ্চ দেয়।",
  ],
  [
    /^(.+?)'s pay for (.+?) is already finalised\.$/,
    "{2}-এর জন্য {1}-এর বেতন আগেই ফাইনাল হয়ে গেছে।",
  ],
  [
    /^(.+?)'s deductions are (.+?) more than the pay\. Put that right first\.$/,
    "{1}-এর কাটা টাকা বেতনের চেয়ে {2} বেশি। আগে সেটা ঠিক করুন।",
  ],
  [
    /^(.+?) isn't a finalised month\.$/,
    "{1} ফাইনাল হওয়া মাস নয়।",
  ],
  [
    /^(.+?) is already in the books, so (.+?) stays as it is\. Add a line to (.+?) instead\.$/,
    "{1} আগেই খাতায় উঠে গেছে, তাই {2} যেমন আছে তেমনই থাকবে। বরং {3}-এ একটা লাইন অ্যাড করুন।",
  ],
  [
    /^Someone is already paid for (.+?), so it can't reopen\. Add a line to (.+?) instead\.$/,
    "{1}-এর জন্য একজনকে আগেই বেতন দেওয়া হয়েছে, তাই আবার খোলা যাবে না। বরং {2}-এ একটা লাইন অ্যাড করুন।",
  ],
  [
    /^Amounts are waiting for (.+?)\. Remove them first, because just tracking payments doesn't use them\.$/,
    "{1}-এর জন্য টাকা লেখা আছে। আগে সেগুলো সরান, কারণ শুধু পেমেন্ট ট্র্যাক করলে সেগুলো লাগে না।",
  ],
  [
    /^(.+?) left before that date\.$/,
    "{1} ওই তারিখের আগেই চলে গেছেন।",
  ],
  [
    /^(.+?)'s pay for (.+?) is already final, so how they are paid can't change there\. Start it from 1 (.+?)\.$/,
    "{2}-এর জন্য {1}-এর বেতন আগেই ফাইনাল, তাই ওখানে বেতনের ধরন বদলানো যাবে না। 1 {3} থেকে শুরু করুন।",
  ],
  [
    /^(.+?)'s pay for (.+?) was worked out twice and the two amounts differ, so nothing was saved for them\. Contact mskool support\.$/,
    "{1}-এর {2} মাসের বেতন দু'বার হিসেবে দু'রকম এসেছে, তাই কিছু সেভ হয়নি। mskool সাপোর্টে জানান।",
  ],
  [
    /^The payroll books didn't add up after this change, so nothing was saved\. Contact mskool support\.$/,
    "এই বদলের পর বেতনের হিসেব মিলছিল না, তাই কিছু সেভ হয়নি। mskool সাপোর্টে জানান।",
  ],
  [
    /^(.+?) runs on full payroll, so it is finalised instead\.$/,
    "{1} পুরো পেরোলে চলে, তাই এটা ফাইনাল করা হয়।",
  ],
  [
    /^(.+?) has already been added\.$/,
    "{1} আগেই অ্যাড হয়ে গেছে।",
  ],
  [
    /^Add (.+?) first\.$/,
    "আগে {1} অ্যাড করুন।",
  ],
  [
    /^(.+?) hasn't started yet\.$/,
    "{1} এখনও শুরু হয়নি।",
  ],
  [
    /^(.+?) hasn't been added yet\.$/,
    "{1} এখনও অ্যাড হয়নি।",
  ],
  [
    /^Finalise (.+?)'s pay for (.+?) instead\.$/,
    "বরং {2}-এর জন্য {1}-এর বেতন ফাইনাল করুন।",
  ],
  [
    /^(.+?) already has (.+?)'s pay\.$/,
    "{1}-এ আগেই {2}-এর বেতন আছে।",
  ],
  [
    /^Type (.+?)'s salary first\.$/,
    "আগে {1}-এর বেতন টাইপ করুন।",
  ],
  [
    /^(.+?) has no pay for (.+?)\.$/,
    "{2}-এর জন্য {1}-এর কোনো বেতন নেই।",
  ],
  [
    /^(.+?) is finalised\. Add a line to the next month instead\.$/,
    "{1} ফাইনাল হয়ে গেছে। বরং পরের মাসে একটা লাইন অ্যাড করুন।",
  ],
  [
    /^That takes back more than the pay of (.+?)\.$/,
    "এটা {1}-এর বেতনের চেয়ে বেশি কেটে নিচ্ছে।",
  ],
  [
    /^(.+?) is already paid, so the amount can't be less\. Take the rest off next month's pay\.$/,
    "{1} আগেই দেওয়া হয়েছে, তাই টাকা কম করা যাবে না। বাকিটা পরের মাসের বেতন থেকে কাটুন।",
  ],
  [
    /^(.+?) was taken back for an advance that is now closed\.$/,
    "{1} একটা অ্যাডভান্সের জন্য কাটা হয়েছিল, যেটা এখন বন্ধ।",
  ],
  [
    /^(.+?) owes (.+?) in advances\. Take back that much or less\.$/,
    "{1}-এর অ্যাডভান্সে {2} বাকি। ততটা বা তার কম কাটুন।",
  ],
  [
    /^(.+?) is finalised\. Someone is held while it is a draft\.$/,
    "{1} ফাইনাল হয়ে গেছে। ড্রাফট থাকতেই কাউকে আটকানো যায়।",
  ],
  [
    /^A pass rule called "(.+?)" already exists\.$/,
    "\"{1}\" নামে পাস নিয়ম আগেই আছে।",
  ],
  [
    /^This result uses the default \((.+?): the last (.+?) only\)\. Confirm or change it first\.$/,
    "এই রেজাল্ট ডিফল্ট নিয়মে চলছে ({1}: শুধু শেষ {2})। আগে কনফার্ম করুন বা বদলান।",
  ],
  [
    /^(.+?) must fall inside the session \((.+?) to (.+?)\)\.$/,
    "{1} সেশনের মধ্যে হতে হবে ({2} থেকে {3})।",
  ],
  [
    /^(.+?) and (.+?) overlap\.$/,
    "{1} আর {2} একই দিনে পড়ছে।",
  ],
  [
    /^Your first day must fall inside (.+?) \((.+?) to (.+?)\)\.$/,
    "আপনার প্রথম দিন {1}-এর মধ্যে হতে হবে ({2} থেকে {3})।",
  ],
  [
    /^(.+?) wasn't working here on that day\.$/,
    "{1} ওই দিন এখানে কাজ করতেন না।",
  ],
  [
    /^(.+?) leave is recorded with its dates, on the Leave page\.$/,
    "{1} ছুটি তারিখ দিয়ে লেখা হয়, ছুটির পেজে।",
  ],
  [
    /^(.+?) leave can't be taken as half a day\.$/,
    "{1} ছুটি হাফ-ডে হিসেবে নেওয়া যায় না।",
  ],
  [
    /^There is already a leave type called (.+?)\.$/,
    "{1} নামে ছুটির ধরন আগেই আছে।",
  ],
  [
    /^(.+?) leave has no days to type\.$/,
    "{1} ছুটিতে টাইপ করার মতো দিন নেই।",
  ],
  [
    /^(.+?) already has this number\.$/,
    "{1}-এর আগেই এই নম্বর আছে।",
  ],
  [
    /^That file is larger than (.+?) MB\. Choose a smaller one\.$/,
    "ফাইলটা {1} MB-র চেয়ে বড়। ছোট একটা বেছে নিন।",
  ],
  [
    /^This file has (.+?) rows\. Split it into files of (.+?) or fewer\.$/,
    "এই ফাইলে {1} টি লাইন আছে। {2} টি বা তার কম লাইনের ফাইলে ভাগ করুন।",
  ],
  [
    /^(.+?) is on the subject list of (.+?) in a session that isn't closed\. Take it off those classes first\.$/,
    "যে সেশন বন্ধ হয়নি তাতে {1} {2}-এর বিষয়ের লিস্টে আছে। আগে ওই ক্লাসগুলো থেকে সরান।",
  ],
  [
    /^Set the full marks for (.+?) on the class's subjects first\.$/,
    "আগে ক্লাসের বিষয়ে {1}-এর ফুল মার্কস দিন।",
  ],
  [
    /^These dates overlap (.+?) \((.+?) to (.+?)\)\. Terms of a session can't share days\.$/,
    "এই তারিখগুলো {1}-এর সাথে মিলে যাচ্ছে ({2} থেকে {3})। এক সেশনের টার্মগুলো একই দিনে পড়তে পারে না।",
  ],
  [
    /^The payment before this was saved: (.+?) for ₹(.+?)\. This one was not\. Check that receipt before taking more money\.$/,
    "এর আগের পেমেন্টটা সেভ হয়েছে: {1}, ₹{2}। এটা সেভ হয়নি। আর টাকা নেওয়ার আগে ওই রসিদটা দেখে নিন।",
  ],
  [
    /^₹(.+?) has already been refunded on (.+?)\. Check it before refunding more\.$/,
    "{2} রসিদে ₹{1} আগেই ফেরত দেওয়া হয়েছে। আর ফেরত দেওয়ার আগে দেখে নিন।",
  ],
  [/^This payment is already cleared\.$/, "এই পেমেন্টটা আগেই ক্লিয়ার হয়ে গেছে।"],
  [/^This payment is already bounced\.$/, "এই পেমেন্টটা আগেই বাউন্স হয়ে গেছে।"],
  [/^This payment is already reversed\.$/, "এই পেমেন্টটা আগেই রিভার্স হয়ে গেছে।"],
  [/^This payment is already cancelled\.$/, "এই পেমেন্টটা আগেই ক্যানসেল হয়ে গেছে।"],
  [
    /^This payment is \w+, so it can't be \w+\.$/,
    "এই পেমেন্টের অবস্থা বদলে গেছে, তাই এটা এখন করা যাবে না। পেজটা আবার খুলে দেখুন।",
  ],
  [
    /^The charge before this was saved: (.+?) for ₹(.+?)\. This one was not\.$/,
    "এর আগের চার্জটা সেভ হয়েছে: {1}, ₹{2}। এটা সেভ হয়নি।",
  ],
];

/** The Bangla for a server sentence, or the sentence itself when it is not known. */
export function translateServerMessage(message: string): string {
  const exact = SERVER_MESSAGES_BN[message];
  if (exact !== undefined) return exact;
  for (const [pattern, bangla] of SERVER_PATTERNS_BN) {
    const match = pattern.exec(message);
    if (match) return bangla.replace(/\{(\d)\}/g, (_, n: string) => match[Number(n)] ?? "");
  }
  return message;
}
