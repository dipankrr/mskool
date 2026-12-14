/** The Students tab's list logic, pure and testable. */

export type RosterView = "current" | "notPlaced" | "left" | "alumni" | "all";
export type RosterSort = "class" | "name" | "newest";
/** The three things a record can still be missing; one is shown at a time. */
export type Missing = "noSection" | "noGuardian" | "noPhoto";

/** The class and section picked on top. Null means all of them. */
export type Place = { classId: string | null; sectionId: string | null };
export const wholeSchool: Place = { classId: null, sectionId: null };

/** What the Filters sheet holds. Class and section have their own pickers. */
export type RosterFilters = {
  view: RosterView;
  gender: "male" | "female" | "other" | null;
  admissionYear: string;
  hasDues: boolean;
};

export const emptyFilters: RosterFilters = {
  view: "current",
  gender: null,
  admissionYear: "",
  hasDues: false,
};

export function activeFilterCount(filters: RosterFilters): number {
  return [
    filters.view !== "current",
    filters.gender,
    filters.admissionYear.length === 4,
    filters.hasDues,
  ].filter(Boolean).length;
}

const VIEWS: RosterView[] = ["current", "notPlaced", "left", "alumni", "all"];

/**
 * An empty view is only noise, so Current and All always show and the rest appear
 * once they hold someone. The open one stays, even when its last student moves.
 */
export function rosterVisibleViews(
  selected: RosterView,
  counts: Record<RosterView, number> | undefined,
): RosterView[] {
  return VIEWS.filter(
    (view) =>
      view === "current" || view === "all" || view === selected || (counts?.[view] ?? 0) > 0,
  );
}

/** What the search box asks for. */
export type RosterSearch =
  | { kind: "none" }
  /** One to three digits with a class picked: that roll number, in that class. */
  | { kind: "roll"; roll: string }
  /** Anything else: the whole school, whatever is picked. */
  | { kind: "school"; q: string };

export function readSearch(text: string, place: Place): RosterSearch {
  const q = text.trim();
  if (!q) return { kind: "none" };
  if (place.classId && /^\d{1,3}$/.test(q)) return { kind: "roll", roll: q };
  return { kind: "school", q };
}

/**
 * Why a search found this student, when their name doesn't say it: the admission
 * number, or the parent's phone. Null when the name already shows the match.
 */
export function matchedBy(
  q: string,
  row: { name: string; admissionNumber: string; phones: (string | null | undefined)[] },
): string | null {
  const text = q.trim().toLowerCase();
  if (row.name.toLowerCase().includes(text)) return null;
  if (row.admissionNumber.toLowerCase().includes(text)) return row.admissionNumber;
  const digits = text.replace(/\D/g, "").replace(/^(0|91)(?=\d{10}$)/, "");
  if (digits.length < 4) return null;
  return row.phones.find((phone) => phone?.replace(/\D/g, "").includes(digits)) ?? null;
}

/** The roster request for what's on screen. ID-card printing sends the same. */
export function rosterList(
  academicYearId: string,
  place: Place,
  sort: RosterSort,
  filters: RosterFilters,
  missing: Missing | null,
  search: RosterSearch,
) {
  if (search.kind === "school") {
    return { academicYearId, view: "all" as const, sort: "match" as const, q: search.q };
  }
  const placed = {
    ...(place.classId ? { classId: place.classId } : {}),
    ...(place.sectionId ? { sectionId: place.sectionId } : {}),
  };
  if (search.kind === "roll") {
    return {
      academicYearId,
      view: "current" as const,
      sort: "class" as const,
      rollNumber: search.roll,
      ...placed,
    };
  }
  return {
    academicYearId,
    view: filters.view,
    sort,
    // Students with no class this session are in no class, so a picked one would hide them all.
    ...(filters.view === "notPlaced" ? {} : placed),
    ...(filters.gender ? { gender: filters.gender } : {}),
    ...(filters.admissionYear.length === 4 ? { admissionYear: Number(filters.admissionYear) } : {}),
    ...(filters.hasDues ? { hasDues: true } : {}),
    ...(missing ? { [missing]: true } : {}),
  };
}

/** "Class 6" → "6": the word is said once, by the picker or the column. */
export function classWord(name: string): string {
  return name.trim().replace(/^class\s+/i, "") || name.trim();
}

const SHORT = 3;

/** What a side column says, and whether it reads across or runs up the column. */
export type SideLabel = { text: string; across: boolean };

/** Up to three letters fit across the column; anything longer runs up it, whole. */
export function sectionSide(name: string): SideLabel {
  const text = name.trim();
  return { text, across: text.length <= SHORT };
}

/**
 * Labels for the columns beside the rows, by class or section id. A one-word class
 * is cut to three letters ("Nursery" → "Nur") when no other class would look the same.
 */
