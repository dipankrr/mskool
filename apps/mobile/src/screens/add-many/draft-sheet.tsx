import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, KeyboardAvoidingView, Pressable, Share, StyleSheet, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { draftField, type DraftFieldKey } from "@repo/contracts/student-draft";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { usePermissions } from "../../hooks/use-permissions";
import { useUnsavedChanges } from "../../hooks/use-unsaved-changes";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { colors } from "../../theme/brand-admin";
import { fontFamily, spacing } from "../../theme/tokens";
import { useUploadQueue } from "../students/use-photo-workbench";
import { choicesFor, newRowId, showCell, type ColumnKey } from "./cells";
import { ColumnsSheet } from "./columns-sheet";
import { FixList } from "./fix-list";
import { RowSheet } from "./row-sheet";
import { SameSheet } from "./same-sheet";
import { Chips, Segment, SetAllSheet, SheetHeader } from "./sheet-parts";
import { ColumnMenu, FieldBar, SheetGrid, type GridRow, type Mark } from "./sheet-grid";
import { isBlank, useDraft, type DraftProblem, type DraftSaveResult, type LocalRow } from "./use-draft";
import { useSheet } from "./use-sheet";

const t = copy.addMany;
const SAME_KINDS: DraftProblem["kind"][] = ["already_saved", "in_other_draft", "duplicate_in_draft"];
type Shot = { uri: string; width: number; height: number };

export function marksOf(problems: DraftProblem[]): GridRow["marks"] {
  const marks: GridRow["marks"] = {};
  for (const p of problems) {
    if (!p.blocks) continue;
    const key = p.field ?? "name";
    const mark: Mark = p.kind === "unsure" || p.kind === "missing_line" ? "amber" : "red";
    if (marks[key] !== "red") marks[key] = mark;
  }
  return marks;
}

/** A field the chatbot wasn't sure of shows only that: "isn't a date" for "?-06-2016" is the same problem. */
export function oneEach(list: DraftProblem[]): DraftProblem[] {
  const unsure = new Set(list.filter((p) => p.kind === "unsure").map((p) => p.field));
  return list.filter((p) => p.kind === "unsure" || !p.field || !unsure.has(p.field));
}

/** What the field bar edits for a column. */
export function barKind(key: ColumnKey | "name"): "text" | "date" | "phone" | "choice" | "photo" {
  if (key === "photo") return "photo";
  if (key === "section" || key === "name") return key === "section" ? "choice" : "text";
  const kind = draftField(key).kind;
  if (kind === "date") return "date";
  if (kind === "phone") return "phone";
  if (kind === "text") return "text";
  return "choice";
}

/**
 * A draft sheet (ADR-084, mockups C1–C5, D1). Everyone in one Excel-like
 * sheet that saves itself as a draft: tap a cell to edit it in the field bar,
 * tap a row's number for the whole row, a column's header for Fill down /
 * Set all / Sort / Hide. To fix lists only the rows still to fix. Save makes
 * the ready rows real students; photos taken here upload after Save.
 */
