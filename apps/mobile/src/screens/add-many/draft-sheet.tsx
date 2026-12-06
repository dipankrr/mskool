import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, Share, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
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
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { useUploadQueue } from "../students/use-photo-workbench";
import { choicesFor, filledKeys, newRowId, sheetColumns, type ColumnKey } from "./cells";
import { ColumnsSheet } from "./columns-sheet";
import { FixList } from "./fix-list";
import { SameSheet } from "./same-sheet";
import { EditBar, SheetGrid, type GridRow, type Selection } from "./sheet-grid";
import { isBlank, useDraft, type DraftSaveResult, type LocalRow } from "./use-draft";

const t = copy.addMany;
type Shot = { uri: string; width: number; height: number };

/**
 * A draft sheet (ADR-084, mockups C1–C5): the class or section's draft rows,
 * typed into a sheet that saves itself as a draft. Save makes the ready rows
 * real students; rows with problems stay. Photos taken here live only in
 * memory and upload once their student is saved.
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
  const { rows, sheet } = draft;
  const sections = useMemo(() => sheet.data?.sections ?? [], [sheet.data]);
  const sectionName = (id: string) => sections.find((s) => s.id === id)?.name ?? "";
  const label = sheet.data
    ? `${sheet.data.className}${params.sectionId ? ` ${sectionName(params.sectionId)}` : ""}`
    : "";

  const [tab, setTab] = useState<"sheet" | "fix">("sheet");
  const [selected, setSelected] = useState<Selection | null>(null);
  const [extras, setExtras] = useState<Set<DraftFieldKey>>(new Set());
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [sameFor, setSameFor] = useState<string | null>(null);
  const [shots, setShots] = useState<Record<string, Shot>>({});
  const [done, setDone] = useState<DraftSaveResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const uploads = useUploadQueue();

  useUnsavedChanges(Object.keys(shots).length > 0 && !done, {
    title: t.sheet.leaveTitle,
    body: t.sheet.leaveBody,
    keepEditing: t.sheet.stay,
    discard: t.sheet.leave,
  });

  const isNewDefault = params.isNew === "1" ? "Yes" : params.isNew === "0" ? "No" : undefined;
  const blankRow = useCallback(
    (after?: LocalRow): LocalRow => {
      const all = rows ?? [];
      return {
        id: newRowId(),
        sectionId: params.sectionId ?? after?.sectionId ?? all[all.length - 1]?.sectionId ?? sections[0]?.id ?? "",
        position: all.reduce((n, r) => Math.max(n, r.position), -1) + 1,
        page: null,
        line: null,
        missingLine: false,
        values: isNewDefault ? { isNewAdmission: isNewDefault } : {},
        unsure: [],
        notSameAs: [],
      };
    },
    [rows, params.sectionId, sections, isNewDefault],
  );

  // "⊕" from the board: open on an empty row at the bottom, ready to type.
  const addedOnOpen = useRef(false);
  useEffect(() => {
    if (params.add === "1" && rows && sections.length > 0 && !addedOnOpen.current) {
      addedOnOpen.current = true;
      const row = blankRow();
      draft.add(row);
      setSelected({ rowId: row.id, key: "name" });
    }
  }, [params.add, rows, sections.length, blankRow, draft]);

  const columns = useMemo(
    () =>
      sheetColumns({
        photo: true,
        section: !params.sectionId && sections.length > 1,
        extras,
        filled: filledKeys(rows ?? []),
      }),
    [params.sectionId, sections.length, extras, rows],
  );
  const order: (ColumnKey | "name")[] = useMemo(() => ["name", ...columns.map((c) => c.key)], [columns]);

  const problems = useMemo(
    () => new Map((rows ?? []).map((r) => [r.id, isBlank(r) && !r.missingLine ? [] : draft.problemsOf(r)])),
    [rows, draft],
  );
  const gridRows: GridRow[] = useMemo(
    () =>
      (rows ?? []).map((r, i) => {
        const list = problems.get(r.id) ?? [];
        const marks: GridRow["marks"] = {};
        for (const p of list) {
          const key = p.field ?? "name";
          if (p.blocks || !marks[key]) marks[key] = p.blocks ? "block" : "note";
        }
        return {
          id: r.id,
          label: String(i + 1),
          values: r.values,
          sectionName: sectionName(r.sectionId),
          photoUri: shots[r.id]?.uri ?? null,
          marks,
          state: list.some((p) => p.blocks) ? "fix" : list.length > 0 ? "note" : "ready",
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, problems, shots, sections],
  );
  const filled = (rows ?? []).filter((r) => !isBlank(r));
  const readyIds = filled.filter((r) => !(problems.get(r.id) ?? []).some((p) => p.blocks)).map((r) => r.id);
  const fixCount = filled.length - readyIds.length;

  // ── Editing ──────────────────────────────────────────────────────────
  const row = selected ? (rows ?? []).find((r) => r.id === selected.rowId) ?? null : null;
  const move = (step: 1 | -1) => {
    if (!selected || !rows) return;
    const ri = rows.findIndex((r) => r.id === selected.rowId);
    const ci = order.indexOf(selected.key);
    let nr = ri;
    let nc = ci + step;
    if (nc >= order.length) {
      nc = 0;
      nr = ri + 1;
    } else if (nc < 0) {
      nc = order.length - 1;
      nr = ri - 1;
    }
    if (nr < 0) return;
    if (nr >= rows.length) {
      const fresh = blankRow(rows[ri]);
      draft.add(fresh);
      setSelected({ rowId: fresh.id, key: "name" });
      return;
    }
    setSelected({ rowId: rows[nr]!.id, key: order[nc]! });
  };

  const setValue = (key: DraftFieldKey | "name", value: string) => {
    if (!row) return;
    draft.update(row.id, (r) => ({
      values: { ...r.values, [key]: value },
      // A ? gone means the clerk read it off the paper.
      unsure: value.includes("?") ? r.unsure : r.unsure.filter((u) => u !== key),
    }));
  };

  const fill = (mode: "down" | "all") => {
    if (!row || !selected || !rows) return;
    const key = selected.key;
    const index = rows.findIndex((r) => r.id === row.id);
    const targets = rows.filter((r, i) => r.id !== row.id && !isBlank(r) && (mode === "all" || i > index));
    if (key === "section") {
      draft.updateMany(
        targets.map((r) => r.id),
        () => ({ sectionId: row.sectionId }),
      );
      return;
    }
    if (key === "photo" || key === "name") return;
    const value = row.values[key] ?? "";
    draft.updateMany(
      targets.filter((r) => mode === "all" || !(r.values[key] ?? "").trim()).map((r) => r.id),
      (r) => ({ values: { ...r.values, [key]: value } }),
    );
  };

  const deleteRow = (id: string) => {
    const r = rows?.find((x) => x.id === id);
    const go = () => {
      setSelected(null);
      setShots(({ [id]: _, ...rest }) => rest);
      draft.remove(id);
    };
    if (!r || isBlank(r)) return go();
    Alert.alert(t.edit.deleteRow, r.values.name || undefined, [
      { text: t.sheet.stay, style: "cancel" },
      { text: t.edit.deleteRow, style: "destructive", onPress: go },
    ]);
  };

  const takePhoto = async (id: string) => {
    setError(null);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return setError(t.edit.cameraDenied);
      const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.9 });
      const asset = result.canceled ? null : result.assets[0];
      if (asset) setShots((all) => ({ ...all, [id]: { uri: asset.uri, width: asset.width, height: asset.height } }));
    } catch (cause) {
      setError(toFriendlyError(cause).message);
    }
  };

  // ── Saving ───────────────────────────────────────────────────────────
  const runSave = async (rowIds: string[]) => {
    setSelected(null);
    setError(null);
    try {
      const out = await draft.save(rowIds);
      if (!out) return setError(t.sheet.syncFailed);
      const photos = out.saved.flatMap((s) => (shots[s.rowId] ? [{ studentId: s.studentId, ...shots[s.rowId]! }] : []));
      if (photos.length > 0) uploads.add(photos);
      setShots((all) => {
        const next = { ...all };
        for (const s of out.saved) delete next[s.rowId];
        return next;
      });
      setDone(out);
    } catch (cause) {
      setError(toFriendlyError(cause).message);
    }
  };

  const onSave = async () => {
    const ok = await draft.flush();
    if (!ok) return setError(t.sheet.syncFailed);
    if (readyIds.length === 0) return;
    if (fixCount > 0) {
      Alert.alert(t.savePrompt.title(readyIds.length, fixCount), t.savePrompt.body, [
        { text: t.savePrompt.fixFirst, style: "cancel", onPress: () => setTab("fix") },
        { text: t.savePrompt.saveSome(readyIds.length), onPress: () => void runSave(readyIds) },
      ]);
      return;
    }
    void runSave(readyIds);
  };

  const onSaveDraft = async () => {
    await draft.flush();
    router.back();
  };

  // ── Frame ────────────────────────────────────────────────────────────
  const header = (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={copy.common.back} hitSlop={8} onPress={() => router.back()} style={styles.back} testID="screen-back">
        <AppIcon name="chevronLeft" size={22} color={colors.ink} />
      </Pressable>
      <View style={styles.grow}>
        <ThemedText variant="subtitle" numberOfLines={1} testID="add-many-sheet-title">
          {label ? t.sheet.draftTitle(label) : t.title}
        </ThemedText>
        <ThemedText variant="meta" numberOfLines={1}>
          {draft.sync === "saving" || draft.sync === "pending"
            ? t.sheet.saving
            : draft.sync === "failed"
              ? t.sheet.syncFailed
              : draft.sync === "saved"
                ? t.sheet.synced
                : copy.addMany.totals(sheet.data ? Object.values(sheet.data.savedCounts).reduce((a, b) => a + b, 0) : 0, filled.length)}
        </ThemedText>
      </View>
      <CapsuleButton title={t.sheet.columns} size="mini" variant="secondary" icon="viewCompact" onPress={() => setColumnsOpen(true)} testID="add-many-columns" />
    </View>
  );

  if (!canCreate) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        {header}
        <EmptyState icon="shield" title={t.deniedTitle} message={t.deniedBody} />
      </SafeAreaView>
    );
  }
  if (sheet.isError) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        {header}
        <ErrorCard cause={sheet.error} onRetry={() => void sheet.refetch()} style={styles.pad} />
      </SafeAreaView>
    );
  }
  if (!rows) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        {header}
        <View style={[styles.pad, styles.gap]}>
          <Skeleton height={34} />
          <Skeleton height={300} />
        </View>
      </SafeAreaView>
    );
  }

  if (done) {
    const remaining = filled.length;
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <View style={[styles.pad, styles.doneWrap]} testID="add-many-done">
          <View style={styles.doneIcon}>
            <AppIcon name="checkCircle" size={40} color={colors.tone.positive.fg} />
          </View>
          <ThemedText variant="title" style={styles.center}>
            {t.done.title(done.saved.length)}
          </ThemedText>
          {done.siblings > 0 ? (
            <ThemedText variant="body" style={styles.center}>
              {t.done.siblings(done.siblings)}
            </ThemedText>
          ) : null}
          {done.failed.length > 0 ? (
            <Notice tone="critical" message={t.done.failed(done.failed.length)} />
          ) : null}
          {uploads.counts.total > 0 ? (
            <ThemedText variant="meta" style={styles.center}>
              {t.done.photos(uploads.counts.done, uploads.counts.total)}
              {uploads.counts.failed > 0 ? ` · ${t.done.photosFailed(uploads.counts.failed)}` : ""}
            </ThemedText>
          ) : null}
          <View style={styles.doneActions}>
            {remaining > 0 ? (
              <CapsuleButton title={t.done.more} variant="secondary" onPress={() => setDone(null)} testID="add-many-done-more" />
            ) : null}
            <CapsuleButton title={t.done.back} onPress={() => router.back()} testID="add-many-done-back" />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const selectedProblem = row && selected
    ? (problems.get(row.id) ?? []).find((p) => (p.field ?? "name") === selected.key)?.message ?? null
    : null;
  const key = selected?.key;
  const fieldKey = key && key !== "photo" && key !== "section" && key !== "name" ? key : null;

  const bar = row && selected ? (
    <EditBar
      rowTitle={[t.sheet.line(row.page, row.line), row.values.name].filter(Boolean).join(" · ")}
      field={selected.key}
      label={selected.key === "name" ? "Name" : selected.key === "photo" ? t.sheet.photo : selected.key === "section" ? t.sheet.section : draftField(selected.key).label}
      value={selected.key === "section" ? sectionName(row.sectionId) : fieldKey || key === "name" ? row.values[key as string] ?? "" : ""}
      choices={
        selected.key === "section"
          ? sections.map((s) => ({ value: s.name, label: s.name }))
          : fieldKey
            ? choicesFor(fieldKey)
            : null
      }
      keyboardType={fieldKey && draftField(fieldKey).kind === "phone" ? "phone-pad" : fieldKey && draftField(fieldKey).kind === "date" ? "numbers-and-punctuation" : "default"}
      placeholder={fieldKey && draftField(fieldKey).kind === "date" ? "DD-MM-YYYY" : selected.key === "name" ? "First Middle Last" : undefined}
      problem={row.missingLine && isBlank(row) ? t.sheet.missingLine : selectedProblem}
      unsure={Boolean(fieldKey && row.unsure.includes(fieldKey))}
      onChecked={() => draft.update(row.id, (r) => ({ unsure: r.unsure.filter((u) => u !== selected.key) }))}
      onChange={(v) => {
        if (selected.key === "section") {
          const s = sections.find((x) => x.name === v);
          if (s) draft.update(row.id, () => ({ sectionId: s.id }));
        } else if (selected.key !== "photo") {
          setValue(selected.key, v);
        }
      }}
      onPrev={() => move(-1)}
      onNext={() => move(1)}
      onDone={() => setSelected(null)}
      onFillDown={selected.key !== "name" && selected.key !== "photo" ? () => fill("down") : undefined}
      onSetAll={selected.key !== "name" && selected.key !== "photo" ? () => fill("all") : undefined}
      onDeleteRow={() => deleteRow(row.id)}
    >
      {selected.key === "photo" ? (
        <View style={styles.gap}>
          <View style={styles.row}>
            <CapsuleButton
              title={shots[row.id] ? t.edit.retake : t.edit.takePhoto}
              icon="camera"
              size="compact"
              onPress={() => void takePhoto(row.id)}
              testID="add-many-photo-take"
            />
            {shots[row.id] ? (
              <CapsuleButton
                title={t.edit.removePhoto}
                size="compact"
                variant="secondary"
                onPress={() => setShots(({ [row.id]: _, ...rest }) => rest)}
              />
            ) : null}
          </View>
          <ThemedText variant="meta">{t.edit.photoNote}</ThemedText>
        </View>
      ) : undefined}
    </EditBar>
  ) : null;

  const footer = (
    <View style={styles.footer}>
      <CapsuleButton title={t.sheet.saveDraft} variant="secondary" onPress={() => void onSaveDraft()} style={styles.grow} testID="add-many-save-draft" />
      <CapsuleButton
        title={readyIds.length > 0 ? t.sheet.save(readyIds.length) : t.sheet.nothing}
        disabled={readyIds.length === 0}
        loading={draft.saving}
        onPress={() => void onSave()}
        style={styles.grow}
        testID="add-many-save"
      />
    </View>
  );

  const sameRow = sameFor ? rows.find((r) => r.id === sameFor) ?? null : null;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      {header}
      <View style={styles.tabs}>
        {(["sheet", "fix"] as const).map((v) => (
          <Pressable
            key={v}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === v }}
            onPress={() => setTab(v)}
            style={[styles.tab, tab === v ? styles.tabOn : null]}
            testID={`add-many-tab-${v}`}
          >
            <ThemedText variant="chip" color={tab === v ? colors.surface : v === "fix" && fixCount > 0 ? colors.tone.critical.fg : colors.ink}>
              {v === "sheet" ? t.sheet.tabSheet : t.sheet.tabFix(fixCount)}
            </ThemedText>
          </Pressable>
        ))}
      </View>
      {error ? <Notice tone="critical" message={error} style={styles.notice} /> : null}

      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.grow}>
        {tab === "sheet" ? (
          rows.length === 0 ? (
            <EmptyState icon="edit" title={t.sheet.emptyTitle} message={t.sheet.emptyBody}>
              <CapsuleButton title={t.sheet.addRow} icon="add" onPress={() => {
                const fresh = blankRow();
                draft.add(fresh);
                setSelected({ rowId: fresh.id, key: "name" });
              }} testID="add-many-add-row-empty" />
            </EmptyState>
          ) : (
            <SheetGrid
              columns={columns}
              rows={gridRows}
              selected={selected}
              onSelect={setSelected}
              bottomPad={spacing.huge * 3}
              footer={
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    const fresh = blankRow();
                    draft.add(fresh);
                    setSelected({ rowId: fresh.id, key: "name" });
                  }}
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
          )
        ) : (
          <FixList
            rows={rows}
            problems={problems}
            lineOf={(r) => t.sheet.line(r.page, r.line)}
            onOpen={(rowId, field) => {
              setTab("sheet");
              setSelected({ rowId, key: (field as ColumnKey | undefined) ?? "name" });
            }}
            onCompare={(rowId) => setSameFor(rowId)}
            onAsk={() => ({
              share: () => {
                const lines = rows.flatMap((r) => {
                  const list = (problems.get(r.id) ?? []).filter((p) => p.blocks);
                  if (list.length === 0 || !(r.page || r.line)) return [];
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
              },
              paste: () =>
                router.push({
                  pathname: "/students/add-many-paper",
                  params: { classId: params.classId, ...(params.sectionId ? { sectionId: params.sectionId } : {}) },
                }),
            })}
          />
        )}
        {bar ?? footer}
      </KeyboardAvoidingView>

      {columnsOpen ? (
        <ColumnsSheet extras={extras} filled={filledKeys(rows)} onChange={setExtras} onClose={() => setColumnsOpen(false)} />
      ) : null}
      {sameRow ? (
        <SameSheet
          row={sameRow}
          rows={rows}
          problems={problems.get(sameRow.id) ?? []}
          onClose={() => setSameFor(null)}
          onDifferent={(ids) => {
            draft.update(sameRow.id, (r) => ({ notSameAs: [...new Set([...r.notSameAs, ...ids])] }));
            for (const id of ids) {
              if (rows.some((r) => r.id === id)) {
                draft.update(id, (r) => ({ notSameAs: [...new Set([...r.notSameAs, sameRow.id])] }));
              }
            }
            setSameFor(null);
          }}
          onDelete={() => {
            setSameFor(null);
            setShots(({ [sameRow.id]: _, ...rest }) => rest);
            draft.remove(sameRow.id);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  grow: { flex: 1 },
  pad: { padding: spacing.xl },
  gap: { gap: spacing.md },
  row: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  center: { textAlign: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  back: { width: 36, height: 44, justifyContent: "center" },
  tabs: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  tab: {
    paddingHorizontal: spacing.lg,
    height: 34,
    borderRadius: radius.full,
    backgroundColor: colors.chip,
    justifyContent: "center",
  },
  tabOn: { backgroundColor: colors.ink },
  notice: { marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  addRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.lg,
  },
  footer: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  doneWrap: { flex: 1, justifyContent: "center", gap: spacing.md },
  doneIcon: { alignSelf: "center" },
  doneActions: { gap: spacing.sm, marginTop: spacing.lg },
});
