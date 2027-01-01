import { mobileDigits, whatsappDigits } from "@repo/contracts/whatsapp";

import { copy } from "../../../lib/copy";
import { formatReadableDate } from "../../../lib/format";
import { formatMoney, isPositiveMoney } from "../../../lib/money";
import { placeSheetCopy, studentSheetCopy as words } from "../../../lib/students-list-copy";
import { hasLeft, type EnrollmentStatus } from "../people-logic";
import { monthsPaid, type MonthState } from "../profile/profile-logic";

/** The most parents the sheet lists; the profile has the rest. */
const MAX_PARENTS = 3;

export function studentName(row: {
  firstName: string;
  middleName: string | null;
  lastName: string | null;
}): string {
  return [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" ");
}

type Standing = { status: string; enrollmentStatus: string | null };

/** Their time at the school is over: left or graduated. */
export function isGone(row: Standing): boolean {
  return (
    row.status === "inactive" ||
    (row.enrollmentStatus !== null && hasLeft(row.enrollmentStatus as EnrollmentStatus))
  );
}

/** "Class 6-A", but "Class 6, Srinivasa Ramanujan": a hyphen only suits a letter or two. */
function classAndSection(className: string, sectionName: string | null): string {
  if (!sectionName) return className;
  return sectionName.length <= 2 ? `${className}-${sectionName}` : `${className}, ${sectionName}`;
}

/** The line under the name: where they sit (or that they've gone), and their admission number. */
export function metaLine(
  row: Standing & {
    className: string | null;
    sectionName: string | null;
    rollNumber: string | null;
    admissionNumber: string;
    leftOn: string | null;
  },
): string {
  if (isGone(row)) {
    const date = row.leftOn ? formatReadableDate(row.leftOn) : null;
    const gone = row.enrollmentStatus === "graduated" ? words.graduated(date) : words.left(date);
    return [row.className, gone, row.admissionNumber].filter(Boolean).join(", ");
  }
  return [
    row.className ? classAndSection(row.className, row.sectionName) : words.notInClass,
    row.className && !row.sectionName ? words.noSection : null,
    row.rollNumber ? words.roll(row.rollNumber) : null,
    row.admissionNumber,
  ]
    .filter(Boolean)
    .join(", ");
}

export type SheetParent = {
  key: string;
  name: string;
  relation: string | null;
  phone: string | null;
  /** The ten digits to WhatsApp this parent on, or null (ADR-096). */
  whatsapp: string | null;
};

type ListedGuardian = {
  id: string;
  firstName: string;
  lastName: string | null;
  relation: string;
  phone: string | null;
  whatsappPhone?: string | null;
  isPrimary: boolean;
  endedOn: string | null;
};

function relationLabel(relation: string | null): string | null {
  if (!relation) return null;
  return (copy.students.relations as Record<string, string>)[relation] ?? null;
}

/**
 * The parents to show, the primary one first. Until the full list arrives it is the
 * one parent the row already carries, so the sheet opens with someone to call.
 */
export function sheetParents(
  fromRow: { name: string; relation: string | null; phone: string | null } | null,
  listed: readonly ListedGuardian[] | undefined,
): SheetParent[] {
  if (!listed) {
    return fromRow
      ? [
          {
            key: "row",
            name: fromRow.name,
            relation: relationLabel(fromRow.relation),
            phone: fromRow.phone?.trim() || null,
            whatsapp: mobileDigits(fromRow.phone),
          },
        ]
      : [];
  }
  // A removed parent stays in the list for history, but isn't the family now.
  const current = listed.filter((guardian) => !guardian.endedOn);
  return [...current.filter((g) => g.isPrimary), ...current.filter((g) => !g.isPrimary)]
    .slice(0, MAX_PARENTS)
    .map((guardian) => ({
      key: guardian.id,
      name: [guardian.firstName, guardian.lastName].filter(Boolean).join(" "),
      relation: relationLabel(guardian.relation),
      phone: guardian.phone?.trim() || null,
      whatsapp: whatsappDigits(guardian),
    }));
}

export type TileText = {
  label: string;
  value: string;
  /** Small text right after the value: a grade, or "/10". */
  suffix: string | null;
  /** The line under it. Null until it's known. */
  sub: string | null;
  tone: "ink" | "critical" | "caution" | "quiet";
  subTone: "critical" | "quiet";
};

type FeeMonths = readonly { label: string; state: MonthState }[];

/**
 * Null dues mean the viewer may not see them, so no tile at all. The row knows the
 * amount at once; `fees` adds which months once it has loaded (null until then).
 */
