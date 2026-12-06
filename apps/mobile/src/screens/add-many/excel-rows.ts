import { newRowId } from "./cells";

export type ExcelRow = {
  id: string;
  sectionId: string;
  position: number;
  values: Record<string, string>;
};

/**
 * A read file as draft rows (ADR-084, mockup D4): each column goes where it
 * was matched (null skips it). A section column picks the row's section by
 * name; a section draft puts every row in its section. Rows go after what
 * the draft already holds, in the file's order.
 */
export function excelRows(
  rows: string[][],
  targets: (string | null)[],
  opts: {
    /** The draft's section; null for the whole class. */
    sectionId: string | null;
    sections: { id: string; name: string }[];
    /** "Yes" / "No" from the start question, for rows whose file says nothing. */
    isNew?: string;
    lastPosition: number;
  },
): { rows: ExcelRow[]; unknownSection: number } {
  const byName = new Map(opts.sections.map((s) => [plainSection(s.name), s.id]));
  const fallback = opts.sectionId ?? opts.sections[0]?.id ?? "";
  const sectionAt = targets.indexOf("section");
  let unknownSection = 0;
  let next = Math.max(opts.lastPosition + 1, 0);
  const out = rows.flatMap((cells) => {
    const values: Record<string, string> = opts.isNew ? { isNewAdmission: opts.isNew } : {};
    targets.forEach((t, i) => {
      const v = (cells[i] ?? "").trim();
      if (t && t !== "section" && v) values[t] = v;
    });
    if (!values.name) return [];
    let sectionId = opts.sectionId;
    if (!sectionId) {
      const named = sectionAt >= 0 ? byName.get(plainSection(cells[sectionAt] ?? "")) : undefined;
      if (!named) unknownSection += 1;
      sectionId = named ?? fallback;
    }
    return [{ id: newRowId(), sectionId, position: Math.min(30000, next++), values }];
  });
  return { rows: out, unknownSection };
}

/** "Sec. B", "b" and "6-B" all name section B. */
function plainSection(raw: string): string {
  const s = raw.toLowerCase().replace(/\b(section|sec|div)\b\.?/g, "").replace(/[\s.\-·]/g, "");
  return s.replace(/^\d+(?=[a-z]+$)/, "");
}
