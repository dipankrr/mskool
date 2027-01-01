import { Fragment, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import type { AdmissionSlipSummary } from "@repo/contracts";

import { AppIcon } from "../../components/app-icon";
import type { AppIconName } from "../../components/app-icon";
import { Notice } from "../../components/notice";
import { SwitchRow } from "../../components/switch-row";
import { ThemedText } from "../../components/themed-text";
import { usePermissions } from "../../hooks/use-permissions";
import { rememberSlipCodes, rememberedSlipCodes, setSlipPrefs, useSlipPrefs, type SlipFees, type SlipLayout } from "../../lib/admission-slip-prefs";
import { toFriendlyError } from "../../lib/errors";
import { printDocument, shareDocument } from "../../lib/fee-print";
import { formatMoney } from "../../lib/money";
import { printCopy } from "../../lib/print-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { Sheet, SheetLabel, SheetTitle, ink } from "./parts";

const c = printCopy.slip;

/**
 * THE ADMISSION SLIP PRINT SHEET (ADR-083), for one student (the Done screen,
 * the profile) or many (the Print screen). The choices are remembered on this
 * phone per branch: the paper, what the fee table shows, and whether the
 * parent's copy carries a joining code (ADR-100). The server draws the
 * pages and decides what fits; this sheet only warns when it already knows a
 * student's fees need full pages.
 */
export function AdmissionSlipSheet({
  organizationId,
  schoolId,
  studentIds,
  sub,
  single,
  canSeeFees,
  onClose,
}: {
  organizationId: string;
  schoolId: string;
  studentIds: string[];
  sub: string;
  /** One student's summary: amounts on the fee choices, photo and fit notes. */
  single: AdmissionSlipSummary | null;
  canSeeFees: boolean;
  onClose: () => void;
}) {
  const prefs = useSlipPrefs(schoolId);
  const document = trpc.student.admissionSlip.document.useMutation();
  const [busy, setBusy] = useState<"print" | "share" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [fullPage, setFullPage] = useState(0);
  const [codesOut, setCodesOut] = useState(0);
  // Never remembered: cancelling a code is a choice for this print only.
  const [replace, setReplace] = useState(false);
  const { has } = usePermissions();
  const canCode = has("portal_access:activate");
  const code = !canCode ? "none" : replace ? "replace" : prefs.code;

  const fees: SlipFees = canSeeFees ? prefs.fees : "none";
  const layout = prefs.layout;
  const roll = layout === "thermal_58" || layout === "thermal_80";
  const many = studentIds.length > 1;
  const summaryFees = single?.fees ?? null;
  const firstName = single?.name.split(" ")[0] ?? "";
  const needsFull =
    !many && layout === "two" && fees !== "none" && summaryFees !== null && !summaryFees.fitsHalf[fees === "admission_only" && prefs.firstMonth ? "admission_first_month" : fees];

  const run = async (kind: "print" | "share") => {
    setError(null);
    setBusy(kind);
    try {
      const doc = await document.mutateAsync({ organizationId, schoolId, studentIds, layout, fees, firstMonth: prefs.firstMonth, code, made: code === "replace" ? [] : rememberedSlipCodes() });
      rememberSlipCodes(doc.codes);
      setCodesOut(doc.codesOut);
      if (code === "replace") setReplace(false);
      setFullPage(many ? doc.fullPage : 0);
      if (kind === "print") await printDocument(doc);
      else await shareDocument(doc, c.shareTitle);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(null);
    }
  };

  const papers: { key: SlipLayout; label: string; meta: string }[] = [
    { key: "two", label: c.two, meta: c.twoMeta },
    { key: "one", label: c.one, meta: c.oneMeta },
    { key: "thermal_58", label: c.roll(58), meta: c.rollMeta },
    { key: "thermal_80", label: c.roll(80), meta: c.rollMeta },
  ];
  const feeRows: { key: SlipFees; label: string; meta: string; right: [string, string] | null }[] = [
    { key: "admission_only", label: c.admissionOnly, meta: c.admissionOnlyMeta, right: null },
    {
      key: "admission",
      label: c.admission,
      meta: c.admissionMeta,
      right: summaryFees?.hasPlan ? [formatMoney(summaryFees.total), c.left(summaryFees.balance)] : null,
    },
    {
      key: "instalments",
      label: c.instalments,
      meta: c.instalmentsMeta,
      right: summaryFees?.hasPlan ? [formatMoney(summaryFees.total), c.left(summaryFees.balance)] : null,
    },
    { key: "none", label: c.none, meta: c.noneMeta, right: null },
  ];
  const sheets = studentIds.length * (needsFull ? 2 : 1);

  return (
    <Sheet
      onClose={onClose}
      testID="slip-sheet"
      footer={
        <>
          {fullPage > 0 ? <Notice tone="neutral" message={c.fullPageMany(fullPage)} testID="slip-printed-full" /> : null}
          {codesOut > 0 ? <Notice tone="neutral" message={c.codesOut(codesOut)} testID="slip-codes-out" /> : null}
          {error ? <Notice tone="critical" message={toFriendlyError(error).message} testID="slip-error" /> : null}
          <View style={s.btns}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={c.share}
              disabled={busy !== null}
              onPress={() => void run("share")}
              style={({ pressed }) => [s.share, pressed ? s.pressed : null]}
              testID="slip-share"
            >
              {busy === "share" ? <ActivityIndicator color={ink} /> : <AppIcon name="share" size={20} color={ink} />}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy !== null}
              onPress={() => void run("print")}
              style={({ pressed }) => [s.print, pressed ? s.pressedDark : null]}
              testID="slip-print"
            >
              {busy === "print" ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <>
                  <AppIcon name="print" size={20} color={colors.onAccent} />
                  <ThemedText style={s.printText}>{c.print}</ThemedText>
                </>
              )}
            </Pressable>
          </View>
        </>
      }
    >
      <SheetTitle title={many ? c.titleMany : c.title} sub={sub} />

      <SheetLabel text={c.paper} />
      <View style={s.lay} accessibilityRole="radiogroup">
        {papers.map((paper) => {
          const on = paper.key === layout;
          return (
            <Pressable
              key={paper.key}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${paper.label}, ${paper.meta}`}
              onPress={() => setSlipPrefs(schoolId, { layout: paper.key })}
              style={[s.lt, on ? s.ltOn : null]}
              testID={`slip-layout-${paper.key}`}
            >
              <PaperThumb kind={paper.key} on={on} />
              <View style={s.grow}>
                <ThemedText style={[s.ltB, on ? { color: colors.accentDeep } : null]} maxFontSizeMultiplier={1.2}>
                  {paper.label}
                </ThemedText>
                <ThemedText style={s.ltM} maxFontSizeMultiplier={1.2}>
                  {paper.meta}
                </ThemedText>
              </View>
            </Pressable>
          );
        })}
      </View>

      {roll ? <Info icon="info" bold="" text={c.rollHelp} testID="slip-roll-help" /> : null}

      {canSeeFees ? (
        <>
          <SheetLabel text={c.fees} />
          {feeRows.map((row) => {
            const on = row.key === fees;
            return (
              <Fragment key={row.key}>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${row.label}, ${row.meta}`}
                onPress={() => setSlipPrefs(schoolId, { fees: row.key })}
                style={[s.tr, on ? s.trOn : null]}
                testID={`slip-fees-${row.key}`}
              >
                <View style={[s.radio, on ? s.radioOn : null]} />
                <View style={s.grow}>
                  <ThemedText style={s.trB}>{row.label}</ThemedText>
                  <ThemedText style={s.trM}>{row.meta}</ThemedText>
                </View>
                {row.right ? (
                  <View style={s.amt}>
                    <ThemedText style={s.amtB}>{row.right[0]}</ThemedText>
                    <ThemedText style={s.amtM}>{row.right[1]}</ThemedText>
                  </View>
                ) : null}
              </Pressable>
              {on && row.key === "admission_only" ? (
                <View style={s.sub}>
                  <SwitchRow
                    label={c.firstMonth}
                    help={c.firstMonthMeta}
                    value={prefs.firstMonth}
                    onChange={(firstMonth) => setSlipPrefs(schoolId, { firstMonth })}
                    testID="slip-first-month"
                  />
                </View>
              ) : null}
              </Fragment>
            );
          })}
        </>
      ) : null}

      {canCode ? (
        <>
          <SheetLabel text={c.code} />
          {(
            [
              { key: "new", label: c.codeNew, meta: c.codeNewMeta },
              // Offered once a print has said a code is out.
              ...(codesOut > 0 || replace ? [{ key: "replace", label: c.codeReplace, meta: c.codeReplaceMeta } as const] : []),
              { key: "none", label: c.codeNone, meta: c.codeNoneMeta },
            ] as const
          ).map((row) => {
            const on = row.key === code;
            return (
              <Pressable
                key={row.key}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${row.label}, ${row.meta}`}
                onPress={() => {
                  setReplace(row.key === "replace");
                  if (row.key !== "replace") setSlipPrefs(schoolId, { code: row.key });
                }}
                style={[s.tr, on ? s.trOn : null]}
                testID={`slip-code-${row.key}`}
              >
                <View style={[s.radio, on ? s.radioOn : null]} />
                <View style={s.grow}>
                  <ThemedText style={s.trB}>{row.label}</ThemedText>
                  <ThemedText style={s.trM}>{row.meta}</ThemedText>
                </View>
              </Pressable>
            );
          })}
        </>
      ) : null}

      {needsFull ? <Info icon="info" bold="" text={c.fullPage(firstName)} testID="slip-full-page" /> : null}
      {fees !== "none" && summaryFees && !summaryFees.hasPlan ? (
        <Info icon="info" bold={c.noPlan} text={c.noPlanBody} testID="slip-no-plan" />
      ) : null}
      {single && !single.hasPhoto && !roll ? <Info icon="camera" bold={c.noPhoto} text={c.noPhotoBody} testID="slip-no-photo" /> : null}
      {!canSeeFees ? <Info icon="info" bold="" text={c.noFeeAccess} testID="slip-no-fees" /> : null}

      <View style={s.out}>
        <ThemedText style={[s.outText, s.bold]}>{c.slips(studentIds.length)}</ThemedText>
        <View style={s.sheets}>
          <ThemedText style={s.sheetsB}>{roll ? c.rolls(sheets) : c.sheets(sheets)}</ThemedText>
          <ThemedText style={s.sheetsM}>{roll ? c.rollEach : c.perSheet(layout)}</ThemedText>
        </View>
      </View>
    </Sheet>
  );
}

function Info({ icon, bold, text, testID }: { icon: AppIconName; bold: string; text: string; testID: string }) {
  return (
    <View style={s.info} testID={testID}>
      <AppIcon name={icon} size={16} color={colors.muted} />
      <ThemedText style={s.infoText}>
        {bold ? <ThemedText style={[s.infoText, s.bold, { color: ink }]}>{`${bold} `}</ThemedText> : null}
        {text}
      </ThemedText>
    </View>
  );
}

/** A small picture of the paper: two halves with a cut line, one page, or a narrow strip. */
function PaperThumb({ kind, on }: { kind: SlipLayout; on: boolean }) {
  const two = kind === "two";
  const fee = <View style={[s.fb, on ? s.fbOn : null]} />;
  return (
    <View style={[s.thumb, kind === "thermal_58" ? s.thumb58 : kind === "thermal_80" ? s.thumb80 : null]}>
      <View style={s.ln} />
      <View style={[s.ln, s.lnShort]} />
      {fee}
      {two ? (
        <>
          <View style={s.cut} />
          <View style={s.ln} />
          <View style={[s.ln, s.lnShort]} />
          {fee}
        </>
      ) : (
        <>
          <View style={[s.ln, s.lnShort]} />
          {fee}
          <View style={s.ln} />
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  sub: { paddingHorizontal: spacing.md },
  bold: { fontFamily: fontFamily.semibold },
  lay: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  lt: { flexGrow: 1, flexBasis: "46%", flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: colors.canvas },
  ltOn: { backgroundColor: colors.accentTint, borderWidth: 1.5, borderColor: colors.accent },
  ltB: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: ink },
  ltM: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted, marginTop: 1 },
  thumb: { width: 30, height: 40, borderRadius: 4, backgroundColor: colors.surface, borderWidth: 1, borderColor: "rgba(16, 24, 40, 0.16)", padding: 3, gap: 2 },
  thumb58: { width: 16, marginHorizontal: 7 },
  thumb80: { width: 21, marginHorizontal: 4.5 },
  ln: { height: 3, borderRadius: 2, backgroundColor: "#CBD2DC" },
  lnShort: { width: "60%" },
  fb: { height: 6, borderRadius: 1, backgroundColor: "#CBD2DC" },
  fbOn: { backgroundColor: colors.accent, opacity: 0.55 },
  cut: { height: 0, borderTopWidth: 1, borderStyle: "dashed", borderColor: colors.chevron, marginHorizontal: -3, marginVertical: 1 },
  tr: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 10, paddingHorizontal: spacing.md, borderRadius: radius.md, marginTop: 2 },
  trOn: { backgroundColor: colors.accentTint },
  trB: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: ink },
  trM: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted, marginTop: 1 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: "rgba(16, 24, 40, 0.16)" },
  radioOn: { borderWidth: 7, borderColor: colors.accent },
  amt: { alignItems: "flex-end" },
  amtB: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: ink, fontVariant: ["tabular-nums"] },
  amtM: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.muted, fontVariant: ["tabular-nums"] },
  info: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", marginTop: spacing.md, paddingVertical: 9, paddingHorizontal: spacing.md, borderRadius: radius.sm, backgroundColor: colors.canvas },
  infoText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.fine, lineHeight: 18, color: colors.muted },
  out: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: spacing.lg, paddingVertical: spacing.md, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: colors.canvas },
  outText: { fontFamily: fontFamily.regular, fontSize: fontSize.small, color: ink, flexShrink: 1 },
  sheets: { marginLeft: "auto", alignItems: "flex-end" },
  sheetsB: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: ink, fontVariant: ["tabular-nums"] },
  sheetsM: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.muted },
  btns: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  share: { width: 54, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(16, 24, 40, 0.16)", backgroundColor: colors.surface },
  print: { flex: 1, height: 54, borderRadius: radius.full, backgroundColor: colors.accent, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  printText: { fontFamily: fontFamily.semibold, fontSize: fontSize.callout, color: colors.onAccent },
  pressed: { backgroundColor: colors.field },
  pressedDark: { opacity: 0.88 },
});
