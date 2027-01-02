import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";
import { router, type Href } from "expo-router";
import Animated, { ZoomIn } from "react-native-reanimated";

import { addDays, teachersOf, weekdayOf } from "@repo/contracts/timetable";
import { parseKey, type Doc } from "@repo/contracts/timetable-board";
import { handOver, setLesson } from "@repo/contracts/timetable-edits";

import { AppIcon, type AppIconName } from "../../components/app-icon";
import { BottomSheetTextInput } from "../../components/bottom-sheet";
import { DateField } from "../../components/date-field";
import { Switch } from "../../components/switch";
import { ThemedText } from "../../components/themed-text";
import { usePermissions } from "../../hooks/use-permissions";
import { errorMessage } from "../../lib/errors";
import { formatShortWeekday } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily } from "../../theme/tokens";
import { StaffAvatar } from "../staff/staff-photo";
import {
  candidates,
  clock,
  dayBoxes,
  fixesNow,
  lessonsOfTeacher,
  noTeacher,
  revert,
  sameLessons,
  schoolDays,
  startDays,
  subjectCounts,
  takeFrom,
  type Candidate,
  type Change,
  type Who,
} from "./logic";
import { timetableCopy as c } from "./timetable-copy";
import { BLUE, BLUE_TINT, INDIGO, INDIGO_TINT, PRESSED, RED, RED_TINT, type LessonTone } from "./tones";
import type { Model } from "./use-model";
import { dueLines } from "./words";

/** What the one sheet of the screen is showing. */
export type Sheet =
  | { is: "who" }
  | { is: "period"; key: string }
  | { is: "teacher"; key: string; all: boolean }
  | { is: "subject"; key: string }
  | { is: "review" }
  | { is: "done"; date: string; first: boolean; now: boolean };

export type SheetProps = {
  model: Model;
  /** The date whose lessons are on screen. */
  date: string;
  today: string;
  minute: number | null;
  open: (sheet: Sheet) => void;
  close: () => void;
  goTo: (who: Who, replace?: boolean) => void;
  /** Makes a change and says so. */
  act: (doc: Doc, message: string, keys: readonly string[]) => void;
};

// ── Pieces ─────────────────────────────────────────────────────────────────

function Top({ title, body, before, onClose }: { title: string; body?: string; before?: ReactNode; onClose: () => void }) {
  return (
    <View style={styles.top}>
      {before}
      <View style={styles.grow}>
        <ThemedText style={styles.title} accessibilityRole="header">{title}</ThemedText>
        {body ? <ThemedText style={styles.body}>{body}</ThemedText> : null}
      </View>
      <Pressable testID="tt-sheet-close" accessibilityRole="button" accessibilityLabel="Close" hitSlop={4} onPress={onClose} style={styles.close}>
        <AppIcon name="close" size={20} color={colors.ink} />
      </Pressable>
    </View>
  );
}

function Label({ children, hint }: { children: string; hint?: string }) {
  return (
    <ThemedText style={styles.label} accessibilityRole="header">
      {children}
      {hint ? <ThemedText style={styles.labelHint}>{` ${hint}`}</ThemedText> : null}
    </ThemedText>
  );
}

function Note({ icon, tint = BLUE_TINT, ink = "#1B4F9C", children, right }: { icon: AppIconName; tint?: string; ink?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <View style={[styles.note, { backgroundColor: tint }]}>
      <AppIcon name={icon} size={20} color={ink} />
      <ThemedText style={[styles.noteText, { color: ink }]}>{children}</ThemedText>
      {right}
    </View>
  );
}

function Pieces<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <View style={styles.pieces}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          testID={`tt-seg-${o.value}`}
          accessibilityRole="radio"
          accessibilityState={{ checked: o.value === value }}
          onPress={() => {
            void Haptics.selectionAsync();
            onChange(o.value);
          }}
          style={[styles.piece, o.value === value ? styles.pieceOn : null]}
        >
          <ThemedText style={[styles.pieceText, o.value === value ? styles.pieceTextOn : null]} numberOfLines={1}>{o.label}</ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

function Act({ label, icon, bg, fg, low, onPress, testID }: { label: string; icon: AppIconName; bg: string; fg: string; low?: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.act, low ? styles.actLow : null, { backgroundColor: bg }, pressed ? PRESSED : null]}>
      <AppIcon name={icon} size={22} color={fg} />
      <ThemedText style={[styles.actText, { color: fg }]}>{label}</ThemedText>
    </Pressable>
  );
}

const BOX = { free: "#DDE1E8", busy: "#7B8698" } as const;
/** The teacher's day as small boxes, this period ringed. */
function Boxes({ boxes, bad }: { boxes: ("free" | "busy" | "here")[]; bad?: boolean }) {
  return (
    <View style={styles.boxes} importantForAccessibility="no-hide-descendants">
      {boxes.map((b, i) =>
        b === "here" ? (
          <View key={i} style={[styles.boxRing, { borderColor: bad ? RED : colors.accent }]}>
            <View style={[styles.boxIn, { backgroundColor: bad ? RED : colors.accent }]} />
          </View>
        ) : (
          <View key={i} style={[styles.box, { backgroundColor: BOX[b] }]} />
        ),
      )}
    </View>
  );
}

