import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { useConnection } from "../../lib/connection";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { formatClock, isIsoDate } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, radius, shadow, spacing } from "../../theme/tokens";
import { useToast } from "../exams/stage-ui";
import { LooksRight, RefuseSheet, ToCheck } from "./check-in-list";
import { metres, staffDaysCopy as c } from "./copy";
import { GROUPS, addDays, addMonths, dayName, firstName, jobOf, timeOf, useAttScope, useSave, whenOf, usePull } from "./data";
import type { Day, DayPerson, LeaveType, StaffDayState, StaffMark } from "./data";
import { useKeptEdits } from "./kept-edits";
import { describe, describeDraft, draftOf, firstDraft, isChange, isMarked, lastDays, letterOf, sameDraft, sortCheckIns, tally, toneOf } from "./logic";
import type { DayTone, Draft, MarkKind, Tally } from "./logic";
import { MarkSheet } from "./mark-sheet";
import { PickPerson } from "./pick-person";
import { AttendanceReady } from "./ready";
import type { ReadyInfo } from "./ready";
import { Bar, Big, CardBox, ClosedStrip, Face, Figures, Label, Line, Option, Refusal, Section, Sheet, SmallButton, StepBar, Strip } from "./ui";

const t = c.day;
type Clash = { people: { staffId: string; seen: string; mark: StaffMark }[]; conflicts: { staffId: string; name: string; by: string | null; state: StaffDayState }[] };

/**
 * One day of staff attendance (`prototype/staff-pay.html`, frames 2 to 10, 17
 * and 18). Everyone starts as present, so a normal morning is two or three taps
 * and Save. On days when people check in on their own phones nobody starts as
 * anything: the page shows who is in, and what needs an answer.
 */
export function StaffDayScreen() {
  return <AttendanceReady title={c.title}>{(info) => <DayLoader info={info} />}</AttendanceReady>;
}

function DayLoader({ info }: { info: ReadyInfo }) {
  const { scope, can } = useAttScope();
  const params = useLocalSearchParams<{ date?: string }>();
  const [date, setDate] = useState(isIsoDate(params.date) ? params.date : info.today);
  const page = trpc.staffAttendance.day.useQuery({ ...scope, date });
  const pull = usePull(page.refetch);
  const toast = useToast();
  const today = date === info.today;

  const frame = (children: ReactNode, footer?: ReactNode) => (
    <ScreenFrame
      title={today ? c.title : dayName(date)}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      utilityActions={[{ label: c.month.title, icon: "calendar", iconOnly: true, onPress: () => router.push("/staff-days/month"), testID: "open-month" }]}
      secondaryAction={can.manage ? { label: c.settings.title, icon: "settings", iconOnly: true, onPress: () => router.push("/staff-days/settings"), testID: "open-settings" } : undefined}
      footer={footer}
      footerVariant="floating"
      {...pull}
    >
      <StepBar
        label={dayName(date)}
        tag={today ? c.today : null}
        previous={t.previous}
        next={t.next}
        onPrevious={date > info.settings.startsOn ? () => setDate(addDays(date, -1)) : null}
        onNext={() => setDate(addDays(date, 1))}
        date={{ value: date, min: info.settings.startsOn, label: t.pick, onChange: setDate }}
      />
      {children}
      {toast.node}
    </ScreenFrame>
  );

  if (date < info.settings.startsOn) {
    return frame(
      <EmptyState icon="calendar" title={t.before} message={t.beforeSub(dayName(info.settings.startsOn))}>
        <SmallButton title={t.goStart} onPress={() => setDate(info.settings.startsOn)} />
      </EmptyState>,
    );
  }
  if (!page.data) {
    return frame(
      page.error ? (
        <ErrorCard cause={page.error} onRetry={() => void page.refetch()} style={styles.gap} />
      ) : (
        <View style={styles.loading}>
          <Skeleton height={66} />
          <Skeleton height={460} />
        </View>
      ),
    );
  }
  return <DayBody key={date} data={page.data} info={info} frame={frame} go={setDate} say={toast.show} />;
}

