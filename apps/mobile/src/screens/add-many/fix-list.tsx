import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { draftField, readDate, showDate, type DraftFieldKey } from "@repo/contracts/student-draft";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { DateTimePicker } from "../../components/date-time-picker";
import { EmptyState } from "../../components/empty-state";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { isoToLocalDate, localDateToIso } from "../../lib/format";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { choicesFor, showCell } from "./cells";
import { SameCards, sameOf } from "./same-sheet";
import { Mini } from "./sheet-grid";
import type { DraftProblem, LocalRow } from "./use-draft";

const t = copy.addMany.fix;
type FieldKey = DraftFieldKey | "name";

const SAME: DraftProblem["kind"][] = ["already_saved", "in_other_draft", "duplicate_in_draft"];
const isSame = (p: DraftProblem) => SAME.includes(p.kind);
const isRed = (p: DraftProblem) => p.kind !== "unsure" && p.kind !== "missing_line";

export type FixActions = {
  set: (rowId: string, key: FieldKey, value: string) => void;
  /** Opens the whole row (C4), focused on a field. */
  open: (rowId: string, field?: string) => void;
  /** Removes rows without asking: the clerk said the line is empty, or it's the same child. */
  remove: (rowIds: string[]) => void;
  different: (rowId: string, otherIds: string[]) => void;
  /** Blanks the number so the save gives the next one; null when the school types them. */
  clearNumber: ((rowId: string) => void) | null;
  /** Shares these rows' problems to the chatbot; null for typed rows. */
  ask: ((rowIds: string[]) => void) | null;
  paste: (() => void) | null;
  save: () => void;
};

type Card =
  | { key: string; kind: "student"; row: LocalRow; index: number; list: DraftProblem[] }
  | { key: string; kind: "page"; page: number; rows: LocalRow[] };

/** The cards still to fix: each student once, then each page's missing lines as one card. */
export function fixCards(rows: LocalRow[], problems: Map<string, DraftProblem[]>): Card[] {
  const students: Card[] = [];
  const pages = new Map<number, LocalRow[]>();
  rows.forEach((row, index) => {
    const blocking = (problems.get(row.id) ?? []).filter((p) => p.blocks);
    if (blocking.length === 0) return;
    if (blocking.every((p) => p.kind === "missing_line")) {
      const page = row.page ?? 1;
      pages.set(page, [...(pages.get(page) ?? []), row]);
      return;
    }
    students.push({ key: row.id, kind: "student", row, index, list: blocking.filter((p) => p.kind !== "missing_line") });
  });
  const paper: Card[] = [...pages.entries()]
    .sort(([a], [b]) => a - b)
    .map(([page, list]) => ({ key: `page-${page}`, kind: "page", page, rows: list }));
  return [...students, ...paper];
}

// ── Suggestions: only exact ones ─────────────────────────────────────────

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const two = (n: number) => String(n).padStart(2, "0");

/** "29-02-2013": a day the month doesn't have. Offers its last day and the 1st of the next. */
export function impossibleDay(raw: string) {
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (mo < 1 || mo > 12 || d > 31) return null;
  const days = new Date(y, mo, 0).getDate();
  if (d <= days) return null;
  const nm = mo === 12 ? 1 : mo + 1;
  const ny = mo === 12 ? y + 1 : y;
  return {
    note: t.noDay(MONTHS[mo - 1]!, String(y), days),
    options: [`${two(days)}-${two(mo)}-${y}`, `01-${two(nm)}-${ny}`],
  };
}

