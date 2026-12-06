import { missingLines, type ParsedBlock } from "@repo/contracts/student-draft";

import { newRowId } from "./cells";

export type PaperRow = {
  id: string;
  sectionId: string;
  position: number;
  page: number | null;
  line: number | null;
  missingLine: boolean;
  values: Record<string, string>;
  unsure: string[];
};

/**
 * A pasted chatbot answer as draft rows (ADR-084): one per student, plus an
 * empty "missing line" row for each line the chatbot counted but didn't
 * send. Rows with a page and line sort by them; rows without (a plain table)
 * go after everything already in the draft, in the answer's order.
 *
 * `replacePages` names only pages that have students in this answer, so
 * re-sending page 10 never touches page 1.
 */
export function paperRows(
  block: ParsedBlock,
  opts: {
    /** The section a row's own section name points at, else null. */
    sectionFor: (name: string | null) => string | null;
    fallbackSection: string;
    /** "Yes" / "No" from the start question; the chatbot never sends it. */
    isNew?: string;
    /** The highest position already in the draft. */
    lastPosition: number;
  },
): { rows: PaperRow[]; replacePages: number[]; unknownSection: number } {
  const { sectionFor, fallbackSection, isNew, lastPosition } = opts;
  const base: Record<string, string> = isNew ? { isNewAdmission: isNew } : {};
  let unknownSection = 0;
  let next = Math.max(lastPosition + 1, 0);
  const position = (page: number | null, line: number | null) =>
    page && line ? Math.min(30000, page * 100 + line) : Math.min(30000, next++);

  const rows: PaperRow[] = block.rows.map((r) => {
    const sectionId = sectionFor(r.section);
    if (!sectionId) unknownSection += 1;
    return {
      id: newRowId(),
      sectionId: sectionId ?? fallbackSection,
      position: position(r.page, r.line),
      page: r.page,
      line: r.line,
      missingLine: false,
      values: { ...base, ...(r.values as Record<string, string>) },
      unsure: r.unsure,
    };
  });
  for (const g of missingLines(block)) {
    // A gap belongs with the section of its page's other rows.
    const neighbour = rows.find((r) => r.page === g.page);
    rows.push({
      id: newRowId(),
      sectionId: neighbour?.sectionId ?? fallbackSection,
      position: position(g.page, g.line),
      page: g.page,
      line: g.line,
      missingLine: true,
      values: { ...base },
      unsure: [],
    });
  }
  const replacePages = block.marked
    ? [...new Set(block.rows.flatMap((r) => (r.page ? [r.page] : [])))].sort((a, b) => a - b)
    : [];
  return { rows, replacePages, unknownSection };
}