function DayBody({ data, info, frame, go, say }: { data: Day; info: ReadyInfo; frame: (children: ReactNode, footer?: ReactNode) => ReactNode; go: (date: string) => void; say: (text: string) => void }) {
  const { scope, can } = useAttScope();
  const saveDay = trpc.staffAttendance.saveDay.useMutation();
  const approve = trpc.staffAttendance.checkIns.approve.useMutation();
  const { pending, error, setError, save, refresh } = useSave();
  const connectionNow = useConnection();
  const { edits, setEdits, loaded } = useKeptEdits(scope.schoolId, data.date);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [refusing, setRefusing] = useState<DayPerson | null>(null);
  const [picking, setPicking] = useState(false);
  const [catching, setCatching] = useState(false);
  const [clash, setClash] = useState<Clash | null>(null);
  const [askAll, setAskAll] = useState(false);
  const [showRest, setShowRest] = useState(false);

  const { people, types, date, today } = data;
  const future = date > today;
  const off = people.filter((p) => p.state.kind === "off" || p.state.kind === "worked_off");
  const expected = people.filter((p) => !off.includes(p) && p.state.kind !== "out");
  const someSaved = expected.some((p) => isMarked(p.state));
  const missing = expected.filter((p) => p.state.kind === "unmarked");
  const onPhones = data.checkIn !== null && !future && !data.closed && expected.length > 0;
  const touched = Object.keys(edits).length > 0;
  /** A finished day is read first and changed on purpose, so a stray tap can't alter it. */
  const reading = !onPhones && (!can.mark || data.closed || (someSaved && !missing.length && !editing && !touched));

  const drafts = new Map(people.map((p): [string, Draft] => [p.staffId, p.staffId in edits ? edits[p.staffId]!.mark : reading || onPhones ? draftOf(p.state) : firstDraft(p)]));
  const draftOfPerson = (p: DayPerson) => drafts.get(p.staffId) ?? null;
  const changed = reading || onPhones ? [] : people.filter((p) => isChange(p.state, draftOfPerson(p)));
  const opened = people.find((p) => p.staffId === open) ?? null;

  const set = (p: DayPerson, mark: Draft) =>
    setEdits((was) => {
      const next = { ...was, [p.staffId]: { mark, seen: was[p.staffId]?.seen ?? p.seen } };
      // Back to where it started is not a change.
      if (sameDraft(mark, firstDraft(p))) delete next[p.staffId];
      return next;
    });

  const submit = async (rows: Clash["people"], replace: boolean) => {
    const result = await save(() => saveDay.mutateAsync({ ...scope, date, people: rows, replace }));
    if (!result) return;
    if (result.conflicts.length) return setClash({ people: rows, conflicts: result.conflicts });
    setClash(null);
    setEdits(() => ({}));
    setEditing(false);
    say(t.savedToast(dayName(date)));
  };
  const saveAll = () => void submit(changed.map((p) => ({ staffId: p.staffId, seen: edits[p.staffId]?.seen ?? p.seen, mark: draftOfPerson(p) ?? { kind: "clear" } })), false);
  const keepTheirs = (held: Clash) => {
    const theirs = new Set(held.conflicts.map((x) => x.staffId));
    setEdits((was) => Object.fromEntries(Object.entries(was).filter(([id]) => !theirs.has(id))));
    const rest = held.people.filter((p) => !theirs.has(p.staffId));
    setClash(null);
    if (rest.length) void submit(rest, false);
    else void refresh();
  };
  /** On a check-in day a mark is one answer about one person, saved as it is given. */
  const saveOne = async (rows: { p: DayPerson; mark: Draft }[]) => {
    const result = await save(() => saveDay.mutateAsync({ ...scope, date, people: rows.map(({ p, mark }) => ({ staffId: p.staffId, seen: p.seen, mark: mark ?? { kind: "clear" as const } })), replace: false }));
    if (!result) return;
    if (result.conflicts.length) return setError(c.person.clash);
    setOpen(null);
    setAskAll(false);
  };
  const approveAll = async (ids: string[]) => {
    const done = await save(() => approve.mutateAsync({ ...scope, ids }));
    if (done) say(c.check.approved(done.approved));
  };

  if (!people.length) return frame(<EmptyState icon="students" title={t.nobody} message={t.nobodySub} style={styles.gap} />);

  const [gap, ...moreGaps] = data.gaps;
  const notices = (
    <>
      {data.closed ? <ClosedStrip /> : null}
      {can.mark && gap ? (
        <Strip
          tone="caution"
          icon="warning"
          text={moreGaps.length ? t.gapMore(dayName(gap.date), moreGaps.length) : t.gap(dayName(gap.date), gap.names.length)}
          onPress={() => (moreGaps.length ? setCatching(true) : go(gap.date))}
          testID="gap-strip"
        />
      ) : null}
      {data.waiting.slice(0, 2).map((w) => (
        <Strip key={w.date} tone="neutral" icon="place" text={t.waiting(dayName(w.date), w.count)} onPress={() => go(w.date)} />
      ))}
    </>
  );
  const sorted = sortCheckIns(people);
  /** Nobody who was just told no: the office decides about them one by one. */
  const theRest = sorted.notIn.filter((p) => !p.recordSaysAway && p.checkIn?.state !== "refused");
  const asked = [...sorted.odd, ...sorted.right];
  const toCheck = (list: readonly DayPerson[]) => (
    <ToCheck people={list} dayOffChoice={info.settings.dayOffChoice} approving={pending} onApprove={(ids) => void approveAll(ids)} onRefuse={setRefusing} />
  );
  const offline = error !== null && connectionNow !== "ok";
  const problem = offline ? <Strip tone="caution" icon="offline" title={t.kept} text={t.keptSub} /> : <Refusal text={error} />;

  /** People who came in on their day off, and what they get for it (A7). */
  const worked = off.filter((p) => draftOfPerson(p)?.kind === "worked_off");
  const workers = off.length ? (
    <>
      {worked.length ? (
        <Section title={t.worked}>
          <CardBox>
            {worked.map((p, i) => {
              const draft = draftOfPerson(p);
              const choice = draft?.kind === "worked_off" ? draft.choice : "note";
              return (
                <View key={p.staffId}>
                  <Line
                    last={!reading || i === worked.length - 1}
                    leading={<Face name={p.name} group={p.group} />}
                    title={p.name}
                    sub={reading ? c.choice[choice] : jobOf(p)}
                    right={
                      reading ? null : (
                        <Pressable accessibilityRole="button" accessibilityLabel={`${c.person.didNot}: ${p.name}`} hitSlop={8} onPress={() => set(p, null)} style={styles.remove} testID={`unwork-${p.staffId}`}>
                          <AppIcon name="close" size={20} />
                        </Pressable>
                      )
                    }
                  />
                  {reading ? null : (
                    <View style={styles.choices}>
                      <Label text={t.forThis} />
                      <View style={styles.tight}>
                        {(["pay", "off", "note"] as const).map((k) => (
                          <Option key={k} title={c.choice[k]} sub={c.choiceSub[k]} on={choice === k} onPress={() => set(p, { kind: "worked_off", choice: k })} testID={`choice-${k}`} />
                        ))}
                      </View>
                    </View>
                  )}
                </View>
              );
            })}
          </CardBox>
        </Section>
      ) : null}
      {!reading && !future && can.mark && !data.closed && worked.length < off.length ? (
        <Pressable accessibilityRole="button" onPress={() => setPicking(true)} style={styles.add} testID="add-worked">
          <AppIcon name="add" size={18} color={colors.accentDeep} />
          <ThemedText variant="bodyStrong" color={colors.accentDeep}>
            {worked.length ? t.addAnother : t.addPerson}
          </ThemedText>
        </Pressable>
      ) : null}
    </>
  ) : null;

  const sheets = (
    <>
      {opened ? (
        <MarkSheet
          person={opened}
          date={date}
          draft={draftOfPerson(opened)}
          types={types}
          saveNow={onPhones}
          saving={pending}
          error={onPhones ? error : null}
          onClose={() => (setOpen(null), setError(null))}
          onSet={(mark) => {
            if (onPhones) return void saveOne([{ p: opened, mark }]);
            set(opened, mark);
            setOpen(null);
          }}
        />
      ) : null}
      {refusing ? <RefuseSheet person={refusing} onClose={() => setRefusing(null)} /> : null}
      {picking ? (
        <PickPerson
          title={t.addPerson}
          people={off.filter((p) => draftOfPerson(p)?.kind !== "worked_off")}
          onClose={() => setPicking(false)}
          onPick={(id) => {
            const p = off.find((x) => x.staffId === id);
            if (p) set(p, { kind: "worked_off", choice: info.settings.dayOffChoice });
            setPicking(false);
          }}
        />
      ) : null}
      {catching ? <CatchUp gaps={data.gaps} onClose={() => setCatching(false)} onOpen={(d) => (setCatching(false), go(d))} say={say} /> : null}
      {clash ? <ClashSheet clash={clash} types={types} pending={pending} error={error} onMine={() => void submit(clash.people, true)} onTheirs={() => keepTheirs(clash)} onClose={() => setClash(null)} /> : null}
      {askAll ? (
        <Sheet
          title={c.check.markAllTitle(theRest.length)}
          onClose={() => setAskAll(false)}
          locked={pending}
          footer={
            <>
              <Big title={c.check.markAll} loading={pending} onPress={() => void saveOne(theRest.map((p) => ({ p, mark: { kind: "present" } })))} testID="mark-all-go" />
              <Big title={c.cancel} tone="plain" disabled={pending} onPress={() => setAskAll(false)} />
            </>
          }
        >
          <ThemedText variant="body" color={colors.muted} style={styles.gap}>
            {c.check.markAllSub}
          </ThemedText>
          <Refusal text={error} />
        </Sheet>
      ) : null}
    </>
  );

  // ── A day that hasn't come ───────────────────────────────────────────────
  if (future) {
    const away = people.filter((p) => p.state.kind === "leave" || p.state.kind === "half");
    return frame(
      <>
        <EmptyState icon="calendar" title={expected.length ? t.future : t.offTitle(data.groups.teaching.name ?? data.groups.office.name)} message={expected.length ? t.futureSub : undefined} style={styles.gap} />
        {away.length ? (
          <Section title={c.status.leave} right={String(away.length)}>
            <CardBox>
              {away.map((p, i) => (
                <Line key={p.staffId} last={i === away.length - 1} leading={<Face name={p.name} group={p.group} />} title={p.name} sub={describe(p.state, types)} />
              ))}
            </CardBox>
          </Section>
        ) : null}
      </>,
      can.mark ? <Big title={t.recordLeave} icon="add" onPress={() => router.push({ pathname: "/staff-days/leave-form", params: { from: date } })} /> : undefined,
    );
  }

  // ── People check in on their own phones (frames 17, 18) ──────────────────
  if (onPhones) {
    const office = data.checkIn!.way === "office";
    const strip = office ? sorted.odd : asked;
    return frame(
      <>
        {notices}
        <CardBox style={styles.summary}>
          <ThemedText variant="numeric">{office && asked.length ? c.check.titleOffice(asked.length) : c.check.title(sorted.in.length, asked.length)}</ThemedText>
          <ThemedText variant="meta">
            {office && asked.length ? `${c.check.none} ${c.check.subOffice(sorted.in.length, sorted.notIn.length, sorted.out.length)}` : c.check.sub(sorted.notIn.length, sorted.out.length)}
          </ThemedText>
        </CardBox>
        {open || refusing || askAll ? null : problem}
        {strip.length ? (
          <Section title={office ? c.check.look : c.check.toCheck} right={String(strip.length)}>
            {toCheck(strip)}
          </Section>
        ) : null}
        {office && sorted.right.length ? (
          <Section title={c.check.right} right={String(sorted.right.length)}>
            <LooksRight people={sorted.right} onRefuse={setRefusing} />
          </Section>
        ) : null}
        {sorted.notIn.length ? (
          <Section title={c.check.notIn} right={can.mark && theRest.length > 1 ? c.check.markAll : String(sorted.notIn.length)} onRight={can.mark && theRest.length > 1 ? () => setAskAll(true) : undefined}>
            <CardBox>
              {sorted.notIn.map((p, i) => (
                <Line
                  key={p.staffId}
                  last={i === sorted.notIn.length - 1}
                  leading={<Face name={p.name} group={p.group} />}
                  title={p.name}
                  sub={p.recordSaysAway ? t.away : p.checkIn?.state === "refused" ? c.check.saidNo(p.checkIn.refusal) : c.check.notInSub}
                  right={can.mark ? <SmallButton title={c.check.mark} onPress={() => setOpen(p.staffId)} accessibilityLabel={`${c.check.mark} ${p.name}`} testID={`mark-person-${p.staffId}`} /> : null}
                />
              ))}
            </CardBox>
          </Section>
        ) : null}
        {sorted.in.length ? <StateList title={c.check.in} people={sorted.in} types={types} onOpen={can.mark ? setOpen : undefined} /> : null}
        {sorted.out.length ? <StateList title={c.check.out} people={sorted.out} types={types} onOpen={can.mark ? setOpen : undefined} /> : null}
        {sheets}
      </>,
      office && can.mark && sorted.right.length ? <Big icon="check" title={c.check.approveRight(sorted.right.length)} loading={pending} onPress={() => void approveAll(sorted.right.map((p) => p.checkIn!.id))} testID="approve-right" /> : undefined,
    );
  }

  const sums = tally(expected.map(draftOfPerson));
  const checkFirst = asked.length ? (
    <Section title={c.check.toCheck} right={String(asked.length)}>
      {toCheck(asked)}
    </Section>
  ) : null;

  // ── A holiday or a Sunday (frame 8) ──────────────────────────────────────
  if (!expected.length) {
    return frame(
      <>
        {notices}
        <View style={styles.dayOff}>
          <ThemedText variant="title" style={styles.dayOffTitle}>
            {t.offTitle(data.groups.teaching.name ?? data.groups.office.name)}
          </ThemedText>
          <ThemedText variant="body" color={colors.muted}>
            {t.offSub}
          </ThemedText>
        </View>
        {problem}
        {checkFirst}
        {workers}
        {sheets}
      </>,
      changed.length ? <Big icon="check" title={t.saveWorked(worked.length)} loading={pending} onPress={saveAll} testID="save-day" /> : undefined,
    );
  }

  // ── After saving (frame 6) ───────────────────────────────────────────────
  if (reading) {
    const outs = expected.filter((p) => p.state.kind === "absent" || p.state.kind === "leave");
    const part = expected.filter((p) => p.state.kind === "late" || p.state.kind === "half");
    const rest = expected.filter((p) => p.state.kind === "present" || p.state.kind === "on_duty");
    return frame(
      <>
        {notices}
        {someSaved ? (
          <CardBox style={styles.saved}>
            <View style={styles.savedTop}>
              <View style={styles.savedTick}>
                <AppIcon name="check" size={20} color={colors.onAccent} />
              </View>
              <View style={styles.grow}>
                <ThemedText variant="name">{t.inOut(sums.in, sums.out)}</ThemedText>
                {data.lastSaved ? <ThemedText variant="meta">{t.savedBy(data.lastSaved.by, whenOf(data.lastSaved.at, today))}</ThemedText> : null}
              </View>
              {can.mark && !data.closed ? <SmallButton title={t.change} onPress={() => setEditing(true)} testID="change-day" /> : null}
            </View>
            <Bar parts={barParts(sums)} />
          </CardBox>
        ) : null}
        {checkFirst}
        {outs.length ? (
          <Section title={t.out}>
            <CardBox>
              {outs.map((p, i) => (
                <Line
                  key={p.staffId}
                  last={i === outs.length - 1}
                  leading={<Face name={p.name} group={p.group} />}
                  title={p.name}
                  sub={describe(p.state, types)}
                  right={
                    can.mark && !data.closed && p.state.kind === "absent" ? (
                      <SmallButton title={t.addLeave} icon="add" tone="good" onPress={() => router.push({ pathname: "/staff-days/leave-form", params: { staffId: p.staffId, from: date } })} accessibilityLabel={`${t.addLeave}: ${p.name}`} />
                    ) : null
                  }
                />
              ))}
            </CardBox>
          </Section>
        ) : null}
        {part.length ? <StateList title={t.part} people={part} types={types} /> : null}
        {missing.length ? <StateList title={c.status.unmarked} people={missing} types={types} /> : null}
        {workers}
        {rest.length ? (
          showRest ? (
            <StateList title={t.rest(rest.length)} people={rest} types={types} />
          ) : (
            <Pressable accessibilityRole="button" onPress={() => setShowRest(true)} style={styles.add} testID="show-rest">
              <ThemedText variant="bodyStrong" color={colors.accentDeep}>
                {t.rest(rest.length)}
              </ThemedText>
              <AppIcon name="chevronDown" size={18} color={colors.accentDeep} />
            </Pressable>
          )
        ) : null}
        {sheets}
      </>,
    );
  }

  // ── Marking (frames 2, 3, 7, 9) ──────────────────────────────────────────
  const gapOnly = someSaved && missing.length > 0 && !editing;
  const listed = gapOnly ? missing : expected;
  const listedSums = tally(listed.map(draftOfPerson));
  return frame(
    <>
      {gapOnly ? <Strip tone="caution" icon="warning" text={t.gapHere(missing.length)} /> : notices}
      {problem}
      {gapOnly ? null : (
        <Figures
          style={styles.gap}
          items={[
            { key: "present", value: sums.present, label: c.status.present, tone: colors.accentDeep },
            { key: "late", value: sums.late, label: c.status.late, tone: colors.tone.caution.fg },
            { key: "half", value: sums.half, label: c.status.half, tone: colors.tone.caution.fg },
            { key: "absent", value: sums.absent, label: c.status.absent, tone: colors.tone.critical.fg },
            { key: "leave", value: sums.leave, label: c.status.leave },
          ]}
        />
      )}
      {touched && !pending ? (
        <View style={styles.unsaved}>
          <ThemedText variant="meta" style={styles.grow}>
            {error ? t.keptHint : t.draft}
          </ThemedText>
          <Pressable accessibilityRole="button" hitSlop={12} onPress={() => (setEdits(() => ({})), setError(null))} testID="undo-marks">
            <ThemedText variant="caption" color={colors.accentDeep}>
              {t.discard}
            </ThemedText>
          </Pressable>
        </View>
      ) : null}
      {checkFirst}
      <MarkGroups date={date} people={listed} draftOf={draftOfPerson} types={types} onOpen={setOpen} off={data.groups} />
      {gapOnly ? (
        <Pressable accessibilityRole="button" onPress={() => setEditing(true)} style={styles.add}>
          <ThemedText variant="meta" style={styles.grow}>
            {t.alreadyMarked(expected.length - missing.length)}
          </ThemedText>
          <ThemedText variant="caption" color={colors.accentDeep}>
            {t.seeAll}
          </ThemedText>
        </Pressable>
      ) : null}
      {workers}
      {sheets}
    </>,
    <SaveDay
      title={gapOnly ? t.saveDay(dayName(date).slice(4), listedSums.in) : t.save(listedSums.in, listedSums.out)}
      sums={listedSums}
      loading={pending}
      disabled={!changed.length || !loaded}
      onPress={saveAll}
    />,
  );
}

