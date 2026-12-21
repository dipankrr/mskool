import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from "react-native";
import FontAwesome from "@expo/vector-icons/FontAwesome";
import { router } from "expo-router";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { AppIcon, type AppIconName } from "../../../components/app-icon";
import { CapsuleButton } from "../../../components/capsule-button";
import { ThemedText } from "../../../components/themed-text";
import { useActiveBranchName, useActiveContext } from "../../../hooks/use-active-context";
import { formatMoney, isPositiveMoney } from "../../../lib/money";
import { whatsappCopy } from "../../../lib/whatsapp";
import { usePermissions } from "../../../hooks/use-permissions";
import { Alert } from "../../../lib/alert";
import { copy } from "../../../lib/copy";
import { toFriendlyError } from "../../../lib/errors";
import { formatReadableDate, todayIso } from "../../../lib/format";
import { profileCopy } from "../../../lib/profile-copy";
import { studentSheetCopy as words } from "../../../lib/students-list-copy";
import { whatsappLink } from "@repo/contracts/whatsapp";

import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing, touch } from "../../../theme/tokens";
import { statusTone } from "../../staff-attendance/status-meta";
import { formatPercent } from "../../staff-attendance/summary";
import { ageInYears } from "../people-logic";
import { Strip } from "../profile/glance";
import { lastMarkedDays } from "../profile/profile-logic";
import { ProfileSheet } from "../profile/profile-sheet";
import { useProfileData } from "../profile/use-profile-data";
import {
  attendanceTile,
  feeTile,
  isGone,
  metaLine,
  sheetActions,
  sheetParents,
  studentName,
  tileLabel,
  type SheetAction,
  type SheetParent,
  type TileText,
} from "./sheet-logic";
import { StudentFace } from "./student-face";
import { StudentJobs, type StudentJob } from "./student-jobs";

type RosterRow = inferRouterOutputs<AppRouter>["student"]["roster"]["rows"][number];

/** Opens the dialler; a phone without one gets told rather than ignored. */
function callNumber(phone: string) {
  Linking.openURL(`tel:${phone}`).catch(() => Alert.alert(copy.students.profile.callFailed));
}
function textNumber(phone: string) {
  Linking.openURL(`sms:${phone}`).catch(() => Alert.alert(profileCopy.actions.messageFailed));
}
function whatsappNumber(digits: string, text?: string) {
  Linking.openURL(whatsappLink(digits, text)).catch(() =>
    Alert.alert(words.whatsappFailed),
  );
}

const ACTION_ICON: Record<SheetAction, AppIconName> = {
  enrol: "school",
  collect: "collect",
  idCard: "profileCard",
  edit: "edit",
  photo: "camera",
  roll: "viewCompact",
  move: "swap",
  parent: "personAdd",
  portal: "key",
  slip: "document",
  statement: "receipt",
  rejoin: "history",
  leaving: "leave",
};

/**
 * The student behind a row's ⋮: everything the desk does for one student, without
 * leaving the list. What needs fixing first, then the parents one tap from a call or
 * a chat, how the student is doing, every job this viewer may do, and the facts people
 * ask for. Each block follows the viewer's permissions; one they can't read isn't drawn.
 *
 * Whatever opens next (`onPlace`, a job's sheet) waits until this sheet has gone: iOS
 * won't present a sheet while another is still leaving.
 */
