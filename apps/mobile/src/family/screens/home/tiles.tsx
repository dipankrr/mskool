import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { CalendarPage, Flame, Glyph, Laurel } from "../../art";
import { ChequeArt, DuePage, WordStamp } from "../../art/fees";
import { Notebook } from "../../art/homework";
import { useFormat } from "../../i18n/format";
import { wholePercent } from "../../lib/exams";
import { isPaper } from "../../lib/fees";
import { useFamilyTheme } from "../../theme";
import { FBoxLabel, FSkeleton, FTap, FText } from "../../ui";
import type { AttendanceTile, HomeModel } from "./model";

const NBSP = "\u00a0";

type Color = "green" | "violet" | "yellow" | "red" | "blue";
export type TileGoal = "attendance" | "exams" | "fees" | "homework";
type Go = (to: TileGoal) => void;

function useTile(color: Color) {
  const { sky } = useFamilyTheme();
  const { tile } = sky.home;
  return { fg: tile[color].fg, style: { backgroundColor: tile[color].bg, borderRadius: tile.radius } };
}

/** The whole width: words, with a picture at one end. */
function Wide({ color, testID, onPress, lead, trail, children }: { color: Color; testID: string; onPress: () => void; lead?: ReactNode; trail?: ReactNode; children: ReactNode }) {
  const { style } = useTile(color);
  return (
    <FTap testID={testID} onPress={onPress} style={[styles.wide, style, lead ? styles.withLead : null]}>
      {lead}
      <View style={styles.grow}>{children}</View>
      {trail}
    </FTap>
  );
}

/** Half the width: what it is, a picture, and the one figure. */
function Square({ color, testID, onPress, title, figure, unit, children }: { color: Color; testID: string; onPress: () => void; title: string; figure: string; unit?: string; children: ReactNode }) {
  const { fg, style } = useTile(color);
  return (
    <FTap testID={testID} onPress={onPress} style={[styles.square, style]}>
      <FText variant="skyNoteStrong" tint={fg} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {title}
      </FText>
      <View style={styles.art}>{children}</View>
      <FText variant="skyRowStrong" tint={fg} numberOfLines={2} maxFontSizeMultiplier={1.2}>
        {figure}
        {unit ? (
          <FText variant="skyNote" tint={fg} maxFontSizeMultiplier={1.2}>
            {NBSP + unit}
          </FText>
        ) : null}
      </FText>
    </FTap>
  );
}

/** Fees past their day stand above everything but the day itself. */
export function OverdueFees({ fees, onPress }: { fees: HomeModel["fees"]; onPress: () => void }) {
  const { t } = useTranslation("home");
  const format = useFormat();
  const { fg } = useTile("red");
  if (fees?.kind !== "pay" || !fees.urgent) return null;
  const { note, date } = fees;
  const late = note.kind === "late" || note.kind === "lateSince" ? note.date : note.kind === "lateMonths" ? date : null;
  return (
    <View style={styles.gap}>
      <Wide color="red" testID="home-fees-overdue" onPress={onPress} trail={late ? <DuePage width={74} month={format.month(late, "short").toUpperCase()} day={format.day(late)} mark="late" /> : <Glyph name="right" size={22} color={fg} />}>
        <FText variant="skyNote" tint={fg} maxFontSizeMultiplier={1.2}>
          {t(late ? "fees.overdue" : "fees.title")}
        </FText>
        <FText variant="skyTitle" tint={fg} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.15}>
          {format.money(fees.amount)}
        </FText>
        <FText variant="skyNote" tint={fg} maxFontSizeMultiplier={1.2}>
          {late ? t("fees.wasDue", { date: format.date(late) }) : note.kind === "previous" ? t("fees.earlier") : t("fees.toPay")}
        </FText>
      </Wide>
    </View>
  );
}

function Attendance({ tile, onPress }: { tile: AttendanceTile; onPress: () => void }) {
  const { t } = useTranslation("home");
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const { fg } = useTile("green");
  const { bar } = sky.home.tile;
  const run = tile.kind === "run";
  const goal = run ? (tile.badge ?? (tile.run < tile.best ? tile.best : null)) : null;
  const part = run ? (goal ? tile.run / goal : null) : tile.attended / tile.working;
  const foot = run && tile.badge ? t("attendance.toBadge", { count: tile.badge - tile.run, goal: tile.badge }) : tile.best > 1 && (!run || goal) ? t("attendance.best", { count: tile.best }) : null;
  return (
    <Wide color="green" testID="home-attendance" onPress={onPress} lead={run ? <Flame width={84} /> : undefined}>
      {run ? null : (
        <FText variant="skyNote" tint={fg} maxFontSizeMultiplier={1.2}>
          {t("attendance.month", { month: format.month(tile.month, "long") })}
        </FText>
      )}
      <FText variant="skyCount" tint={fg} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.15}>
        {run ? t("attendance.run", { count: tile.run }) : t("attendance.days", { attended: tile.attended, working: tile.working })}
      </FText>
      {part === null ? null : (
        <View style={[styles.bar, { borderRadius: bar.radius, backgroundColor: bar.track }]}>
          <View style={[styles.fill, { borderRadius: bar.radius, backgroundColor: bar.fill, width: `${Math.min(100, Math.max(4, part * 100))}%` }]} />
        </View>
      )}
      {foot ? (
        <FText variant="skyNote" tint={fg} numberOfLines={2} maxFontSizeMultiplier={1.2}>
          {foot}
        </FText>
      ) : null}
    </Wide>
  );
}