const barParts = (s: Tally) => [
  { key: "in", value: s.present, color: "#3DA56B" },
  { key: "part", value: s.late + s.half, color: "#E9A13B" },
  { key: "absent", value: s.absent, color: "#D9463A" },
  { key: "leave", value: s.leave, color: "#8492AD" },
];

/** The day's own proportions behind the words, so a wrong tap shows before Save. */
function SaveDay({ title, sums, loading, disabled, onPress }: { title: string; sums: Tally; loading: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [styles.saveDay, pressed || disabled ? styles.dim : null]}
      testID="save-day"
    >
      <View style={styles.saveBack}>
        {[
          { key: "in", value: sums.present + sums.none, color: "#CFE6D9" },
          { key: "part", value: sums.late + sums.half, color: "#F6DFC0" },
          { key: "absent", value: sums.absent, color: "#F5CBC6" },
          { key: "leave", value: sums.leave, color: "#D5DAE4" },
        ]
          .filter((x) => x.value)
          .map((x) => (
            <View key={x.key} style={{ flex: x.value, backgroundColor: x.color }} />
          ))}
      </View>
      {loading ? <ActivityIndicator color={colors.accentDeep} /> : <AppIcon name="check" size={20} color={colors.accentDeep} />}
      <ThemedText variant="name" color={colors.accentDeep} numberOfLines={1} maxFontSizeMultiplier={1.4}>
        {title}
      </ThemedText>
    </Pressable>
  );
}