/** Free numbers among the other rows' ("ADM70?" → ADM707, ADM708). */
export function numberGaps(raw: string, others: string[]): string[] {
  // An empty box takes the prefix most other rows use.
  const common = () => {
    const count = new Map<string, number>();
    for (const o of others) {
      const m = /^(\D*)\d+$/.exec(o.trim());
      if (m) count.set(m[1]!, (count.get(m[1]!) ?? 0) + 1);
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  };
  const prefix = raw.trim() ? (/^(\D*)/.exec(raw.trim())?.[1] ?? "") : common();
  const used = new Set<number>();
  let width = 0;
  for (const o of others) {
    const m = /^(\D*)(\d+)$/.exec(o.trim());
    if (!m || m[1] !== prefix) continue;
    used.add(Number(m[2]));
    width = Math.max(width, m[2]!.length);
  }
  if (used.size === 0) return [];
  const pattern = raw.includes("?") ? new RegExp(`^${raw.trim().replace(/[.*+^${}()|[\]\\]/g, "\\$&").replace(/\?/g, "\\d")}$`) : null;
  const min = Math.min(...used);
  const max = Math.max(...used);
  const out: string[] = [];
  for (let n = min; n <= max + 1 && out.length < 2; n++) {
    if (used.has(n)) continue;
    const s = `${prefix}${String(n).padStart(width, "0")}`;
    if (!pattern || pattern.test(s)) out.push(s);
  }
  return out;
}

/**
 * To fix (ADR-084, v2 mockup fix-list-v2.html): one short card per student
 * still to fix, and one per page for lines the chatbot skipped. A card opens
 * where it is with every problem's input ready; "Fix all" walks the cards
 * one by one, and the end offers Save.
 */
export function FixList({
  rows,
  problems,
  readyCount,
  actions,
}: {
  rows: LocalRow[];
  problems: Map<string, DraftProblem[]>;
  readyCount: number;
  actions: FixActions;
}) {
  const cards = fixCards(rows, problems);
  const live = new Map(cards.map((c) => [c.key, c]));
  const notes = rows.flatMap((r) => (problems.get(r.id) ?? []).filter((p) => !p.blocks).map((p) => ({ r, p })));
  const toFix = rows.filter((r) => (problems.get(r.id) ?? []).some((p) => p.blocks)).length;

  // The card open now, with the fields it opened with (they stay while typing fixes them).
  const [open, setOpen] = useState<{ key: string; fields: FieldKey[] } | null>(null);
  // A "Fix all" run: the cards as they were when it started, where it is, and whether it ended.
  const [walk, setWalk] = useState<{ keys: string[]; titles: Record<string, string>; at: number; ended: boolean } | null>(null);
  const scroll = useRef<ScrollView>(null);

  const fieldsOf = (c: Card): FieldKey[] =>
    c.kind === "student" ? [...new Set(c.list.filter((p) => !isSame(p)).map((p) => (p.field ?? "name") as FieldKey))] : [];
  const openCard = (c: Card | undefined) => setOpen(c ? { key: c.key, fields: fieldsOf(c) } : null);

  const titleOf = (c: Card) =>
    c.kind === "student" ? c.row.values.name || copy.addMany.sheet.line(c.row.page, c.row.line) : t.pageRow(c.page, c.rows.map((r) => r.line ?? "?").join(", "));

  const startWalk = () => {
    if (cards.length === 0) return;
    setWalk({ keys: cards.map((c) => c.key), titles: Object.fromEntries(cards.map((c) => [c.key, titleOf(c)])), at: 0, ended: false });
    openCard(cards[0]);
  };
  // Next in this run: a card still to fix, not one already passed (so a Skip isn't asked again).
  const next = () => {
    if (!walk) return setOpen(null);
    for (let i = walk.at + 1; i < walk.keys.length; i++) {
      const c = live.get(walk.keys[i]!);
      if (c) {
        setWalk({ ...walk, at: i });
        return openCard(c);
      }
    }
    setWalk({ ...walk, ended: true });
    setOpen(null);
  };

  if (cards.length === 0 && notes.length === 0 && !walk) {
    return (
      <EmptyState icon="checkCircle" title={copy.addMany.sheet.fixNone} message={copy.addMany.sheet.fixNoneBody} testID="add-many-fix-none" />
    );
  }

  const studentCount = cards.filter((c) => c.kind === "student").length;
  const pageCards = cards.filter((c): c is Extract<Card, { kind: "page" }> => c.kind === "page");
  const lineCount = pageCards.reduce((n, c) => n + c.rows.length, 0);
  const pageNames = pageCards.length === 1 ? `page ${pageCards[0]!.page}` : `${pageCards.length} pages`;

  // ── The bar on top ─────────────────────────────────────────────────────
  const bar = walk && !walk.ended ? (
    <View style={styles.bar}>
      <View style={styles.grow}>
        <ThemedText style={styles.barSmallTitle}>{t.fixing(walk.at + 1, walk.keys.length)}</ThemedText>
        <View style={styles.prog}>
          <View style={[styles.progFill, { width: `${Math.round((walk.at / walk.keys.length) * 100)}%` }]} />
        </View>
      </View>
      <Pressable accessibilityRole="button" onPress={() => { setWalk(null); setOpen(null); }} style={styles.stop} testID="add-many-fix-stop">
        <ThemedText style={styles.stopText}>{t.stop}</ThemedText>
      </Pressable>
    </View>
  ) : walk?.ended ? (
    <View style={styles.end} testID="add-many-fix-end">
      <View style={styles.endTop}>
        <AppIcon
          name={cards.length === 0 ? "checkCircle" : "warningCircle"}
          size={28}
          color={cards.length === 0 ? colors.tone.positive.fg : colors.tone.caution.fg}
        />
        <View style={styles.grow}>
          <ThemedText variant="name">{cards.length === 0 ? t.allFixed : t.stillToFix(toFix)}</ThemedText>
          <ThemedText variant="meta">{t.readyBody(readyCount)}</ThemedText>
        </View>
      </View>
      <View style={styles.endActs}>
        {cards.length > 0 ? (
          <CapsuleButton title={t.fixRest} variant="secondary" onPress={startWalk} style={styles.grow} />
        ) : null}
        {readyCount > 0 ? (
          <CapsuleButton title={t.saveN(readyCount)} onPress={actions.save} style={styles.grow} testID="add-many-fix-save" />
        ) : (
          <CapsuleButton title={t.done} variant="secondary" onPress={() => setWalk(null)} style={styles.grow} />
        )}
      </View>
    </View>
  ) : cards.length > 0 ? (
    <View style={styles.bar}>
      <View style={styles.grow}>
        <ThemedText style={styles.barBig}>{t.toFix(toFix)}</ThemedText>
        <ThemedText style={styles.barSub} numberOfLines={1}>
          {t.summary(studentCount, lineCount, pageNames)}
        </ThemedText>
      </View>
      <Pressable accessibilityRole="button" onPress={startWalk} style={styles.go} testID="add-many-fix-all">
        <ThemedText style={styles.goText}>{t.fixAll}</ThemedText>
        <AppIcon name="chevronRight" size={16} color={colors.ink} />
      </Pressable>
    </View>
  ) : null;

  // ── One card ───────────────────────────────────────────────────────────
  const where = (page: number | null, line: number | null, index?: number) => (
    <View style={[styles.wh, page || line ? styles.whPaper : null]}>
      <ThemedText style={[styles.whSmall, page || line ? styles.whSmallPaper : null]}>{page || line ? `P${page ?? 1}` : "#"}</ThemedText>
      <ThemedText style={styles.whBig}>{page || line ? (line ?? "?") : (index ?? 0) + 1}</ThemedText>
    </View>
  );

  const shortRow = (c: Card) => {
    const red = c.kind === "student" && c.list.some(isRed);
    const n = c.kind === "student" ? new Set(c.list.map((p) => p.field ?? p.kind)).size : 0;
    const summary =
      c.kind === "page"
        ? t.pageSub
        : [c.list[0]!.message, ...c.list.slice(1).map((p) => (p.field ? draftField(p.field as DraftFieldKey).short.toLowerCase() : ""))]
            .filter(Boolean)
            .filter((x, i, a) => a.indexOf(x) === i)
            .join(" · ");
    return (
      <Pressable
        key={c.key}
        accessibilityRole="button"
        onPress={() => openCard(c)}
        style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
        testID={`add-many-fix-${c.key}`}
      >
        {c.kind === "student" ? where(c.row.page, c.row.line, c.index) : where(c.page, c.rows.length)}
        <View style={styles.grow}>
          <ThemedText style={styles.rowName} numberOfLines={1}>
            {titleOf(c)}
          </ThemedText>
          <ThemedText variant="meta" numberOfLines={1}>
            {summary}
          </ThemedText>
        </View>
        {n > 1 ? (
          <View style={styles.cnt}>
            <ThemedText style={styles.cntText}>{n}</ThemedText>
          </View>
        ) : null}
        <View style={[styles.dot, { backgroundColor: red ? colors.tone.critical.fg : colors.tone.caution.fg }]} />
      </Pressable>
    );
  };

  const foot = (
    <View style={styles.foot}>
      {walk && !walk.ended ? (
        <Pressable accessibilityRole="button" onPress={next} hitSlop={8} style={styles.skip} testID="add-many-fix-skip">
          <ThemedText style={styles.skipText}>{t.skip}</ThemedText>
        </Pressable>
      ) : null}
      <CapsuleButton
        title={walk && !walk.ended ? t.doneNext : t.done}
        icon={walk && !walk.ended ? "chevronRight" : "check"}
        onPress={next}
        style={styles.grow}
        testID="add-many-fix-next"
      />
    </View>
  );

  const openStudent = (c: Extract<Card, { kind: "student" }>, fields: FieldKey[]) => {
    const all = problems.get(c.row.id) ?? [];
    const same = c.list.some(isSame);
    const { ids } = same ? sameOf(c.row, rows, all) : { ids: [] };
    const otherNumbers = rows.filter((r) => r.id !== c.row.id).map((r) => r.values.admissionNumber ?? "");
    return (
      <View
        key={c.key}
        style={styles.open}
        onLayout={(e) => scroll.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 8), animated: true })}
        testID="add-many-fix-open"
      >
        <View style={styles.openHead}>
          {where(c.row.page, c.row.line, c.index)}
          <ThemedText variant="name" style={styles.grow} numberOfLines={1}>
            {titleOf(c)}
          </ThemedText>
          {c.list.length > 1 ? <ThemedText variant="meta">{t.nToFix(c.list.length)}</ThemedText> : null}
        </View>
        {same ? (
          <View style={styles.fld}>
            <ThemedText style={[styles.fldKey, { color: colors.tone.critical.fg }]}>{t.sameTitle.toUpperCase()}</ThemedText>
            <SameCards row={c.row} rows={rows} problems={all} />
            <View style={styles.acts}>
              {ids.length > 0 ? <Mini label={t.different} dark onPress={() => { actions.different(c.row.id, ids); next(); }} /> : null}
              <Mini label={t.removeThis} danger onPress={() => { next(); actions.remove([c.row.id]); }} />
            </View>
          </View>
        ) : null}
        {fields.map((key) => (
          <FixField
            key={key}
            fieldKey={key}
            value={c.row.values[key] ?? ""}
            problem={all.find((p) => p.blocks && !isSame(p) && (p.field ?? "name") === key)}
            gaps={key === "admissionNumber" ? numberGaps(c.row.values.admissionNumber ?? "", otherNumbers) : []}
            onChange={(v) => actions.set(c.row.id, key, v)}
            onNextFree={key === "admissionNumber" && actions.clearNumber ? () => actions.clearNumber!(c.row.id) : null}
          />
        ))}
        {foot}
      </View>
    );
  };

  const openPage = (c: Extract<Card, { kind: "page" }>) => (
    <View
      key={c.key}
      style={styles.open}
      onLayout={(e) => scroll.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 8), animated: true })}
      testID="add-many-fix-open"
    >
      <View style={styles.openHead}>
        {where(c.page, c.rows.length)}
        <ThemedText variant="name" style={styles.grow}>
          {t.pageTitle(c.page, c.rows.length)}
        </ThemedText>
      </View>
      <ThemedText variant="meta">{t.pageBody(c.page)}</ThemedText>
      <View>
        {c.rows.map((r, i) => (
          <View key={r.id} style={[styles.ln, i > 0 ? styles.lnLine : null]}>
            <ThemedText style={styles.lnName}>{t.line(r.line)}</ThemedText>
            <View style={styles.grow} />
            <Mini label={t.typeIt} onPress={() => actions.open(r.id, "name")} />
            <Mini label={t.emptyLine} onPress={() => actions.remove([r.id])} />
          </View>
        ))}
      </View>
      <View style={styles.acts}>
        {actions.ask ? <Mini label={t.askThese(c.rows.length)} icon="share" dark onPress={() => actions.ask!(c.rows.map((r) => r.id))} /> : null}
        {actions.paste ? <Mini label={t.paste} onPress={actions.paste} /> : null}
        <Mini label={t.allEmpty(c.rows.length)} onPress={() => { next(); actions.remove(c.rows.map((r) => r.id)); }} />
      </View>
      {foot}
    </View>
  );

  const render = (c: Card) => {
    if (open?.key !== c.key) return shortRow(c);
    return c.kind === "student" ? openStudent(c, open.fields) : openPage(c);
  };

  // In a run the list keeps its order; cards fixed on the way stay as a grey "Fixed" line.
  const body = walk
    ? walk.keys.map((key) => {
        const c = live.get(key);
        if (c) return render(c);
        return (
          <View key={key} style={[styles.row, styles.fixedRow]}>
            <AppIcon name="checkCircle" size={18} color={colors.tone.positive.fg} />
            <ThemedText style={[styles.rowName, styles.grow]} numberOfLines={1}>
              {walk.titles[key]}
            </ThemedText>
            <ThemedText variant="meta" color={colors.tone.positive.fg}>
              {t.fixed}
            </ThemedText>
          </View>
        );
      })
    : [
        studentCount > 0 ? <Label key="ls" text={t.students} count={studentCount} /> : null,
        ...cards.filter((c) => c.kind === "student").map(render),
        pageCards.length > 0 ? <Label key="lp" text={t.fromPaper} count={lineCount} /> : null,
        ...pageCards.map(render),
      ];

  return (
    <View style={styles.flex}>
      {bar}
      <ScrollView ref={scroll} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled" testID="add-many-fix-list">
        {body}
        {notes.length > 0 ? (
          <View style={styles.notes}>
            <Label text={t.saves} count={notes.length} />
            {notes.map(({ r, p }, n) => (
              <ThemedText key={`${r.id}-${n}`} variant="meta">
                <ThemedText variant="meta" color={colors.ink}>
                  {r.values.name}
                </ThemedText>
                {` · ${p.message}`}
              </ThemedText>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Label({ text, count }: { text: string; count: number }) {
  return (
    <View style={styles.lab}>
      <ThemedText style={styles.labText}>{text.toUpperCase()}</ThemedText>
      <ThemedText style={styles.labText}>{count}</ThemedText>
    </View>
  );
}

/** One field to fix: why, the input, and exact suggestions only. */
function FixField({
  fieldKey,
  value,
  problem,
  gaps,
  onChange,
  onNextFree,
}: {
  fieldKey: FieldKey;
  value: string;
  problem: DraftProblem | undefined;
  gaps: string[];
  onChange: (v: string) => void;
  onNextFree: (() => void) | null;
}) {
  const [picking, setPicking] = useState(false);
  const kind = fieldKey === "name" ? "text" : draftField(fieldKey).kind;
  const choices = fieldKey === "name" ? null : choicesFor(fieldKey);
  const label = fieldKey === "name" ? "Name" : draftField(fieldKey).label;
  const tone = problem ? (isRed(problem) ? colors.tone.critical.fg : colors.tone.caution.fg) : colors.tone.positive.fg;
  const day = kind === "date" ? impossibleDay(value) : null;
  const iso = kind === "date" ? readDate(value) : null;
  const shown = fieldKey === "name" ? value : showCell(fieldKey, value);

  return (
    <View style={styles.fld}>
      <ThemedText style={[styles.fldKey, { color: tone }]}>
        {label.toUpperCase()}
        {problem?.kind === "unsure" ? " · chatbot wasn't sure" : ""}
      </ThemedText>
      <ThemedText variant="meta" color={problem ? colors.ink : colors.tone.positive.fg}>
        {problem ? problem.message : t.looksRight}
        {day ? `${/[.!?]$/.test(problem?.message ?? "") ? "" : "."} ${day.note}` : ""}
      </ThemedText>
      {choices ? (
        <View style={styles.acts}>
          {choices.map((c) => (
            <Mini key={c.value} label={c.label} dark={shown === c.label} onPress={() => onChange(c.value)} />
          ))}
        </View>
      ) : (
        <TextInput
          value={value}
          onChangeText={onChange}
          keyboardType={kind === "phone" || kind === "date" ? "phone-pad" : "default"}
          autoCapitalize={kind === "text" && fieldKey !== "email" ? "words" : "none"}
          autoCorrect={false}
          placeholder={kind === "date" ? "DD-MM-YYYY" : undefined}
          placeholderTextColor={colors.chevron}
          selectionColor={colors.accent}
          style={[styles.inp, problem && isRed(problem) ? styles.inpBad : null]}
          testID={`add-many-fix-input-${fieldKey}`}
        />
      )}
      {day || kind === "date" || gaps.length > 0 || onNextFree ? (
        <View style={styles.acts}>
          {day?.options.map((o) => (
            <Suggest key={o} label={showDate(readDate(o)!)} onPress={() => onChange(o)} />
          ))}
          {gaps.map((g) => (
            <Suggest key={g} label={g} onPress={() => onChange(g)} />
          ))}
          {onNextFree ? <Suggest label={t.nextFree} onPress={onNextFree} /> : null}
          {kind === "date" ? <Mini label={t.pickDate} icon="calendar" onPress={() => setPicking(true)} /> : null}
        </View>
      ) : null}
      {picking ? (
        <DateTimePicker
          value={isoToLocalDate(iso) ?? new Date(new Date().getFullYear() - 10, 0, 1)}
          mode="date"
          presentation="dialog"
          accentColor={colors.accent}
          onValueChange={(_e, date) => {
            setPicking(false);
            const s = localDateToIso(date);
            onChange(`${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}`);
          }}
          onDismiss={() => setPicking(false)}
        />
      ) : null}
    </View>
  );
}

function Suggest({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={{ top: 6, bottom: 6 }} style={({ pressed }) => [styles.sugg, pressed ? styles.pressed : null]}>
      <ThemedText style={styles.suggText}>{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grow: { flex: 1 },
  pressed: { opacity: 0.6 },
  list: { paddingHorizontal: spacing.md, paddingBottom: spacing.huge * 2, gap: 6 },
  bar: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    backgroundColor: colors.ink,
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  barBig: { fontSize: 22, lineHeight: 26, fontFamily: fontFamily.bold, color: colors.surface, fontVariant: ["tabular-nums"] },
  barSub: { fontSize: fontSize.caption, fontFamily: fontFamily.medium, color: "rgba(255,255,255,0.7)" },
  barSmallTitle: { fontSize: fontSize.fine, fontFamily: fontFamily.bold, color: colors.surface },
  prog: { height: 4, borderRadius: 99, backgroundColor: "rgba(255,255,255,0.18)", marginTop: 6, overflow: "hidden" },
  progFill: { height: "100%", backgroundColor: "#6CE9A6", borderRadius: 99 },
  go: { height: 36, paddingHorizontal: 14, borderRadius: radius.full, backgroundColor: colors.surface, flexDirection: "row", alignItems: "center", gap: 2 },
  goText: { fontSize: fontSize.fine, fontFamily: fontFamily.bold, color: colors.ink },
  stop: { height: 30, paddingHorizontal: 12, borderRadius: radius.full, borderWidth: 1, borderColor: "rgba(255,255,255,0.3)", justifyContent: "center" },
  stopText: { fontSize: fontSize.caption, fontFamily: fontFamily.semibold, color: colors.surface },
  end: { marginHorizontal: spacing.md, marginBottom: spacing.sm, backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.cardLine, padding: 14, gap: spacing.md },
  endTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  endActs: { flexDirection: "row", gap: spacing.sm },
  lab: { flexDirection: "row", gap: 6, marginTop: spacing.sm, marginBottom: 2, paddingHorizontal: 4 },
  labText: { fontSize: fontSize.micro, fontFamily: fontFamily.bold, letterSpacing: 0.4, color: colors.muted },
  row: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    boxShadow: "0 1px 2px rgba(16, 24, 40, 0.05)",
  },
  fixedRow: { opacity: 0.6 },
  rowName: { fontSize: fontSize.body, fontFamily: fontFamily.semibold, color: colors.ink },
  wh: { width: 36, paddingVertical: 3, borderRadius: 9, backgroundColor: colors.field, alignItems: "center" },
  whPaper: { backgroundColor: "#EEEDFD" },
  whSmall: { fontSize: 9, fontFamily: fontFamily.bold, color: colors.muted },
  whSmallPaper: { color: "#4F46E5" },
  whBig: { fontSize: fontSize.callout, lineHeight: 19, fontFamily: fontFamily.bold, color: colors.ink, fontVariant: ["tabular-nums"] },
  cnt: { backgroundColor: colors.field, borderRadius: radius.full, paddingHorizontal: 7, paddingVertical: 1 },
  cntText: { fontSize: fontSize.micro, fontFamily: fontFamily.bold, color: colors.muted },
  dot: { width: 8, height: 8, borderRadius: 99 },
  open: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 12,
    gap: 10,
    borderWidth: 2,
    borderColor: colors.ink,
  },
  openHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  fld: { backgroundColor: colors.canvas, borderRadius: 12, padding: 10, gap: 6 },
  fldKey: { fontSize: fontSize.micro, fontFamily: fontFamily.bold, letterSpacing: 0.3 },
  inp: {
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.hairline,
    paddingHorizontal: 10,
    fontSize: fontSize.callout,
    fontFamily: fontFamily.semibold,
    color: colors.ink,
  },
  inpBad: { borderColor: colors.tone.critical.fg },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  sugg: {
    height: 30,
    paddingHorizontal: 11,
    borderRadius: radius.full,
    backgroundColor: colors.tone.positive.bg,
    borderWidth: 1,
    borderColor: "rgba(15,122,68,0.25)",
    justifyContent: "center",
  },
  suggText: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.tone.positive.fg },
  foot: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  skip: { paddingHorizontal: spacing.md, height: 44, justifyContent: "center" },
  skipText: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.muted },
  ln: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 },
  lnLine: { borderTopWidth: 1, borderTopColor: colors.hairline },
  lnName: { fontSize: fontSize.fine, fontFamily: fontFamily.bold, color: colors.ink, fontVariant: ["tabular-nums"] },
  notes: { gap: 4, marginTop: spacing.md },
});