export function feeTile(
  dues: { amount: string } | null,
  fees: { hasPlan: boolean; months: FeeMonths } | null,
): TileText | null {
  if (!dues) return null;
  const base = { suffix: null, subTone: "quiet" as const };
  if (isPositiveMoney(dues.amount)) {
    const late = fees?.months.filter((month) => month.state === "overdue") ?? [];
    const overdue = late.length > 0;
    return {
      ...base,
      label: words.feesDue,
      value: formatMoney(dues.amount),
      sub: !fees ? null : overdue ? words.overdue(late.map((month) => month.label)) : words.dueNow,
      tone: fees && !overdue ? "caution" : "critical",
    };
  }
  if (fees && !fees.hasPlan) {
    return { ...base, label: words.fees, value: words.noPlan, sub: words.noPlanSub, tone: "quiet" };
  }
  const count = fees ? monthsPaid(fees.months) : null;
  return {
    ...base,
    label: words.fees,
    value: words.nothingDue,
    sub: count && count.total > 0 ? words.monthsPaid(count.paid, count.total) : null,
    tone: "ink",
  };
}

/** No tile for someone who has gone, or when the viewer may not read attendance. */
export function attendanceTile(input: {
  percent: number | null;
  todayStatus: string | null;
  canRead: boolean;
  gone: boolean;
}): TileText | null {
  if (input.gone || !input.canRead) return null;
  const marked = input.percent !== null;
  return {
    label: words.attendance,
    value: marked ? `${input.percent}%` : words.notMarked,
    suffix: null,
    sub: input.todayStatus
      ? (words.today[input.todayStatus] ?? null)
      : marked
        ? words.todayNotMarked
        : null,
    tone: marked ? "ink" : "quiet",
    subTone: input.todayStatus === "absent" ? "critical" : "quiet",
  };
}

/** What a screen reader says for a tile: the label first, then its figure and note. */
export function tileLabel(tile: TileText): string {
  const value = tile.suffix ? `${tile.value} ${tile.suffix}` : tile.value;
  return [tile.label, value, tile.sub].filter(Boolean).join(", ");
}

export type SheetAction =
  | "enrol"
  | "collect"
  | "idCard"
  | "edit"
  | "photo"
  | "roll"
  | "move"
  | "parent"
  | "portal"
  | "slip"
  | "statement"
  | "rejoin"
  | "leaving";

/**
 * The jobs this viewer can do for this student, the everyday ones first and the
 * one-way act last. Choosing a first section isn't here: the red line on top has it.
 */
export function sheetActions(input: {
  gone: boolean;
  graduated: boolean;
  enrolled: boolean;
  hasSection: boolean;
  /** Without one, the sheet's empty parent row already has the button. */
  hasParent: boolean;
  owes: boolean;
  /** Null until it's known. */
  hasFeePlan: boolean | null;
  can: {
    update: boolean;
    enrol: boolean;
    enrolUpdate: boolean;
    leave: boolean;
    collect: boolean;
    statement: boolean;
    idCard: boolean;
    portal: boolean;
  };
}): SheetAction[] {
  const { can, gone, enrolled } = input;
  const billed = input.hasFeePlan !== false;
  const here = !gone;
  const jobs: [SheetAction, boolean][] = [
    ["enrol", here && !enrolled && can.enrol],
    ["collect", can.collect && billed && (here ? enrolled : input.owes)],
    ["rejoin", gone && !input.graduated && can.update],
    ["idCard", here && enrolled && can.idCard],
    ["edit", can.update],
    ["photo", here && can.update],
    ["roll", here && input.hasSection && can.enrolUpdate],
    ["move", here && enrolled && input.hasSection && can.enrolUpdate],
    ["parent", here && input.hasParent && can.update],
    ["portal", here && can.portal],
    ["slip", here && can.update],
    ["statement", can.statement && billed && (enrolled || gone)],
    ["leaving", here && enrolled && can.leave],
  ];
  return jobs.filter(([, shown]) => shown).map(([key]) => key);
}

/** The ten digits a WhatsApp link needs; shared with the web (ADR-096). */
export { mobileDigits };

export type SectionChoice = { id: string; name: string; detail: string | null };

/**
 * One class's sections, each with how many students it holds. Without the counts
 * (still loading, or they failed) the sections can still be chosen.
 */
export function sectionChoices(
  sections: readonly { id: string; name: string; classId: string }[],
  counts: readonly { sectionId: string | null; count: number }[] | undefined,
  classId: string | null,
): SectionChoice[] {
  return sections
    .filter((section) => section.classId === classId)
    .map((section) => ({
      id: section.id,
      name: section.name,
      detail: counts
        ? placeSheetCopy.students(counts.find((row) => row.sectionId === section.id)?.count ?? 0)
        : null,
    }));
}