const useWhen = (model: Model, key: string) => {
  const at = parseKey(key);
  const slot = model.board.slots(at.ownerId, at.weekday)[at.period];
  const ids = model.board.sections(at.ownerId);
  return { ...at, ids, cls: model.words.classes(ids), title: model.words.title(ids), when: `${c.dayPeriod(at.weekday, at.period)}${slot ? `, ${c.range(clock(slot.a), clock(slot.b))}` : ""}` };
};

// ── Whose timetable ────────────────────────────────────────────────────────

const FIND_FROM = 12;

export function WhoSheet({ model, date, close, goTo, who }: SheetProps & { who: Who }) {
  const { bundle, words, board } = model;
  const [query, setQuery] = useState("");
  const mine = words.me && lessonsOfTeacher(board, date, words.me).length > 0 ? words.me : null;
  const classes = useMemo(() => {
    const out: { id: string; name: string; sections: { id: string; name: string }[] }[] = [];
    for (const s of bundle.sections) {
      const had = out.find((x) => x.id === s.classId);
      if (had) had.sections.push(s);
      else out.push({ id: s.classId, name: s.className, sections: [s] });
    }
    return out;
  }, [bundle.sections]);
  const q = query.trim().toLowerCase();
  const people = words.staffIds.filter((id) => words.teacher(id).toLowerCase().includes(q));
  return (
    <View>
      <Top title={c.whose} onClose={close} />
      <View style={styles.acts}>
        {mine ? <Act low testID="tt-who-mine" label={c.mineShort} icon="person" bg={colors.accentTint} fg={colors.accentDeep} onPress={() => goTo({ kind: "teacher", id: mine }, true)} /> : null}
        <Act low testID="tt-who-school" label={c.schoolNow} icon="school" bg={INDIGO_TINT} fg={INDIGO} onPress={() => goTo({ kind: "school" }, true)} />
      </View>
      <Label>{c.classes}</Label>
      {classes.map((k) => (
        <View key={k.id} style={styles.classRow}>
          <ThemedText style={styles.className} numberOfLines={2}>{k.name}</ThemedText>
          <View style={styles.chips}>
            {k.sections.map((s) => {
              const on = who.kind === "section" && who.id === s.id;
              return (
                <Pressable key={s.id} testID={`tt-who-${s.id}`} accessibilityRole="button" accessibilityLabel={`${k.name} ${s.name}`} accessibilityState={{ selected: on }} onPress={() => goTo({ kind: "section", id: s.id }, true)} style={({ pressed }) => [styles.chip, on ? styles.chipOn : null, pressed ? PRESSED : null]}>
                  <ThemedText style={[styles.chipText, on ? styles.white : null]}>{s.name}</ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      <Label>{c.teachersTitle}</Label>
      {words.staffIds.length > FIND_FROM ? (
        <View style={styles.search}>
          <AppIcon name="search" size={18} color={colors.muted} />
          <BottomSheetTextInput value={query} onChangeText={setQuery} placeholder={c.findTeacher} placeholderTextColor={colors.muted} accessibilityLabel={c.findTeacher} autoCorrect={false} style={styles.searchInput} />
        </View>
      ) : null}
      {people.length ? null : <ThemedText style={styles.quiet}>{c.noMatch}</ThemedText>}
      {people.map((id, i) => (
        <Pressable key={id} testID={`tt-who-${id}`} accessibilityRole="button" onPress={() => goTo({ kind: "teacher", id }, true)} style={({ pressed }) => [styles.person, i ? styles.line : null, pressed ? PRESSED : null]}>
          <StaffAvatar name={words.teacher(id)} />
          <View style={styles.grow}>
            <ThemedText style={styles.personName} numberOfLines={1}>{words.teacher(id)}</ThemedText>
            {words.subjectsOf(id) ? <ThemedText style={styles.personSub} numberOfLines={1}>{words.subjectsOf(id)}</ThemedText> : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

// ── One period ─────────────────────────────────────────────────────────────

export function PeriodSheet({ model, date, close, open, goTo, act, sheetKey, onSwap, coverDate, covers }: SheetProps & {
  sheetKey: string;
  onSwap: (key: string) => void;
  /** The day a one-day change would be for. */
  coverDate: string;
  covers: readonly { date: string; ownerId: string; period: number; staffName: string }[];
}) {
  const { board, words, canEdit } = model;
  const { hasAny, has } = usePermissions();
  const { ids, cls, title, when, ownerId, weekday, period } = useWhen(model, sheetKey);
  const l = board.lesson(sheetKey);
  if (!l) return null;
  // Its next day from the one on screen: a Monday period can be covered on a Monday.
  const day = addDays(coverDate, (weekday - weekdayOf(coverDate) + 7) % 7);
  const given = covers.find((x) => x.date === day && x.ownerId === ownerId && x.period === period);
  const tone = words.tone(l);
  const gap = noTeacher(l);
  const mine = Boolean(words.me && teachersOf(l).includes(words.me));
  // A lesson other classes sit in too changes for all of them at once.
  const together = [...new Set(board.members(sheetKey).flatMap((k) => board.sections(parseKey(k).ownerId)))];
  const go = (href: Href) => {
    close();
    router.push(href);
  };
  return (
    <View>
      <Top
        title={words.what(l)}
        body={`${title}. ${when}`}
        before={
          <View style={[styles.badge, { backgroundColor: tone.strong }]}>
            <ThemedText style={styles.badgeText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6}>{cls}</ThemedText>
          </View>
        }
        onClose={close}
      />
      <View style={styles.pad}>
        {gap ? (
          <View style={styles.person}>
            <View style={styles.noOne}><AppIcon name="person" size={20} color={RED} /></View>
            <ThemedText style={[styles.personName, { color: RED }]}>{c.noTeacher}</ThemedText>
          </View>
        ) : (
          teachersOf(l).map((id) => (
            <Pressable key={id} testID={`tt-open-${id}`} accessibilityRole="button" accessibilityHint={c.mine} onPress={() => goTo({ kind: "teacher", id })} style={({ pressed }) => [styles.person, pressed ? PRESSED : null]}>
              <StaffAvatar name={words.teacher(id)} />
              <View style={styles.grow}>
                <ThemedText style={styles.personName} numberOfLines={1}>{words.teacher(id)}</ThemedText>
                <Boxes boxes={dayBoxes(board, date, id, sheetKey)} />
              </View>
              <AppIcon name="chevronRight" size={20} color={colors.muted} />
            </Pressable>
          ))
        )}
      </View>
      {together.length > ids.length && canEdit ? <Note icon="classwork">{c.sitsWith(words.classes(together))}</Note> : null}
      {canEdit && given ? <Note icon="person" tint={colors.accentTint} ink={colors.accentDeep}>{c.takesIt(given.staffName, formatShortWeekday(day))}</Note> : null}
      {canEdit ? (
        <View style={styles.acts}>
          {l.staffId ? <Act testID="tt-act-cover" label={c.oneDay} icon="calendar" bg={RED_TINT} fg={RED} onPress={() => go({ pathname: "/timetable-cover", params: { date: day, away: l.staffId! } })} /> : null}
          <Act testID="tt-act-teacher" label={l.staffId ? c.changeTeacher : c.pickTeacher} icon="person" bg={BLUE_TINT} fg={BLUE} onPress={() => open({ is: "teacher", key: sheetKey, all: false })} />
          <Act testID="tt-act-swap" label={c.swap} icon="swap" bg={colors.accentTint} fg={colors.accentDeep} onPress={() => onSwap(sheetKey)} />
          <Act testID="tt-act-subject" label={c.changeSubject} icon="homework" bg={colors.area.homework.bg} fg={colors.area.homework.fg} onPress={() => open({ is: "subject", key: sheetKey })} />
          <Act low={Boolean(l.staffId)} testID="tt-act-free" label={c.makeFree} icon="close" bg="#ECEEF3" fg="#344054" onPress={() => act(setLesson(board, sheetKey, null), c.removed(words.what(l)), [sheetKey])} />
        </View>
      ) : mine ? (
        <View style={styles.acts}>
          {hasAny("attendance:read", "attendance:create") ? <Act testID="tt-act-attendance" label={c.attendance} icon="attendance" bg={colors.accentTint} fg={colors.accentDeep} onPress={() => go({ pathname: "/attendance", params: { sectionId: ids[0]! } })} /> : null}
          {l.subjectId && has("homework:create") ? (
            <Act testID="tt-act-homework" label={c.homework} icon="homework" bg={colors.area.homework.bg} fg={colors.area.homework.fg} onPress={() => go({ pathname: "/homework/give", params: { sectionId: ids[0]!, subjectId: l.subjectId! } })} />
          ) : null}
        </View>
      ) : (
        <View style={styles.openRow}>
          <Pressable testID="tt-open-class" accessibilityRole="button" onPress={() => goTo({ kind: "section", id: ids[0]! })} style={({ pressed }) => [styles.pill, pressed ? PRESSED : null]}>
            <ThemedText style={styles.pillText}>{c.openClass(title)}</ThemedText>
          </Pressable>
        </View>
      )}
      <View style={{ height: 8 }} />
    </View>
  );
}

// ── Choosing a teacher ─────────────────────────────────────────────────────

export function TeacherSheet({ model, date, close, open, act, sheetKey, all }: SheetProps & { sheetKey: string; all: boolean }) {
  const { board, words } = model;
  const { ids, cls, when, ownerId, weekday, period } = useWhen(model, sheetKey);
  const [expanded, setExpanded] = useState<string | null>(null);
  const l = board.lesson(sheetKey);
  const same = useMemo(() => sameLessons(board, sheetKey), [board, sheetKey]);
  const canAll = Boolean(l?.staffId && l.subjectId && same.length > 1);
  const whole = all && canAll;
  const list = useMemo(() => {
    if (!l) return [];
    const taken = new Set(teachersOf(l));
    const assigned = l.subjectId ? words.assigned(ids, l.subjectId) : [];
    return candidates(board, date, {
      keys: whole ? same : [sheetKey],
      staffIds: words.staffIds.filter((id) => !taken.has(id)),
      teaches: (id) => words.teachesSubject(id, l.subjectId),
      assigned: (id) => assigned.includes(id),
    });
    // `ids` is worked out from the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, date, sheetKey, whole, same, words, l]);
  if (!l) return null;
  const what = words.what(l);

  const choose = (r: Candidate) => {
    const name = words.teacher(r.staffId);
    if (whole) {
      const { doc, moved, left } = handOver(board, ownerId, l.subjectId!, l.staffId, r.staffId);
      const took = same.filter((k) => !board.busy([r.staffId], ownerId, parseKey(k).weekday, parseKey(k).period));
      act(doc, `${c.tookAll(name, moved, cls)}${left ? c.stay(left, words.first(l.staffId)) : ""}`, took);
      return;
    }
    act(setLesson(board, sheetKey, { ...l, staffId: r.staffId }), c.tookOne(name, cls, c.at(weekday, period)), [sheetKey]);
  };
  const row = (r: Candidate, i: number) => {
    const ok = r.free > 0;
    const first = words.first(r.staffId);
    const openRow = expanded === r.staffId;
    const at = r.at ? words.classes(r.at.sectionIds) : "";
    const other = r.at && teachersOf(r.at).find((id) => id !== r.staffId);
    return (
      <View key={r.staffId}>
        <Pressable
          testID={`tt-pick-${r.staffId}`}
          accessibilityRole="button"
          accessibilityState={ok ? undefined : { expanded: openRow }}
          onPress={() => {
            if (ok) return choose(r);
            void Haptics.selectionAsync();
            setExpanded(openRow ? null : r.staffId);
          }}
          style={({ pressed }) => [styles.person, i ? styles.line : null, pressed ? PRESSED : null]}
        >
          <StaffAvatar name={words.teacher(r.staffId)} style={ok ? undefined : styles.dim} />
          <View style={styles.grow}>
            <ThemedText style={styles.personName} numberOfLines={1}>{words.teacher(r.staffId)}</ThemedText>
            <ThemedText style={styles.personSub} numberOfLines={1}>
              {whole ? (r.free === same.length ? c.freeForAll(same.length) : c.freeFor(r.free, same.length)) : ok ? [c.thatDay(r.today), r.own ? c.already(cls) : words.subjectsOf(r.staffId)].filter(Boolean).join(". ") : c.withThen(at)}
            </ThemedText>
            {whole ? null : <Boxes boxes={dayBoxes(board, date, r.staffId, sheetKey)} bad={!ok} />}
          </View>
          {ok ? (
            <View style={styles.choose}><ThemedText style={styles.chooseText}>{c.choose}</ThemedText></View>
          ) : (
            <AppIcon name={openRow ? "chevronUp" : "chevronDown"} size={20} color={colors.muted} />
          )}
        </Pressable>
        {openRow && r.at ? (
          <View style={styles.more}>
            <ThemedText style={styles.moreText}>{other ? c.leavesPair(first, at, words.first(other)) : c.leaves(first, at)}</ThemedText>
            <Pressable testID={`tt-take-${r.staffId}`} accessibilityRole="button" onPress={() => act(takeFrom(board, sheetKey, r.staffId, r.at!), other ? c.movedPair(first) : c.moved(first, at), [sheetKey])} style={({ pressed }) => [styles.moreGo, pressed ? PRESSED : null]}>
              <ThemedText style={styles.moreGoText}>{c.moveAnyway(first)}</ThemedText>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  };
  const free = list.filter((r) => r.free > 0);
  const same1 = free.filter((r) => r.subject);
  const rest = free.filter((r) => !r.subject);
  const busy = whole ? [] : list.filter((r) => r.free === 0);
  return (
    <View>
      <Top title={l.staffId ? c.changeTeacher : c.pickTeacher} body={`${what}, ${/^\d/.test(cls) ? "class " : ""}${cls}. ${when}`} onClose={close} />
      {canAll ? (
        <Pieces
          value={whole ? "all" : "one"}
          options={[{ value: "one", label: c.onlyThis }, { value: "all", label: c.allIn(same.length, cls) }]}
          onChange={(v) => open({ is: "teacher", key: sheetKey, all: v === "all" })}
        />
      ) : null}
      {whole ? <Note icon="person">{c.staysNote(words.first(l.staffId))}</Note> : null}
      {l.subjectId && !same1.length ? <Note icon="person">{c.nobodyTeaches(what)}</Note> : null}
      {same1.length ? <Label hint={c.andFree}>{c.teachesIt(what)}</Label> : null}
      {same1.map(row)}
      {rest.length ? <Label hint={l.subjectId ? c.otherSubjects : undefined}>{c.freeGroup}</Label> : null}
      {rest.map(row)}
      {busy.length ? <Label>{c.busyThen}</Label> : null}
      {busy.map(row)}
    </View>
  );
}

// ── Choosing a subject ─────────────────────────────────────────────────────

export function SubjectSheet({ model, close, open, act, sheetKey }: SheetProps & { sheetKey: string }) {
  const { board, words } = model;
  const { ids, title, when, ownerId, weekday, period } = useWhen(model, sheetKey);
  const l = board.lesson(sheetKey);
  const counts = useMemo(() => new Map(subjectCounts(board, ownerId).map((s) => [s.id, s.count])), [board, ownerId]);
  const list = words.classSubjects(ids[0]!);
  const choose = (subjectId: string) => {
    if (l?.subjectId === subjectId) return close();
    // The class's own teacher of the subject, or whoever already teaches it here.
    const known = [...new Set([...words.assigned(ids, subjectId), ...board.lessonsOf(ownerId).flatMap((x) => (x.subjectId === subjectId && x.staffId ? [x.staffId] : []))])];
    const free = known.find((id) => !board.busy([id], ownerId, weekday, period)) ?? null;
    const name = words.subjectName(subjectId);
    act(
      setLesson(board, sheetKey, { subjectId, label: null, staffId: free, staff2Id: null }),
      free ? c.subjectWith(name, words.first(free)) : known[0] ? c.subjectBusy(name, words.first(known[0])) : c.subjectNobody(name),
      [sheetKey],
    );
    if (!free) open({ is: "teacher", key: sheetKey, all: false });
  };
  return (
    <View>
      <Top title={l ? c.changeSubject : c.addPeriod} body={`${title}. ${when}`} onClose={close} />
      {list.length ? null : <ThemedText style={styles.quiet}>{c.noSubjects}</ThemedText>}
      <View style={styles.subjects}>
        {list.map((s) => {
          const tone = words.tone({ subjectId: s.subjectId, label: null });
          const on = l?.subjectId === s.subjectId;
          return (
            <Pressable key={s.subjectId} testID={`tt-subject-${s.subjectId}`} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => choose(s.subjectId)} style={({ pressed }) => [styles.subject, { backgroundColor: on ? tone.strong : tone.bg }, pressed ? PRESSED : null]}>
              <ThemedText style={[styles.subjectName, { color: on ? "#FFFFFF" : tone.fg }]} numberOfLines={2}>{s.name}</ThemedText>
              <ThemedText style={[styles.subjectNum, { color: on ? "#FFFFFF" : tone.fg }]}>{c.aWeek(counts.get(s.subjectId) ?? 0)}</ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// ── Review and publish ─────────────────────────────────────────────────────

const SHOW = 3;
/** Changes listed before "Show all". */
const FOLD = 8;
const FREE_TONE: LessonTone = { bg: "#ECEEF3", fg: "#475467", strong: "#475467" };

export function ReviewSheet({ model, ids, today, minute, close, open, act }: SheetProps & { ids: { organizationId: string; schoolId: string; academicYearId: string } }) {
  const { board, words, bundle, changes, first } = model;
  const utils = trpc.useUtils();
  const days = schoolDays(board, board.from);
  const starts = startDays(today, bundle.session, days);
  // Someone is standing in front of no teacher: that change can't wait until tomorrow.
  const [pick, setPick] = useState<string>(() => {
    const urgent = first || fixesNow(board, changes, (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7, minute);
    return (urgent ? starts[0] : (starts[1] ?? starts[0]))!.date;
  });
  const [custom, setCustom] = useState(false);
  const [keep, setKeep] = useState(true);
  const [saved, setSaved] = useState<number | null>(null);
  const [stuck, setStuck] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The server checks what it has, so it must have what is on screen.
  const doc = board.doc;
  const { flush, revision } = model.save;
  useEffect(() => {
    let here = true;
    void flush().then((ok) => {
      if (!here) return;
      setStuck(!ok);
      setSaved(ok ? revision() : null);
    });
    return () => {
      here = false;
    };
    // Again after each undo in this sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);
  const check = trpc.timetable.publishCheck.useQuery({ ...ids, effectiveFrom: pick }, { enabled: saved !== null, staleTime: 0, gcTime: 0, retry: false });
  const { refetch } = check;
  useEffect(() => {
    if (saved !== null) void refetch();
  }, [saved, refetch]);
  const publish = trpc.timetable.publish.useMutation({ retry: false });
  const got = check.isFetching || saved === null ? undefined : check.data;
  const clashes = useMemo(() => board.clashes(), [board]);
  const unstaffed = useMemo(() => board.placed(board.from).filter(noTeacher).length, [board]);
  const blocked = clashes.length > 0 || (got?.blockers.length ?? 0) > 0;

  const submit = async () => {
    setProblem(null);
    try {
      await publish.mutateAsync({ ...ids, revision: revision(), effectiveFrom: pick, endAssignmentIds: keep ? [] : (got?.left ?? []).map((x) => x.assignmentId) });
    } catch (cause) {
      setProblem(errorMessage(cause));
      void refetch();
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    open({ is: "done", date: pick, first, now: pick <= today });
    void utils.assignment.invalidate();
    // When teachers are due can come from the timetable.
    void utils.staffAttendance.invalidate();
    await model.reload();
  };

  const early = changes.filter((x) => x.earlier);
  const other = [
    ...model.together.map((g) => ({ id: g.id, label: words.classes(g.sectionIds), top: c.together, body: c.togetherUntil(formatShortWeekday(g.to)) })),
    ...(model.timingsChanged ? [{ id: "timings", label: null, top: c.timingsChanged, body: c.timingsChangedBody }] : []),
  ];
  const mine = changes.filter((x) => !x.earlier);
  const undo = (x: Change) => {
    void Haptics.selectionAsync();
    model.apply(revert(board, model.base, x.keys));
    if (model.count === 1) close();
  };
  const custom0 = !starts.some((s) => s.date === pick) || custom;
  const facts = <T,>(list: readonly T[], one: (x: T) => ReactNode) => (
    <>
      {list.slice(0, SHOW).map(one)}
      {list.length > SHOW ? <ThemedText style={styles.noteLine}>{`\n${c.more(list.length - SHOW)}`}</ThemedText> : null}
    </>
  );
  return (
    <View>
      <Top title={first ? c.reviewFirst : c.changes(model.count)} body={first ? c.reviewFirstBody : model.count === 1 ? c.reviewOne : c.reviewMany} onClose={close} />
      {early.length || other.length ? <Label hint={c.earlierHint}>{c.earlier}</Label> : null}
      {other.length ? (
        <View style={styles.changes}>
          {other.map((x, i) => (
            <View key={x.id} style={[styles.change, i ? styles.changeLine : null]}>
              <View style={[styles.tile, { backgroundColor: INDIGO_TINT }]}>
                {x.label ? <ThemedText style={[styles.tileText, { color: INDIGO }]} numberOfLines={2}>{x.label}</ThemedText> : <AppIcon name="clock" size={20} color={INDIGO} />}
              </View>
              <View style={styles.grow}>
                <ThemedText style={styles.changeNow}>{x.top}</ThemedText>
                <ThemedText style={styles.changeTop}>{x.body}</ThemedText>
              </View>
            </View>
          ))}
        </View>
      ) : null}
      {early.length ? <Changes model={model} list={early} onUndo={undo} /> : null}
      {mine.length && (early.length || other.length) ? <Label>{c.here}</Label> : null}
      {mine.length ? <Changes model={model} list={mine} onUndo={undo} /> : null}

      {clashes.length ? (
        <>
          <Label>{c.clashes(clashes.length)}</Label>
          <View style={styles.changes}>
            {clashes.slice(0, 6).map((x, i) => (
              <Pressable key={`${x.first.key}${x.second.key}${i}`} testID={`tt-clash-${i}`} accessibilityRole="button" onPress={() => open({ is: "period", key: x.second.key })} style={({ pressed }) => [styles.change, i ? styles.changeLine : null, pressed ? PRESSED : null]}>
                <View style={[styles.tile, { backgroundColor: RED_TINT }]}><AppIcon name="warning" size={18} color={RED} /></View>
                <ThemedText style={[styles.grow, styles.moreText]}>{c.clash(words.teacher(x.staffId), words.classes(x.first.sectionIds), words.classes(x.second.sectionIds), c.at(x.first.weekday, x.first.period))}</ThemedText>
                <AppIcon name="chevronRight" size={18} color={colors.muted} />
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
      {(got?.blockers ?? []).map((b) => <Note key={b} icon="warning" tint={RED_TINT} ink={RED}>{b}</Note>)}
      {!clashes.length && unstaffed ? <Note icon="person" tint={RED_TINT} ink={RED}>{c.unstaffed(unstaffed)}</Note> : null}
      {got?.add.length ? (
        <Note icon="edit">
          {facts(got.add, (x) => (
            <ThemedText key={`${x.staffId}${x.sectionId}${x.subjectId}`} style={styles.noteLine}>
              {got.add.indexOf(x) ? "\n" : ""}
              <ThemedText style={styles.noteStrong}>{words.teacher(x.staffId)}</ThemedText>
              {c.gain(words.subjectName(x.subjectId), words.section(x.sectionId))}
            </ThemedText>
          ))}
        </Note>
      ) : null}
      {got?.left.length ? (
        <Note icon="person" tint={colors.canvas} ink={colors.ink} right={<Switch testID="tt-keep" value={keep} onValueChange={setKeep} accessibilityLabel={c.keepAccess} />}>
          {facts(got.left, (x) => (
            <ThemedText key={x.assignmentId} style={[styles.noteLine, { color: colors.ink }]}>
              {got.left.indexOf(x) ? "\n" : ""}
              <ThemedText style={[styles.noteStrong, { color: colors.ink }]}>{words.teacher(x.staffId)}</ThemedText>
              {c.lost(words.section(x.sectionId))}
            </ThemedText>
          ))}
          <ThemedText style={[styles.noteLine, { color: colors.muted }]}>{`\n${c.keepAccess}`}</ThemedText>
        </Note>
      ) : null}
      {got?.dueChanges.length ? (
        <Note icon="clock" tint={colors.canvas} ink={colors.ink}>
          <ThemedText style={[styles.noteStrong, { color: colors.ink }]}>{c.dueChanges(got.dueChanges.length)}</ThemedText>
          <ThemedText style={[styles.noteLine, { color: colors.ink }]}>{`\n${dueLines(got.dueChanges).join("\n")}`}</ThemedText>
        </Note>
      ) : null}
      {bundle.upcoming[0] ? <Note icon="calendar" tint={INDIGO_TINT} ink="#3730A3">{c.waiting(formatShortWeekday(bundle.upcoming[0].effectiveFrom))}</Note> : null}

      <Label>{c.startsFrom}</Label>
      <Pieces
        value={custom0 ? "pick" : pick}
        options={[...starts.map((s) => ({ value: s.date, label: s.kind === "today" ? c.today : s.kind === "tomorrow" ? c.tomorrow : formatShortWeekday(s.date) })), { value: "pick", label: c.pickDate }]}
        onChange={(v) => {
          setCustom(v === "pick");
          if (v !== "pick") setPick(v);
        }}
      />
      {custom0 ? (
        <View style={styles.dateBox}>
          <DateField label={c.startsFrom} value={pick} onChange={setPick} minimumDate={today > bundle.session.startDate ? today : bundle.session.startDate} maximumDate={bundle.session.endDate} testID="tt-date" />
        </View>
      ) : null}
      {stuck || problem || check.error ? <Note icon="warning" tint={RED_TINT} ink={RED}>{stuck ? c.saveFirst : (problem ?? errorMessage(check.error))}</Note> : null}
      <Pressable
        testID="tt-publish"
        accessibilityRole="button"
        accessibilityState={{ disabled: !got || blocked || publish.isPending, busy: publish.isPending }}
        disabled={!got || blocked || publish.isPending}
        onPress={() => void submit()}
        style={({ pressed }) => [styles.cta, blocked ? styles.ctaOff : null, pressed ? PRESSED : null]}
      >
        {publish.isPending || (!got && !stuck && !check.error) ? <ActivityIndicator color="#FFFFFF" /> : <ThemedText style={styles.ctaText}>{pick <= today ? c.publishNow : c.publishFrom(formatShortWeekday(pick))}</ThemedText>}
      </Pressable>
    </View>
  );
}

function Changes({ model, list, onUndo }: { model: Model; list: readonly Change[]; onUndo: (x: Change) => void }) {
  const { board, words } = model;
  const [all, setAll] = useState(false);
  const say = (l: Change["before"]) => (l ? [words.what(l), noTeacher(l) ? c.noTeacher.toLowerCase() : words.staff(l)].filter(Boolean).join(", ") : c.free);
  const who = (l: Change["before"]) => (l ? words.staff(l) || c.noTeacher : c.free);
  return (
    <View style={styles.changes}>
      {(all ? list : list.slice(0, FOLD)).map((x, i) => {
        const cls = words.classes([...new Set(x.ownerIds.flatMap((o) => board.sections(o)))]);
        const [a, b] = x.keys.map(parseKey);
        const tone = x.after ? words.tone(x.after) : FREE_TONE;
        const cells = new Set(x.keys.map((k) => k.slice(k.indexOf("|")))).size;
        const top =
          x.kind === "grid"
            ? c.firstGrid
            : x.kind === "swap"
            ? `${c.at(a!.weekday, a!.period)} and ${c.at(b!.weekday, b!.period)}`
            : cells > 1
              ? c.manyPeriods(words.what(x.after!), cells)
              : `${c.dayPeriod(a!.weekday, a!.period)}${x.kind === "teacher" ? `, ${words.what(x.after!)}` : ""}`;
        return (
          <View key={x.id} style={[styles.change, i ? styles.changeLine : null]}>
            <View style={[styles.tile, { backgroundColor: tone.bg }]}>
              <ThemedText style={[styles.tileText, { color: tone.fg }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6}>{cls}</ThemedText>
            </View>
            <View style={styles.grow}>
              <ThemedText style={styles.changeTop} numberOfLines={1}>{top}</ThemedText>
              {x.kind === "grid" ? (
                <ThemedText style={styles.changeNow}>{c.newPeriods(x.keys.length)}</ThemedText>
              ) : x.kind === "swap" ? (
                <ThemedText style={styles.changeNow} numberOfLines={2}>{c.swappedWith(x.after ? words.what(x.after) : c.free)} {x.before ? words.what(x.before) : c.free}</ThemedText>
              ) : (
                <>
                  <ThemedText style={styles.changeNow} numberOfLines={1}>{x.kind === "teacher" ? who(x.after) : say(x.after)}</ThemedText>
                  <ThemedText style={styles.changeWas} numberOfLines={1}>{x.kind === "teacher" ? who(x.before) : say(x.before)}</ThemedText>
                </>
              )}
            </View>
            <Pressable testID={`tt-undo-${i}`} accessibilityRole="button" accessibilityLabel={c.undoChange} onPress={() => onUndo(x)} style={styles.close}>
              <AppIcon name="resubmit" size={20} color={colors.muted} />
            </Pressable>
          </View>
        );
      })}
      {!all && list.length > FOLD ? (
        <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={[styles.showAll, styles.changeLine]}>
          <ThemedText style={styles.pillText}>{c.showAll(list.length)}</ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function DoneSheet({ date, now, first, close }: { date: string; now: boolean; first: boolean; close: () => void }) {
  return (
    <View style={styles.done}>
      <Animated.View entering={ZoomIn.springify().damping(12)} style={styles.doneMark}>
        <AppIcon name="check" size={42} color="#FFFFFF" />
      </Animated.View>
      <ThemedText style={styles.doneTitle} accessibilityRole="header">{c.published}</ThemedText>
      <ThemedText style={styles.doneText}>{now ? c.publishedNow : first ? c.publishedFirstLater(formatShortWeekday(date)) : c.publishedLater(formatShortWeekday(date))}</ThemedText>
      <Pressable testID="tt-done" accessibilityRole="button" onPress={close} style={({ pressed }) => [styles.cta, styles.doneCta, pressed ? PRESSED : null]}>
        <ThemedText style={styles.ctaText}>{c.done}</ThemedText>
      </Pressable>
    </View>
  );
}

const semibold = { fontFamily: fontFamily.semibold };
const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  white: { color: "#FFFFFF" },
  dim: { opacity: 0.5 },
  pad: { paddingTop: 8 },
  top: { flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 20, paddingRight: 12 },
  title: { fontSize: 23, lineHeight: 28, letterSpacing: -0.4, fontFamily: fontFamily.bold },
  body: { fontSize: 14, lineHeight: 19, color: colors.muted, marginTop: 2 },
  close: { width: 44, height: 44, borderRadius: 99, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 14, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 4, ...semibold },
  labelHint: { fontSize: 14, color: colors.muted, fontFamily: fontFamily.regular },
  quiet: { marginHorizontal: 20, marginVertical: 12, color: colors.muted, fontSize: 15 },
  note: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 20, marginTop: 12, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14 },
  noteText: { flex: 1, fontSize: 14, lineHeight: 20 },
  noteLine: { fontSize: 14, lineHeight: 20, color: "#1B4F9C" },
  noteStrong: { fontSize: 14, lineHeight: 20, color: "#1B4F9C", ...semibold },
  pieces: { flexDirection: "row", marginHorizontal: 20, marginTop: 12, backgroundColor: colors.field, borderRadius: 99, padding: 3 },
  piece: { flex: 1, height: 42, borderRadius: 99, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  pieceOn: { backgroundColor: colors.surface, boxShadow: "0 1px 3px rgba(16, 24, 40, 0.14)" },
  pieceText: { fontSize: 14, color: colors.muted, ...semibold },
  pieceTextOn: { color: colors.ink },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 20, paddingTop: 14 },
  act: { flexGrow: 1, flexBasis: "45%", minHeight: 88, borderRadius: 18, paddingVertical: 13, paddingHorizontal: 14, justifyContent: "space-between", gap: 10 },
  actLow: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "flex-start" },
  actText: { fontSize: 15, flexShrink: 1, ...semibold },
  boxes: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 5 },
  box: { width: 14, height: 6, borderRadius: 2 },
  boxRing: { borderWidth: 1.5, borderRadius: 4, padding: 1.5 },
  boxIn: { width: 12, height: 5, borderRadius: 1.5 },
  classRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 5 },
  className: { width: 82, fontSize: 15, ...semibold },
  chips: { flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { minWidth: 48, height: 46, borderRadius: 14, paddingHorizontal: 13, backgroundColor: colors.field, alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: colors.ink },
  chipText: { fontSize: 15, ...semibold },
  search: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 20, marginVertical: 6, height: 46, borderRadius: 14, paddingHorizontal: 14, backgroundColor: colors.input, borderWidth: 1, borderColor: colors.inputLine },
  searchInput: { flex: 1, fontSize: 15, fontFamily: fontFamily.medium, color: colors.ink, height: 44 },
  person: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 9, minHeight: 62 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(16, 24, 40, 0.14)" },
  personName: { fontSize: 16, lineHeight: 21, letterSpacing: -0.2, ...semibold },
  personSub: { fontSize: 13, lineHeight: 17, color: colors.muted },
  noOne: { width: 40, height: 40, borderRadius: 99, alignItems: "center", justifyContent: "center", backgroundColor: RED_TINT },
  badge: { width: 52, height: 52, borderRadius: 15, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  badgeText: { color: "#FFFFFF", fontSize: 17, textAlign: "center", ...semibold },
  openRow: { flexDirection: "row", paddingHorizontal: 20, paddingTop: 10 },
  pill: { height: 44, borderRadius: 99, paddingHorizontal: 18, backgroundColor: colors.field, justifyContent: "center" },
  pillText: { fontSize: 15, ...semibold },
  choose: { height: 36, borderRadius: 99, paddingHorizontal: 14, justifyContent: "center", backgroundColor: colors.accentTint },
  chooseText: { fontSize: 14, color: colors.accentDeep, ...semibold },
  more: { marginLeft: 72, marginRight: 20, marginBottom: 10, padding: 14, borderRadius: 14, backgroundColor: colors.canvas, alignItems: "flex-start", gap: 10 },
  moreText: { fontSize: 14, lineHeight: 20 },
  moreGo: { height: 40, borderRadius: 99, paddingHorizontal: 16, justifyContent: "center", backgroundColor: colors.ink },
  moreGoText: { color: "#FFFFFF", fontSize: 14, ...semibold },
  subjects: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 20, paddingTop: 14 },
  subject: { width: "31.5%", minHeight: 74, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 10, justifyContent: "space-between" },
  subjectName: { fontSize: 14, lineHeight: 18, letterSpacing: -0.2, ...semibold },
  subjectNum: { fontSize: 13, opacity: 0.9 },
  changes: { marginHorizontal: 20, marginTop: 10, borderRadius: 18, backgroundColor: colors.canvas, overflow: "hidden" },
  change: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 66, paddingVertical: 9, paddingLeft: 12, paddingRight: 4 },
  changeLine: { borderTopWidth: 1, borderTopColor: colors.hairline },
  changeTop: { fontSize: 13, color: colors.muted },
  changeNow: { fontSize: 15, lineHeight: 20, ...semibold },
  changeWas: { fontSize: 13, color: colors.muted, textDecorationLine: "line-through" },
  tile: { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
  tileText: { fontSize: 14, textAlign: "center", ...semibold },
  showAll: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  dateBox: { marginHorizontal: 20, marginTop: 12 },
  cta: { marginTop: 18, marginHorizontal: 20, height: 56, borderRadius: 99, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  ctaOff: { backgroundColor: "#98A2B3" },
  ctaText: { color: "#FFFFFF", fontSize: 16, ...semibold },
  done: { alignItems: "center", paddingTop: 22 },
  doneMark: { width: 76, height: 76, borderRadius: 99, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  doneTitle: { fontSize: 24, lineHeight: 30, letterSpacing: -0.4, fontFamily: fontFamily.bold, marginTop: 16 },
  doneText: { fontSize: 15, lineHeight: 21, color: colors.muted, textAlign: "center", marginTop: 4, marginHorizontal: 32 },
  doneCta: { alignSelf: "stretch" },
});
