import { useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { readRow, type DraftFieldKey, type DraftValues } from "@repo/contracts/student-draft";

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
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { useUploadQueue } from "../students/use-photo-workbench";
import { choicesFor, newRowId, showCell, type ColumnKey } from "./cells";
import { ColumnsSheet } from "./columns-sheet";
import { barKind, marksOf } from "./draft-sheet";
import { RowSheet } from "./row-sheet";
import { SetAllSheet, SheetHeader } from "./sheet-parts";
import { ColumnMenu, FieldBar, SheetGrid, type GridRow } from "./sheet-grid";
import { useSheet } from "./use-sheet";

const t = copy.addMany;
type Shot = { uri: string; width: number; height: number };
type Added = { key: string; values: Record<string, string> };

/**
 * A section's saved students as a sheet (ADR-084, mockup C6): the ✏️ on a
 * saved pill. Corrections stay on the phone until Save; rows typed at the
 * bottom become students on Save. A photo of a saved student uploads as soon
 * as it is taken.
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
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [rowOpen, setRowOpen] = useState<string | null>(null);
  const [shots, setShots] = useState<Record<string, Shot>>({});
  const [failed, setFailed] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const uploads = useUploadQueue(() => void utils.studentDraft.savedSheet.invalidate());

  const base = useMemo(() => sheet.data?.rows ?? [], [sheet.data]);
  const isBlankAdded = (a: Added) => Object.entries(a.values).every(([k, v]) => k === "isNewAdmission" || !v.trim());
  const addedFilled = added.filter((a) => !isBlankAdded(a));
  const changeCount = Object.keys(edits).length + addedFilled.length;

  useUnsavedChanges(changeCount > 0 || added.some((a) => shots[a.key]), {
    title: t.sheet.leaveTitle,
    body: t.sheet.leaveSavedBody,
    keepEditing: t.sheet.stay,
    discard: t.sheet.leave,
  });

  const rows = useMemo(
    () => [
      ...base.map((r) => ({
        id: r.studentId,
        values: { ...r.values, ...(edits[r.studentId] ?? {}) },
        photo: r.photo?.thumbUrl ?? r.photo?.url ?? null,
        isNew: false,
        blank: false,
      })),
      ...added.map((a) => ({ id: a.key, values: a.values, photo: null, isNew: true, blank: isBlankAdded(a) })),
    ],
    [base, edits, added],
  );

  const setCell = (ids: string[], key: ColumnKey | "name", value: string) => {
    if (key === "photo" || key === "section") return;
    const set = new Set(ids);
    setAdded((all) => all.map((a) => (set.has(a.key) ? { ...a, values: { ...a.values, [key]: value } } : a)));
    setEdits((all) => {
      const next = { ...all };
      for (const id of ids) {
        const original = base.find((r) => r.studentId === id);
        if (!original) continue;
        const mine = { ...(next[id] ?? {}) };
        if (value === (original.values[key] ?? "")) delete mine[key];
        else mine[key] = value;
        if (Object.keys(mine).length === 0) delete next[id];
        else next[id] = mine;
      }
      return next;
    });
  };
  const addBlank = () => {
    const row = { key: newRowId(), values: { isNewAdmission: "No" } };
    setAdded((all) => [...all, row]);
    return row.key;
  };

  const s = useSheet({ rows, photo: true, section: false, setCell, addRow: addBlank });

  const addedOnOpen = useRef(false);
  useEffect(() => {
    if (params.add === "1" && sheet.data && !addedOnOpen.current) {
      addedOnOpen.current = true;
      s.setSelected({ rowId: addBlank(), key: "name" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.add, sheet.data]);

  // Only rows the clerk touched are checked; untouched saved rows are as saved.
  const problems = useMemo(() => {
    const out = new Map<string, ReturnType<typeof readRow>["problems"]>();
    for (const r of rows) {
      if (r.blank || (!r.isNew && !edits[r.id])) continue;
      out.set(r.id, readRow(r.values as DraftValues).problems);
    }
    return out;
  }, [rows, edits]);

  const gridRows: GridRow[] = s.shown.map((r) => {
    const marks = marksOf(problems.get(r.id) ?? []);
    return {
      id: r.id,
      lead: r.isNew ? "+" : String(rows.indexOf(r) + 1),
      values: r.values,
      photoUri: shots[r.id]?.uri ?? r.photo,
      marks,
    };
  });

  const takePhoto = async (id: string, isNew: boolean, from: "camera" | "gallery" = "camera") => {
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
      if (!asset) return;
      const shot = { uri: asset.uri, width: asset.width, height: asset.height };
      setShots((all) => ({ ...all, [id]: shot }));
      if (!isNew) uploads.add([{ studentId: id, ...shot }]);
    } catch (cause) {
      setError(toFriendlyError(cause).message);
    }
  };

  const run = async (skip: Set<string>) => {
    s.setSelected(null);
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
      const failedStudents = new Set(out.failed.flatMap((f) => (f.studentId ? [f.studentId] : [])));
      const failedKeys = new Set(out.failed.flatMap((f) => (f.key ? [f.key] : [])));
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
    s.setSelected(null);
    const bad = new Set([...problems].filter(([, list]) => list.some((p) => p.blocks)).map(([id]) => id));
    const ready = changeCount - bad.size;
    if (bad.size > 0) {
      if (ready <= 0) return setError(t.savePrompt.title(0, bad.size));
      Alert.alert(t.savePrompt.title(ready, bad.size), t.savePrompt.body, [
        { text: t.savePrompt.fixFirst, style: "cancel" },
        { text: t.savePrompt.saveSome(ready), onPress: () => void run(bad) },
      ]);
      return;
    }
    void run(new Set());
  };

  const title = sheet.data ? `${sheet.data.className} · ${sheet.data.sectionName}` : t.title;
  const header = (
    <SheetHeader
      title={title}
      pill="saved"
      status={
        changeCount > 0
          ? t.sheet.unsavedChanges(changeCount)
          : t.sheet.count(base.length)
      }
      onColumns={() => setColumnsOpen(true)}
      testID="add-many-saved-title"
    />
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
            <Skeleton height={320} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const sel = s.selected;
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
          sel.key === "photo" || sel.key === "section"
            ? ""
            : kind === "choice"
              ? showCell(sel.key as DraftFieldKey, selRow.values[sel.key])
              : selRow.values[sel.key] ?? ""
        }
        kind={kind}
        choices={kind === "choice" ? choicesFor(sel.key as DraftFieldKey) : null}
        problem={selProblem?.message ?? null}
        unsure={false}
        nextLabel={s.nextLabel}
        onChange={(v) => setCell([selRow.id], sel.key, v)}
        onNext={s.next}
        onClose={() => s.setSelected(null)}
        onPhoto={(from) => void takePhoto(selRow.id, selRow.isNew, from)}
        hasPhoto={Boolean(shots[selRow.id] || selRow.photo)}
      />
    ) : null;

  const openRow = rowOpen ? rows.find((r) => r.id === rowOpen) ?? null : null;
  const rowFields = s.columns.map((c) => c.key).filter((k): k is DraftFieldKey => k !== "photo" && k !== "section");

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
      <KeyboardAvoidingView behavior="padding" style={styles.grow}>
        <View style={styles.sheetCard}>
          <SheetGrid
            columns={s.columns}
            rows={gridRows}
            selected={s.selected}
            onSelect={s.setSelected}
            onOpenRow={(id) => {
              s.setSelected(null);
              setRowOpen(id);
            }}
            onColumn={(key, at) => s.setMenu({ key, at })}
            bottomPad={spacing.lg}
            footer={
              <Pressable
                accessibilityRole="button"
                onPress={() => s.setSelected({ rowId: addBlank(), key: "name" })}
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
        </View>
        {bar}
        {typing ? null : (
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

      {s.menu ? <ColumnMenu at={s.menu.at} items={s.menuItems(s.menu.key)} onClose={() => s.setMenu(null)} /> : null}
      {s.setAllKey ? (
        <SetAllSheet
          label={s.label(s.setAllKey)}
          count={rows.filter((r) => !r.blank).length}
          choices={s.setAllChoices(s.setAllKey)}
          onApply={(v) => {
            const key = s.setAllKey!;
            // These are real students: say how many records change before doing it.
            Alert.alert(t.sheet.setAllSavedTitle(rows.filter((r) => !r.blank).length), t.sheet.setAllSavedBody, [
              { text: t.sheet.stay, style: "cancel" },
              { text: t.columnMenu.apply(rows.filter((r) => !r.blank).length), onPress: () => s.applySetAll(key, v) },
            ]);
          }}
          onClose={() => s.setSetAllKey(null)}
        />
      ) : null}
      {columnsOpen ? (
        <ColumnsSheet visible={new Set(s.columns.map((c) => c.key))} onToggle={s.setVisible} onClose={() => setColumnsOpen(false)} />
      ) : null}
      {openRow ? (
        <RowSheet
          key={openRow.id}
          title={openRow.values.name || t.sheet.addRow}
          where={null}
          progress={null}
          values={openRow.values}
          fields={rowFields}
          problems={problems.get(openRow.id) ?? []}
          unsure={[]}
          focus={null}
          onChange={(key, v) => setCell([openRow.id], key, v)}
          onChecked={() => undefined}
          onDelete={() => {
            if (openRow.isNew) {
              setAdded((all) => all.filter((a) => a.key !== openRow.id));
              setRowOpen(null);
            } else {
              Alert.alert(t.edit.deleteRow, t.sheet.savedNoDelete);
            }
          }}
          onNext={null}
          onClose={() => setRowOpen(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  grow: { flex: 1 },
  pad: { padding: spacing.xl },
  notice: { marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  uploads: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  sheetCard: {
    flex: 1,
    marginHorizontal: spacing.md,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    overflow: "hidden",
    backgroundColor: colors.surface,
  },
  addRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.lg },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
});