export function DraftSheetScreen() {
  const params = useLocalSearchParams<{ classId: string; sectionId?: string; isNew?: string; add?: string }>();
  const { has } = usePermissions();
  const canCreate = has("student:create");
  const target = useMemo(
    () => ({ classId: params.classId, ...(params.sectionId ? { sectionId: params.sectionId } : {}) }),
    [params.classId, params.sectionId],
  );
  const draft = useDraft(target, canCreate);
  const { sheet } = draft;
  const rows = useMemo(() => draft.rows ?? [], [draft.rows]);
  const sections = useMemo(() => sheet.data?.sections ?? [], [sheet.data]);
  const sectionName = (id: string) => sections.find((s) => s.id === id)?.name ?? "";
  const title = sheet.data
    ? `${sheet.data.className}${params.sectionId ? ` · ${sectionName(params.sectionId)}` : ""}`
    : t.title;

  const [tab, setTab] = useState<"sheet" | "fix">("sheet");
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [sameFor, setSameFor] = useState<string | null>(null);
  const [rowOpen, setRowOpen] = useState<{ id: string; focus: string | null } | null>(null);
  const [shots, setShots] = useState<Record<string, Shot>>({});
  const [done, setDone] = useState<DraftSaveResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importAt, setImportAt] = useState<{ x: number; y: number } | null>(null);
  const [nameAt, setNameAt] = useState<{ x: number; y: number } | null>(null);
  const [pinned, setPinned] = useState(true);
  // Picked by the jump pill: the field bar's Next goes to the next problem, not the next column.
  const [jumping, setJumping] = useState(false);
  // Scrolling down tucks the save buttons away; scrolling up brings them back.
  const [footerAway, setFooterAway] = useState(false);
  const [footerH, setFooterH] = useState(84);
  // The buttons float over the sheet and slide away, so the sheet never
  // changes size while it scrolls (a size change made them flicker).
  const [slide] = useState(() => new Animated.Value(0));
  const away = footerAway && !draft.saving;
  useEffect(() => {
    Animated.timing(slide, { toValue: away ? 1 : 0, duration: 180, useNativeDriver: true }).start();
  }, [away, slide]);
  const uploads = useUploadQueue();

  useUnsavedChanges((Object.keys(shots).length > 0 || draft.sync === "failed") && !done, {
    title: t.sheet.leaveTitle,
    body: draft.sync === "failed" ? t.sheet.leaveFailedBody : t.sheet.leaveBody,
    keepEditing: t.sheet.stay,
    discard: t.sheet.leave,
  });

  const isNewDefault = params.isNew === "1" ? "Yes" : params.isNew === "0" ? "No" : undefined;
  const addBlank = (): string => {
    const last = rows[rows.length - 1];
    const row: LocalRow = {
      id: newRowId(),
      sectionId: params.sectionId ?? last?.sectionId ?? sections[0]?.id ?? "",
      position: rows.reduce((n, r) => Math.max(n, r.position), -1) + 1,
      page: null,
      line: null,
      missingLine: false,
      values: isNewDefault ? { isNewAdmission: isNewDefault } : (last?.values.isNewAdmission ? { isNewAdmission: last.values.isNewAdmission } : {}),
      unsure: [],
      notSameAs: [],
    };
    draft.add(row);
    return row.id;
  };

  // Back from a paste or an import: the server has new rows; reload unless
  // edits are waiting. The newest draft, not the first render's (rows null
  // there, so it never reloaded).
  const latest = useRef(draft);
  useEffect(() => {
    latest.current = draft;
  });
  const openedAt = useRef(0);
  useEffect(() => {
    openedAt.current = Date.now();
  }, []);
  useFocusEffect(
    useCallback(() => {
      // A focus right after opening is the open itself: the sheet has just loaded.
      if (Date.now() - openedAt.current < 1500) return;
      const d = latest.current;
      if (d.rows && !d.pending()) void d.reload();
    }, []),
  );

  const problems = useMemo(
    () => new Map(rows.map((r) => [r.id, isBlank(r) ? [] : oneEach(draft.problemsOf(r))])),
    [rows, draft],
  );

  const setCell = (ids: string[], key: ColumnKey | "name", value: string) => {
    if (key === "photo") return;
    if (key === "section") {
      const id = sections.some((s) => s.id === value) ? value : sections.find((s) => s.name === value)?.id;
      if (id) draft.updateMany(ids, () => ({ sectionId: id }));
      return;
    }
    draft.updateMany(ids, (r) => ({
      values: { ...r.values, [key]: value },
      // A ? gone means the clerk read it off the paper.
      unsure: value.includes("?") ? r.unsure : r.unsure.filter((u) => u !== key),
    }));
  };

  const s = useSheet({
    rows: useMemo(() => rows.map((r) => ({ ...r, blank: isBlank(r) })), [rows]),
    photo: true,
    section: !params.sectionId && sections.length > 1,
    sections,
    setCell,
    addRow: addBlank,
  });

  // "⊕" from the board or an empty sheet: open on an empty row, ready to type (D1).
  const addedOnOpen = useRef(false);
  useEffect(() => {
    if (addedOnOpen.current || !draft.rows || sections.length === 0) return;
    if (params.add === "1" || draft.rows.length === 0) {
      addedOnOpen.current = true;
      s.setSelected({ rowId: addBlank(), key: "name" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.add, draft.rows, sections.length]);

  const gridRows: GridRow[] = s.shown.map((r) => ({
    id: r.id,
    lead: r.page || r.line ? `${r.page ?? 1}·${r.line ?? "?"}` : String(rows.findIndex((x) => x.id === r.id) + 1),
    values: r.values,
    sectionName: sectionName(r.sectionId),
    photoUri: shots[r.id]?.uri ?? null,
    marks: marksOf(problems.get(r.id) ?? []),
  }));
  const filled = rows.filter((r) => !isBlank(r));
  const fixIds = filled.filter((r) => (problems.get(r.id) ?? []).some((p) => p.blocks)).map((r) => r.id);
  const readyIds = filled.filter((r) => !fixIds.includes(r.id)).map((r) => r.id);

  const takePhoto = async (id: string, from: "camera" | "gallery" = "camera") => {
    setError(null);
    try {
      if (from === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) return setError(t.edit.cameraDenied);
      }
      const options = { mediaTypes: ["images"] as ImagePicker.MediaType[], quality: 0.9 };
      const result =
        from === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const asset = result.canceled ? null : result.assets[0];
      if (asset) setShots((all) => ({ ...all, [id]: { uri: asset.uri, width: asset.width, height: asset.height } }));
    } catch (cause) {
      setError(toFriendlyError(cause).message);
    }
  };

  const removeRow = (id: string, ask: boolean) => {
    const r = rows.find((x) => x.id === id);
    const go = () => {
      if (s.selected?.rowId === id) s.setSelected(null);
      if (rowOpen?.id === id) setRowOpen(null);
      setShots(({ [id]: _, ...rest }) => rest);
      draft.remove(id);
    };
    if (!ask || !r || isBlank(r)) return go();
    Alert.alert(t.edit.deleteRow, r.values.name || undefined, [
      { text: t.sheet.stay, style: "cancel" },
      { text: t.edit.deleteRow, style: "destructive", onPress: go },
    ]);
  };

  const askChatbot = (ids: string[]) => {
    const lines = ids.flatMap((id) => {
      const r = rows.find((x) => x.id === id);
      const list = (problems.get(id) ?? []).filter((p) => p.blocks);
      if (!r || list.length === 0) return [];
      return [`P${r.page ?? 1} line ${r.line ?? "?"}: ${list.map((p) => p.message).join("; ")}`];
    });
    void Share.share({
      message: [
        "Please check these lines on the register photos again:",
        ...lines,
        "",
        "Then send the whole code block again with the fixes (same format).",
      ].join("\n"),
    });
  };

  // ── Saving ───────────────────────────────────────────────────────────
  const runSave = async (rowIds: string[]) => {
    s.setSelected(null);
    setError(null);
    try {
      const out = await draft.save(rowIds);
      if (!out) return setError(t.sheet.syncFailed);
      const photos = out.saved.flatMap((x) => (shots[x.rowId] ? [{ studentId: x.studentId, ...shots[x.rowId]! }] : []));
      if (photos.length > 0) uploads.add(photos);
      setShots((all) => {
        const next = { ...all };
        for (const x of out.saved) delete next[x.rowId];
        return next;
      });
      setDone(out);
    } catch (cause) {
      setError(toFriendlyError(cause).message);
    }
  };

  const onSave = async () => {
    if (draft.saving) return;
    s.setSelected(null);
    const ok = await draft.flush();
    if (!ok) return setError(t.sheet.syncFailed);
    if (readyIds.length === 0) return;
    if (fixIds.length > 0) {
      Alert.alert(t.savePrompt.title(readyIds.length, fixIds.length), t.savePrompt.body, [
        { text: t.savePrompt.fixFirst, style: "cancel", onPress: () => setTab("fix") },
        { text: t.savePrompt.saveSome(readyIds.length), onPress: () => void runSave(readyIds) },
      ]);
      return;
    }
    void runSave(readyIds);
  };

  // ── Imports into this draft ──────────────────────────────────────────
  const goExcel = () => {
    void draft.flush().then(() =>
      router.push({
        pathname: "/students/add-many-excel",
        params: {
          classId: params.classId,
          ...(params.sectionId ? { sectionId: params.sectionId } : {}),
          ...(params.isNew ? { isNew: params.isNew } : {}),
          from: "sheet",
        },
      }),
    );
  };
  const goPaper = () => {
    // Keep the start question's answer: the chatbot never sends New admission.
    const answers = new Set(filled.map((r) => r.values.isNewAdmission ?? ""));
    const only = answers.size === 1 ? [...answers][0] : "";
    const isNew = only === "Yes" ? "1" : only === "No" ? "0" : params.isNew;
    void draft.flush().then(() =>
      router.push({
        pathname: "/students/add-many-paper",
        params: {
          classId: params.classId,
          from: "sheet",
          ...(params.sectionId ? { sectionId: params.sectionId } : {}),
          ...(isNew ? { isNew } : {}),
        },
      }),
    );
  };

  // ── States ───────────────────────────────────────────────────────────
  const status =
    draft.sync === "saving" || draft.sync === "pending"
      ? t.sheet.saving
      : draft.sync === "failed"
        ? t.sheet.syncFailed
        : `${t.sheet.count(filled.length)} · ${t.sheet.asYouGo}`;
  const header = (
    <SheetHeader
      title={title}
      pill="draft"
      status={status}
      statusTone={draft.sync === "failed" ? "critical" : undefined}
      onColumns={() => setColumnsOpen(true)}
      onImport={(at) => {
        s.setSelected(null);
        setImportAt(at);
      }}
      testID="add-many-sheet-title"
    />
  );

  if (!canCreate || sheet.isError || !draft.rows) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        {header}
        <View style={styles.pad}>
          {!canCreate ? (
            <EmptyState icon="shield" title={t.deniedTitle} message={t.deniedBody} />
          ) : sheet.isError ? (
            <ErrorCard cause={sheet.error} onRetry={() => void sheet.refetch()} />
          ) : (
            <View style={styles.gap}>
              <Skeleton height={38} />
              <Skeleton height={320} />
            </View>
          )}
        </View>
      </SafeAreaView>
    );
  }

  if (done) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <View style={[styles.pad, styles.doneWrap]} testID="add-many-done">
          <AppIcon name="checkCircle" size={56} color={colors.tone.positive.fg} style={styles.doneIcon} />
          <ThemedText variant="title" style={styles.center}>
            {t.done.title(done.saved.length)}
          </ThemedText>
          {done.siblings > 0 ? (
            <ThemedText variant="body" style={styles.center}>
              {t.done.siblings(done.siblings)}
            </ThemedText>
          ) : null}
          {done.failed.length > 0 ? <Notice tone="critical" message={t.done.failed(done.failed.length)} /> : null}
          {uploads.counts.total > 0 ? (
            <ThemedText variant="meta" style={styles.center}>
              {t.done.photos(uploads.counts.done, uploads.counts.total)}
              {uploads.counts.failed > 0 ? ` · ${t.done.photosFailed(uploads.counts.failed)}` : ""}
            </ThemedText>
          ) : null}
          <View style={styles.doneActions}>
            {filled.length > 0 ? (
              <CapsuleButton title={t.done.more} variant="secondary" onPress={() => setDone(null)} style={styles.wide} testID="add-many-done-more" />
            ) : null}
            <CapsuleButton title={t.done.back} onPress={() => router.back()} style={styles.wide} testID="add-many-done-back" />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  // ── The field bar ────────────────────────────────────────────────────
  const sel = s.selected;

  // ── Jump to the next problem cell (the "2 of 7 ›" pill) ──────────────
  // Cells only: missing lines and "same child?" aren't cells; To fix has them.
  const colOrder: (ColumnKey | "name")[] = ["name", ...s.columns.map((c) => c.key)];
  const problemCells = s.shown.flatMap((r) => {
    const keys = new Set(
      (problems.get(r.id) ?? [])
        .filter((p) => p.blocks && p.kind !== "missing_line" && !SAME_KINDS.includes(p.kind))
        .map((p) => p.field ?? "name"),
    );
    return colOrder.filter((k) => keys.has(k)).map((key) => ({ rowId: r.id, key }));
  });
  const atCell = sel ? problemCells.findIndex((c) => c.rowId === sel.rowId && c.key === sel.key) : -1;
  const jumpNext = () => {
    if (problemCells.length === 0) return;
    let at = atCell + 1;
    if (atCell < 0 && sel) {
      // From any cell: the first problem at or after this row.
      const order = s.shown.map((r) => r.id);
      const here = order.indexOf(sel.rowId);
      const after = problemCells.findIndex((c) => order.indexOf(c.rowId) >= here);
      at = after < 0 ? 0 : after;
    }
    setJumping(true);
    s.setSelected(problemCells[at % problemCells.length]!);
  };
  const inJump = jumping && atCell >= 0;
  const selRow = sel ? rows.find((r) => r.id === sel.rowId) ?? null : null;
  const selProblem = selRow && sel ? (problems.get(selRow.id) ?? []).find((p) => p.blocks && (p.field ?? "name") === sel.key) : undefined;
  const kind = sel ? barKind(sel.key) : "text";
  const typing = Boolean(sel && (kind === "text" || kind === "date" || kind === "phone"));
  const bar =
    sel && selRow ? (
      <FieldBar
        key={`${sel.rowId}-${sel.key}`}
        lead={gridRows.find((g) => g.id === selRow.id)?.lead ?? ""}
        label={s.label(sel.key)}
        value={
          sel.key === "section"
            ? sectionName(selRow.sectionId)
            : sel.key === "photo"
              ? ""
              : kind === "choice"
                ? showCell(sel.key as DraftFieldKey, selRow.values[sel.key])
                : selRow.values[sel.key] ?? ""
        }
        kind={kind}
        choices={sel.key === "section" ? sections.map((x) => ({ value: x.id, label: x.name })) : kind === "choice" ? choicesFor(sel.key as DraftFieldKey) : null}
        problem={selProblem?.message ?? (selRow.missingLine && isBlank(selRow) ? t.sheet.missingLine : null)}
        unsure={selProblem?.kind === "unsure"}
        nextLabel={inJump ? t.fix.nextProblemShort : s.nextLabel}
        onChange={(v) => setCell([selRow.id], sel.key, v)}
        onNext={inJump ? jumpNext : s.next}
        onClose={() => s.setSelected(null)}
        onChecked={() => draft.update(selRow.id, (r) => ({ unsure: r.unsure.filter((u) => u !== sel.key) }))}
        onPhoto={(from) => void takePhoto(selRow.id, from)}
        hasPhoto={Boolean(shots[selRow.id])}
      />
    ) : null;

  // Over the sheet only while no cell is picked; with the field bar it sits below as before.
  const floating = tab === "sheet" && !sel;
  const footer = (
    <Animated.View
      onLayout={floating ? (e) => setFooterH(e.nativeEvent.layout.height) : undefined}
      style={[
        styles.footer,
        floating
          ? [
              styles.floating,
              { transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, footerH + 24] }) }] },
            ]
          : null,
      ]}
    >
      <CapsuleButton
        title={t.sheet.saveDraft}
        variant="secondary"
        onPress={() => {
          void draft.flush().then(() => router.back());
        }}
        style={styles.half}
        testID="add-many-save-draft"
      />
      <CapsuleButton
        title={
          draft.progress
            ? t.sheet.savingOf(draft.progress.done, draft.progress.total)
            : readyIds.length > 0
              ? t.sheet.save(readyIds.length)
              : t.sheet.nothing
        }
        disabled={readyIds.length === 0 || draft.progress !== null}
        loading={draft.saving && !draft.progress}
        onPress={() => void onSave()}
        style={styles.grow}
        testID="add-many-save"
      />
    </Animated.View>
  );

  // ── The row sheet (C4) ───────────────────────────────────────────────
  const openRow = rowOpen ? rows.find((r) => r.id === rowOpen.id) ?? null : null;
  const fixOrder = s.shown.filter((r) => fixIds.includes(r.id)).map((r) => r.id);
  const nextFix = openRow ? fixOrder.find((id) => id !== openRow.id && fixOrder.indexOf(id) > fixOrder.indexOf(openRow.id)) ?? fixOrder.find((id) => id !== openRow.id) : undefined;
  const rowFields = s.columns.map((c) => c.key).filter((k): k is DraftFieldKey => k !== "photo" && k !== "section");
  for (const need of ["dateOfBirth", "gender"] as const) if (!rowFields.includes(need)) rowFields.unshift(need);

  const sameRow = sameFor ? rows.find((r) => r.id === sameFor) ?? null : null;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      {header}
      <Segment
        value={tab}
        onChange={(v) => {
          s.setSelected(null);
          setTab(v);
        }}
        options={[
          { value: "sheet", label: t.sheet.tabSheet, icon: "viewCompact" },
          { value: "fix", label: t.sheet.fixTab, badge: fixIds.length, badgeTone: fixIds.length > 0 ? "amber" : "muted" },
        ]}
      />
      {tab === "sheet" ? (
        <View style={styles.chipRow}>
          <View style={styles.grow}>
            <Chips value={s.chip} options={s.chips} onChange={s.setChip} />
          </View>
          {problemCells.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.fix.nextProblem}
              onPress={jumpNext}
              style={({ pressed }) => [styles.jump, pressed ? styles.pressed : null]}
              testID="add-many-jump"
            >
              <ThemedText style={styles.jumpText}>{t.fix.jump(atCell + 1, problemCells.length)}</ThemedText>
              <AppIcon name="chevronRight" size={14} color={colors.tone.critical.fg} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {error ? <Notice tone="critical" message={error} style={styles.notice} /> : null}

      <KeyboardAvoidingView behavior="padding" style={styles.grow}>
        {tab === "sheet" ? (
          <View style={styles.sheetCard}>
            <SheetGrid
              columns={s.columns}
              rows={gridRows}
              selected={s.selected}
              onSelect={(x) => {
                setJumping(false);
                s.setSelected(x);
              }}
              onOpenRow={(id) => {
                s.setSelected(null);
                setRowOpen({ id, focus: null });
              }}
              onColumn={(key, at) => s.setMenu({ key, at })}
              pinned={pinned}
              onNameHead={setNameAt}
              onScrollDir={(dir) => setFooterAway(dir === "down")}
              bottomPad={floating ? footerH + spacing.lg : spacing.lg}
              footer={
                <Pressable
                  accessibilityRole="button"
                  onPress={() => s.setSelected({ rowId: addBlank(), key: "name" })}
                  style={styles.addRow}
                  testID="add-many-add-row"
                >
                  <AppIcon name="add" size={18} color={colors.accent} />
                  <ThemedText variant="bodyStrong" color={colors.accent}>
                    {t.sheet.addRow}
                  </ThemedText>
                </Pressable>
              }
            />
          </View>
        ) : (
          <FixList
            rows={rows}
            problems={problems}
            readyCount={readyIds.length}
            actions={{
              set: (id, key, value) => setCell([id], key, value),
              open: (id, field) => setRowOpen({ id, focus: field ?? null }),
              remove: (ids) => ids.forEach((id) => removeRow(id, false)),
              different: (id, ids) =>
                draft.update(id, (r) => ({ notSameAs: [...new Set([...r.notSameAs, ...ids])] })),
              clearNumber: sheet.data?.autoNumbers === false ? null : (id) => setCell([id], "admissionNumber", ""),
              ask: rows.some((r) => r.page || r.line) ? askChatbot : null,
              paste: goPaper,
              save: () => void onSave(),
            }}
          />
        )}
        {tab === "sheet" ? bar : null}
        {tab === "sheet" && typing ? null : footer}
      </KeyboardAvoidingView>

      {importAt ? (
        <ColumnMenu
          at={{ x: importAt.x - 120, y: importAt.y }}
          items={[
            { icon: "upload", label: t.sheet.importExcel, onPress: goExcel },
            { icon: "camera", label: t.sheet.importPaper, onPress: goPaper },
          ]}
          onClose={() => setImportAt(null)}
        />
      ) : null}
      {nameAt ? (
        <ColumnMenu
          at={nameAt}
          items={[
            {
              icon: "pin",
              label: pinned ? t.sheet.unpinName : t.sheet.pinName,
              onPress: () => setPinned((p) => !p),
            },
          ]}
          onClose={() => setNameAt(null)}
        />
      ) : null}
      {s.menu ? (
        <ColumnMenu at={s.menu.at} items={s.menuItems(s.menu.key)} onClose={() => s.setMenu(null)} />
      ) : null}
      {s.setAllKey ? (
        <SetAllSheet
          label={s.label(s.setAllKey)}
          count={filled.length}
          choices={s.setAllChoices(s.setAllKey)}
          onApply={(v) => s.applySetAll(s.setAllKey!, v)}
          onClose={() => s.setSetAllKey(null)}
        />
      ) : null}
      {columnsOpen ? (
        <ColumnsSheet
          visible={new Set(s.columns.map((c) => c.key))}
          onToggle={s.setVisible}
          onClose={() => setColumnsOpen(false)}
        />
      ) : null}
      {openRow ? (
        <RowSheet
          key={openRow.id}
          title={openRow.values.name || t.sheet.line(openRow.page, openRow.line)}
          where={openRow.page || openRow.line ? { page: openRow.page, line: openRow.line } : null}
          progress={
            fixOrder.includes(openRow.id)
              ? [t.sheet.line(openRow.page, openRow.line), t.edit.progress(fixOrder.indexOf(openRow.id) + 1, fixOrder.length)].join(" · ")
              : null
          }
          values={openRow.values}
          fields={rowFields}
          problems={problems.get(openRow.id) ?? []}
          unsure={openRow.unsure}
          focus={rowOpen?.focus ?? (problems.get(openRow.id) ?? []).find((p) => p.blocks)?.field ?? null}
          sections={!params.sectionId ? sections : undefined}
          sectionName={sectionName(openRow.sectionId)}
          onChange={(key, v) => setCell([openRow.id], key, v)}
          onSection={(id) => draft.update(openRow.id, () => ({ sectionId: id }))}
          onChecked={(key) => draft.update(openRow.id, (r) => ({ unsure: r.unsure.filter((u) => u !== key) }))}
          onDelete={() => removeRow(openRow.id, true)}
          onNext={nextFix ? () => setRowOpen({ id: nextFix, focus: null }) : null}
          onClose={() => setRowOpen(null)}
        />
      ) : null}
      {sameRow ? (
        <SameSheet
          row={sameRow}
          rows={rows}
          problems={problems.get(sameRow.id) ?? []}
          onClose={() => setSameFor(null)}
          onDifferent={(ids) => {
            // The server reads "different" from either row of the pair.
            draft.update(sameRow.id, (r) => ({ notSameAs: [...new Set([...r.notSameAs, ...ids])] }));
            setSameFor(null);
          }}
          onDelete={() => {
            setSameFor(null);
            removeRow(sameRow.id, false);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  grow: { flex: 1 },
  half: { flex: 0.8 },
  pad: { padding: spacing.xl },
  gap: { gap: spacing.md },
  center: { textAlign: "center" },
  notice: { marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  sheetCard: {
    flex: 1,
    marginHorizontal: spacing.md,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    overflow: "hidden",
    backgroundColor: colors.surface,
  },
  addRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.lg },
  footer: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    backgroundColor: colors.canvas,
  },
  chipRow: { flexDirection: "row", alignItems: "flex-start", paddingRight: spacing.lg },
  pressed: { opacity: 0.6 },
  jump: {
    height: 32,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    backgroundColor: colors.tone.critical.bg,
    borderWidth: 1,
    borderColor: "rgba(180,35,24,0.25)",
  },
  jumpText: { fontSize: 13, fontFamily: fontFamily.semibold, color: colors.tone.critical.fg },
  floating: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "transparent" },
  doneWrap: { flex: 1, justifyContent: "center", alignItems: "stretch", gap: spacing.md },
  doneActions: { gap: spacing.sm, marginTop: spacing.lg, alignSelf: "stretch" },
  doneIcon: { alignSelf: "center" },
  wide: { alignSelf: "stretch" },
});