export function StudentSheet({
  row,
  onClose,
  onPlace,
  onSaved,
}: {
  row: RosterRow | null;
  onClose: () => void;
  onPlace: (row: RosterRow) => void;
  /** A job changed something; the message says what. */
  onSaved?: (message: string) => void;
}) {
  const { organizationId, schoolId, ready } = useActiveContext();
  const branchName = useActiveBranchName() ?? "";
  const { has } = usePermissions();
  const utils = trpc.useUtils();
  const rejoin = trpc.student.rejoin.useMutation();

  // The last student stays drawn while the sheet slides away.
  const [shown, setShown] = useState(row);
  if (row && row !== shown) setShown(row);
  const [job, setJob] = useState<{ key: number; row: RosterRow; job: StudentJob } | null>(null);

  const enabled = Boolean(row) && ready && Boolean(organizationId);
  const guardians = trpc.guardian.list.useQuery(
    { organizationId: organizationId ?? "", id: shown?.id ?? "" },
    { enabled },
  );
  // Roll number, class change and leaving start from the enrolment itself.
  const enrollment = trpc.enrollment.byId.useQuery(
    { organizationId: organizationId ?? "", id: shown?.enrollmentId ?? "" },
    {
      enabled:
        enabled &&
        Boolean(shown?.enrollmentId) &&
        has("enrollment:read") &&
        has("enrollment:update"),
    },
  );
  const data = useProfileData({
    studentId: shown?.id,
    sectionId: shown?.sectionId ?? null,
    enabled: Boolean(row),
  });

  // The slip's sheet draws nothing until its facts arrive, so they're fetched first,
  // with a spinner on the button; a failure is said here instead of opening nothing.
  const [loadingSlip, setLoadingSlip] = useState<string | null>(null);
  const openId = useRef<string | null>(null);
  useEffect(() => {
    openId.current = row?.id ?? null;
  }, [row]);

  // What opens once this sheet has gone.
  const next = useRef<(() => void) | null>(null);
  const closeThen = (then: () => void) => {
    next.current = then;
    onClose();
  };
  const dismissed = () => {
    const then = next.current;
    next.current = null;
    if (then) then();
    else onClose();
  };

  if (!shown) {
    return (
      <ProfileSheet visible={false} onDismiss={dismissed} testID="student-sheet">
        {null}
      </ProfileSheet>
    );
  }

  const student = shown;
  const gone = isGone(student);
  const graduated = student.enrollmentStatus === "graduated";
  const canUpdate = has("student:update");
  const canPlace = has("enrollment:update");

  const leaveFor = (go: () => void) => {
    onClose();
    go();
  };
  const openProfile = () =>
    leaveFor(() =>
      router.push({ pathname: "/students/[studentId]", params: { studentId: student.id } }),
    );
  const openFees = () =>
    leaveFor(() =>
      router.push({ pathname: "/fees/student/[studentId]", params: { studentId: student.id } }),
    );
  const openParent = (guardianId?: string) =>
    leaveFor(() =>
      router.push({
        pathname: "/guardian-form",
        params: guardianId ? { studentId: student.id, guardianId } : { studentId: student.id },
      }),
    );
  const start = (what: StudentJob) =>
    closeThen(() =>
      setJob((current) => ({ key: (current?.key ?? 0) + 1, row: student, job: what })),
    );

  const openSlip = async () => {
    if (!organizationId || !schoolId || loadingSlip) return;
    setLoadingSlip(student.id);
    try {
      await utils.student.admissionSlip.summary.fetch({
        organizationId,
        schoolId,
        studentId: student.id,
      });
      setLoadingSlip(null);
      // Closed, or moved to another student, while it loaded.
      if (openId.current === student.id) start({ kind: "slip" });
    } catch (error) {
      setLoadingSlip(null);
      Alert.alert(toFriendlyError(error).message);
    }
  };

  const bringBack = async () => {
    if (!organizationId) return;
    try {
      await rejoin.mutateAsync({ organizationId, id: student.id });
      void utils.enrollment.invalidate();
      void utils.student.invalidate();
      onSaved?.(words.saved.rejoined(student.firstName));
    } catch (error) {
      Alert.alert(toFriendlyError(error).message);
    }
  };

  const openTile = (opens: TileSpec["opens"]) => {
    if (opens === "profile") openProfile();
    else if (opens === "fees") openFees();
    else if (opens) start(opens);
  };

  const run = (action: SheetAction) => {
    const record = enrollment.data;
    switch (action) {
      case "collect":
        return leaveFor(() =>
          router.push({
            pathname: "/fees/collect/[studentId]",
            params: {
              studentId: student.id,
              studentName: studentName(student),
              className: [student.className, student.sectionName].filter(Boolean).join(" "),
            },
          }),
        );
      case "edit":
        return leaveFor(() =>
          router.push({ pathname: "/student-form", params: { id: student.id } }),
        );
      case "parent":
        return openParent();
      case "portal":
        return leaveFor(() =>
          router.push({ pathname: "/portal-access", params: { studentId: student.id } }),
        );
      case "roll":
      case "move":
      case "leaving":
        // Still loading, or it failed: the profile does the same jobs and says why.
        return record ? start({ kind: action, enrollment: record }) : openProfile();
      case "slip":
        return void openSlip();
      case "rejoin":
        return closeThen(() =>
          Alert.alert(
            copy.students.profile.rejoinConfirmTitle(student.firstName),
            copy.students.profile.rejoinConfirmBody,
            [
              { text: copy.common.cancel, style: "cancel" },
              { text: copy.students.profile.rejoinConfirm, onPress: () => void bringBack() },
            ],
          ),
        );
      default:
        return start({ kind: action });
    }
  };

  // ── Tiles ─────────────────────────────────────────────────────────────
  const fees = data.fees.state === "ready" ? data.fees.data : null;
  const attendance = data.attendance.state === "ready" ? data.attendance.data : null;
  const result = data.results.state === "ready" ? data.results.data : null;
  const homework = data.homework.state === "ready" ? data.homework.data : null;
  const hasFeePlan = fees ? Boolean(fees.feeRecord) : null;
  const days = attendance ? lastMarkedDays(attendance.rows, student.id, 10) : [];

  const tiles: TileSpec[] = [];
  const feeText = feeTile(
    student.dues,
    fees ? { hasPlan: Boolean(fees.feeRecord), months: fees.months } : null,
  );
  if (feeText) {
    tiles.push({
      key: "fees",
      text: feeText,
      hint: words.feesHint,
      opens: "fees",
      waiting: data.fees.state === "loading",
      strip:
        fees?.feeRecord && fees.months.length > 0 ? (
          <Strip
            shape="bar"
            cells={fees.months.map((month) => ({
              key: month.month,
              color: monthColor[month.state],
              outlined: month.state === "none",
              now: month.month === todayIso().slice(0, 7),
            }))}
          />
        ) : null,
    });
  }
  const attendanceText = attendanceTile({
    percent: student.attendancePercent,
    todayStatus: student.todayStatus,
    canRead: has("attendance:read"),
    gone,
  });
  if (attendanceText) {
    tiles.push({
      key: "attendance",
      text: attendanceText,
      hint: words.attendanceHint,
      // Nothing marked, or not loaded: the profile shows the same and can retry.
      opens:
        attendance && student.sectionId
          ? { kind: "attendance", summary: attendance.summary }
          : "profile",
      waiting: data.attendance.state === "loading",
      strip:
        days.length > 0 ? (
          <Strip
            shape="square"
            cells={days.map((day) => ({
              key: day.date,
              color: colors.tone[statusTone[day.status]].fg,
              now: day.date === todayIso(),
            }))}
          />
        ) : null,
    });
  }
  const quiet = { suffix: null, sub: null, tone: "quiet", subTone: "quiet" } as const;
  if (!gone && has("exam:read")) {
    tiles.push({
      key: "results",
      text: result
        ? {
            label: words.results,
            value: result.percentage
              ? formatPercent(result.percentage)
              : (result.grade ?? words.noMarks),
            suffix: result.percentage ? result.grade : null,
            sub: result.termName,
            tone:
              !result.percentage && !result.grade ? "quiet" : result.isPassed ? "ink" : "critical",
            subTone: "quiet",
          }
        : {
            ...quiet,
            label: words.results,
            value: data.results.state === "loading" ? " " : words.noResults,
          },
      hint: words.openProfile,
      opens: result ? "profile" : null,
    });
  }
  if (!gone && has("homework:read")) {
    const counted = homework && homework.counted > 0;
    tiles.push({
      key: "homework",
      text: counted
        ? {
            ...quiet,
            label: words.homework,
            value: String(homework.handedIn),
            suffix: words.outOf(homework.counted),
            sub: words.handedIn,
            tone: "ink",
          }
        : {
            ...quiet,
            label: words.homework,
            value: data.homework.state === "loading" ? " " : words.noHomework,
          },
      hint: copy.students.openHint,
      opens: homework && homework.items.length > 0 ? { kind: "homework", homework } : null,
    });
  }

  const parents = sheetParents(student.guardian, guardians.data);
  // A family that owes gets the fees reminder; otherwise a plain hello (ADR-096).
  const whatsappTextFor = (parentName: string) =>
    student.dues && isPositiveMoney(student.dues.amount)
      ? whatsappCopy.dues({
          parent: parentName,
          student: studentName(student),
          school: branchName,
          amount: formatMoney(student.dues.amount),
          since: student.dues.oldestDueDate ? formatReadableDate(student.dues.oldestDueDate) : null,
        })
      : whatsappCopy.hello({ parent: parentName, student: studentName(student), school: branchName });
  const actions = sheetActions({
    hasParent: parents.length > 0,
    gone,
    graduated,
    enrolled: student.enrollmentId !== null,
    hasSection: student.sectionId !== null,
    owes: feeText?.label === words.feesDue,
    hasFeePlan,
    can: {
      update: canUpdate,
      enrol: has("enrollment:create"),
      enrolUpdate: canPlace,
      collect: has("fee_payment:create"),
      statement: has("fee_report:read"),
      idCard: has("id_card:print"),
      portal: has("portal_access:activate"),
    },
  });

  const needsSection = !gone && !student.sectionId && student.enrollmentId !== null;

  return (
    <>
      <ProfileSheet visible={Boolean(row)} onDismiss={dismissed} testID="student-sheet">
        <View style={styles.body}>
          <View style={styles.head}>
            <View style={styles.grow}>
              <SheetPerson row={student} />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={words.profile}
              accessibilityHint={words.openProfile}
              hitSlop={6}
              onPress={openProfile}
              style={({ pressed }) => [styles.profile, pressed ? styles.pressed : null]}
              testID="student-sheet-open-profile"
            >
              <ThemedText variant="chip" color={colors.accentDeep}>
                {words.profile}
              </ThemedText>
              <AppIcon name="chevronRight" size={18} color={colors.accentDeep} />
            </Pressable>
          </View>

          {needsSection ? (
            <AlertLine
              icon="warningCircle"
              tone="critical"
              text={words.noSectionAlert}
              action={
                canPlace
                  ? {
                      label: words.choose,
                      onPress: () => closeThen(() => onPlace(student)),
                      testID: "student-sheet-place",
                    }
                  : undefined
              }
            />
          ) : null}
          {student.medicalConditions ? (
            <AlertLine icon="health" tone="caution" text={student.medicalConditions} />
          ) : null}

          <View style={styles.parents}>
            {parents.map((parent, index) => (
              <ParentRow
                key={parent.key}
                parent={parent}
                whatsappText={whatsappTextFor(parent.name)}
                first={index === 0}
                onEdit={
                  canUpdate && parent.key !== "row" ? () => openParent(parent.key) : undefined
                }
              />
            ))}
            {guardians.isError ? (
              <View style={[styles.parent, parents.length > 0 ? styles.divided : null]}>
                <ThemedText variant="meta" style={styles.grow} accessibilityLiveRegion="polite">
                  {words.parentsFailed}
                </ThemedText>
                <CapsuleButton
                  title={words.retry}
                  variant="secondary"
                  size="compact"
                  onPress={() => void guardians.refetch()}
                  testID="student-sheet-parents-retry"
                />
              </View>
            ) : parents.length === 0 ? (
              <View style={styles.parent} testID="student-sheet-no-parent">
                <ThemedText variant="bodyStrong" color={colors.muted} style={styles.grow}>
                  {words.noParent}
                </ThemedText>
                {canUpdate ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={words.addParentLabel}
                    accessibilityHint={words.addParentHint}
                    onPress={() => openParent()}
                    style={({ pressed }) => [styles.add, pressed ? styles.pressed : null]}
                    testID="student-sheet-add-parent"
                  >
                    <AppIcon name="add" size={18} color={colors.accentDeep} />
                    <ThemedText variant="bodyStrong" color={colors.accentDeep}>
                      {words.addParent}
                    </ThemedText>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>

          {tiles.length > 0 ? (
            <View style={styles.tiles}>
              {tiles.map((tile) => (
                <SheetTile key={tile.key} tile={tile} onPress={() => openTile(tile.opens)} />
              ))}
            </View>
          ) : null}

          {actions.length > 0 ? (
            <View style={styles.actions} testID="student-sheet-actions">
              {actions.map((action) => (
                <ActionButton
                  key={action}
                  action={action}
                  label={
                    action === "photo" && student.photo
                      ? words.actions.changePhoto
                      : words.actions[action]
                  }
                  busy={action === "slip" && loadingSlip === student.id}
                  onPress={() => run(action)}
                />
              ))}
            </View>
          ) : null}

          <Facts row={student} />
        </View>
      </ProfileSheet>
      {job ? (
        <StudentJobs
          key={job.key}
          row={job.row}
          job={job.job}
          onDone={() => setJob(null)}
          onSaved={(message) => onSaved?.(message)}
        />
      ) : null}
    </>
  );
}

/** The face, name and place at the top of both sheets. */
export function SheetPerson({ row }: { row: RosterRow }) {
  const name = studentName(row);
  return (
    <View style={styles.person}>
      <StudentFace id={row.id} name={name} photo={row.photo} size={48} />
      <View style={styles.grow}>
        <ThemedText
          variant="name"
          accessibilityRole="header"
          numberOfLines={2}
          style={styles.personName}
        >
          {name}
        </ThemedText>
        <ThemedText variant="meta">{metaLine(row)}</ThemedText>
      </View>
    </View>
  );
}

/** Something to know or fix before anything else. */
function AlertLine({
  icon,
  tone,
  text,
  action,
}: {
  icon: AppIconName;
  tone: "critical" | "caution";
  text: string;
  action?: { label: string; onPress: () => void; testID: string };
}) {
  const { fg, bg } = colors.tone[tone];
  return (
    <View style={[styles.alert, { backgroundColor: bg }]}>
      <AppIcon name={icon} size={20} color={fg} />
      <ThemedText variant="chip" color={fg} style={styles.grow}>
        {text}
      </ThemedText>
      {action ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action.label}
          hitSlop={{ top: 6, bottom: 6 }}
          onPress={action.onPress}
          style={({ pressed }) => [styles.alertAction, pressed ? styles.pressed : null]}
          testID={action.testID}
        >
          <ThemedText variant="chip" color={colors.missing.urgentFg}>
            {action.label}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

function ParentRow({
  parent,
  whatsappText,
  first,
  onEdit,
}: {
  parent: SheetParent;
  whatsappText: string;
  first: boolean;
  onEdit?: () => void;
}) {
  const { phone } = parent;
  const mobile = parent.whatsapp;
  return (
    <View
      style={[styles.parent, first ? null : styles.divided]}
      testID={`student-sheet-parent-${parent.key}`}
    >
      <Pressable
        accessibilityRole={onEdit ? "button" : undefined}
        accessibilityHint={onEdit ? words.addParentHint : undefined}
        disabled={!onEdit}
        onPress={onEdit}
        style={({ pressed }) => [styles.grow, pressed ? styles.pressed : null]}
      >
        <ThemedText variant="bodyStrong" numberOfLines={1}>
          {parent.name}
        </ThemedText>
        <ThemedText variant="meta" numberOfLines={1}>
          {[parent.relation, phone ?? words.noPhone].filter(Boolean).join(" · ")}
        </ThemedText>
      </Pressable>
      {phone ? (
        <>
          <RoundButton
            icon="message"
            label={words.message(parent.name)}
            onPress={() => textNumber(phone)}
            testID={`student-sheet-text-${parent.key}`}
          />
          {mobile ? (
            <RoundButton
              icon="whatsapp"
              label={words.whatsapp(parent.name)}
              hint={words.whatsappHint}
              onPress={() => whatsappNumber(mobile, whatsappText)}
              testID={`student-sheet-whatsapp-${parent.key}`}
            />
          ) : null}
          <RoundButton
            icon="call"
            label={words.call(parent.name)}
            hint={words.callHint}
            solid={first}
            onPress={() => callNumber(phone)}
            testID={`student-sheet-call-${parent.key}`}
          />
        </>
      ) : null}
    </View>
  );
}

function RoundButton({
  icon,
  label,
  hint,
  solid = false,
  onPress,
  testID,
}: {
  icon: AppIconName;
  label: string;
  hint?: string;
  solid?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      hitSlop={2}
      onPress={onPress}
      style={({ pressed }) => [
        styles.circle,
        solid ? styles.circleSolid : null,
        pressed ? styles.pressed : null,
      ]}
      testID={testID}
    >
      {icon === "whatsapp" ? (
        // Its own logo: a plain chat bubble looks the same as the text button.
        <FontAwesome name="whatsapp" size={23} color={colors.accentDeep} />
      ) : (
        <AppIcon name={icon} size={20} color={solid ? colors.onAccent : colors.accentDeep} />
      )}
    </Pressable>
  );
}

const monthColor = {
  paid: colors.accent,
  overdue: colors.tone.critical.fg,
  due: colors.tone.caution.fg,
  upcoming: colors.chip,
  planned: colors.chip,
  none: colors.canvas,
} as const;

const tileColor = {
  ink: colors.ink,
  critical: colors.tone.critical.fg,
  caution: colors.tone.caution.fg,
  quiet: colors.muted,
} as const;

type TileSpec = {
  key: string;
  text: TileText;
  hint: string;
  /** Null when there's nothing behind it. */
  opens: "profile" | "fees" | StudentJob | null;
  strip?: ReactNode;
  /** The strip is still loading: keep its room, so the sheet doesn't jump. */
  waiting?: boolean;
};

function SheetTile({ tile, onPress }: { tile: TileSpec; onPress: () => void }) {
  const { text } = tile;
  const figure = /^[₹\d]/.test(text.value);
  return (
    <Pressable
      accessibilityRole={tile.opens ? "button" : undefined}
      accessibilityLabel={tileLabel(text)}
      accessibilityHint={tile.opens ? tile.hint : undefined}
      disabled={!tile.opens}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed ? styles.pressed : null]}
      testID={`student-sheet-${tile.key}`}
    >
      <View style={styles.tileTop}>
        <ThemedText variant="meta" style={styles.grow}>
          {text.label}
        </ThemedText>
        {tile.opens ? <AppIcon name="chevronRight" size={16} color={colors.chevron} /> : null}
      </View>
      <View style={styles.value}>
        <ThemedText
          variant={figure ? "numeric" : "bodyStrong"}
          color={tileColor[text.tone]}
          style={styles.figure}
        >
          {text.value}
        </ThemedText>
        {text.suffix ? (
          <ThemedText variant="chip" color={colors.muted}>
            {text.suffix}
          </ThemedText>
        ) : null}
      </View>
      {text.sub || tile.waiting || text.value === " " ? (
        <ThemedText
          variant="caption"
          color={text.subTone === "critical" ? colors.tone.critical.fg : colors.muted}
          numberOfLines={1}
          style={styles.sub}
        >
          {text.sub ?? " "}
        </ThemedText>
      ) : null}
      {tile.strip || tile.waiting ? <View style={styles.strip}>{tile.strip}</View> : null}
    </Pressable>
  );
}

function ActionButton({
  action,
  label,
  busy,
  onPress,
}: {
  action: SheetAction;
  label: string;
  busy: boolean;
  onPress: () => void;
}) {
  const red = action === "leaving";
  const main = action === "collect";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy }}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed ? styles.pressed : null]}
      testID={`student-sheet-action-${action}`}
    >
      <View
        style={[
          styles.actionIcon,
          main ? styles.circleSolid : null,
          red ? { backgroundColor: colors.tone.critical.bg } : null,
        ]}
      >
        {busy ? (
          <ActivityIndicator color={colors.accentDeep} />
        ) : (
          <AppIcon
            name={ACTION_ICON[action]}
            size={22}
            color={main ? colors.onAccent : red ? colors.tone.critical.fg : colors.accentDeep}
          />
        )}
      </View>
      <ThemedText
        variant="caption"
        color={red ? colors.tone.critical.fg : colors.ink}
        numberOfLines={2}
        style={styles.actionLabel}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** The facts people ask the office for, so nobody opens the profile just to read one. */