const CHIP: Record<MarkKind, { fg: string; bg: string }> = {
  present: colors.tone.positive,
  on_duty: colors.tone.positive,
  late: colors.tone.caution,
  half: colors.tone.caution,
  absent: { fg: colors.onAccent, bg: colors.tone.critical.fg },
  leave: colors.tone.neutral,
};
const SQUARE: Partial<Record<DayTone, { fg: string; bg: string }>> = { in: colors.tone.positive, part: colors.tone.caution, absent: colors.tone.critical, leave: colors.tone.neutral, unmarked: { fg: colors.tone.caution.fg, bg: colors.surface }, worked: colors.area.students };

function MarkGroups({ date, people, draftOf: draftFor, types, onOpen, off }: { date: string; people: readonly DayPerson[]; draftOf: (p: DayPerson) => Draft; types: readonly LeaveType[]; onOpen: (id: string) => void; off: Day["groups"] }) {
  const { scope } = useAttScope();
  const month = date.slice(0, 7);
  const now = trpc.staffAttendance.register.useQuery({ ...scope, month }, { staleTime: 300_000 });
  // Early in a month the last five days are still in the one before.
  const before = trpc.staffAttendance.register.useQuery({ ...scope, month: addMonths(month, -1) }, { staleTime: 300_000, enabled: Number(date.slice(8)) < 10 });
  const past = useMemo(() => {
    const months = [before.data, now.data].filter((m) => m !== undefined);
    return new Map(
      people.map((p) => [
        p.staffId,
        lastDays(
          months.flatMap((m) => m.dates),
          months.flatMap((m) => m.rows.find((r) => r.person.staffId === p.staffId)?.states ?? m.dates.map(() => ({ kind: "out" as const }))),
          date,
        ),
      ]),
    );
  }, [before.data, now.data, people, date]);

  return GROUPS.map((group) => {
    const rows = people.filter((p) => p.group === group);
    if (!rows.length) return off[group].off ? <Section key={group} title={c.group[group]} right={off[group].name ?? c.status.off} /> : null;
    return (
      <Section key={group} title={c.group[group]} right={t.last}>
        <CardBox>
          {rows.map((p, i) => {
            const draft = draftFor(p);
            const kind = draft && draft.kind !== "clear" && draft.kind !== "worked_off" ? draft.kind : null;
            const look = kind ? CHIP[kind] : { fg: colors.tone.caution.fg, bg: colors.tone.caution.bg };
            const days = past.get(p.staffId) ?? [];
            const note = kind === "half" || kind === "leave" || (draft?.kind === "late" && draft.minutes) ? describeDraft(draft, types).replace(/ off,.*/, " off") : !kind && p.recordSaysAway ? t.away : null;
            return (
              <Line
                key={p.staffId}
                last={i === rows.length - 1}
                wash={kind === "absent" ? colors.tone.critical.bg : undefined}
                leading={<Face name={p.name} group={p.group} />}
                title={p.name}
                onPress={() => onOpen(p.staffId)}
                accessibilityLabel={`${p.name}, ${describeDraft(draft, types)}. ${t.change}`}
                testID={`person-${p.employeeCode}`}
                below={
                  <>
                  <View style={styles.squares}>
                    {days.map((d) => {
                      const tone = SQUARE[toneOf(d.state, types)] ?? colors.tone.neutral;
                      return (
                        <View key={d.date} style={[styles.square, { backgroundColor: tone.bg }]}>
                          <ThemedText style={styles.squareText} color={tone.fg} allowFontScaling={false}>
                            {letterOf(d.state)}
                          </ThemedText>
                        </View>
                      );
                    })}
                    {note && note.length <= SHORT_NOTE ? (
                      <ThemedText variant="caption" color={colors.tone.caution.fg} numberOfLines={1} style={styles.growText}>
                        {note}
                      </ThemedText>
                    ) : days.length ? null : (
                      <ThemedText variant="meta">{jobOf(p)}</ThemedText>
                    )}
                  </View>
                  {note && note.length > SHORT_NOTE ? (
                    <ThemedText variant="caption" color={colors.tone.caution.fg}>
                      {note}
                    </ThemedText>
                  ) : null}
                  </>
                }
                right={
                  <View style={[styles.chip, { backgroundColor: look.bg }]}>
                    <ThemedText variant="chip" color={look.fg} numberOfLines={1} maxFontSizeMultiplier={1.3}>
                      {kind ? c.status[kind] : c.status.unmarked}
                    </ThemedText>
                  </View>
                }
              />
            );
          })}
        </CardBox>
      </Section>
    );
  });
}

