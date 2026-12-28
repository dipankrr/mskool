import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { useDebounced } from "../../hooks/use-debounced";
import { usePermissions } from "../../hooks/use-permissions";
import { useSessionOpen } from "../../hooks/use-session-open";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { feesSetupCopy } from "../../lib/fees-setup-copy";
import { formatReadableDate, todayIso } from "../../lib/format";
import { formatMoney, sumMoney } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, radius, spacing } from "../../theme/tokens";
import { StudentFace } from "../students/list/student-face";
import { BookPage, cardStyle, Finder, MoneyTile, TopPill } from "./books/ui";
import { ServiceSheet, type Done } from "./services-sheets";
import { CardAction, GroupHead } from "./setup-parts";
import { useStudentSearch, type Picked } from "./student-picker";
import type { FeeSetupDesk } from "./types";

const words = feesSetupCopy.services;
const iconOf = (name: string) => (/transport|bus|van\b/i.test(name) ? "bus" : "stack");
type Service = FeeSetupDesk["services"][number];
/** Each service keeps its colour across the page, in the order of its name. */
const TINTS = [colors.blueTile, colors.entry.off, colors.entry.in, colors.entry.added] as const;

/**
 * Who uses transport, hostel and the other optional fees, by service and route,
 * and one student's services
 * (`docs/design/mobile/prototype/fees-more-screens.html`).
 */
export function FeeServicesScreen() {
  const { studentId, studentName } = useLocalSearchParams<{ studentId?: string; studentName?: string }>();
  const { organizationId, schoolId, academicYear, ready, yearPending } = useActiveContext();
  const { has } = usePermissions();
  const allowed = has("fee_structure:read") && has("student:read");

  const plain = (body: ReactNode) => (
    <ScreenFrame title={words.title} backAccessibilityLabel={copy.common.back} titleTestID="fee-services-title">
      {body}
    </ScreenFrame>
  );
  if (!allowed) return plain(<EmptyState icon="lock" title={copy.fees.setup.services.deniedTitle} message={copy.fees.setup.services.deniedBody} testID="fee-services-denied" />);
  if (!ready || yearPending)
    return plain(
      <View style={styles.gap}>
        <Skeleton height={110} />
        <Skeleton height={180} />
      </View>,
    );
  if (!organizationId || !schoolId) return plain(<EmptyState icon="school" title={copy.fees.noBranchTitle} message={copy.fees.noBranchBody} testID="fee-services-no-branch" />);
  if (!academicYear) return plain(<EmptyState icon="calendar" title={copy.fees.ledger.noYearTitle} message={copy.fees.ledger.noYearBody} testID="fee-services-no-year" />);

  const scope = { organizationId, schoolId, academicYearId: academicYear.id };
  const session = { startDate: academicYear.startDate, endDate: academicYear.endDate };
  return studentId ? <OneStudent scope={scope} session={session} studentId={studentId} name={studentName || copy.fees.collect.studentFallback} /> : <Everyone scope={scope} session={session} />;
}

type Scope = { organizationId: string; schoolId: string; academicYearId: string };
type Session = { startDate: string; endDate: string };

/** What the add and edit sheets need, and whether this person may use them. */
function useServiceSetup(scope: Scope, studentId: string | null) {
  const { has } = usePermissions();
  const sessionOpen = useSessionOpen();
  const canRead = has("fee_head:read");
  const heads = trpc.fees.head.list.useQuery({ organizationId: scope.organizationId, schoolId: scope.schoolId }, { enabled: canRead, staleTime: 5 * 60_000 });
  const record = trpc.fees.assignment.byStudent.useQuery({ ...scope, studentId: studentId ?? "" }, { enabled: Boolean(studentId) && has("student_fee_assignment:read"), staleTime: 30_000 });
  return {
    heads: heads.data ?? [],
    optional: (heads.data ?? []).filter((row) => row.category === "optional"),
    billed: Boolean(record.data),
    canCreate: has("fee_structure:create") && sessionOpen && canRead,
    canUpdate: has("fee_structure:update") && sessionOpen,
  };
}