function Facts({ row }: { row: RosterRow }) {
  const age = ageInYears(row.dateOfBirth, todayIso());
  const facts = [
    {
      key: "born",
      label: words.details.born,
      value: row.dateOfBirth
        ? [formatReadableDate(row.dateOfBirth), age === null ? null : words.details.age(age)]
            .filter(Boolean)
            .join(", ")
        : null,
    },
    {
      key: "admitted",
      label: words.details.admitted,
      value: row.admissionDate ? formatReadableDate(row.admissionDate) : null,
    },
    {
      key: "gender",
      label: words.details.gender,
      value: row.gender ? copy.studentForm.genders[row.gender] : null,
    },
    {
      key: "blood",
      label: words.details.blood,
      value: row.bloodGroup
        ? ((copy.studentForm.bloodGroups as Record<string, string>)[row.bloodGroup] ?? null)
        : null,
    },
    { key: "phone", label: words.details.phone, value: row.phone },
    {
      key: "address",
      label: words.details.address,
      value: [row.address, row.city].filter(Boolean).join(", ") || null,
    },
  ].filter((fact) => fact.value);
  if (facts.length === 0) return null;
  return (
    <View style={styles.facts} testID="student-sheet-facts">
      {facts.map((fact) => (
        <View key={fact.key} style={fact.key === "address" ? styles.factWide : styles.fact}>
          <ThemedText variant="meta">{fact.label}</ThemedText>
          <ThemedText variant="chip">{fact.value}</ThemedText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingHorizontal: spacing.lg,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  grow: {
    flex: 1,
    minWidth: 0,
  },
  personName: {
    fontSize: fontSize.title,
  },
  profile: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.accentTint,
  },
  alert: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  alertAction: {
    minHeight: 32,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.missing.urgentBg,
  },
  parents: {
    marginTop: spacing.xs,
  },
  parent: {
    minHeight: touch.row,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  divided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  circle: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accentTint,
  },
  circleSolid: {
    backgroundColor: colors.accent,
  },
  add: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.full,
    backgroundColor: colors.accentTint,
  },
  tiles: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  tile: {
    // Two in a row; an odd one at the end takes the whole width.
    flexBasis: "46%",
    flexGrow: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.canvas,
  },
  tileTop: {
    flexDirection: "row",
    alignItems: "center",
  },
  value: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.xs,
  },
  figure: {
    lineHeight: 25,
  },
  sub: {
    fontFamily: fontFamily.medium,
  },
  strip: {
    minHeight: 20,
    justifyContent: "flex-end",
    marginTop: spacing.xs,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: spacing.md,
    marginTop: spacing.lg,
  },
  action: {
    width: "25%",
    alignItems: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.xxs,
  },
  actionIcon: {
    width: touch.comfortable,
    height: touch.comfortable,
    borderRadius: radius.lg,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accentTint,
  },
  actionLabel: {
    textAlign: "center",
    fontFamily: fontFamily.medium,
  },
  facts: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: spacing.md,
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  fact: {
    width: "50%",
    paddingRight: spacing.sm,
  },
  factWide: {
    width: "100%",
  },
  pressed: {
    opacity: 0.7,
  },
});

/** The one green button at a sheet's foot: full width, and flat because the sheet already floats. */
export const sheetButton = {
  alignSelf: "stretch",
  minHeight: touch.comfortable,
  marginTop: spacing.lg,
  boxShadow: "none",
} as const;