/** Names with what they are, and when they checked in. */
function StateList({ title, people, types, onOpen }: { title: string; people: readonly DayPerson[]; types: readonly LeaveType[]; onOpen?: (id: string) => void }) {
  const themselves = people.length > 0 && people.every((p) => p.checkIn?.state === "counted");
  return (
    <Section title={title} right={themselves ? c.check.themselves : undefined}>
      <CardBox>
        {people.map((p, i) => {
          const at = p.checkIn && p.checkIn.state !== "refused" ? c.check.at(timeOf(p.checkIn.at), metres(p.checkIn.distance)) : null;
          const plain = p.state.kind === "present";
          const due = p.state.kind === "late" && p.checkIn?.due ? `, ${c.due(formatClock(p.checkIn.due.at))}` : "";
          return (
            <Line
              key={p.staffId}
              last={i === people.length - 1}
              leading={<Face name={p.name} group={p.group} />}
              title={p.name}
              sub={[plain ? null : describe(p.state, types) + due, at].filter(Boolean).join(" · ") || jobOf(p)}
              subTone={p.state.kind === "late" ? colors.tone.caution.fg : undefined}
              onPress={onOpen ? () => onOpen(p.staffId) : undefined}
            />
          );
        })}
      </CardBox>
    </Section>
  );
}

