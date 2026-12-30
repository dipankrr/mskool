import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { useTranslation } from "react-i18next";
import Animated from "react-native-reanimated";

import { gradient } from "../../../theme/gradient";
import { Glyph } from "../../art";
import { Fibres, Pin } from "../../art/notices";
import type { NoticeRow } from "../../lib/notices";
import { usePinDrop } from "../../motion";
import { useFamilyTheme } from "../../theme";
import { FMascot, FTap, FText } from "../../ui";

/** Where a paper stands on the screen, for lifting it off. */
export type Rect = { x: number; y: number; width: number; height: number };
/** The paper being opened, as it hung on the board. */
export type Lifted = { row: NoticeRow; from: Rect; small: boolean; tilt: number };

/** A thin wooden frame round green felt. Drawn once; nothing on it moves with the scroll. */
export function Board({ children, testID }: { children: ReactNode; testID?: string }) {
  const { frame, felt } = useFamilyTheme().sky.notices;
  return (
    <View
      testID={testID}
      style={[
        styles.curve,
        { padding: frame.width, borderRadius: frame.radius, borderWidth: 1, borderColor: frame.edge, backgroundColor: frame.wood[1], boxShadow: frame.shadow },
        gradient(`linear-gradient(180deg, ${frame.wood[0]} 0%, ${frame.wood[1]} 100%)`),
      ]}
    >
      <View style={[styles.curve, styles.felt, { borderRadius: felt.radius, backgroundColor: felt.bg, borderColor: felt.edge }]}>
        <Fibres />
        {children}
      </View>
    </View>
  );
}

/** Nothing on it: the only place here where Bookie stands. */
export function EmptyBoard() {
  const { t } = useTranslation("notices");
  const { felt } = useFamilyTheme().sky.notices;
  return (
    <Board testID="notices-empty">
      <View style={styles.empty}>
        <FMascot size={88} mood="calm" />
        <FText variant="skyHeading" tint={felt.on} align="center">
          {t("empty")}
        </FText>
      </View>
    </Board>
  );
}

/** Blank papers where the notices will be. */
export function LoadingBoard() {
  const { paper } = useFamilyTheme().sky.notices;
  const blank = (key: string, bars: readonly `${number}%`[]) => (
    <View key={key} style={[styles.grow, styles.blank, { backgroundColor: paper.bg, borderRadius: paper.radius, boxShadow: paper.shadow }]}>
      {bars.map((width, i) => (
        <View key={i} style={{ width, height: 14, borderRadius: paper.radius, backgroundColor: paper.bar }} />
      ))}
    </View>
  );
  return (
    <Board testID="notices-loading">
      <View style={styles.papers}>
        <View style={styles.pair}>{blank("a", ["34%", "88%", "62%"])}</View>
        <View style={styles.pair}>
          {blank("b", ["52%", "90%", "70%"])}
          {blank("c", ["52%", "90%", "70%"])}
        </View>
      </View>
    </Board>
  );
}

/** At most a degree, and the same for a place every time. */
const TILT = { wide: [-0.5, 0.4, -0.4], small: [0, 0.8, -0.7] } as const;
/** The words need the full width once the phone's text is this large. */
const LARGE_TEXT = 1.25;

/**
 * The newest notices, pinned: the latest right across, two more side by side
 * under it. A single second one goes right across too.
 */
export function Papers({
  rows,
  day,
  drops,
  lifted,
  onOpen,
}: {
  rows: readonly NoticeRow[];
  day: (at: string) => string;
  /** The ones that came since the last visit. */
  drops: (row: NoticeRow) => boolean;
  /** This one is on its way to its own page, so its place is empty. */
  lifted: string | null;
  onOpen: (paper: Lifted) => void;
}) {
  const { fontScale } = useWindowDimensions();
  const [latest, ...others] = rows;
  if (!latest) return null;
  const beside = others.length > 1 && fontScale <= LARGE_TEXT;
  const fresh = rows.filter(drops).length;
  const paper = (row: NoticeRow, i: number) => (
    <Paper
      key={row.id}
      row={row}
      place={i}
      small={i > 0 && beside}
      date={day(row.at)}
      drop={drops(row)}
      // The newest lands last.
      order={Math.max(0, fresh - 1 - i)}
      gone={lifted === row.id}
      onOpen={onOpen}
    />
  );
  return (
    <View style={styles.papers}>
      {paper(latest, 0)}
      {beside ? <View style={styles.pair}>{others.map((row, i) => paper(row, i + 1))}</View> : others.map((row, i) => paper(row, i + 1))}
    </View>
  );
}

/** Papers that already dropped in: once each, however often the board is drawn. */
const dropped = new Set<string>();

