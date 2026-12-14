import { useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import type { AppIconName } from "../../components/app-icon";
import { DateTimePicker } from "../../components/date-time-picker";
import { Notice } from "../../components/notice";
import { Switch } from "../../components/switch";
import { ThemedText } from "../../components/themed-text";
import { dayMonth, monthDay, weekdayDayMonth, type DuesDayChoice } from "../../lib/admit-print";
import type { AdmitDuesChoice } from "../../lib/admit-print-prefs";
import { toFriendlyError } from "../../lib/errors";
import { isoToLocalDate, localDateToIso } from "../../lib/format";
import { formatMoney } from "../../lib/money";
import { printCopy as c } from "../../lib/print-copy";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { Avatar, DuePill, Sheet, SheetLabel, SheetTitle, Stripes, ink } from "./parts";

const amb = colors.tone.caution;

export type Who = "everyone" | "clear" | "dues" | "selected";

// ---- the five pictures of the paper --------------------------------------------

const DUES_ORDER: AdmitDuesChoice[] = ["card_notice", "amount", "card", "notice", "hold"];
const DUES_LABEL: Record<AdmitDuesChoice, string> = {
  card_notice: c.dues.cardNotice,
  amount: c.dues.amount,
  card: c.dues.card,
  notice: c.dues.notice,
  hold: c.dues.hold,
};
const DUES_NOTE: Record<AdmitDuesChoice, string[]> = {
  card_notice: c.dues.noteCardNotice,
  amount: c.dues.noteAmount,
  card: c.dues.noteCard,
  notice: c.dues.noteNotice,
  hold: c.dues.noteHold,
};

function Lines({ short = false }: { short?: boolean }) {
  return (
    <>
      <View style={s.ln} />
      <View style={[s.ln, short ? s.lnShort : s.lnShort]} />
    </>
  );
}

function PaperThumb({ kind }: { kind: AdmitDuesChoice }) {
  if (kind === "hold") {
    return (
      <View style={[s.thumb, s.thumbHeld]}>
        <View style={StyleSheet.absoluteFill}>
          <Stripes color="#FFFFFF" light="#F2F4F7" />
        </View>
        <AppIcon name="lock" size={15} color={colors.chevron} />
      </View>
    );
  }
  const top =
    kind === "notice" ? (
      <View style={[s.th, s.thNotice]}>
        <Lines />
      </View>
    ) : (
      <View style={s.th}>
        <View style={s.ln} />
        {kind === "amount" ? <View style={s.band} /> : null}
        <View style={[s.ln, s.lnShort]} />
      </View>
    );
  const bottom =
    kind === "card_notice" ? (
      <View style={[s.th, s.thNotice]}>
        <Lines />
      </View>
    ) : (
      <View style={[s.th, s.thBlank]} />
    );
  return (
    <View style={s.thumb}>
      {top}
      {bottom}
    </View>
  );
}

export function DuesPictures({
  options,
  value,
  onChange,
}: {
  options: AdmitDuesChoice[];
  value: AdmitDuesChoice | null;
  onChange: (next: AdmitDuesChoice) => void;
}) {
  return (
    <View style={s.dg}>
      {DUES_ORDER.filter((kind) => options.includes(kind)).map((kind) => {
        const on = kind === value;
        return (
          <Pressable
            key={kind}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={DUES_LABEL[kind]}
            onPress={() => onChange(kind)}
            style={[s.dt5, on ? s.dt5On : null]}
            testID={`print-dues-${kind}`}
          >
            <PaperThumb kind={kind} />
            <ThemedText style={[s.dt5Text, on ? { color: amb.fg } : null]} maxFontSizeMultiplier={1.15} numberOfLines={2}>
              {DUES_LABEL[kind]}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---- the Print sheet --------------------------------------------------------------

export function PrintAdmitSheet({
  sub,
  counts,
  fees,
  who,
  onWho,
  dues,
  onDues,
  alsoNotices,
  onAlsoNotices,
  layout,
  onLayout,
  timetable,
  onTimetable,
  paperCount,
  plan,
  busy,
  error,
  onPrint,
  onShare,
  onClose,
}: {
  sub: string;
  counts: { everyone: number; clear: number; dues: number; selected: number };
  fees: "amounts" | "flag" | "none";
  who: Who;
  onWho: (next: Who) => void;
  dues: AdmitDuesChoice;
  onDues: (next: AdmitDuesChoice) => void;
  alsoNotices: boolean;
  onAlsoNotices: (next: boolean) => void;
  layout: "two" | "one";
  onLayout: (next: "two" | "one") => void;
  timetable: boolean;
  onTimetable: (next: boolean) => void;
  paperCount: number;
  plan: { cards: number; notices: number; held: number; sheets: number; pieces: number };
  busy: "print" | "share" | null;
  error: unknown;
  onPrint: () => void;
  onShare: () => void;
  onClose: () => void;
}) {
  const tiles: { key: Who; count: number; label: string; dot?: string }[] = [
    { key: "everyone", count: counts.everyone, label: c.sheet.everyone },
    ...(fees === "none"
      ? []
      : [
          { key: "clear" as const, count: counts.clear, label: c.sheet.clearOnly, dot: colors.accent },
          { key: "dues" as const, count: counts.dues, label: c.sheet.duesOnly, dot: amb.fg },
        ]),
    ...(counts.selected > 0 ? [{ key: "selected" as const, count: counts.selected, label: c.sheet.selected }] : []),
  ];
  const duesIn = who === "clear" ? 0 : counts.dues;
  const options: AdmitDuesChoice[] = fees === "amounts" ? DUES_ORDER : ["card", "hold"];
  const note = DUES_NOTE[dues];
  const right =
    who === "clear" && alsoNotices
      ? c.sheet.noticesLast
      : plan.held > 0
        ? c.sheet.held(plan.held)
        : c.sheet.oneSide;

  return (
    <Sheet onClose={onClose} testID="print-sheet">
      <SheetTitle title={c.sheet.title} sub={sub} />

      <SheetLabel text={c.sheet.who} />
      <View style={[s.who, tiles.length === 4 ? s.who4 : null]}>
        {tiles.map((tile) => {
          const on = tile.key === who;
          return (
            <Pressable
              key={tile.key}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${tile.label}, ${tile.count}`}
              onPress={() => onWho(tile.key)}
              style={[s.wt, tiles.length === 4 ? s.wt4 : s.wt3, on ? s.wtOn : null]}
              testID={`print-who-${tile.key}`}
            >
              <ThemedText style={[s.wtNum, on ? s.onInk : null]} maxFontSizeMultiplier={1.2}>
                {tile.count}
              </ThemedText>
              <View style={s.wtLabel}>
                {tile.dot ? <View style={[s.dot, { backgroundColor: on && tile.key === "clear" ? "#7BE0A8" : tile.dot }]} /> : null}
                <ThemedText style={[s.wtText, on ? s.onInk : null]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                  {tile.label}
                </ThemedText>
              </View>
              {on ? (
                <View style={s.wtTick}>
                  <AppIcon name="check" size={11} color={ink} />
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      {who === "clear" && counts.dues > 0 && fees === "amounts" ? (
        <>
          <SheetLabel text="The" em={c.sheet.heldBack(counts.dues)} />
          <View style={s.trow}>
            <View style={s.grow}>
              <ThemedText style={s.trowB}>{c.sheet.alsoNotices}</ThemedText>
              <ThemedText style={s.trowM}>{c.sheet.alsoNoticesMeta}</ThemedText>
            </View>
            <Switch
              value={alsoNotices}
              onValueChange={onAlsoNotices}
              trackColor={{ false: colors.grabber, true: colors.accent }}
              thumbColor={colors.surface}
              testID="print-also-notices"
            />
          </View>
        </>
      ) : null}

      {who !== "clear" && duesIn > 0 && fees !== "none" ? (
        <>
          <SheetLabel text={c.sheet.forDues} em={c.sheet.withDues(duesIn)} />
          <DuesPictures options={options} value={dues} onChange={onDues} />
          <View style={s.dnote}>
            <ThemedText style={s.dnoteText}>
              <ThemedText style={[s.dnoteText, s.bold]}>{note[0]}</ThemedText> {note[1]}
            </ThemedText>
          </View>
        </>
      ) : null}

      <SheetLabel text={c.sheet.paper} />
      <View style={s.segp} accessibilityRole="radiogroup">
        {(["two", "one"] as const).map((key) => (
          <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityState={{ selected: layout === key }}
            onPress={() => onLayout(key)}
            style={[s.segpItem, layout === key ? s.segpOn : null]}
            testID={`print-layout-${key}`}
          >
            <ThemedText style={[s.segpText, layout === key ? { color: ink } : null]} maxFontSizeMultiplier={1.2}>
              {key === "two" ? c.sheet.two : c.sheet.one}
            </ThemedText>
          </Pressable>
        ))}
      </View>
      <View style={s.swr}>
        <View style={s.grow}>
          <ThemedText style={s.swrB}>{c.sheet.timetable}</ThemedText>
          <ThemedText style={s.swrM}>{timetable ? c.sheet.timetableMeta(paperCount) : c.sheet.timetableOff}</ThemedText>
        </View>
        <Switch
          value={timetable}
          onValueChange={onTimetable}
          trackColor={{ false: colors.grabber, true: colors.accent }}
          thumbColor={colors.surface}
          testID="print-timetable"
        />
      </View>

      <View style={s.out}>
        <ThemedText style={s.outText}>
          <ThemedText style={[s.outText, s.bold]}>{c.sheet.cards(plan.cards)}</ThemedText>
          {plan.notices > 0 ? (
            <>
              {" + "}
              <ThemedText style={[s.outText, s.bold, { color: amb.fg }]}>{c.sheet.notices(plan.notices)}</ThemedText>
            </>
          ) : null}
        </ThemedText>
        <View style={s.sheets}>
          <ThemedText style={s.sheetsB}>{c.sheet.sheets(plan.sheets)}</ThemedText>
          <ThemedText style={s.sheetsM}>{right}</ThemedText>
        </View>
      </View>

      {error ? <Notice tone="critical" message={toFriendlyError(error).message} testID="print-sheet-error" /> : null}

      <View style={s.btns}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={c.sheet.share}
          disabled={busy !== null || plan.pieces === 0}
          onPress={onShare}
          style={({ pressed }) => [s.share, pressed ? s.pressed : null]}
          testID="print-share"
        >
          {busy === "share" ? <ActivityIndicator color={ink} /> : <AppIcon name="share" size={20} color={ink} />}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={busy !== null || plan.pieces === 0}
          onPress={onPrint}
          style={({ pressed }) => [s.print, plan.pieces === 0 ? s.printOff : null, pressed ? s.pressedDark : null]}
          testID="print-go"
        >
          {busy === "print" ? (
            <ActivityIndicator color={colors.onAccent} />
          ) : (
            <>
              <AppIcon name="print" size={20} color={colors.onAccent} />
              <ThemedText style={s.printText}>{plan.pieces === 0 ? c.sheet.nothing : c.sheet.print}</ThemedText>
            </>
          )}
        </Pressable>
      </View>
    </Sheet>
  );
}

// ---- count dues up to ----------------------------------------------------------------

export function DuesDaySheet({
  choice,
  examStart,
  today,
  counts,
  onChoose,
  onClose,
}: {
  choice: DuesDayChoice;
  examStart: string;
  today: string;
  counts: { exam: { n: number; total: string } | null; today: { n: number; total: string } | null };
  onChoose: (next: DuesDayChoice) => void;
  onClose: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const options: { key: DuesDayChoice["kind"]; title: string; meta: string; count: { n: number; total: string } | null }[] = [
    { key: "exam", title: c.date.examStarts, meta: c.date.examStartsMeta(weekdayDayMonth(examStart)), count: counts.exam },
    { key: "today", title: c.date.today, meta: c.date.todayMeta(weekdayDayMonth(today)), count: counts.today },
    {
      key: "date",
      title: c.date.other,
      meta: choice.kind === "date" ? weekdayDayMonth(choice.date) : c.date.otherMeta,
      count: null,
    },
  ];
  return (
    <Sheet onClose={onClose} testID="print-date-sheet">
      <SheetTitle title={c.date.title} sub={c.date.sub} />
      <View style={{ marginTop: spacing.md }}>
        {options.map((option) => {
          const on = option.key === choice.kind;
          return (
            <Pressable
              key={option.key}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => {
                if (option.key === "date") setPicking(true);
                else onChoose(option.key === "today" ? { kind: "today" } : { kind: "exam" });
              }}
              style={[s.dopt, on ? s.doptOn : null]}
              testID={`print-date-${option.key}`}
            >
              <View style={[s.radio, on ? s.radioOn : null]} />
              <View style={s.grow}>
                <ThemedText style={s.doptB}>{option.title}</ThemedText>
                <ThemedText style={s.doptM}>{option.meta}</ThemedText>
              </View>
              {option.key === "date" ? (
                <AppIcon name="calendar" size={20} color={colors.chevron} />
              ) : option.count ? (
                <View style={s.dn}>
                  <ThemedText style={s.dnB}>{option.count.n}</ThemedText>
                  <ThemedText style={s.dnM}>{formatMoney(option.count.total)}</ThemedText>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <View style={[s.dnote, s.dnoteGreen]}>
        <ThemedText style={[s.dnoteText, { color: colors.accentDeep }]}>{c.date.note}</ThemedText>
      </View>
      {picking ? (
        <DateTimePicker
          value={isoToLocalDate(choice.kind === "date" ? choice.date : today) ?? new Date()}
          mode="date"
          presentation={Platform.OS === "android" ? "dialog" : undefined}
          display={Platform.OS === "ios" ? "inline" : undefined}
          accentColor={colors.accent}
          onValueChange={(_event, date) => {
            setPicking(false);
            onChoose({ kind: "date", date: localDateToIso(date) });
          }}
          onDismiss={() => setPicking(false)}
        />
      ) : null}
    </Sheet>
  );
}

// ---- one student with dues ---------------------------------------------------------

export function StudentDuesSheet({
  name,
  meta,
  photo,
  roll,
  due,
  asOf,
  today,
  lines,
  canCollect,
  options,
  busy,
  error,
  onCollect,
  onPrint,
  onClose,
}: {
  name: string;
  meta: string;
  photo: { id: string; url: string } | null;
  roll: string | null;
  due: string | null;
  asOf: string;
  today: string;
  lines: { label: string; dueDate: string | null; amount: string }[] | null;
  canCollect: boolean;
  options: AdmitDuesChoice[];
  busy: boolean;
  error: unknown;
  onCollect: () => void;
  onPrint: (kind: AdmitDuesChoice) => void;
  onClose: () => void;
}) {
  return (
    <Sheet onClose={onClose} testID="print-student-sheet">
      <View style={s.who1}>
        <Avatar name={name} photo={photo} roll={roll} size={42} />
        <View style={s.grow}>
          <ThemedText style={s.who1Name} numberOfLines={1}>
            {name}
          </ThemedText>
          <ThemedText style={s.doptM} numberOfLines={1}>
            {meta}
          </ThemedText>
        </View>
        {due ? <DuePill label={c.student.due(due)} /> : <DuePill label={c.list.dues} />}
      </View>
      {lines && due ? (
        <View style={s.brk}>
          {lines.map((line, index) => (
            <View key={`${line.label}-${index}`} style={[s.brkRow, index > 0 ? s.brkRule : null]}>
              <ThemedText style={s.brkText} numberOfLines={1}>
                {line.label}
                {line.dueDate && line.dueDate > today ? (
                  <ThemedText style={[s.brkText, { color: colors.muted }]}>{` · ${c.student.dueOn(dayMonth(line.dueDate))}`}</ThemedText>
                ) : null}
              </ThemedText>
              <ThemedText style={[s.brkText, s.bold]}>{formatMoney(line.amount)}</ThemedText>
            </View>
          ))}
          <View style={[s.brkRow, s.brkRule]}>
            <ThemedText style={[s.brkText, s.bold]}>{c.student.dueAsOf(dayMonth(asOf))}</ThemedText>
            <ThemedText style={[s.brkText, s.bold]}>{formatMoney(due)}</ThemedText>
          </View>
        </View>
      ) : null}
      {canCollect && due ? (
        <Pressable accessibilityRole="button" onPress={onCollect} style={({ pressed }) => [s.act, pressed ? s.pressed : null]} testID="print-student-collect">
          <View style={[s.actIc, { backgroundColor: colors.accentTint }]}>
            <AppIcon name="fees" size={20} color={colors.accentDeep} />
          </View>
          <View style={s.grow}>
            <ThemedText style={s.doptB}>{c.student.collect(due)}</ThemedText>
            <ThemedText style={s.doptM}>{c.student.collectMeta}</ThemedText>
          </View>
          <AppIcon name="chevronRight" size={20} color={colors.chevron} />
        </Pressable>
      ) : null}
      <SheetLabel text={c.student.orPrint} />
      <DuesPictures options={options} value={null} onChange={(kind) => (busy ? undefined : onPrint(kind))} />
      {error ? <Notice tone="critical" message={toFriendlyError(error).message} testID="print-student-error" /> : null}
    </Sheet>
  );
}

// ---- what to print -------------------------------------------------------------------------

export type DocRow = {
  key: string;
  label: string;
  meta: string;
  icon: AppIconName;
  hue: { fg: string; bg: string };
  group: "students" | "fees";
  later?: boolean;
  onPress?: () => void;
};

export function DocSheet({ rows, current, onClose }: { rows: DocRow[]; current: string; onClose: () => void }) {
  const groups: { key: DocRow["group"]; label: string }[] = [
    { key: "students", label: c.docs.students },
    { key: "fees", label: c.docs.fees },
  ];
  return (
    <Sheet onClose={onClose} testID="print-doc-sheet">
      <SheetTitle title={c.docs.sheetTitle} />
      {groups.map((group) => {
        const items = rows.filter((row) => row.group === group.key);
        if (items.length === 0) return null;
        return (
          <View key={group.key}>
            <ThemedText style={s.glbl}>{group.label}</ThemedText>
            {items.map((row, index) => {
              const on = row.key === current;
              return (
                <Pressable
                  key={row.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on, disabled: Boolean(row.later) }}
                  disabled={row.later}
                  onPress={row.onPress}
                  style={({ pressed }) => [
                    s.dt,
                    index > 0 && !on && items[index - 1]?.key !== current ? s.dtRule : null,
                    on ? s.dtOn : null,
                    row.later ? s.dtLater : null,
                    pressed ? s.pressed : null,
                  ]}
                  testID={`print-doc-${row.key}`}
                >
                  <View style={[s.dtIc, { backgroundColor: row.hue.bg }]}>
                    <AppIcon name={row.icon} size={22} color={row.hue.fg} />
                  </View>
                  <View style={s.grow}>
                    <ThemedText style={s.dtB}>{row.label}</ThemedText>
                    <ThemedText style={s.doptM}>{row.meta}</ThemedText>
                  </View>
                  {on ? (
                    <View style={s.okIc}>
                      <AppIcon name="check" size={13} color={colors.onAccent} />
                    </View>
                  ) : row.later ? (
                    <View style={s.tag}>
                      <ThemedText style={s.tagText}>{c.docs.later}</ThemedText>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        );
      })}
    </Sheet>
  );
}

// ---- which exam ---------------------------------------------------------------------------

export type ExamOption = { id: string; name: string; meta: string; firstDate: string | null; live: boolean; dim: boolean; warn?: string | null };

export function ExamSheet({
  session,
  ahead,
  held,
  current,
  onPick,
  onClose,
}: {
  session: string;
  ahead: ExamOption[];
  held: ExamOption[];
  current: string | null;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const row = (exam: ExamOption, index: number, list: ExamOption[]) => {
    const on = exam.id === current;
    const tile = monthDay(exam.firstDate);
    return (
      <Pressable
        key={exam.id}
        accessibilityRole="button"
        accessibilityState={{ selected: on, disabled: exam.dim }}
        disabled={exam.dim}
        onPress={() => onPick(exam.id)}
        style={({ pressed }) => [
          s.xe,
          index > 0 && !on && list[index - 1]?.id !== current ? s.dtRule : null,
          on ? s.xeOn : null,
          exam.dim ? s.dtLater : null,
          pressed ? s.pressed : null,
        ]}
        testID={`print-exam-${exam.id}`}
      >
        <View style={[s.cal, exam.live ? s.calLive : null]}>
          <ThemedText style={[s.calM, exam.live ? { color: colors.area.exams.fg } : null]}>{tile?.month ?? "—"}</ThemedText>
          <ThemedText style={[s.calD, exam.live ? { color: colors.area.exams.fg } : null]}>{tile?.day ?? "—"}</ThemedText>
        </View>
        <View style={s.grow}>
          <ThemedText style={s.dtB} numberOfLines={1}>
            {exam.name}
          </ThemedText>
          <View style={s.xeMeta}>
            {exam.warn ? <AppIcon name="warning" size={13} color={amb.fg} /> : null}
            <ThemedText style={[s.doptM, exam.warn ? { color: amb.fg } : null]} numberOfLines={1}>
              {exam.warn ?? exam.meta}
            </ThemedText>
          </View>
        </View>
        {on ? (
          <View style={s.okIc}>
            <AppIcon name="check" size={13} color={colors.onAccent} />
          </View>
        ) : null}
      </Pressable>
    );
  };
  return (
    <Sheet onClose={onClose} testID="print-exam-sheet">
      <SheetTitle title={c.ctx.examSheet} sub={c.ctx.examSheetSub(session)} />
      <View style={{ marginTop: 10 }}>{ahead.map((exam, index) => row(exam, index, ahead))}</View>
      {held.length > 0 ? (
        <>
          <ThemedText style={[s.glbl, { marginTop: spacing.md }]}>{c.ctx.held}</ThemedText>
          {held.map((exam, index) => row(exam, index, held))}
        </>
      ) : null}
    </Sheet>
  );
}

// ---- a plain list of choices (class, section) ----------------------------------------------

export function PickSheet({
  title,
  options,
  current,
  onPick,
  onClose,
  testID,
}: {
  title: string;
  options: { id: string; label: string; meta?: string | null }[];
  current: string;
  onPick: (id: string) => void;
  onClose: () => void;
  testID: string;
}) {
  return (
    <Sheet onClose={onClose} testID={testID}>
      <SheetTitle title={title} />
      <View style={{ marginTop: 10 }}>
        {options.map((option) => {
          const on = option.id === current;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => onPick(option.id)}
              style={({ pressed }) => [s.dopt, on ? s.doptOn : null, pressed ? s.pressed : null]}
              testID={`${testID}-${option.id}`}
            >
              <View style={s.grow}>
                <ThemedText style={s.doptB}>{option.label}</ThemedText>
                {option.meta ? <ThemedText style={s.doptM}>{option.meta}</ThemedText> : null}
              </View>
              {on ? <AppIcon name="check" size={18} color={colors.accentDeep} /> : null}
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  bold: { fontFamily: fontFamily.semibold },
  onInk: { color: colors.onAccent },
  pressed: { backgroundColor: colors.field },
  pressedDark: { opacity: 0.88 },

  who: { flexDirection: "row", gap: spacing.sm },
  who4: { flexWrap: "wrap" },
  wt: { borderRadius: radius.md, paddingVertical: 9, paddingHorizontal: spacing.md, backgroundColor: colors.canvas, position: "relative" },
  wt3: { flex: 1 },
  wt4: { width: "48.5%" },
  wtOn: { backgroundColor: ink },
  wtNum: { fontFamily: fontFamily.bold, fontSize: fontSize.title, letterSpacing: -0.5, color: ink, fontVariant: ["tabular-nums"] },
  wtLabel: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  wtText: { fontFamily: fontFamily.semibold, fontSize: fontSize.fine, color: ink, flexShrink: 1 },
  wtTick: { position: "absolute", right: spacing.sm, top: spacing.sm, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  dot: { width: 7, height: 7, borderRadius: 4 },

  dg: { flexDirection: "row", gap: 6, alignSelf: "stretch", width: "100%" },
  dt5: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, borderRadius: radius.sm, backgroundColor: colors.canvas, paddingTop: 9, paddingBottom: spacing.sm, paddingHorizontal: 3, alignItems: "center" },
  dt5On: { backgroundColor: amb.bg, borderWidth: 1.5, borderColor: amb.fg },
  dt5Text: { fontFamily: fontFamily.semibold, fontSize: fontSize.caption, lineHeight: 14, color: ink, textAlign: "center" },
  thumb: { width: 32, height: 44, borderRadius: 4, backgroundColor: colors.surface, borderWidth: 1, borderColor: "rgba(16, 24, 40, 0.16)", padding: 3, gap: 2, marginBottom: 7, overflow: "hidden" },
  thumbHeld: { alignItems: "center", justifyContent: "center" },
  th: { flex: 1, borderRadius: 2, padding: 2, gap: 2, backgroundColor: "#F4F6F9" },
  thNotice: { backgroundColor: amb.bg, borderWidth: 1, borderColor: "rgba(181, 71, 8, 0.22)" },
  thBlank: { backgroundColor: "transparent", borderWidth: 1, borderStyle: "dashed", borderColor: "#C9CED8" },
  ln: { height: 3, borderRadius: 2, backgroundColor: "#CBD2DC" },
  lnShort: { width: "60%" },
  band: { height: 5, borderRadius: 1, backgroundColor: amb.fg, opacity: 0.8 },
  dnote: { marginTop: spacing.sm, paddingVertical: 9, paddingHorizontal: spacing.md, borderRadius: radius.sm, backgroundColor: amb.bg },
  dnoteGreen: { backgroundColor: colors.accentTint, marginTop: spacing.lg },
  dnoteText: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, lineHeight: 18, color: amb.fg },

  trow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: amb.bg },
  trowB: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: amb.fg },
  trowM: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: amb.fg, opacity: 0.85, marginTop: 1 },

  segp: { flexDirection: "row", backgroundColor: colors.field, borderRadius: radius.full, padding: 3, gap: 2 },
  segpItem: { flex: 1, height: 36, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  segpOn: { backgroundColor: colors.surface, boxShadow: "0 1px 2px rgba(16, 24, 40, 0.1)" },
  segpText: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.muted },
  swr: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: colors.canvas },
  swrB: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: ink },
  swrM: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.muted },

  out: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: spacing.lg, paddingVertical: spacing.md, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: colors.canvas },
  outText: { fontFamily: fontFamily.regular, fontSize: fontSize.small, color: ink, flexShrink: 1 },
  sheets: { marginLeft: "auto", alignItems: "flex-end" },
  sheetsB: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: ink, fontVariant: ["tabular-nums"] },
  sheetsM: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.muted },
  btns: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  share: { width: 54, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(16, 24, 40, 0.16)", backgroundColor: colors.surface },
  print: { flex: 1, height: 54, borderRadius: radius.full, backgroundColor: ink, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  printOff: { backgroundColor: "#C9CED8" },
  printText: { fontFamily: fontFamily.semibold, fontSize: fontSize.callout, color: colors.onAccent },

  dopt: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: 10, borderRadius: radius.md, marginTop: 2 },
  doptOn: { backgroundColor: colors.accentTint },
  doptB: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: ink },
  doptM: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted, marginTop: 1 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: "rgba(16, 24, 40, 0.16)" },
  radioOn: { borderWidth: 7, borderColor: colors.accent },
  dn: { alignItems: "flex-end" },
  dnB: { fontFamily: fontFamily.bold, fontSize: fontSize.title, lineHeight: 22, color: amb.fg, fontVariant: ["tabular-nums"] },
  dnM: { fontFamily: fontFamily.semibold, fontSize: fontSize.fine, color: amb.fg, fontVariant: ["tabular-nums"] },

  who1: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  who1Name: { fontFamily: fontFamily.bold, fontSize: fontSize.title, letterSpacing: -0.5, color: ink },
  brk: { backgroundColor: colors.canvas, borderRadius: radius.md, paddingVertical: spacing.xs, paddingHorizontal: 14, marginTop: 14 },
  brkRow: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md, paddingVertical: 9 },
  brkRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  brkText: { fontFamily: fontFamily.regular, fontSize: fontSize.body, color: ink, flexShrink: 1, fontVariant: ["tabular-nums"] },
  act: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56, paddingVertical: spacing.xs, paddingHorizontal: 2, marginTop: spacing.sm, borderRadius: radius.md },
  actIc: { width: 38, height: 38, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },

  glbl: { fontFamily: fontFamily.semibold, fontSize: fontSize.caption, letterSpacing: 0.6, textTransform: "uppercase", color: colors.muted, marginTop: 14, marginBottom: spacing.xs, marginHorizontal: spacing.xs },
  dt: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 11, paddingHorizontal: spacing.xs },
  dtRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  dtOn: { backgroundColor: colors.canvas, borderRadius: radius.md, paddingHorizontal: 10, marginHorizontal: -6 },
  dtLater: { opacity: 0.5 },
  dtIc: { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  dtB: { fontFamily: fontFamily.semibold, fontSize: fontSize.callout, color: ink },
  okIc: { width: 22, height: 22, borderRadius: 11, backgroundColor: ink, alignItems: "center", justifyContent: "center" },
  tag: { height: 22, paddingHorizontal: spacing.sm, borderRadius: radius.full, backgroundColor: colors.tone.neutral.bg, justifyContent: "center" },
  tagText: { fontFamily: fontFamily.semibold, fontSize: fontSize.caption, color: colors.tone.neutral.fg },

  xe: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.xs },
  xeOn: { backgroundColor: colors.canvas, borderRadius: radius.md, paddingHorizontal: 10, marginHorizontal: -6 },
  xeMeta: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  cal: { width: 46, borderRadius: radius.sm, backgroundColor: colors.tone.neutral.bg, alignItems: "center", paddingTop: 6, paddingBottom: 5 },
  calLive: { backgroundColor: colors.area.exams.bg },
  calM: { fontFamily: fontFamily.semibold, fontSize: fontSize.micro, textTransform: "uppercase", letterSpacing: 0.4, color: colors.muted },
  calD: { fontFamily: fontFamily.bold, fontSize: 17, lineHeight: 20, color: ink },
});