export function sideLabels(
  classes: readonly { id: string; name: string }[],
  sections: readonly { id: string; name: string }[],
): Map<string, SideLabel> {
  const labels = new Map<string, SideLabel>();
  const cuts = classes.map((row) => classWord(row.name).slice(0, SHORT).toLowerCase());
  classes.forEach((row, index) => {
    const word = classWord(row.name);
    const cut = word.slice(0, SHORT);
    const alone = cuts.filter((other) => other === cuts[index]).length === 1;
    labels.set(
      row.id,
      word.length > SHORT && alone && /^\p{L}{4,8}$/u.test(word)
        ? { text: cut, across: true }
        : sectionSide(word),
    );
  });
  for (const section of sections) labels.set(section.id, sectionSide(section.name));
  return labels;
}

/** Room for a label: one row across, or its own length up the column if the block has it. */
export function sideLabelHeight(
  label: SideLabel,
  block: { top: number; bottom: number },
  rowHeight: number,
): number {
  if (label.across) return rowHeight;
  const letter = (rowHeight / 46) * 7.5;
  const wanted = Math.max(rowHeight, Math.round(label.text.length * letter + 24));
  return Math.min(block.bottom - block.top, wanted);
}

export type SectionCount = { classId: string; sectionId: string | null; count: number };

export function countIn(sections: readonly SectionCount[], place: Place): number {
  return sections
    .filter(
      (row) =>
        (!place.classId || row.classId === place.classId) &&
        (!place.sectionId || row.sectionId === place.sectionId),
    )
    .reduce((sum, row) => sum + row.count, 0);
}

type RowPlace = { id: string; classId: string | null; sectionId: string | null };

export type RosterItem<Row> = {
  key: string;
  row: Row;
  /** The first row of its class or section block. */
  classStart: boolean;
  sectionStart: boolean;
  classEnd: boolean;
};

/**
 * Rows in class order form blocks: one per class when the whole school shows,
 * one per section inside it.
 */
export function rosterItems<Row extends RowPlace>(
  rows: readonly Row[],
  { blocks }: { blocks: boolean },
): RosterItem<Row>[] {
  return rows.map((row, index) => {
    const before = rows[index - 1];
    const after = rows[index + 1];
    const classStart = !before || (blocks && before.classId !== row.classId);
    return {
      key: row.id,
      row,
      classStart,
      sectionStart: classStart || (blocks && before?.sectionId !== row.sectionId),
      classEnd: !after || (blocks && after.classId !== row.classId),
    };
  });
}

/**
 * How many students the list holds. The list loads a page at a time, so the total
 * comes from the summary where it can; otherwise "50+" until the last page is in.
 */
export function listTotal({
  loaded,
  hasMore,
  known,
}: {
  loaded: number;
  hasMore: boolean;
  known: number | null;
}): string {
  if (!hasMore) return String(loaded);
  return known !== null && known >= loaded ? String(known) : `${loaded}+`;
}

/**
 * The block whose label should stay at the top: the last one starting at or above
 * the scroll position, and how far the next block pushes the label up.
 */
export function stuckAt(
  starts: readonly { top: number; bottom: number; label: number }[],
  y: number,
): { index: number; push: number } | null {
  "worklet";
  if (y <= 0) return null;
  let found = -1;
  for (let i = 0; i < starts.length; i += 1) {
    if (starts[i]!.top >= y) break;
    found = i;
  }
  if (found < 0) return null;
  const left = starts[found]!.bottom - y;
  if (left <= 0) return null;
  return { index: found, push: Math.min(0, left - starts[found]!.label) };
}

/** A run of rows under one label, in list pixels. */
export type Block<Row> = { key: string; top: number; bottom: number; row: Row };

/** Where every row sits, so the list can jump and the side labels can follow. */
export function measureList<Row>(
  items: readonly RosterItem<Row>[],
  sizes: { row: number; gap: number },
): {
  offsets: number[];
  lengths: number[];
  classes: Block<Row>[];
  sections: Block<Row>[];
} {
  const offsets: number[] = [];
  const lengths: number[] = [];
  const classes: Block<Row>[] = [];
  const sections: Block<Row>[] = [];
  let y = 0;
  for (const item of items) {
    const start = { key: item.key, top: y, bottom: y, row: item.row };
    const length = sizes.row + (item.classEnd ? sizes.gap : 0);
    if (item.classStart) classes.push({ ...start });
    if (item.sectionStart) sections.push({ ...start });
    for (const open of [classes.at(-1), sections.at(-1)]) {
      if (open) open.bottom = y + sizes.row;
    }
    offsets.push(y);
    lengths.push(length);
    y += length;
  }
  return { offsets, lengths, classes, sections };
}