/** Two people saved the same day (A10, frame 10): only what differs, and one question. */
function ClashSheet({ clash, types, pending, error, onMine, onTheirs, onClose }: { clash: Clash; types: readonly LeaveType[]; pending: boolean; error: string | null; onMine: () => void; onTheirs: () => void; onClose: () => void }) {
  const { conflicts } = clash;
  return (
    <Sheet
      title={t.clashTitle}
      sub={t.clashSub(conflicts.length)}
      onClose={onClose}
      locked={pending}
      testID="clash-sheet"
      footer={
        <>
          <Big title={t.clashMine(conflicts.length)} loading={pending} onPress={onMine} testID="clash-mine" />
          <Big title={t.clashTheirs} tone="plain" disabled={pending} onPress={onTheirs} testID="clash-theirs" />
        </>
      }
    >
      <View style={styles.clash}>
        {conflicts.map((x, i) => (
          <View key={x.staffId} style={[styles.clashRow, i ? styles.clashRule : null]}>
            <ThemedText variant="bodyStrong">{x.name}</ThemedText>
            <ThemedText variant="meta">
              {t.clashLine(x.by ? firstName(x.by) : null, describe(x.state, types))}
              <ThemedText variant="meta" style={styles.semibold} color={colors.ink}>
                {describeDraft(clash.people.find((p) => p.staffId === x.staffId)?.mark ?? null, types)}
              </ThemedText>
            </ThemedText>
          </View>
        ))}
      </View>
      <Refusal text={error} />
    </Sheet>
  );
}

