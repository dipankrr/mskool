import { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { AppIcon } from "../../../components/app-icon";
import { ThemedText } from "../../../components/themed-text";
import { studentsListCopy as words } from "../../../lib/students-tab-copy";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../../theme/tokens";
import type { SideLabel } from "../roster-logic";
import { StudentFace } from "./student-face";

export type RosterRow = inferRouterOutputs<AppRouter>["student"]["roster"]["rows"][number];

/** Rows share one height, so the labels at the side can follow the scroll. */
export const ROW_HEIGHT = 46;
/** The gap between one class's card and the next. */
export const BLOCK_GAP = 8;
export const CLASS_WIDTH = 32;
export const SECTION_WIDTH = 28;
export const LIST_SIDE = 10;
export const MAX_SCALE = 1.5;

export function studentName(row: RosterRow): string {
  return [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" ");
}

/** The narrow green column that says which class or section the rows are in. */
export function SideCell({
  kind,
  label,
  height,
  divide = false,
}: {
  kind: "class" | "section";
  label?: SideLabel;
  height: number;
  divide?: boolean;
}) {
  return (
    <View
      style={[
        kind === "class" ? styles.classCell : styles.sectionCell,
        divide ? styles.divide : null,
        { height },
      ]}
    >
      {label ? <SideText kind={kind} label={label} height={height} /> : null}
    </View>
  );
}

/** Three letters sit across the column; a longer name runs up it. */
export function SideText({
  kind,
  label,
  height,
}: {
  kind: "class" | "section";
  label: SideLabel;
  height: number;
}) {
  const color = kind === "class" ? colors.onBand : colors.accentDeep;
  if (label.across) {
    return (
      <ThemedText
        variant={label.text.length > 2 ? "caption" : "bodyStrong"}
        color={color}
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
        style={styles.sideText}
      >
        {label.text}
      </ThemedText>
    );
  }
  const width = kind === "class" ? CLASS_WIDTH : SECTION_WIDTH;
  const length = height - spacing.sm;
  return (
    <View
      style={{
        position: "absolute",
        left: (width - length) / 2,
        top: (height - width) / 2,
        width: length,
        height: width,
        justifyContent: "center",
        transform: [{ rotate: "-90deg" }],
      }}
    >
      <ThemedText
        variant="caption"
        color={color}
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
        style={styles.upText}
      >
        {label.text}
      </ThemedText>
    </View>
  );
}

export type RowLook = {
  height: number;
  /** The coloured side columns; their names lie over the list, across many rows. */
  classColumn: boolean;
  sectionColumn: boolean;
  /** "6-A" on each row, when the list isn't in class order. */
  placeCell?: string | null;
  /** The same in words, before the parent's name, when names are too long. */
  placeText?: string | null;
  /** What a search matched, when it isn't the name: takes the parent's place. */
  matched: string | null;
  top: boolean;
  /** A new section inside the same class: a clear line, not a new card. */
  divide: boolean;
  bottom: boolean;
  canPlace: boolean;
};

export const StudentRow = memo(function StudentRow({
  row,
  onOpen,
  onMore,
  onPlace,
  height,
  classColumn,
  sectionColumn,
  placeCell,
  placeText,
  matched,
  top,
  divide,
  bottom,
  canPlace,
}: RowLook & {
  row: RosterRow;
  onOpen: (row: RosterRow) => void;
  onMore: (row: RosterRow) => void;
  onPlace: (row: RosterRow) => void;
}) {
  const name = studentName(row);
  const gone = row.status === "inactive";
  const graduated = row.enrollmentStatus === "graduated";
  const parent = row.guardian?.name ?? (row.hasGuardian ? null : words.noParent);
  const line = [placeText, matched ?? parent].filter(Boolean).join(" · ");
  const unplaced = !gone && row.enrollmentId !== null && row.classId !== null && !row.sectionId;
  const tag =
    gone || graduated
      ? { text: graduated ? words.alumni : words.left, color: colors.muted }
      : row.todayStatus === "absent"
        ? { text: words.absent, color: colors.tone.critical.fg }
        : null;
  const said = [
    name,
    row.rollNumber ? `roll ${row.rollNumber}` : null,
    row.className,
    row.sectionName ?? (unplaced ? words.noSectionYet : null),
    matched ?? parent,
    tag?.text,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <View
      // Android draws nothing inside a clipped view whose rounded corners change
      // after it mounts (RN 0.86), so a row that moves to a card's edge starts afresh.
      key={`${top}-${bottom}`}
      style={[styles.row, { height }, top ? styles.top : null, bottom ? styles.bottom : null]}
    >
      {classColumn ? <SideCell kind="class" height={height} /> : null}
      {sectionColumn ? <SideCell kind="section" height={height} divide={divide && !top} /> : null}
      {placeCell !== undefined ? (
        <View style={styles.placeCell}>
          <ThemedText
            variant="chip"
            color={colors.accentDeep}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
          >
            {placeCell ?? "–"}
          </ThemedText>
        </View>
      ) : null}
      {/* The lines between students stop at the side columns, which read as one block. */}
      <View style={[styles.rest, top ? null : divide ? styles.divide : styles.line]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={said}
          onPress={() => onOpen(row)}
          onLongPress={() => onMore(row)}
          style={({ pressed }) => [styles.main, pressed ? styles.pressed : null]}
          testID={`student-row-${row.id}`}
        >
          <ThemedText
            variant="chip"
            color={colors.muted}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            style={styles.roll}
          >
            {row.rollNumber ?? "–"}
          </ThemedText>
          <StudentFace id={row.id} name={name} photo={row.photo} />
          <View style={styles.text}>
            <ThemedText
              variant="bodyStrong"
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_SCALE}
              style={styles.name}
            >
              {name}
            </ThemedText>
            {line ? (
              <ThemedText
                variant="meta"
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_SCALE}
                style={styles.parent}
              >
                {line}
              </ThemedText>
            ) : null}
          </View>
          {tag ? (
            <ThemedText variant="caption" color={tag.color} maxFontSizeMultiplier={MAX_SCALE}>
              {tag.text}
            </ThemedText>
          ) : null}
        </Pressable>
        {unplaced && canPlace ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${words.place} ${name}`}
            accessibilityHint={words.placeHint}
            hitSlop={{ top: 7, bottom: 7, left: 6 }}
            onPress={() => onPlace(row)}
            style={({ pressed }) => [styles.put, pressed ? styles.pressed : null]}
            testID={`student-place-${row.id}`}
          >
            <ThemedText variant="chip" color={colors.tone.critical.fg} maxFontSizeMultiplier={1.2}>
              {words.place}
            </ThemedText>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={words.more(name)}
          accessibilityHint={words.moreHint}
          onPress={() => onMore(row)}
          hitSlop={{ right: LIST_SIDE }}
          style={({ pressed }) => [styles.more, pressed ? styles.pressed : null]}
          testID={`student-more-${row.id}`}
        >
          <AppIcon name="moreVertical" size={20} color={colors.muted} />
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "stretch",
    marginHorizontal: LIST_SIDE,
    backgroundColor: colors.surface,
    overflow: "hidden",
    borderRightWidth: 1,
    borderRightColor: colors.cardLine,
  },
  rest: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "stretch" },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  divide: { borderTopWidth: 1, borderTopColor: colors.band },
  top: { borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md },
  bottom: { borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md, borderBottomWidth: 1, borderBottomColor: colors.cardLine },
  classCell: {
    width: CLASS_WIDTH,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.band,
  },
  sectionCell: {
    width: SECTION_WIDTH,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accentTint,
  },
  upText: { fontFamily: fontFamily.bold, textAlign: "center" },
  sideText: { fontFamily: fontFamily.bold },
  placeCell: {
    width: 54,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accentTint,
  },
  main: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: 6,
  },
  pressed: { backgroundColor: colors.field },
  roll: { width: 26, textAlign: "center", fontVariant: ["tabular-nums"] },
  text: { flex: 1, minWidth: 0 },
  name: { letterSpacing: -0.2, lineHeight: 18 },
  parent: { fontSize: fontSize.caption, lineHeight: 15 },
  put: {
    alignSelf: "center",
    minHeight: 32,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.tone.critical.bg,
  },
  more: { width: 40, alignItems: "center", justifyContent: "center" },
});
