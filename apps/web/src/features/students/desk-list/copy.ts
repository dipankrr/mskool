/**
 * EVERY STRING THE STUDENTS DESK LIST SHOWS.
 *
 * Whole sentences, each a small function of its numbers and names, never
 * fragments stitched together in a component. A translation later is a swap of
 * this file: word order, plurals and joins stay inside one entry.
 */

import { formatCount } from "./format";

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const deskCopy = {
  title: "Students",
  summary: (studying: number, sections: number, joined: number) =>
    joined > 0
      ? `${formatCount(studying)} studying in ${formatCount(sections)} ${plural(sections, "section", "sections")} · ${formatCount(joined)} joined this month`
      : `${formatCount(studying)} studying in ${formatCount(sections)} ${plural(sections, "section", "sections")}`,
  summaryLoading: "Counting students…",
  admit: "Admit student",
  admitNeedsBranch: "Choose a branch first to admit a student.",

  views: {
    label: "Student lists",
    all: "All studying",
    dues: "With dues",
    nophoto: "No photo",
    new: "New this month",
    left: "Left",
    notPlaced: "Not in a section",
  },

  toolbar: {
    allClasses: "All classes",
    allSections: "All sections",
    className: (name: string) => name,
    sectionName: (name: string) => `Section ${name}`,
    pickClassFirst: "Pick a class first",
    classPickerLabel: (current: string) => `Class: ${current}. Choose a class`,
    sectionPickerLabel: (current: string) => `Section: ${current}. Choose a section`,
    searchLabel: "Search students",
    searchPlaceholder: "Name, admission no. or guardian phone",
    searchShortcut: "Press / to search",
    filters: "Filters",
    filtersActive: (n: number) => `Filters, ${n} ${plural(n, "filter", "filters")} on`,
    columns: "Columns",
    export: "Export",
    exportSoon: "Export is coming soon",
  },

  filters: {
    gender: "Gender",
    any: "Any",
    boys: "Boys",
    girls: "Girls",
    attendance: "Attendance this term",
    below: (n: number) => `Below ${n}%`,
    admitted: "Admitted",
    anyTime: "Any time",
    thisSession: "This session",
    inYear: (year: number) => `In ${year}`,
    clear: "Clear filters",
    done: "Done",
    filteredBy: "Filtered by",
    clearAll: "Clear all",
    remove: (what: string) => `Remove filter: ${what}`,
    chipGender: (label: string) => label,
    chipAttendance: (n: number) => `Attendance below ${n}%`,
    chipAdmittedThisSession: "Admitted this session",
    chipAdmittedYear: (year: number) => `Admitted in ${year}`,
  },

  columns: {
    student: "Student",
    class: "Class",
    section: "Sec",
    roll: "Roll",
    guardian: "Guardian",
    attendance: "Attendance",
    attendanceTerm: "term",
    dues: "Dues",
    selectAll: "Select all students on this page",
    selectRow: (name: string) => `Select ${name}`,
    showHide: "Show columns",
  },

  row: {
    newMark: "New",
    noPhoto: "No photo yet",
    noGuardian: "No guardian added",
    noPhone: "No phone",
    notMarked: "Not marked",
    leftOn: (date: string) => `Left ${date}`,
    left: "Left",
    noDues: "No dues",
    duesSince: (date: string) => `since ${date}`,
    duesOn: (date: string) => `due ${date}`,
    attendance: (p: number) => `${p}%`,
    open: (name: string) => `Open ${name}`,
  },

  footer: {
    showing: (from: number, to: number, total: number) =>
      `Showing ${formatCount(from)}–${formatCount(to)} of ${formatCount(total)}`,
    showingOpen: (from: number, to: number) => `Showing ${formatCount(from)}–${formatCount(to)}`,
    matches: (n: number) => `${formatCount(n)} ${plural(n, "match", "matches")}`,
    previous: "Previous",
    next: "Next",
    keysMove: "move",
    keysSelect: "select",
    keysClose: "close",
  },

  empty: {
    noneYetTitle: "No students yet",
    noneYetBody: "Admit the first student and they show up here.",
    noMatch: (q: string) => `No student matches “${q}”.`,
    noMatchFilters: "No student matches these filters.",
    noMatchIn: (q: string, where: string) => `No student matches “${q}” in ${where}.`,
    noMatchFiltersIn: (where: string) => `No student matches these filters in ${where}.`,
    showEveryone: "Show everyone",
    viewEmpty: {
      all: "Nobody is studying in this session yet.",
      dues: "Nobody owes anything right now.",
      nophoto: "Every student has a photo.",
      new: "Nobody has joined this month yet.",
      left: "Nobody has left this session.",
      notPlaced: "Every student is in a section.",
    },
    errorTitle: "The student list didn't load",
    errorBody: "Check the connection and try again.",
    retry: "Try again",
    noSession: "Choose a session to see its students.",
  },

  bulk: {
    selected: (n: number) => `${n} selected`,
    printIdCards: "Print ID cards",
    sendLogin: "Send family login",
    moveSection: "Move section",
    export: "Export",
    soon: "Coming soon",
    clear: "Clear selection",
  },

  panel: {
    label: (name: string) => `${name}, student details`,
    openFull: "Open full profile",
    close: "Close (Esc)",
    classLine: (cls: string, section: string | null, roll: string | null) =>
      [cls, section, roll ? `Roll ${roll}` : null].filter(Boolean).join(" · "),
    notPlaced: "Not in a section yet",
    studying: "Studying",
    leftOn: (date: string) => `Left ${date}`,
    joinedThisMonth: "Joined this month",
    noPhoto: "No photo yet",
    actions: {
      collect: "Collect",
      call: "Call family",
      print: "Print",
      move: "Move",
      noPhone: "No family phone on record",
    },
    tabs: {
      overview: "Overview",
      fees: "Fees",
      attendance: "Attendance",
      results: "Results",
    },
    fees: {
      title: "Fees",
      ledger: "Ledger",
      overdueSince: (date: string, months: number) =>
        months > 1 ? `Overdue since ${date} · ${months} months` : `Overdue since ${date}`,
      dueOn: (date: string) => `Due on ${date}`,
      dueNow: "Due now",
      collect: "Collect",
      collectFee: "Collect fee",
      paidUp: "All paid up",
      nextBill: (amount: string, month: string) => `Next bill ${amount} in ${month}`,
      nothingBilled: "No fees billed this session",
      notBilledYet: "Not billed this session yet",
      paidSoFar: "Paid so far",
      concession: "Concession",
      balance: "Balance due now",
      later: "Due later this session",
      previous: "From earlier sessions",
      monthsTitle: "This session by month",
      monthRow: (month: string, state: string) => `${month} · ${state}`,
      monthState: {
        overdue: "Overdue",
        due: "Due",
        upcoming: "Upcoming",
        paid: "Paid",
        none: "No fee",
      },
    },
    attendance: {
      title: "Attendance · last 30 days",
      calendar: "Calendar",
      thisTerm: "this session",
      lowWarning: "below the 75% bar",
      dayTitle: (date: string, status: string) => `${date}: ${status}`,
      status: {
        present: "Present",
        absent: "Absent",
        late: "Late",
        half_day: "Half day",
        on_leave: "On leave",
        none: "Not marked",
      },
      noSection: "Attendance shows once the student is in a section.",
      nothingYet: "No attendance marked for this student yet.",
      monthsTitle: "By month",
      monthLine: (attended: number, working: number) => `${attended} of ${working} days`,
      percent: (p: string) => `${p}%`,
    },
    results: {
      title: "Latest result",
      all: "All results",
      line: (term: string, percent: string) => `${term} · ${percent}%`,
      lineNoPercent: (term: string) => term,
      passed: "Passed",
      failed: (n: number) => `${n} ${plural(n, "subject", "subjects")} below pass`,
      best: "Best subject",
      weakest: "Needs work",
      none: "No result published yet.",
      onlyLatest: "Earlier results are on the full profile.",
    },
    family: {
      title: "Family",
      call: (name: string) => `Call ${name}`,
      none: "No guardian on record yet.",
      relationPhone: (relation: string | null, phone: string | null) =>
        [relation, phone].filter(Boolean).join(" · "),
    },
    details: {
      title: "Details",
      edit: "Edit",
      born: "Born",
      bloodGroup: "Blood group",
      gender: "Gender",
      admitted: "Admitted",
      genders: { male: "Boy", female: "Girl", other: "Other" },
    },
    notAvailable: "Not available yet",
    noPermission: "You don't have access to this.",
    failed: "This part didn't load.",
    retry: "Retry",
  },
} as const;

export type DeskCopy = typeof deskCopy;