/** Several days left unfinished: the normal ones in one go, the odd ones one by one. */
function CatchUp({ gaps, onClose, onOpen, say }: { gaps: Day["gaps"]; onClose: () => void; onOpen: (date: string) => void; say: (text: string) => void }) {
  const { scope } = useAttScope();
  const fill = trpc.staffAttendance.fillDays.useMutation();
  const { pending, error, save } = useSave(onClose);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const toggle = (d: string) => setPicked((was) => (was.includes(d) ? was.filter((x) => x !== d) : [...was, d]));
  const go = async () => {
    const done = await save(() => fill.mutateAsync({ ...scope, dates: [...picked] }));
    if (done) say(c.fill.done(done.marks));
  };
  return (
    <Sheet
      title={c.fill.title(gaps.length)}
      sub={c.fill.sub}
      onClose={onClose}
      locked={pending}
      testID="catch-up"
      footer={<Big title={c.fill.go(picked.length)} disabled={!picked.length} loading={pending} onPress={() => void go()} testID="fill-days" />}
    >
      <View style={styles.gap}>
        <SmallButton title={c.fill.all} onPress={() => setPicked(picked.length === gaps.length ? [] : gaps.map((g) => g.date))} tone={picked.length === gaps.length ? "good" : "plain"} />
      </View>
      {gaps.map((g) => {
        const on = picked.includes(g.date);
        return (
          <View key={g.date} style={styles.fillRow}>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={dayName(g.date)} onPress={() => toggle(g.date)} style={styles.fillPick}>
              <View style={[styles.box, on ? styles.boxOn : null]}>{on ? <AppIcon name="check" size={16} color={colors.onAccent} /> : null}</View>
              <View style={styles.grow}>
                <ThemedText variant="bodyStrong">{dayName(g.date)}</ThemedText>
                <ThemedText variant="meta" numberOfLines={1}>
                  {g.names.length < 4 ? g.names.join(", ") : c.fill.notMarked(g.names.length)}
                </ThemedText>
              </View>
            </Pressable>
            <SmallButton title={c.fill.open} onPress={() => onOpen(g.date)} accessibilityLabel={`${c.fill.open} ${dayName(g.date)}`} />
          </View>
        );
      })}
      <Refusal text={error} />
    </Sheet>
  );
}