function Paper({ row, place, small, date, drop, order, gone, onOpen }: { row: NoticeRow; place: number; small: boolean; date: string; drop: boolean; order: number; gone: boolean; onOpen: (paper: Lifted) => void }) {
  const { t } = useTranslation("notices");
  const { sky } = useFamilyTheme();
  const { paper } = sky.notices;
  const spot = useRef<View>(null);
  const [falls] = useState(() => drop && !dropped.has(row.id));
  useEffect(() => {
    if (falls) dropped.add(row.id);
  }, [falls, row.id]);
  const move = usePinDrop(falls, order);
  const tag = t(`tag.${row.tag}`);
  const tilt = TILT[small ? "small" : "wide"][place] ?? 0;
  const press = () => spot.current?.measureInWindow((x, y, width, height) => onOpen({ row, from: { x, y, width, height }, small, tilt }));

  return (
    <View ref={spot} collapsable={false} style={[small ? styles.grow : null, gone ? styles.gone : null]}>
      <Animated.View style={[styles.stretch, move.paper]}>
        <View style={[styles.stretch, { transform: [{ rotate: `${tilt}deg` }] }]}>
          <FTap
            testID={`notice-paper-${place}`}
            label={[t("paperA11y", { tag, title: row.title, date }), row.answered ? t("replied") : null].filter(Boolean).join(". ")}
            onPress={press}
            style={[paperRoom(small), { backgroundColor: paper.bg, borderRadius: paper.radius, boxShadow: paper.shadow }]}
          >
            <PaperFace row={row} small={small} date={date} />
          </FTap>
          <Animated.View pointerEvents="none" style={[styles.pin, move.pin]}>
            <Pin tag={row.tag} />
          </Animated.View>
        </View>
      </Animated.View>
    </View>
  );
}

/** What is written on a paper. */
export function PaperFace({ row, small, date }: { row: NoticeRow; small: boolean; date: string }) {
  const { t } = useTranslation("notices");
  const { sky } = useFamilyTheme();
  const tag = t(`tag.${row.tag}`);
  return small ? (
    <>
      <FText variant="skySmall" tint={sky.soft} numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {tag}
      </FText>
      {/* The box takes the spare height: a clamped text that grew itself would show part of the next line. */}
      <View style={styles.smallTitle}>
        <FText variant="skyRowStrong" tint={sky.ink} numberOfLines={4}>
          {row.title}
        </FText>
      </View>
      {row.answered ? <Replied /> : null}
      <FText variant="skySmall" tint={sky.soft} numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.foot}>
        {date}
      </FText>
    </>
  ) : (
    <>
      <View style={styles.line}>
        <FText variant="skySmall" tint={sky.soft} numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.half}>
          {tag}
        </FText>
        <FText variant="skySmall" tint={sky.soft} align="right" numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.half}>
          {date}
        </FText>
      </View>
      <FText variant="skyHeading" tint={sky.ink} numberOfLines={3} style={styles.title}>
        {row.title}
      </FText>
      <FText variant="skyNote" tint={sky.soft} numberOfLines={1}>
        {row.excerpt}
      </FText>
      {row.answered ? <Replied /> : null}
    </>
  );
}

/** The school wrote back on this one. */
export function Replied() {
  const { t } = useTranslation("notices");
  const { sky } = useFamilyTheme();
  return (
    <View style={styles.replied}>
      <Glyph name="chat" size={16} weight={2.2} color={sky.button.soft.fg} />
      <FText variant="skySmall" tint={sky.button.soft.fg} numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.shrink}>
        {t("replied")}
      </FText>
    </View>
  );
}

export const paperRoom = (small: boolean) => [styles.paper, small ? styles.smallPaper : null];

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  stretch: { flexGrow: 1 },
  curve: { borderCurve: "continuous" },
  felt: { overflow: "hidden", borderWidth: 1 },
  empty: { alignItems: "center", gap: 14, paddingTop: 38, paddingBottom: 40, paddingHorizontal: 24 },
  papers: { gap: 14, paddingHorizontal: 13, paddingTop: 15, paddingBottom: 17 },
  pair: { flexDirection: "row", gap: 13 },
  blank: { gap: 12, paddingHorizontal: 16, paddingVertical: 22 },
  gone: { opacity: 0 },
  paper: { flexGrow: 1, paddingHorizontal: 17, paddingTop: 14, paddingBottom: 16 },
  smallPaper: { paddingHorizontal: 14, paddingTop: 34, paddingBottom: 13 },
  line: { flexDirection: "row", justifyContent: "space-between", gap: 34 },
  half: { flex: 1, minWidth: 0 },
  smallTitle: { flexGrow: 1, marginTop: 5 },
  title: { marginTop: 11, marginBottom: 3 },
  foot: { marginTop: 9 },
  pin: { position: "absolute", top: 5, left: 0, right: 0, alignItems: "center" },
  replied: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 9 },
});
