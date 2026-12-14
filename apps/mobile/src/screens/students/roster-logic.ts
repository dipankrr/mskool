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

/**
 * Names for the narrow label beside the rows, by id, or null when they don't fit:
 * a section called "Srinivasa Ramanujan" gets a heading line instead. A long class
 * name is cut to three letters ("Nursery" → "Nur") unless two would look the same.
 */
export function sideLabels(
  classes: readonly { id: string; name: string }[],
  sections: readonly { id: string; name: string }[],
): Map<string, string> | null {
  if (sections.some((section) => section.name.trim().length > SHORT)) return null;
  const labels = new Map(classes.map((row) => [row.id, classWord(row.name).slice(0, SHORT)]));
  if (new Set(labels.values()).size !== labels.size) return null;
  for (const section of sections) labels.set(section.id, section.name.trim());
  return labels;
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

export type RosterItem<Row> =
  | { kind: "heading"; key: string; row: Row }
  | {
      kind: "student";
      key: string;
      row: Row;
      /** The first row of its class or section block, which prints the label. */
      classStart: boolean;
      sectionStart: boolean;
      classEnd: boolean;
    };

/**
 * Rows in class order form blocks: one per class when the whole school shows,
 * one per section inside it. With `headings`, each block starts with a line
 * naming it, because the names are too long for the label at the side.
 */
export function rosterItems<Row extends RowPlace>(
  rows: readonly Row[],
  { blocks, headings }: { blocks: boolean; headings: boolean },
): RosterItem<Row>[] {
  const items: RosterItem<Row>[] = [];
  rows.forEach((row, index) => {
    const before = rows[index - 1];
    const after = rows[index + 1];
    const classStart = !before || (blocks && before.classId !== row.classId);
    const sectionStart = classStart || (blocks && before?.sectionId !== row.sectionId);
    const classEnd = !after || (blocks && after.classId !== row.classId);
    const heading = blocks && headings && sectionStart;
    if (heading) {
      items.push({ kind: "heading", key: `heading-${row.id}`, row });
      const last = items.at(-2);
      // Under a heading each section is its own card, so the one above closes.
      if (last?.kind === "student") last.classEnd = true;
    }
    items.push({
      kind: "student",
      key: row.id,
      row,
      classStart: classStart || heading,
      sectionStart,
      classEnd,
    });
  });
  return items;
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
  starts: readonly { top: number; bottom: number }[],
  y: number,
  labelHeight: number,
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
  return { index: found, push: Math.min(0, left - labelHeight) };
}

/** A run of rows under one label, in list pixels. */
export type Block<Row> = { key: string; top: number; bottom: number; row: Row };

/** Where every row sits, so the list can jump and the side labels can follow. */
export function measureList<Row>(
  items: readonly RosterItem<Row>[],
  sizes: { row: number; heading: number; gap: number },
): {
  offsets: number[];
  lengths: number[];
  classes: Block<Row>[];
  sections: Block<Row>[];
  headings: Block<Row>[];
} {
  const offsets: number[] = [];
  const lengths: number[] = [];
  const classes: Block<Row>[] = [];
  const sections: Block<Row>[] = [];
  const headings: Block<Row>[] = [];
  let y = 0;
  for (const item of items) {
    const start = { key: item.key, top: y, bottom: y, row: item.row };
    let length = sizes.heading;
    if (item.kind === "heading") {
      headings.push(start);
    } else {
      if (item.classStart) classes.push({ ...start });
      if (item.sectionStart) sections.push({ ...start });
      length = sizes.row + (item.classEnd ? sizes.gap : 0);
    }
    const drawn = y + (item.kind === "heading" ? sizes.heading : sizes.row);
    for (const open of [classes.at(-1), sections.at(-1), headings.at(-1)]) {
      if (open) open.bottom = drawn;
    }
    offsets.push(y);
    lengths.push(length);
    y += length;
  }
  return { offsets, lengths, classes, sections, headings };
}