/** A note longer than this goes under the squares instead of being cut beside them. */
const SHORT_NOTE = 18;

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  growText: { flexShrink: 1, marginLeft: spacing.xs },
  dim: { opacity: 0.55 },
  gap: { marginTop: spacing.md },
  loading: { gap: spacing.md, marginTop: spacing.md },
  semibold: { fontFamily: fontFamily.semibold },

  summary: { marginTop: spacing.md, paddingVertical: spacing.lg, paddingHorizontal: spacing.lg, gap: 2 },
  saved: { marginTop: spacing.md, padding: spacing.lg, gap: spacing.lg },
  savedTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  savedTick: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  unsaved: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.md, paddingHorizontal: spacing.xs },

  squares: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 4 },
  square: { width: 18, height: 18, borderRadius: 5, alignItems: "center", justifyContent: "center" },
  squareText: { fontSize: 10, fontFamily: fontFamily.semibold },
  chip: { minWidth: 84, minHeight: 38, paddingHorizontal: spacing.md, borderRadius: 11, alignItems: "center", justifyContent: "center" },

  dayOff: { alignItems: "center", paddingVertical: spacing.xl, gap: spacing.xs },
  dayOffTitle: { fontSize: 24, textAlign: "center" },
  choices: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  tight: { marginTop: -spacing.sm },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  add: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48, marginTop: spacing.md, paddingHorizontal: spacing.sm },

  saveDay: {
    alignSelf: "stretch",
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
    overflow: "hidden",
    boxShadow: shadow.floating,
  },
  saveBack: { ...StyleSheet.absoluteFill, flexDirection: "row" },

  clash: { marginTop: spacing.lg, borderRadius: radius.lg, borderWidth: 1.5, borderColor: "rgba(16, 24, 40, 0.1)" },
  clashRow: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: 2 },
  clashRule: { borderTopWidth: 1, borderTopColor: "rgba(16, 24, 40, 0.08)" },
  fillRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 62 },
  fillPick: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56 },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: colors.chevron, alignItems: "center", justifyContent: "center" },
  boxOn: { borderColor: colors.accent, backgroundColor: colors.accent },
});
