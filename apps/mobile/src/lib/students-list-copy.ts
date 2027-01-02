/**
 * Words for the two sheets on the Students tab: the student sheet behind a row's ⋮,
 * and the one that places a student in a section. Kept beside `copy.ts` like
 * `profile-copy.ts`: one screen's vocabulary in one place.
 */
export const studentSheetCopy = {
  roll: (roll: string) => `Roll ${roll}`,
  notInClass: "Not in a class",
  noSection: "No section yet",
  left: (date: string | null) => (date ? `Left ${date}` : "Left"),
  graduated: (date: string | null) => (date ? `Graduated ${date}` : "Graduated"),
  call: (name: string) => `Call ${name}`,
  callHint: "Opens the phone's dialler",
  noPhone: "No phone number",
  noParent: "No parent added",
  addParent: "Add",
  addParentLabel: "Add a parent",
  addParentHint: "Opens the parent form",
  parentsFailed: "Couldn't load all parents.",
  retry: "Try again",
  fees: "Fees",
  feesDue: "Fees due",
  nothingDue: "Nothing due",
  feesHint: "Opens this student's fees",
  attendance: "Attendance",
  notMarked: "Not marked yet",
  attendanceHint: "Opens this student's attendance",
  profile: "Profile",
  openProfile: "Opens the full profile",
  whatsapp: (name: string) => `WhatsApp ${name}`,
  whatsappHint: "Opens a WhatsApp chat",
  whatsappFailed: "WhatsApp isn't on this phone.",
  message: (name: string) => `Text ${name}`,
  noSectionAlert: "No section, so attendance can't be marked",
  choose: "Choose",
  results: "Results",
  homework: "Homework",
  outOf: (total: number) => `of ${total}`,
  handedIn: "Handed in lately",
  noResults: "No results yet",
  noMarks: "No marks yet",
  noHomework: "No homework yet",
  noPlan: "No fee plan",
  noPlanSub: "Not billed yet",
  overdue: (months: string[]) =>
    months.length === 0
      ? "Overdue"
      : months.length <= 2
        ? `${months.join(", ")} overdue`
        : `${months.length} months overdue`,
  dueNow: "Due this month",
  monthsPaid: (paid: number, total: number) => `${paid} of ${total} months paid`,
  today: {
    present: "Present today",
    absent: "Absent today",
    late: "Late today",
    half_day: "Half day today",
    on_leave: "On leave today",
  } as Record<string, string>,
  todayNotMarked: "Today not marked",
  actions: {
    enrol: "Put in a class",
    collect: "Collect fee",
    idCard: "ID card",
    edit: "Edit details",
    photo: "Add photo",
    changePhoto: "Change photo",
    roll: "Roll no.",
    move: "Change class",
    parent: "Add parent",
    portal: "App sign-in",
    slip: "Admission slip",
    statement: "Fee statement",
    rejoin: "Rejoin",
    leaving: "Leaving",
  },
  details: {
    born: "Born",
    age: (years: number) => (years === 1 ? "1 year" : `${years} years`),
    admitted: "Admitted",
    gender: "Gender",
    blood: "Blood group",
    phone: "Student's phone",
    address: "Address",
  },
  saved: {
    photo: "Photo saved",
    photoRemoved: "Photo removed",
    left: (name: string) => `${name} is marked as left`,
    rejoined: (name: string) => `${name} is back`,
  },
};

/** Seats are the school's own number for a section; going past it is allowed. */
export const seatsCopy = {
  full: (section: string, students: number, seats: number) =>
    `Section ${section} is full: ${students} students, ${seats} seats. You can still add the student.`,
};

export const placeSheetCopy = {
  title: "Choose a section",
  loading: "Loading sections",
  students: (count: number) =>
    count === 0 ? "No students yet" : count === 1 ? "1 student" : `${count} students`,
  place: (section: string) => `Place in ${section}`,
  placeNone: "Place in section",
  emptyTitle: (className: string | null) => `${className ?? "This class"} has no sections`,
  emptyBody: "Add a section first, then place the student in it.",
  emptyBodyNoAccess: "Ask the school office to add one.",
  openSetup: "Open Academic setup",
};
