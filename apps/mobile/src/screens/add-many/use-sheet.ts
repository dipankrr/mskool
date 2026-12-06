import { useMemo, useState } from "react";
import { readYesNo, type DraftFieldKey } from "@repo/contracts/student-draft";

import { copy } from "../../lib/copy";
import { choicesFor, filledKeys, sheetColumns, showCell, type Column, type ColumnKey } from "./cells";
import type { Selection } from "./sheet-grid";

export type SheetRow = {
  id: string;
  values: Record<string, string>;
  page?: number | null;
  line?: number | null;
  sectionId?: string;
  /** Nothing typed yet. */
  blank: boolean;
};

export type Chip = "all" | "new" | `p${number}`;

const t = copy.addMany;

/**
 * What the draft and saved sheets share: which columns show, the filter
 * chips, a column's sort, the selected cell and how Next walks the row, and
 * the column menu (Fill down, Set all, Sort, Hide).
 */
export function useSheet<R extends SheetRow>({
  rows,
  photo,
  section,
  sections,
  setCell,
  addRow,
}: {
  rows: R[];
  photo: boolean;
  section: boolean;
  sections?: { id: string; name: string }[];
  /** Writes one value into these rows ("section" moves them). */
  setCell: (ids: string[], key: ColumnKey | "name", value: string) => void;
  /** Adds an empty row at the bottom and returns its id. */
  addRow: () => string;
}) {
  const [extras, setExtras] = useState<Set<DraftFieldKey>>(new Set());
  const [hidden, setHidden] = useState<Set<ColumnKey>>(new Set());
  const [sort, setSort] = useState<ColumnKey | "name" | null>(null);
  const [chip, setChip] = useState<Chip>("all");
  const [selected, setSelected] = useState<Selection | null>(null);
  const [menu, setMenu] = useState<{ key: ColumnKey; at: { x: number; y: number } } | null>(null);
  const [setAllKey, setSetAllKey] = useState<ColumnKey | null>(null);

  const filled = useMemo(() => filledKeys(rows), [rows]);
  const columns: Column[] = useMemo(
    () => sheetColumns({ photo, section, extras, filled }).filter((c) => !hidden.has(c.key)),
    [photo, section, extras, filled, hidden],
  );

  const sectionName = (id?: string) => sections?.find((s) => s.id === id)?.name ?? "";
  const valueOf = (r: R, key: ColumnKey | "name") =>
    key === "section" ? sectionName(r.sectionId) : key === "photo" ? "" : (r.values[key] ?? "");

  const pages = useMemo(
    () => [...new Set(rows.flatMap((r) => (r.page ? [r.page] : [])))].sort((a, b) => a - b),
    [rows],
  );
  const newCount = rows.filter((r) => readYesNo(r.values.isNewAdmission ?? "") === true).length;
  const chips = [
    { value: "all" as Chip, label: t.sheet.chipAll, count: rows.filter((r) => !r.blank).length },
    ...(pages.length > 1 ? pages.map((p) => ({ value: `p${p}` as Chip, label: t.sheet.chipPage(p) })) : []),
    ...(newCount > 0 && newCount < rows.length ? [{ value: "new" as Chip, label: t.sheet.chipNew, count: newCount }] : []),
  ];

  const shown = useMemo(() => {
    let list = rows.filter((r) =>
      chip === "all"
        ? true
        : chip === "new"
          ? readYesNo(r.values.isNewAdmission ?? "") === true
          : r.page === Number(chip.slice(1)),
    );
    if (sort) {
      const key = (r: R) => (sort === "name" || sort === "section" || sort === "photo" ? valueOf(r, sort) : showCell(sort, r.values[sort])).toLowerCase();
      list = [...list].sort((a, b) => (a.blank ? 1 : 0) - (b.blank ? 1 : 0) || key(a).localeCompare(key(b), undefined, { numeric: true }));
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, chip, sort, sections]);

  /** Next walks the typing columns: not the photo. */
  const walk: (ColumnKey | "name")[] = useMemo(
    () => ["name", ...columns.map((c) => c.key).filter((k) => k !== "photo")],
    [columns],
  );

  const next = () => {
    if (!selected) return;
    const ri = shown.findIndex((r) => r.id === selected.rowId);
    const ci = walk.indexOf(selected.key);
    if (ci >= 0 && ci < walk.length - 1) return setSelected({ rowId: selected.rowId, key: walk[ci + 1]! });
    const below = shown[ri + 1];
    if (below) return setSelected({ rowId: below.id, key: "name" });
    // At the very end: a new row, unless this one is still empty.
    if (shown[ri]?.blank) return setSelected(null);
    setSelected({ rowId: addRow(), key: "name" });
  };
  const nextLabel = (() => {
    if (!selected) return null;
    const ci = walk.indexOf(selected.key);
    const k = walk[ci + 1];
    if (!k) return t.sheet.addRow;
    return columns.find((c) => c.key === k)?.label ?? null;
  })();

  const label = (key: ColumnKey | "name") =>
    key === "name" ? "Name" : (columns.find((c) => c.key === key)?.label ?? key);

  /** Fill down: the value above (the selected row's, else the first filled) into the empty cells below. */
  const fillDown = (key: ColumnKey) => {
    const startAt = selected && selected.key === key ? shown.findIndex((r) => r.id === selected.rowId) : shown.findIndex((r) => valueOf(r, key).trim());
    if (startAt < 0) return 0;
    const source = shown[startAt]!;
    const value = key === "section" ? source.sectionId ?? "" : valueOf(source, key);
    const ids = shown.slice(startAt + 1).filter((r) => !r.blank && !valueOf(r, key).trim()).map((r) => r.id);
    if (ids.length > 0 && value) setCell(ids, key, value);
    return ids.length;
  };
  const emptyBelow = (key: ColumnKey) => {
    const startAt = selected && selected.key === key ? shown.findIndex((r) => r.id === selected.rowId) : shown.findIndex((r) => valueOf(r, key).trim());
    if (startAt < 0) return 0;
    return shown.slice(startAt + 1).filter((r) => !r.blank && !valueOf(r, key).trim()).length;
  };

  const menuItems = (key: ColumnKey) => {
    const empty = key === "section" ? 0 : emptyBelow(key);
    const core = key === "section" || key === "photo" ? true : (columns.find((c) => c.key === key) && !extras.has(key as DraftFieldKey));
    return [
      ...(key !== "section"
        ? [{ icon: "chevronDown" as const, label: t.columnMenu.fillDown, hint: t.columnMenu.empty(empty), disabled: empty === 0, onPress: () => fillDown(key) }]
        : []),
      { icon: "stack" as const, label: t.columnMenu.setAll, onPress: () => setSetAllKey(key) },
      {
        icon: "sort" as const,
        label: sort === key ? t.columnMenu.unsort : t.columnMenu.sort,
        onPress: () => setSort(sort === key ? null : key),
      },
      {
        icon: "close" as const,
        label: t.columnMenu.hide,
        onPress: () => {
          if (core) setHidden((h) => new Set(h).add(key));
          setExtras((e) => {
            const n = new Set(e);
            n.delete(key as DraftFieldKey);
            return n;
          });
          if (selected?.key === key) setSelected(null);
        },
      },
    ];
  };

  const setAllChoices = (key: ColumnKey) =>
    key === "section"
      ? (sections ?? []).map((s) => ({ value: s.id, label: s.name }))
      : key === "photo"
        ? null
        : choicesFor(key);
  const applySetAll = (key: ColumnKey, value: string) =>
    setCell(rows.filter((r) => !r.blank).map((r) => r.id), key, value);

  /** Columns sheet: extras on, and hidden core columns back. */
  const setVisible = (key: DraftFieldKey, on: boolean, core: boolean) => {
    if (core) {
      setHidden((h) => {
        const n = new Set(h);
        if (on) n.delete(key);
        else n.add(key);
        return n;
      });
    } else {
      setExtras((e) => {
        const n = new Set(e);
        if (on) n.add(key);
        else n.delete(key);
        return n;
      });
      if (!on) setHidden((h) => new Set(h).add(key));
      else setHidden((h) => {
        const n = new Set(h);
        n.delete(key);
        return n;
      });
    }
  };

  return {
    columns,
    shown,
    chips,
    chip,
    setChip,
    sort,
    selected,
    setSelected,
    next,
    nextLabel,
    label,
    menu,
    setMenu,
    menuItems,
    setAllKey,
    setSetAllKey,
    setAllChoices,
    applySetAll,
    hidden,
    extras,
    filled,
    setVisible,
  };
}