function ExamTile({ model, onPress }: { model: HomeModel; onPress: () => void }) {
  const { t } = useTranslation("home");
  const format = useFormat();
  const { fg } = useTile("violet");
  const r = model.result;
  if (!r) {
    const next = model.nextExam;
    if (!next?.firstDate) return null;
    return (
      <Square color="violet" testID="home-exams" onPress={onPress} title={next.name} figure={format.date(next.firstDate)}>
        <CalendarPage color="yellow" size={74} month={format.month(next.firstDate, "short").toUpperCase()} day={format.day(next.firstDate)} />
      </Square>
    );
  }
  const rank = r.rank && r.rank.place * 2 <= r.rank.of + 1 ? r.rank : null;
  const percent = r.percent === null ? null : format.percent(wholePercent(r.percent), 0);
  const marks = r.total !== null && r.fullMarks !== null ? { figure: format.marks(r.total), unit: t("result.outOf", { full: format.marks(r.fullMarks) }) } : { figure: rank ? (percent ?? r.grade ?? "") : "" };
  return (
    <Square color="violet" testID="home-exams" onPress={onPress} title={r.label} {...marks}>
      {rank ? (
        <View>
          <Laurel width={112} />
          <View style={styles.laurel}>
            <FText variant="skyCount" tint={fg} allowFontScaling={false}>
              {format.ordinal(rank.place)}
            </FText>
            <FText variant="skyTiny" tint={fg} allowFontScaling={false}>
              {t("result.rankOf", { count: rank.of })}
            </FText>
          </View>
        </View>
      ) : (
        <FText variant="skyWordSmall" tint={fg} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>
          {percent ?? r.grade ?? ""}
        </FText>
      )}
    </Square>
  );
}

function FeesTile({ fees, onPress }: { fees: NonNullable<HomeModel["fees"]>; onPress: () => void }) {
  const { t } = useTranslation("home");
  const format = useFormat();
  const page = (iso: string) => <CalendarPage color="red" size={74} month={format.month(iso, "short").toUpperCase()} day={format.day(iso)} />;
  const stamp = <WordStamp size={82} word={t("fees.stamp")} />;
  const tile = (figure: string, art: ReactNode, unit?: string) => (
    <Square color="yellow" testID="home-fees" onPress={onPress} title={t("fees.title")} figure={figure} unit={unit}>
      {art}
    </Square>
  );
  switch (fees.kind) {
    case "pay":
      return tile(format.money(fees.amount), fees.date ? page(fees.date) : <Notebook width={66} total={4} done={0} />, t("fees.toPay"));
    case "clear":
      return fees.next ? tile(format.money(fees.next.amount), fees.next.date ? page(fees.next.date) : stamp, t("fees.next")) : tile(t("fees.nothing"), stamp);
    case "waiting":
      return tile(t("fees.waiting"), isPaper(fees.payment.paymentMode) ? <ChequeArt width={92} /> : <Notebook width={66} total={4} done={2} />);
    case "full":
      return tile(t("fees.allPaid"), stamp);
    default:
      return tile(t("fees.settling"), <Notebook width={66} total={4} done={2} />);
  }
}

/** The fees are the last to arrive: the tile stands ready, so nothing moves when they do. */
function FeesComing() {
  const { t } = useTranslation("home");
  const { fg, style } = useTile("yellow");
  return (
    <View testID="home-fees-loading" style={[styles.square, style]}>
      <FText variant="skyNoteStrong" tint={fg} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {t("fees.title")}
      </FText>
      <View style={styles.art}>
        <FSkeleton onSky width={74} height={74} radius="lg" />
      </View>
      <FSkeleton onSky width="70%" height={18} />
    </View>
  );
}

function HomeworkTile({ record, onPress }: { record: { done: number; of: number }; onPress: () => void }) {
  const { t } = useTranslation("home");
  return (
    <Square color="blue" testID="home-homework" onPress={onPress} title={t("homework.title")} figure={String(record.done)} unit={t("homework.done", { total: record.of })}>
      <Notebook width={72} total={4} done={Math.floor((record.done / record.of) * 4)} />
    </Square>
  );
}

/** How things stand: attendance across, then two of result, fees and homework. */
export function Tiles({ model, go }: { model: HomeModel; go: Go }) {
  const { t } = useTranslation("home");
  const { attendance, fees, homework } = model;
  const overdue = fees?.kind === "pay" && fees.urgent;
  const squares: ReactNode[] = [];
  if (model.result || model.nextExam) squares.push(<ExamTile key="exam" model={model} onPress={() => go("exams")} />);
  if (fees && !overdue && fees.kind !== "unset") squares.push(<FeesTile key="fees" fees={fees} onPress={() => go("fees")} />);
  if (model.feesPending) squares.push(<FeesComing key="fees" />);
  if (squares.length < 2 && homework) squares.push(<HomeworkTile key="homework" record={homework} onPress={() => go("homework")} />);
  if (!attendance && squares.length === 0) return null;
  return (
    <>
      <FBoxLabel title={t("progress")} />
      <View style={styles.stack}>
        {attendance ? <Attendance tile={attendance} onPress={() => go("attendance")} /> : null}
        {squares.length > 0 ? <View style={styles.pair}>{squares}</View> : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  gap: { marginTop: 12 },
  stack: { gap: 12 },
  pair: { flexDirection: "row", gap: 12 },
  wide: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 108, paddingVertical: 16, paddingHorizontal: 20, borderCurve: "continuous" },
  withLead: { paddingLeft: 14, paddingVertical: 14 },
  bar: { height: 10, marginTop: 10, marginBottom: 7, overflow: "hidden" },
  fill: { height: "100%" },
  square: { flex: 1, minHeight: 178, paddingTop: 15, paddingBottom: 15, paddingLeft: 18, paddingRight: 14, borderCurve: "continuous" },
  art: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 6, marginLeft: -4 },
  laurel: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
});
