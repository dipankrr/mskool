import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { draftField, readRow, type DraftFieldKey, type DraftValues } from "@repo/contracts/student-draft";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { useUnsavedChanges } from "../../hooks/use-unsaved-changes";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { useUploadQueue } from "../students/use-photo-workbench";
import { choicesFor, filledKeys, newRowId, sheetColumns, type ColumnKey } from "./cells";
import { ColumnsSheet } from "./columns-sheet";
import { EditBar, SheetGrid, type GridRow, type Selection } from "./sheet-grid";

const t = copy.addMany;
type Shot = { uri: string; width: number; height: number };
type Added = { key: string; values: Record<string, string> };

/**
 * A section's saved students as a sheet (ADR-084, mockup C6): the ✏️ on a
 * saved pill. Corrections are held on the phone until Save; rows typed at
 * the bottom become students at once on Save. A photo of a saved student
 * uploads as soon as it is taken.
 */
export function SavedSheetScreen() {
  const params = useLocalSearchParams<{ classId: string; sectionId: string; add?: string }>();
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const { has } = usePermissions();
  const canEdit = has("student:update");
  const utils = trpc.useUtils();
  const input = {
    organizationId: organizationId ?? "",
    schoolId: schoolId ?? "",
    academicYearId: academicYear?.id ?? "",
    sectionId: params.sectionId,
  };
  const sheet = trpc.studentDraft.savedSheet.useQuery(input, {
    enabled: canEdit && Boolean(organizationId && schoolId && academicYear?.id && params.sectionId),
  });
  const update = trpc.studentDraft.updateSaved.useMutation();

  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({});
  const [added, setAdded] = useState<Added[]>([]);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [extras, setExtras] = useState<Set<DraftFieldKey>>(new Set());
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [shots, setShots] = useState<Record<string, Shot>>({});
  const [failed, setFailed] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const uploads = useUploadQueue(() => void utils.studentDraft.savedSheet.invalidate());

  const base = useMemo(() => sheet.data?.rows ?? [], [sheet.data]);
  const addedFilled = added.filter((a) => Object.values(a.values).some((v) => v.trim()));
  const changeCount = Object.keys(edits).length + addedFilled.length;

  useUnsavedChanges(changeCount > 0 || added.some((a) => shots[a.key]), {
    title: t.sheet.leaveTitle,
    body: t.sheet.leaveSavedBody,
    keepEditing: t.sheet.stay,
    discard: t.sheet.leave,
  });

  const blank = (): Added => ({ key: newRowId(), values: { isNewAdmission: "No" } });
  const addedOnOpen = useRef(false);
  useEffect(() => {
    if (params.add === "1" && sheet.data && !addedOnOpen.current) {
      addedOnOpen.current = true;
      const row = blank();
      setAdded([row]);
      setSelected({ rowId: row.key, key: "name" });
    }
  }, [params.add, sheet.data]);

  const allRows = useMemo(
    () => [
      ...base.map((r) => ({ id: r.studentId, values: { ...r.values, ...(edits[r.studentId] ?? {}) }, photo: r.photo?.thumbUrl ?? r.photo?.url ?? null, isNew: false })),
      ...added.map((a) => ({ id: a.key, values: a.values, photo: null, isNew: true })),
    ],
    [base, edits, added],
  );
  const columns = useMemo(
    () => sheetColumns({ photo: true, section: false, extras, filled: filledKeys(allRows) }),
    [extras, allRows],
  );
  const order: (ColumnKey | "name")[] = useMemo(() => ["name", ...columns.map((c) => c.key)], [columns]);

  // Only rows the clerk touched are checked; untouched saved rows are as saved.
  const problems = useMemo(() => {
    const out = new Map<string, ReturnType<typeof readRow>["problems"]>();
    for (const r of allRows) {
      if (!r.isNew && !edits[r.id]) continue;
      if (r.isNew && !Object.values(r.values).some((v) => v.trim() && v !== "No")) continue;
      out.set(r.id, readRow(r.values as DraftValues).problems);
    }
    return out;
  }, [allRows, edits]);

  const gridRows: GridRow[] = allRows.map((r, i) => {
    const list = problems.get(r.id) ?? [];
    const marks: GridRow["marks"] = {};
    for (const p of list) {
      const key = p.field ?? "name";
      if (p.blocks || !marks[key]) marks[key] = p.blocks ? "block" : "note";
    }
    for (const k of Object.keys(edits[r.id] ?? {})) if (!marks[k]) marks[k] = "note";
    return {
      id: r.id,
      label: r.isNew ? "+" : String(i + 1),
      values: r.values,
      photoUri: shots[r.id]?.uri ?? r.photo,
      marks,
      state: list.some((p) => p.blocks) ? "fix" : list.length > 0 || edits[r.id] ? "note" : "ready",
    };
  });

  const row = selected ? allRows.find((r) => r.id === selected.rowId) ?? null : null;
  const setValue = (id: string, key: string, value: string) => {
    if (added.some((a) => a.key === id)) {
      setAdded((all) => all.map((a) => (a.key === id ? { ...a, values: { ...a.values, [key]: value } } : a)));
      return;
    }
    const original = base.find((r) => r.studentId === id)?.values[key] ?? "";
    setEdits((all) => {
      const mine = { ...(all[id] ?? {}) };
      if (value === original) delete mine[key];
      else mine[key] = value;
      const next = { ...all };
      if (Object.keys(mine).length === 0) delete next[id];
      else next[id] = mine;
      return next;
    });
  };

  const move = (step: 1 | -1) => {
    if (!selected) return;
    const ri = allRows.findIndex((r) => r.id === selected.rowId);
    let nc = order.indexOf(selected.key) + step;
    let nr = ri;
    if (nc >= order.length) {
      nc = 0;
      nr += 1;
    } else if (nc < 0) {
      nc = order.length - 1;
      nr -= 1;
    }
    if (nr < 0) return;
    if (nr >= allRows.length) {
      const fresh = blank();
      setAdded((all) => [...all, fresh]);
      setSelected({ rowId: fresh.key, key: "name" });
      return;
    }
    setSelected({ rowId: allRows[nr]!.id, key: order[nc]! });
  };

  const fill = (mode: "down" | "all") => {
    if (!row || !selected || selected.key === "name" || selected.key === "photo" || selected.key === "section") return;
    const key = selected.key;
    const value = row.values[key] ?? "";
    const index = allRows.findIndex((r) => r.id === row.id);
    allRows.forEach((r, i) => {
      if (r.id === row.id) return;
      if (mode === "down" && (i < index || (r.values[key] ?? "").trim())) return;
      setValue(r.id, key, value);
    });
  };

  const takePhoto = async (id: string, isNew: boolean) => {
    setError(null);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return setError(t.edit.cameraDenied);
      const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.9 });
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      const shot = { uri: asset.uri, width: asset.width, height: asset.height };
      setShots((all) => ({ ...all, [id]: shot }));
      if (!isNew) uploads.add([{ studentId: id, ...shot }]);
    } catch (cause) {
      setError(toFriendlyError(cause).message);
    }
  };

  const run = async (skip: Set<string>) => {
    setSelected(null);
    setError(null);
    setFailed([]);
    try {
      const out = await update.mutateAsync({
        ...input,
        changes: Object.entries(edits)
          .filter(([id]) => !skip.has(id))
          .map(([studentId, values]) => ({ studentId, values })),
        added: addedFilled.filter((a) => !skip.has(a.key)).map((a) => ({ key: a.key, values: a.values })),
      });
      const photos = out.added.flatMap((a) => (shots[a.key] ? [{ studentId: a.studentId, ...shots[a.key]! }] : []));
      if (photos.length > 0) uploads.add(photos);
      const failedStudents = new Set(out.failed.map((f) => f.studentId).filter(Boolean) as string[]);
      const failedKeys = new Set(out.failed.map((f) => f.key).filter(Boolean) as string[]);
      setEdits((all) => Object.fromEntries(Object.entries(all).filter(([id]) => failedStudents.has(id) || skip.has(id))));
      setAdded((all) => all.filter((a) => failedKeys.has(a.key) || skip.has(a.key)));
      setFailed(out.failed.map((f) => f.message));
      await sheet.refetch();
      void utils.studentDraft.board.invalidate();
      void utils.student.roster.invalidate();
    } catch (cause) {
      setError(toFriendlyError(cause).message);
    }
  };

  const onSave = () => {
    const bad = new Set([...problems].filter(([, list]) => list.some((p) => p.blocks)).map(([id]) => id));
    const ready = changeCount - bad.size;
    if (bad.size > 0) {
      if (ready <= 0) {
        setError(t.savePrompt.title(0, bad.size));
        return;
      }
      Alert.alert(t.savePrompt.title(ready, bad.size), t.savePrompt.body, [
        { text: t.savePrompt.fixFirst, style: "cancel" },
        { text: t.savePrompt.saveSome(ready), onPress: () => void run(bad) },
      ]);
      return;
    }
    void run(new Set());
  };

  const label = sheet.data ? `${sheet.data.className} ${sheet.data.sectionName}` : "";
  const header = (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={copy.common.back} hitSlop={8} onPress={() => router.back()} style={styles.back} testID="screen-back">
        <AppIcon name="chevronLeft" size={22} color={colors.ink} />
      </Pressable>
      <View style={styles.grow}>
        <ThemedText variant="subtitle" numberOfLines={1} testID="add-many-saved-title">
          {label ? t.sheet.savedTitle(label) : t.title}
        </ThemedText>
        <ThemedText variant="meta">{t.savedCount(base.length)}</ThemedText>
      </View>
      <CapsuleButton title={t.sheet.columns} size="mini" variant="secondary" icon="viewCompact" onPress={() => setColumnsOpen(true)} />
    </View>
  );

  if (!canEdit || sheet.isError || !sheet.data) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        {header}
        <View style={styles.pad}>
          {!canEdit ? (
            <EmptyState icon="shield" title={t.deniedTitle} message={t.deniedBody} />
          ) : sheet.isError ? (
            <ErrorCard cause={sheet.error} onRetry={() => void sheet.refetch()} />
          ) : (
            <Skeleton height={300} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const key = selected?.key;
  const fieldKey = key && key !== "photo" && key !== "section" && key !== "name" ? key : null;
  const isNewRow = row ? added.some((a) => a.key === row.id) : false;
  const bar = row && selected ? (
    <EditBar
      rowTitle={[isNewRow ? t.sheet.addRow : null, row.values.name].filter(Boolean).join(" · ")}
      field={selected.key}
      label={selected.key === "name" ? "Name" : selected.key === "photo" ? t.sheet.photo : fieldKey ? draftField(fieldKey).label : ""}
      value={fieldKey || key === "name" ? row.values[key as string] ?? "" : ""}
      choices={fieldKey ? choicesFor(fieldKey) : null}
      keyboardType={fieldKey && draftField(fieldKey).kind === "phone" ? "phone-pad" : fieldKey && draftField(fieldKey).kind === "date" ? "numbers-and-punctuation" : "default"}
      placeholder={fieldKey && draftField(fieldKey).kind === "date" ? "DD-MM-YYYY" : undefined}
      problem={(problems.get(row.id) ?? []).find((p) => (p.field ?? "name") === selected.key)?.message ?? null}
      onChange={(v) => {
        if (selected.key !== "photo") setValue(row.id, selected.key, v);
      }}
      onPrev={() => move(-1)}
      onNext={() => move(1)}
      onDone={() => setSelected(null)}
      onFillDown={fieldKey ? () => fill("down") : undefined}
      onSetAll={fieldKey ? () => fill("all") : undefined}
      onDeleteRow={isNewRow ? () => {
        setSelected(null);
        setAdded((all) => all.filter((a) => a.key !== row.id));
      } : undefined}
    >
      {selected.key === "photo" ? (
        <CapsuleButton
          title={shots[row.id] || row.photo ? t.edit.retake : t.edit.takePhoto}
          icon="camera"
          size="compact"
          onPress={() => void takePhoto(row.id, isNewRow)}
        />
      ) : undefined}
    </EditBar>
  ) : null;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      {header}
      {error ? <Notice tone="critical" message={error} style={styles.notice} /> : null}
      {failed.length > 0 ? (
        <Notice tone="critical" title={t.sheet.failed(failed.length)} message={failed.join("\n")} style={styles.notice} />
      ) : null}
      {uploads.counts.total > 0 ? (
        <ThemedText variant="meta" style={styles.uploads}>
          {t.done.photos(uploads.counts.done, uploads.counts.total)}
          {uploads.counts.failed > 0 ? ` · ${t.done.photosFailed(uploads.counts.failed)}` : ""}
        </ThemedText>
      ) : null}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.grow}>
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
                const fresh = blank();
                setAdded((all) => [...all, fresh]);
                setSelected({ rowId: fresh.key, key: "name" });
              }}
              style={styles.addRow}
              testID="add-many-saved-add-row"
            >
              <AppIcon name="add" size={18} color={colors.accent} />
              <ThemedText variant="bodyStrong" color={colors.accent}>
                {t.sheet.addRow}
              </ThemedText>
            </Pressable>
          }
        />
        {bar ?? (
          <View style={styles.footer}>
            <CapsuleButton
              title={changeCount > 0 ? t.sheet.saveChanges(changeCount) : t.sheet.nothing}
              disabled={changeCount === 0}
              loading={update.isPending}
              onPress={onSave}
              testID="add-many-saved-save"
            />
          </View>
        )}
      </KeyboardAvoidingView>
      {columnsOpen ? (
        <ColumnsSheet extras={extras} filled={filledKeys(allRows)} onChange={setExtras} onClose={() => setColumnsOpen(false)} />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  grow: { flex: 1 },
  pad: { padding: spacing.xl },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  back: { width: 36, height: 44, justifyContent: "center" },
  notice: { marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  uploads: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  addRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.lg },
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
    borderRadius: radius.xl,
  },
});
