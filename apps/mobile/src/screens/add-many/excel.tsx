import { useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { DRAFT_FIELDS, readDate, readGender, readPhone, readRelation, readYesNo } from "@repo/contracts/student-draft";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { AppIcon, type AppIconName } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { ErrorCard } from "../../components/error-card";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { rememberColumns, rememberedColumns, withRemembered } from "./excel-columns";
import { excelRows } from "./excel-rows";

const t = copy.addMany.excel;
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const PICK_TYPES = [XLSX, "application/vnd.ms-excel", "text/csv", "text/comma-separated-values", "application/octet-stream"];

type FileRead = inferRouterOutputs<AppRouter>["studentDraft"]["readFile"];
type Picked = { name: string; read: FileRead };

const labelOf = (target: string | null) =>
  target === null
    ? t.skip
    : target === "section"
      ? t.section
      : (DRAFT_FIELDS.find((f) => f.key === target)?.short ?? target);

/** Amber when a column's first values don't read as what it was matched to. */
function fits(target: string, samples: string[]): boolean {
  const kind = DRAFT_FIELDS.find((f) => f.key === target)?.kind;
  const ok =
    kind === "date"
      ? readDate
      : kind === "gender"
        ? readGender
        : kind === "phone"
          ? readPhone
          : kind === "relation"
            ? readRelation
            : kind === "yesno"
              ? readYesNo
              : null;
  return !ok || samples.every((v) => ok(v) !== null);
}

/**
 * From Excel (ADR-084, mockups D3/D4). Our template is made on the server for
 * this class (its sections in a dropdown); a filled copy goes straight into
 * the draft. Another program's file gets one matching step, remembered for
 * the next file from this school.
 */
export function ExcelScreen() {
  const params = useLocalSearchParams<{ classId: string; sectionId?: string; isNew?: string; from?: string }>();
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const utils = trpc.useUtils();
  const target = useMemo(
    () => ({
      organizationId: organizationId ?? "",
      schoolId: schoolId ?? "",
      academicYearId: academicYear?.id ?? "",
      classId: params.classId,
      ...(params.sectionId ? { sectionId: params.sectionId } : {}),
    }),
    [organizationId, schoolId, academicYear?.id, params.classId, params.sectionId],
  );
  const sheet = trpc.studentDraft.sheet.useQuery(target, {
    enabled: Boolean(organizationId && schoolId && academicYear?.id && params.classId),
  });
  const readFile = trpc.studentDraft.readFile.useMutation();

  const [busy, setBusy] = useState<null | "share" | "download" | "pick" | "put">(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [targets, setTargets] = useState<(string | null)[]>([]);
  const [choosing, setChoosing] = useState<number | null>(null);

  const section = sheet.data?.sections.find((s) => s.id === params.sectionId) ?? null;
  // Class names are often "Class 6" already.
  const klass = sheet.data ? (/^class\b/i.test(sheet.data.className) ? sheet.data.className : `Class ${sheet.data.className}`) : "";
  const where = `${klass}${section ? ` · ${section.name}` : ""}`;
  const fileName = `mskool - ${klass}${section ? ` ${section.name}` : ""}.xlsx`;
  const isNew = params.isNew === "1" ? "Yes" : params.isNew === "0" ? "No" : undefined;

  const run = async (kind: NonNullable<typeof busy>, work: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    setNote(null);
    try {
      await work();
    } catch (cause) {
      // Closing a picker or the share sheet is not an error.
      const message = cause instanceof Error ? cause.message : "";
      if (!/cancel/i.test(message)) setError(toFriendlyError(cause).message);
    } finally {
      setBusy(null);
    }
  };

  const template = () => utils.client.studentDraft.template.query(target);

  const share = () =>
    run("share", async () => {
      const out = await template();
      const file = new File(Paths.cache, out.fileName);
      if (file.exists) file.delete();
      file.write(out.base64, { encoding: "base64" });
      await Sharing.shareAsync(file.uri, { mimeType: XLSX, UTI: "org.openxmlformats.spreadsheetml.sheet", dialogTitle: out.fileName });
    });

  const download = () =>
    run("download", async () => {
      const out = await template();
      if (Platform.OS !== "android") {
        // iOS saves through the share sheet's "Save to Files".
        const file = new File(Paths.cache, out.fileName);
        if (file.exists) file.delete();
        file.write(out.base64, { encoding: "base64" });
        await Sharing.shareAsync(file.uri, { mimeType: XLSX, UTI: "org.openxmlformats.spreadsheetml.sheet" });
        return;
      }
      const dir = await Directory.pickDirectoryAsync();
      const file = dir.createFile(out.fileName, XLSX);
      file.write(out.base64, { encoding: "base64" });
      setNote(t.saved(out.fileName));
    });

  const put = async (read: FileRead, chosen: (string | null)[]) => {
    if (!sheet.data) return;
    await run("put", async () => {
      // The sheet as this screen loaded it (moments ago): only the last position is needed.
      const current = sheet.data!;
      const lastPosition = current.rows.reduce((n, r) => Math.max(n, r.position), -1);
      const { rows } = excelRows(read.rows, chosen, {
        sectionId: params.sectionId ?? null,
        sections: current.sections,
        isNew,
        lastPosition,
      });
      // The server takes 500 rows at a time, and answers with the whole sheet.
      let fresh = current;
      for (let i = 0; i < rows.length; i += 500) {
        fresh = await utils.client.studentDraft.edit.mutate({ ...target, upserts: rows.slice(i, i + 500) });
      }
      if (!read.ours && schoolId) await rememberColumns(schoolId, read.headers, chosen);
      void utils.studentDraft.board.invalidate();
      // The sheet seeds once from the cache: hand it the server's answer, not
      // this screen's old copy, so it opens without loading again.
      utils.studentDraft.sheet.setData(target, fresh);
      // Opened from the sheet's Import: back to that sheet, which reloads on focus.
      if (params.from === "sheet") return router.back();
      router.replace({
        pathname: "/students/add-many-sheet",
        params: { classId: params.classId, ...(params.sectionId ? { sectionId: params.sectionId } : {}) },
      });
    });
  };

  const pick = () =>
    run("pick", async () => {
      const res = await File.pickFileAsync({ mimeTypes: PICK_TYPES });
      if (res.canceled) return;
      const file = res.result;
      const read = await readFile.mutateAsync({ ...target, fileName: file.name, base64: await file.base64() });
      if (read.rows.length === 0) {
        setError(t.empty);
        return;
      }
      const remembered = read.ours || !schoolId ? {} : await rememberedColumns(schoolId);
      const chosen = read.ours ? read.guesses : withRemembered(read.headers, read.guesses, remembered);
      if (read.ours && !read.otherTarget) {
        await put(read, chosen);
        return;
      }
      // Android's picker may name the file by an id ("msf:1000000582").
      setPicked({ name: /\.[a-z0-9]{2,5}$/i.test(file.name) ? file.name : t.yourFile, read });
      setTargets(chosen);
    });

  if (picked) {
    return (
      <MatchStep
        title={t.matchTitle(where)}
        picked={picked}
        targets={targets}
        wholeClass={!params.sectionId}
        busy={busy === "put" || busy === "pick"}
        error={error}
        choosing={choosing}
        setChoosing={setChoosing}
        onSet={(i, value) =>
          setTargets((all) => all.map((x, j) => (j === i ? value : value !== null && x === value ? null : x)))
        }
        onChange={() => void pick()}
        onOpen={() => void put(picked.read, targets)}
        sections={sheet.data?.sections ?? []}
        sectionId={params.sectionId ?? null}
      />
    );
  }

  return (
    <ScreenFrame
      title={sheet.data ? t.title(klass) : ""}
      meta={
        !sheet.data
          ? undefined
          : section
            ? t.oneSection(section.name)
            : t.allSections(sheet.data.sections.map((s) => s.name).join(", "))
      }
      backAccessibilityLabel={copy.common.back}
      titleTestID="add-many-excel-title"
    >
      {sheet.isError ? (
        <ErrorCard cause={sheet.error} onRetry={() => void sheet.refetch()} />
      ) : !sheet.data ? (
        <Skeleton height={320} />
      ) : (
        <View style={styles.stack}>
          <View style={styles.card}>
            <View style={styles.hd}>
              <View style={styles.xi}>
                <ThemedText style={styles.xiText}>XLS</ThemedText>
              </View>
              <View style={styles.grow}>
                <ThemedText variant="bodyStrong" numberOfLines={1}>
                  {fileName}
                </ThemedText>
                <ThemedText variant="meta">{t.templateBody}</ThemedText>
              </View>
            </View>
            <Preview wholeClass={!section} firstSection={sheet.data.sections[0]?.name ?? "A"} />
            <View style={styles.points}>
              {t.points.map((p) => (
                <View key={p} style={styles.point}>
                  <View style={styles.dot} />
                  <ThemedText variant="meta" color={colors.ink} style={styles.grow}>
                    {p}
                  </ThemedText>
                </View>
              ))}
            </View>
            <View style={styles.buttons}>
              <View style={styles.grow}>
                <CapsuleButton
                  style={styles.wide}
                  title={t.share}
                  icon="share"
                  variant="secondary"
                  onPress={() => void share()}
                  loading={busy === "share"}
                  disabled={busy !== null}
                  testID="add-many-excel-share"
                />
              </View>
              <View style={styles.grow}>
                <CapsuleButton
                  style={styles.wide}
                  title={t.download}
                  onPress={() => void download()}
                  loading={busy === "download"}
                  disabled={busy !== null}
                  testID="add-many-excel-download"
                />
              </View>
            </View>
            <ThemedText variant="meta" style={styles.center}>
              {t.shareHint}
            </ThemedText>
          </View>

          {note ? <Notice tone="positive" icon="checkCircle" message={note} /> : null}

          <View style={[styles.card, styles.flush]}>
            <Row
              icon="ledger"
              tone="ok"
              title={t.choose}
              hint={t.chooseHint}
              onPress={() => void pick()}
              busy={busy === "pick"}
              disabled={busy !== null}
              testID="add-many-excel-choose"
            />
            <View style={styles.sep} />
            <Row
              badge="XLS"
              title={t.old}
              hint={t.oldHint}
              onPress={() => void pick()}
              disabled={busy !== null}
              testID="add-many-excel-old"
            />
          </View>
          {busy === "pick" || busy === "put" ? <Notice tone="neutral" message={t.reading} /> : null}
          {error ? <Notice tone="critical" message={error} /> : null}
        </View>
      )}
    </ScreenFrame>
  );
}

/** The template's first columns as a tiny sheet, like the file looks. */
function Preview({ wholeClass, firstSection }: { wholeClass: boolean; firstSection: string }) {
  const cols = [
    { h: "Name", v: "Aarav Sharma", w: 1.6 },
    { h: "Birth date", v: "12-04-2015", w: 1.2, hint: "dd-mm-yyyy" },
    ...(wholeClass ? [{ h: "Section", v: firstSection, w: 0.8, dd: true }] : []),
    { h: "Adm. no", v: "1102", w: 0.9 },
    { h: "New adm.", v: "No", w: 0.9, dd: true },
  ];
  return (
    <View style={styles.mini}>
      {[0, 1, 2].map((r) => (
        <View key={r} style={[styles.miniRow, r === 0 ? styles.miniHead : null]}>
          {cols.map((c) => (
            <View key={c.h} style={[styles.miniCell, { flex: c.w }]}>
              <ThemedText
                numberOfLines={1}
                style={[styles.miniText, r === 0 ? styles.miniHeadText : r === 2 ? styles.miniHint : null]}
              >
                {r === 0 ? c.h : r === 1 ? c.v : (c.hint ?? "")}
              </ThemedText>
              {r > 0 && c.dd ? <AppIcon name="chevronDown" size={10} color={colors.muted} /> : null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function Row({
  icon,
  badge,
  tone,
  title,
  hint,
  onPress,
  busy,
  disabled,
  testID,
}: {
  icon?: AppIconName;
  badge?: string;
  tone?: "ok";
  title: string;
  hint: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null, disabled && !busy ? styles.dim : null]}
      testID={testID}
    >
      <View style={[styles.ic, tone === "ok" ? styles.icOk : null]}>
        {icon ? (
          <AppIcon name={icon} size={18} color={tone === "ok" ? colors.tone.positive.fg : colors.ink} />
        ) : (
          <ThemedText style={styles.badge}>{badge}</ThemedText>
        )}
      </View>
      <View style={styles.grow}>
        <ThemedText variant="bodyStrong">{title}</ThemedText>
        <ThemedText variant="meta">{hint}</ThemedText>
      </View>
      <AppIcon name="chevronRight" size={16} color={colors.muted} />
    </Pressable>
  );
}

function MatchStep({
  title,
  picked,
  targets,
  wholeClass,
  busy,
  error,
  choosing,
  setChoosing,
  onSet,
  onChange,
  onOpen,
  sections,
  sectionId,
}: {
  title: string;
  picked: Picked;
  targets: (string | null)[];
  wholeClass: boolean;
  busy: boolean;
  error: string | null;
  choosing: number | null;
  setChoosing: (i: number | null) => void;
  onSet: (i: number, value: string | null) => void;
  onChange: () => void;
  onOpen: () => void;
  sections: { id: string; name: string }[];
  sectionId: string | null;
}) {
  const { read } = picked;
  const matched = targets.filter(Boolean).length;
  const hasName = targets.includes("name");
  const count = useMemo(
    () => excelRows(read.rows, targets, { sectionId, sections, lastPosition: 0 }),
    [read.rows, targets, sectionId, sections],
  );
  const options: (string | null)[] = [
    ...(wholeClass ? ["section"] : []),
    ...DRAFT_FIELDS.map((f) => f.key as string),
    null,
  ];
  return (
    <ScreenFrame
      title={title}
      meta={t.matchMeta}
      backAccessibilityLabel={copy.common.back}
      titleTestID="add-many-excel-match-title"
      footer={
        <CapsuleButton
          style={styles.wide}
          title={t.open(count.rows.length)}
          onPress={onOpen}
          loading={busy}
          disabled={!hasName || count.rows.length === 0}
          testID="add-many-excel-open"
        />
      }
      footerVariant="floating"
    >
      <View style={styles.stack}>
        <View style={[styles.card, styles.fileCard]}>
          <View style={styles.xi}>
            <ThemedText style={styles.xiText}>XLS</ThemedText>
          </View>
          <View style={styles.grow}>
            <ThemedText variant="bodyStrong" numberOfLines={1}>
              {picked.name}
            </ThemedText>
            <ThemedText variant="meta">{t.fileMeta(read.sheetName, read.rows.length, read.headers.length)}</ThemedText>
          </View>
          <Pressable accessibilityRole="button" onPress={onChange} hitSlop={8} testID="add-many-excel-change">
            <ThemedText variant="meta" style={styles.change}>
              {t.change}
            </ThemedText>
          </Pressable>
        </View>

        {read.otherTarget ? <Notice tone="caution" message={t.otherTarget} /> : null}
        {hasName ? (
          <Notice tone="positive" icon="checkCircle" title={t.matched(matched, read.headers.length)} message={t.matchedBody} />
        ) : (
          <Notice tone="caution" message={t.needName} />
        )}
        {count.unknownSection > 0 && wholeClass ? <Notice tone="caution" message={t.noSection(count.unknownSection)} /> : null}
        {error ? <Notice tone="critical" message={error} /> : null}

        <View style={[styles.card, styles.flush]}>
          {read.headers.map((h, i) => {
            const to = targets[i] ?? null;
            const sure = to !== null && fits(to, read.samples[i] ?? []);
            return (
              <Pressable
                key={`${h}-${i}`}
                accessibilityRole="button"
                onPress={() => setChoosing(i)}
                style={({ pressed }) => [styles.mp, i > 0 ? styles.mpLine : null, pressed ? styles.pressed : null]}
                testID={`add-many-excel-col-${i}`}
              >
                <View style={styles.grow}>
                  <ThemedText variant="bodyStrong" numberOfLines={1}>
                    {h}
                  </ThemedText>
                  <ThemedText variant="meta" numberOfLines={1}>
                    {read.samples[i]?.join(", ") || "—"}
                  </ThemedText>
                </View>
                <ThemedText variant="meta">→</ThemedText>
                <View style={[styles.to, to === null ? styles.toSkip : sure ? styles.toOk : styles.toNeed]}>
                  <ThemedText
                    style={[
                      styles.toText,
                      { color: to === null ? colors.muted : sure ? colors.tone.positive.fg : colors.tone.caution.fg },
                    ]}
                  >
                    {labelOf(to)}
                  </ThemedText>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      {choosing !== null ? (
        <FormSheet
          title={t.pickTitle(read.headers[choosing] ?? "")}
          onClose={() => setChoosing(null)}
          footer={null}
          testIDPrefix="add-many-excel-pick"
        >
          <ScrollView style={styles.pickList}>
            {options.map((o) => {
              const at = o === null ? -1 : targets.indexOf(o);
              const on = targets[choosing] === o;
              return (
                <Pressable
                  key={o ?? "skip"}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    onSet(choosing, o);
                    setChoosing(null);
                  }}
                  style={({ pressed }) => [styles.opt, pressed ? styles.pressed : null]}
                  testID={`add-many-excel-opt-${o ?? "skip"}`}
                >
                  <View style={styles.grow}>
                    <ThemedText variant="body">
                      {o === null ? t.skip : o === "section" ? t.section : DRAFT_FIELDS.find((f) => f.key === o)?.label}
                    </ThemedText>
                    {at >= 0 && at !== choosing ? (
                      <ThemedText variant="meta">{t.inUse(read.headers[at] ?? "")}</ThemedText>
                    ) : null}
                  </View>
                  {on ? <AppIcon name="check" size={18} color={colors.ink} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </FormSheet>
      ) : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md, paddingBottom: spacing.huge * 2 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  flush: { padding: 0, gap: 0, overflow: "hidden" },
  hd: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  fileCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md },
  xi: {
    width: 40,
    height: 44,
    borderRadius: 8,
    backgroundColor: "#1D6F42",
    alignItems: "center",
    justifyContent: "center",
  },
  xiText: { color: "#FFFFFF", fontSize: 11, fontFamily: fontFamily.bold },
  grow: { flex: 1 },
  mini: { borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, overflow: "hidden" },
  miniRow: { flexDirection: "row" },
  miniHead: { backgroundColor: colors.field },
  miniCell: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
  },
  miniText: { flex: 1, fontSize: 11, color: colors.ink },
  miniHeadText: { fontFamily: fontFamily.bold },
  miniHint: { color: colors.muted },
  points: { gap: 6 },
  point: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.muted },
  buttons: { flexDirection: "row", gap: spacing.sm },
  center: { textAlign: "center" },
  wide: { alignSelf: "stretch" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline, marginLeft: spacing.lg + 40 + spacing.md },
  ic: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.field,
    alignItems: "center",
    justifyContent: "center",
  },
  icOk: { backgroundColor: colors.tone.positive.bg },
  badge: { fontSize: 11, fontFamily: fontFamily.bold, color: colors.ink },
  pressed: { opacity: 0.6 },
  dim: { opacity: 0.5 },
  change: { color: colors.ink, fontFamily: fontFamily.semibold },
  mp: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  mpLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  to: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.full, minWidth: 64, alignItems: "center" },
  toOk: { backgroundColor: colors.tone.positive.bg },
  toNeed: { backgroundColor: colors.tone.caution.bg },
  toSkip: { backgroundColor: colors.field },
  toText: { fontSize: fontSize.caption, fontFamily: fontFamily.semibold },
  pickList: { maxHeight: 420 },
  opt: { flexDirection: "row", alignItems: "center", paddingVertical: spacing.md, gap: spacing.md },
});