function Everyone({ scope, session }: { scope: Scope; session: Session }) {
  const [adding, setAdding] = useState<Picked | "pick" | null>(null);
  const picked = adding !== null && adding !== "pick" ? adding : null;
  const [notice, setNotice] = useState<Done | null>(null);
  const setup = useServiceSetup(scope, picked?.id ?? null);
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), 300);
  const [only, setOnly] = useState<string | null>(null);
  const today = todayIso();

  const desk = trpc.fees.dashboard.setupDesk.useQuery(scope, { staleTime: 30_000 });
  const { query: found, rows: foundRows } = useStudentSearch(scope, search);

  // A service that has ended stays on the student's own page.
  const live = useMemo(() => (desk.data?.services ?? []).filter((row) => !row.subscribedTo || row.subscribedTo >= today), [desk.data, today]);
  const kinds = useMemo(() => {
    const map = new Map<string, { id: string; name: string; rows: Service[] }>();
    for (const row of live) {
      const kind = map.get(row.feeHeadId) ?? { id: row.feeHeadId, name: row.headName, rows: [] };
      kind.rows.push(row);
      map.set(row.feeHeadId, kind);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [live]);
  const tintOf = (id: string) => TINTS[Math.max(0, kinds.findIndex((kind) => kind.id === id)) % TINTS.length]!;

  const shown = useMemo(() => {
    const text = search.toLowerCase();
    return live.filter((row) => (!only || row.feeHeadId === only) && (!text || [row.studentName, row.serviceDetail, row.headName].some((value) => value?.toLowerCase().includes(text))));
  }, [live, only, search]);
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; headId: string; name: string; detail: string | null; rows: Service[] }>();
    for (const row of shown) {
      const detail = row.serviceDetail?.trim() || null;
      const key = `${row.feeHeadId}:${detail?.toLowerCase() ?? ""}`;
      const group = map.get(key) ?? { key, headId: row.feeHeadId, name: row.headName, detail, rows: [] };
      group.rows.push(row);
      map.set(key, group);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name) || (a.detail ?? "~").localeCompare(b.detail ?? "~"));
  }, [shown]);
  const shownIds = new Set(shown.map((row) => row.studentId));
  const using = new Set(live.map((row) => row.studentId));
  const others = foundRows.filter((row) => !shownIds.has(row.id));
  // Started already: what this month's bills carry.
  const monthly = sumMoney(live.filter((row) => row.subscribedFrom <= today).map((row) => row.monthlyAmount));

  const open = (id: string, name: string) => router.push({ pathname: "/fees/setup/services", params: { studentId: id, studentName: name } });

  return (
    <>
    <BookPage
      title={words.title}
      actions={setup.canCreate ? <TopPill icon="add" label={words.addShort} say={words.addSay} onPress={() => setAdding("pick")} testID="fee-services-add" /> : undefined}
      head={
        <>
          {notice ? (
            <View style={styles.told}>
              <Notice tone={notice.tone} message={notice.message} testID="fee-services-notice" />
            </View>
          ) : null}
          {desk.data && live.length ? (
            <View style={[cardStyle, styles.top]}>
              <ThemedText variant="meta">{words.monthly}</ThemedText>
              <View style={styles.sum}>
                <ThemedText numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.big} testID="fee-services-monthly">
                  {formatMoney(monthly)}
                </ThemedText>
                <ThemedText variant="meta">{words.using(using.size)}</ThemedText>
              </View>
            </View>
          ) : null}
          <Finder value={typed} onChange={setTyped} placeholder={words.search} testID="fee-services" />
          {kinds.length > 1 ? (
            <View style={styles.chips} accessibilityRole="tablist">
              {[{ id: null, name: words.all, n: using.size }, ...kinds.map((kind) => ({ id: kind.id, name: kind.name, n: kind.rows.length }))].map((chip) => {
                const on = only === chip.id;
                return (
                  <Pressable key={chip.id ?? "all"} accessibilityRole="tab" accessibilityState={{ selected: on }} hitSlop={{ top: 4, bottom: 4 }} onPress={() => setOnly(chip.id)} style={[styles.chip, on ? styles.chipOn : null]} testID={`fee-services-kind-${chip.id ?? "all"}`}>
                    <ThemedText variant="chip" color={on ? colors.onAccent : colors.ink}>
                      {chip.name} {chip.n}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <View style={styles.block}>
            {desk.isError && !desk.data ? (
              <ErrorCard cause={desk.error} onRetry={() => void desk.refetch()} testID="fee-services-error" />
            ) : !desk.data ? (
              <View style={styles.gap}>
                <Skeleton height={180} />
                <Skeleton height={180} />
              </View>
            ) : search ? (
              groups.length === 0 && others.length === 0 && !found.isFetching && !found.isError ? (
                <EmptyState icon="search" title={words.noMatchTitle} message={words.noMatchBody} testID="fee-services-search-empty" />
              ) : null
            ) : live.length === 0 ? (
              <EmptyState icon="students" title={words.noneTitle} message={words.noneBody} testID="fee-services-prompt" />
            ) : null}
          </View>
        </>
      }
      days={groups}
      dayKey={(group) => group.key}
      renderDay={(group) => (
        <View style={cardStyle}>
          <GroupHead icon={iconOf(group.name)} tint={tintOf(group.headId)} title={group.detail ?? group.name} sub={[group.detail ? group.name : null, words.using(group.rows.length)].filter(Boolean).join(" · ")}>
            <MoneyTile tone="in">{formatMoney(sumMoney(group.rows.map((row) => row.monthlyAmount)))}</MoneyTile>
          </GroupHead>
          {group.rows.map((row) => (
            <PersonLine
              key={row.id}
              id={row.studentId}
              name={row.studentName}
              photo={row.photo}
              meta={[
                [row.className, row.sectionName].filter(Boolean).join(" "),
                row.subscribedFrom > today ? words.starts(formatReadableDate(row.subscribedFrom)) : row.subscribedTo ? words.ends(formatReadableDate(row.subscribedTo)) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              amount={formatMoney(row.monthlyAmount)}
              onPress={() => open(row.studentId, row.studentName)}
            />
          ))}
        </View>
      )}
      foot={
        found.isError && search.length > 1 ? (
          <View style={styles.block}>
            <ErrorCard cause={found.error} onRetry={() => void found.refetch()} testID="fee-services-search-error" />
          </View>
        ) : others.length ? (
          <View style={[cardStyle, styles.others]}>
            <ThemedText variant="name" style={styles.othersHead}>
              {words.others}
            </ThemedText>
            {others.map((row) => (
              <PersonLine key={row.id} id={row.id} name={row.name} photo={row.photo} meta={[row.meta, using.has(row.id) ? null : words.noService].filter(Boolean).join(" · ")} onPress={() => open(row.id, row.name)} />
            ))}
          </View>
        ) : null
      }
      onRefresh={() => void Promise.all([desk.refetch(), search.length > 1 ? found.refetch() : null])}
      refreshing={desk.isRefetching}
      testID="fee-services"
    />
      {adding ? (
        <ServiceSheet
          {...scope}
          session={session}
          student={picked}
          onPick={setAdding}
          heads={setup.optional}
          billed={setup.billed}
          onClose={() => setAdding(null)}
          onDone={(result) => {
            setAdding(null);
            if (result && picked) setNotice({ ...result, message: `${picked.name}: ${result.message}` });
          }}
        />
      ) : null}
    </>
  );
}

function PersonLine({ id, name, photo, meta, amount, onPress }: { id: string; name: string; photo: Service["photo"]; meta: string; amount?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[name, meta, amount ? `${amount} ${words.perMonth}` : null].filter(Boolean).join(", ")} onPress={onPress} style={({ pressed }) => [styles.row, styles.divider, pressed ? styles.pressed : null]} testID={`fee-services-student-${id}`}>
      <StudentFace id={id} name={name} photo={photo} size={38} />
      <View style={styles.grow}>
        <ThemedText variant="name" numberOfLines={1} maxFontSizeMultiplier={1.4}>
          {name}
        </ThemedText>
        {meta ? <ThemedText variant="meta">{meta}</ThemedText> : null}
      </View>
      {amount ? (
        <ThemedText variant="name" maxFontSizeMultiplier={1.2} style={styles.figures}>
          {amount}
        </ThemedText>
      ) : null}
      <AppIcon name="chevronRight" size={18} color={colors.chevron} />
    </Pressable>
  );
}

function OneStudent({ scope, session, studentId, name }: { scope: Scope; session: Session; studentId: string; name: string }) {
  const { organizationId, schoolId } = scope;
  const { has } = usePermissions();
  const sessionOpen = useSessionOpen();
  const { heads, optional, billed, canCreate, canUpdate } = useServiceSetup(scope, studentId);
  /** The service being changed, or "new". */
  const [sheet, setSheet] = useState<string | null>(null);
  const [notice, setNotice] = useState<Done | null>(null);
  const today = todayIso();

  const branch = { organizationId, schoolId };
  const services = trpc.fees.subscription.list.useQuery({ ...scope, includeHistory: true, studentId }, { staleTime: 30_000 });
  const cancel = trpc.fees.subscription.cancel.useMutation();
  const utils = trpc.useUtils();

  const running = (row: { status: string; subscribedTo: string | null }) => row.status === "active" && (!row.subscribedTo || row.subscribedTo >= today);
  const rows = [...(services.data ?? [])].sort((a, b) => Number(running(b)) - Number(running(a)) || b.subscribedFrom.localeCompare(a.subscribedFrom));
  const headName = (id: string) => heads.find((row) => row.id === id)?.name ?? copy.fees.setup.structure.headUnknown;

  /** Kept when a price is changed, for the months billed at it. */
  const replaced = (row: (typeof rows)[number]) => row.status === "cancelled" && rows.some((other) => other.status === "active" && other.feeHeadId === row.feeHeadId && other.subscribedFrom === row.subscribedFrom);
  const editing = rows.find((row) => row.id === sheet);

  const stop = (id: string) => {
    Alert.alert(copy.fees.setup.services.cancelTitle, copy.fees.setup.services.cancelBody, [
      { text: copy.common.cancel, style: "cancel" },
      {
        text: words.stop,
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await cancel.mutateAsync({ ...branch, id });
              await Promise.all([utils.fees.subscription.list.invalidate(), utils.fees.matrix.list.invalidate(), utils.fees.installment.dues.invalidate(), utils.fees.dashboard.invalidate()]);
              setNotice({ tone: "positive", message: copy.fees.setup.services.cancelled });
            } catch (cause) {
              setNotice({ tone: "critical", message: toFriendlyError(cause).message });
            }
          })();
        },
      },
    ]);
  };
  const done = (result: Done | null) => {
    setSheet(null);
    if (result) setNotice(result);
  };

  const head = (
    <View style={[styles.gap, styles.first]}>
      {notice ? (
        <View style={styles.side}>
          <Notice tone={notice.tone} message={notice.message} testID="fee-services-notice" />
        </View>
      ) : null}
      <View style={cardStyle}>
        <GroupHead icon="stack" tint={colors.blueTile} title={copy.fees.setup.services.subscriptionsTitle} />
        {services.isError && !services.data ? (
          <View style={styles.pad}>
            <ErrorCard cause={services.error} onRetry={() => void services.refetch()} testID="fee-services-subscriptions-error" />
          </View>
        ) : !services.data ? (
          <View style={styles.pad}>
            <Skeleton height={60} />
          </View>
        ) : rows.length === 0 ? (
          <ThemedText variant="body" color={colors.muted} style={[styles.pad, styles.divider]}>
            {words.nothing}
          </ThemedText>
        ) : null}
        {rows.map((row) => {
          const on = running(row);
          return (
            <View key={row.id} style={[styles.item, styles.divider]} testID={`fee-services-item-${row.id}`}>
              <View style={styles.pairLine}>
                <ThemedText variant="name" color={on ? colors.ink : colors.muted} style={styles.grow}>
                  {headName(row.feeHeadId)}
                </ThemedText>
                <ThemedText variant="name" color={on ? colors.ink : colors.muted} style={styles.figures}>
                  {formatMoney(row.monthlyAmount)}
                  <ThemedText variant="meta"> {words.perMonth}</ThemedText>
                </ThemedText>
              </View>
              {row.serviceDetail ? <ThemedText variant="meta">{row.serviceDetail}</ThemedText> : null}
              <View style={styles.pairLine}>
                <View style={styles.grow}>
                  <ThemedText variant="meta">
                    {row.subscribedTo ? words.fromTo(formatReadableDate(row.subscribedFrom), formatReadableDate(row.subscribedTo)) : row.subscribedFrom > today ? words.starts(formatReadableDate(row.subscribedFrom)) : words.from(formatReadableDate(row.subscribedFrom))}
                  </ThemedText>
                </View>
                {!on ? (
                  <ThemedText variant="chip" color={colors.muted}>
                    {replaced(row) ? words.earlier : words.stopped}
                  </ThemedText>
                ) : canUpdate ? (
                  <>
                    <CapsuleButton title={words.edit} variant="secondary" size="mini" onPress={() => setSheet(row.id)} testID={`fee-services-edit-${row.id}`} />
                    <CapsuleButton title={words.stop} variant="destructive" size="mini" disabled={cancel.isPending} onPress={() => stop(row.id)} testID={`fee-services-cancel-${row.id}`} />
                  </>
                ) : null}
              </View>
            </View>
          );
        })}
        {canCreate ? <CardAction label={words.add} onPress={() => setSheet("new")} testID="fee-services-add-subscription" /> : null}
      </View>

      <View style={[styles.pairLine, styles.side]}>
        {has("fee_report:read") ? <CapsuleButton title={words.openFees} variant="secondary" size="compact" onPress={() => router.push({ pathname: "/fees/student/[studentId]", params: { studentId } })} style={styles.grow} testID="fee-services-open-fees" /> : null}
        {has("fee_payment:create") && sessionOpen ? <CapsuleButton title={words.collect} size="compact" onPress={() => router.push({ pathname: "/fees/collect/[studentId]", params: { studentId, studentName: name } })} style={styles.grow} testID="fee-services-collect" /> : null}
      </View>
    </View>
  );

  return (
    <>
      <BookPage
        title={name}
        sub={words.title}
        head={head}
        days={NONE}
        dayKey={String}
        renderDay={() => <View />}
        onRefresh={() => void services.refetch()}
        refreshing={services.isRefetching}
        testID="fee-services-student"
      />
      {sheet === "new" || editing ? (
        <ServiceSheet {...scope} session={session} student={{ id: studentId, name }} editing={editing} heads={editing ? heads : optional} billed={billed} onClose={() => setSheet(null)} onDone={done} />
      ) : null}
    </>
  );
}

const NONE: string[] = [];

const styles = StyleSheet.create({
  gap: { gap: spacing.md },
  first: { marginTop: spacing.xs },
  side: { marginHorizontal: spacing.lg },
  told: { marginTop: spacing.xs, marginBottom: spacing.md, marginHorizontal: spacing.lg },
  block: { marginTop: spacing.md, marginHorizontal: spacing.lg },
  grow: { flex: 1, minWidth: 0 },
  pad: { paddingVertical: spacing.md, paddingHorizontal: spacing.lg },
  top: { marginTop: spacing.xs, paddingVertical: spacing.md, paddingHorizontal: spacing.lg },
  sum: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: spacing.md },
  big: { fontSize: 30, lineHeight: 38, fontFamily: fontFamily.semibold, letterSpacing: -0.8, fontVariant: ["tabular-nums"] },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md, marginHorizontal: spacing.lg },
  chip: { minHeight: 38, justifyContent: "center", paddingHorizontal: 14, borderRadius: radius.full, borderWidth: 1, borderColor: colors.cardLine, backgroundColor: colors.surface },
  chipOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  row: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, paddingLeft: spacing.lg, paddingRight: spacing.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.canvas },
  figures: { flexShrink: 0, fontVariant: ["tabular-nums"] },
  others: { marginTop: spacing.md },
  othersHead: { paddingVertical: spacing.md, paddingHorizontal: spacing.lg },
  item: { gap: 2, paddingVertical: spacing.md, paddingHorizontal: spacing.lg },
  pairLine: { flexDirection: "row", alignItems: "center", gap: spacing.md },
});
