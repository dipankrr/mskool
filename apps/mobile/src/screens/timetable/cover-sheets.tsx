import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { BottomSheetTextInput } from "../../components/bottom-sheet";
import { ThemedText } from "../../components/themed-text";
import { colors } from "../../theme/brand-admin";
import { fontFamily } from "../../theme/tokens";
import { StaffAvatar } from "../staff/staff-photo";
import { firstOf, shortWhere, type AwayLesson, type AwayPerson, type CoverDayData } from "./cover";
import { clock } from "./logic";
import { timetableCopy } from "./timetable-copy";
import { PRESSED, RED, RED_TINT } from "./tones";

const c = timetableCopy.cover;
const FIND_FROM = 10;
type Teachers = CoverDayData["teachers"];

function Top({ title, body, onClose }: { title: string; body: string; onClose: () => void }) {
  return (
    <View style={styles.top}>
      <View style={styles.grow}>
        <ThemedText style={styles.title} accessibilityRole="header">{title}</ThemedText>
        <ThemedText style={styles.body}>{body}</ThemedText>
      </View>
      <Pressable testID="cover-sheet-close" accessibilityRole="button" accessibilityLabel="Close" hitSlop={4} onPress={onClose} style={styles.close}>
        <AppIcon name="close" size={20} color={colors.ink} />
      </Pressable>
    </View>
  );
}

/** Everyone free for one period, best first, each with why. */
export function PickSheet({ person, lesson: l, teachers, onPick, onClose }: { person: AwayPerson; lesson: AwayLesson; teachers: Teachers; onPick: (staffId: string | null) => void; onClose: () => void }) {
  const cls = shortWhere(l.where);
  const known = new Map(teachers.map((t) => [t.staffId, t]));
  return (
    <View>
      <Top title={c.who(cls)} body={`${c.where(l.what, l.period, timetableCopy.range(clock(l.a), clock(l.b)))}. ${c.instead(firstOf(person.name))}`} onClose={onClose} />
      {l.cover ? (
        <View style={styles.now}>
          <StaffAvatar name={l.cover.name} />
          <ThemedText style={[styles.name, styles.grow]} numberOfLines={1}>{l.cover.name}</ThemedText>
          <Pressable testID="cover-take-back" accessibilityRole="button" onPress={() => onPick(null)} style={({ pressed }) => [styles.takeBack, pressed ? PRESSED : null]}>
            <ThemedText style={styles.takeBackText}>{c.takeBack}</ThemedText>
          </Pressable>
        </View>
      ) : null}
      {l.free.length ? null : <ThemedText style={styles.none}>{c.noneFree}</ThemedText>}
      {l.free.map((f, i) => {
        const t = known.get(f.staffId);
        const why = [f.knowsClass ? c.knows(cls) : f.knowsSubject ? c.knowsSubject(l.what) : null, timetableCopy.thatDay(f.today), t?.covers ? c.lately(t.covers) : null].filter(Boolean).join(", ");
        return (
          <Pressable key={f.staffId} testID={`cover-pick-${f.staffId}`} accessibilityRole="button" onPress={() => onPick(f.staffId)} style={({ pressed }) => [styles.row, i ? styles.line : null, pressed ? PRESSED : null]}>
            <StaffAvatar name={t?.name ?? ""} />
            <View style={styles.grow}>
              <ThemedText style={styles.name} numberOfLines={1}>{t?.name}</ThemedText>
              <ThemedText style={styles.sub} numberOfLines={2}>{why}</ThemedText>
            </View>
            <View style={[styles.choose, i === 0 && !l.cover ? styles.chooseBest : null]}>
              <ThemedText style={[styles.chooseText, i === 0 && !l.cover ? styles.white : null]}>{timetableCopy.choose}</ThemedText>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Someone away whom neither attendance nor leave names. */
export function AddAwaySheet({ day, teachers, onAdd, onClose }: { day: string; teachers: Teachers; onAdd: (staffId: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const list = teachers.filter((t) => t.name.toLowerCase().includes(q)).sort((x, y) => Number(y.lessons > 0) - Number(x.lessons > 0));
  return (
    <View>
      <Top title={c.addTitle} body={c.addBody(day)} onClose={onClose} />
      {teachers.length > FIND_FROM ? (
        <View style={styles.search}>
          <AppIcon name="search" size={18} color={colors.muted} />
          <BottomSheetTextInput value={query} onChangeText={setQuery} placeholder={timetableCopy.findTeacher} placeholderTextColor={colors.muted} accessibilityLabel={timetableCopy.findTeacher} autoCorrect={false} style={styles.input} />
        </View>
      ) : null}
      {list.length ? null : <ThemedText style={styles.none}>{timetableCopy.noMatch}</ThemedText>}
      {list.map((t, i) => (
        <Pressable key={t.staffId} testID={`cover-add-${t.staffId}`} accessibilityRole="button" disabled={!t.lessons} accessibilityState={{ disabled: !t.lessons }} onPress={() => onAdd(t.staffId)} style={({ pressed }) => [styles.row, i ? styles.line : null, t.lessons ? null : styles.dim, pressed ? PRESSED : null]}>
          <StaffAvatar name={t.name} />
          <View style={styles.grow}>
            <ThemedText style={styles.name} numberOfLines={1}>{t.name}</ThemedText>
            <ThemedText style={styles.sub}>{t.lessons ? timetableCopy.thatDay(t.lessons) : c.noPeriods}</ThemedText>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const semibold = { fontFamily: fontFamily.semibold };
const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  white: { color: "#FFFFFF" },
  dim: { opacity: 0.45 },
  top: { flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 20, paddingRight: 12, marginBottom: 6 },
  title: { fontSize: 23, lineHeight: 28, letterSpacing: -0.4, fontFamily: fontFamily.bold },
  body: { fontSize: 14, lineHeight: 19, color: colors.muted, marginTop: 2 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  now: { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: 12, marginVertical: 8, padding: 8, borderRadius: 18, backgroundColor: colors.accentTint },
  takeBack: { height: 40, borderRadius: 99, paddingHorizontal: 16, justifyContent: "center", backgroundColor: RED_TINT },
  takeBackText: { fontSize: 14, color: RED, ...semibold },
  none: { marginHorizontal: 20, marginVertical: 12, color: colors.muted, fontSize: 15 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 9, minHeight: 64 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(16, 24, 40, 0.14)" },
  name: { fontSize: 16, lineHeight: 21, letterSpacing: -0.2, ...semibold },
  sub: { fontSize: 13, lineHeight: 17, color: colors.muted },
  choose: { height: 36, borderRadius: 99, paddingHorizontal: 14, justifyContent: "center", backgroundColor: colors.accentTint },
  chooseBest: { backgroundColor: colors.accent },
  chooseText: { fontSize: 14, color: colors.accentDeep, ...semibold },
  search: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 20, marginVertical: 6, height: 46, borderRadius: 14, paddingHorizontal: 14, backgroundColor: colors.input, borderWidth: 1, borderColor: colors.inputLine },
  input: { flex: 1, fontSize: 15, fontFamily: fontFamily.medium, color: colors.ink, height: 44 },
});
