import { useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { Href } from "expo-router";
import type { NoticeDetail, NoticeFile } from "@repo/contracts";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { ConfirmSheet } from "../../components/confirm-sheet";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { FormField } from "../../components/form-field";
import { FormSheet } from "../../components/form-sheet";
import { LinkRow } from "../../components/link-row";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { SectionLabel } from "../../components/section-label";
import { SegmentBar } from "../../components/segment-bar";
import { Skeleton } from "../../components/skeleton";
import { StatusPill } from "../../components/status-pill";
import { ThemedText } from "../../components/themed-text";
import { useActiveSchoolName } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { useUnsavedChanges } from "../../hooks/use-unsaved-changes";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { errorMessage, toFriendlyError } from "../../lib/errors";
import {
  RETURN_NOTE_MAX,
  TAG_ICON,
  alertWaitsForMorning,
  audienceLine,
  groupMessage,
  midSentence,
  noticeTime,
  reachLines,
  type SendKind,
} from "../../lib/notices";
import { noticesCopy } from "../../lib/notices-copy";
import { trpc } from "../../lib/trpc";
import { shareOnWhatsapp } from "../../lib/whatsapp";
import { colors } from "../../theme/brand-admin";
import { fontSize, spacing } from "../../theme/tokens";
import { PhotoStrip } from "../homework/ui";
import { STATE_TONE } from "./state-tone";
import { Composer, Messages, Replies, afterSend, type Drafts, type SetDraft } from "./replies";
import { useNoticeScope, useRefreshNotices } from "./use-notices";

const words = noticesCopy.detail;
/** The reader's own reply, among the drafts kept by conversation. */
const OWN = "own";

type Sheet = "takeBack" | "approve" | "sendBack";

/** One notice: the message, who got it, what this person may do, and the replies. */
export function NoticeScreen() {
  const { id, tab: asked, did } = useLocalSearchParams<{ id: string; tab?: string; did?: SendKind }>();
  const { scope, ready } = useNoticeScope();
  const mayRead = usePermissions().has("announcement:read");
  const [tab, setTab] = useState<"notice" | "replies">(asked === "replies" ? "replies" : "notice");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [drafts, setDrafts] = useState<Drafts>({});
  const setDraft: SetDraft = (key, draft) =>
    setDrafts(({ [key]: _old, ...rest }) => (draft ? { ...rest, [key]: draft } : rest));
  const query = trpc.notice.get.useQuery({ ...scope, noticeId: id }, { enabled: ready && mayRead, staleTime: 0 });
  const refresh = useRefreshNotices();

  useUnsavedChanges(
    Object.values(drafts).some((d) => d.text.trim()),
    { title: words.draftTitle, body: words.draftBody, keepEditing: copy.forms.keepEditing, discard: copy.forms.discard },
  );

  const n = query.data;
  // Conversations exist once it has gone out; with replies off there is nothing to open.
  const hasReplies = Boolean(n?.may.answer && n.replies && (n.replies.total > 0 || (n.repliesOn && n.state === "sent")));
  const showing = hasReplies ? tab : "notice";

  return (
    <ScreenFrame
      title={words.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={copy.common.back}
      // Opened from a link there is nothing behind it.
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/notices" as Href))}
      onRefresh={() => {
        setNow(new Date());
        void refresh();
      }}
      refreshing={query.isRefetching}
      footer={
        n?.may.approve ? (
          <View style={styles.decide}>
            <CapsuleButton title={words.sendBack} variant="secondary" onPress={() => setSheet("sendBack")} style={styles.grow} testID="notice-send-back" />
            <CapsuleButton title={words.approve} onPress={() => setSheet("approve")} style={styles.grow} testID="notice-approve" />
          </View>
        ) : undefined
      }
    >
      {!mayRead ? (
        <EmptyState icon="lock" title={copy.errors.forbidden} />
      ) : n ? (
        <>
          {hasReplies ? (
            <View style={styles.tabs}>
              <SegmentBar
                label={words.title}
                value={showing}
                options={[
                  { value: "notice", label: words.tabNotice, testID: "notice-tab-notice" },
                  { value: "replies", label: words.tabReplies(n.replies?.total ?? 0), testID: "notice-tab-replies" },
                ]}
                onChange={setTab}
              />
            </View>
          ) : null}
          {showing === "replies" ? (
            <Replies noticeId={n.id} canAnswer={n.state === "sent"} now={now} drafts={drafts} setDraft={setDraft} />
          ) : (
            <Body n={n} now={now} did={did} drafts={drafts} setDraft={setDraft} onSheet={setSheet} />
          )}
          {sheet === "takeBack" ? <TakeBack n={n} onClose={() => setSheet(null)} /> : null}
          {sheet === "approve" ? <Approve n={n} onClose={() => setSheet(null)} /> : null}
          {sheet === "sendBack" ? <SendBack n={n} onClose={() => setSheet(null)} /> : null}
        </>
      ) : query.isError ? (
        toFriendlyError(query.error).kind === "notFound" ? (
          <EmptyState icon="notice" title={words.gone.title} message={words.gone.body} testID="notice-gone" />
        ) : (
          <ErrorCard cause={query.error} onRetry={() => void query.refetch()} />
        )
      ) : (
        <View style={styles.stack}>
          <Skeleton height={240} />
          <Skeleton height={84} />
        </View>
      )}
    </ScreenFrame>
  );
}

function Body({
  n,
  now,
  did,
  drafts,
  setDraft,
  onSheet,
}: {
  n: NoticeDetail;
  now: Date;
  did?: SendKind;
  drafts: Drafts;
  setDraft: SetDraft;
  onSheet: (sheet: Sheet) => void;
}) {
  const school = useActiveSchoolName() ?? "";
  const tone = STATE_TONE[n.state];
  const at = n.publishAt ?? (n.state === "sent" ? n.createdAt : null);
  const ahead = n.state === "scheduled" || n.state === "waiting" || n.state === "returned";
  const time = at && (ahead ? noticesCopy.goesOut(midSentence(noticeTime(at, now))) : noticeTime(at, now));
  const mayShare = n.state === "sent" && (n.audience.toFamilies || n.may.takeBack);
  const manages = n.may.takeBack || n.may.approve;
  const reach = manages && n.state !== "taken_back" ? reachLines(n.reach, n.audience) : null;
  const done = did && DONE_STATE[did].includes(n.state) ? words.did[did] : null;

  return (
    <>
      {done ? <Notice tone="positive" icon="checkCircle" title={done} style={styles.top} testID="notice-did" /> : null}
      {n.state === "returned" ? (
        <Notice
          tone="caution"
          title={words.returnedBy(n.decidedByName)}
          message={n.returnNote ?? undefined}
          style={styles.top}
          testID="notice-returned"
        />
      ) : null}
      <Card style={styles.paper}>
        <View style={styles.line}>
          <AppIcon name={TAG_ICON[n.tag]} size={17} color={colors.muted} />
          <ThemedText variant="meta" style={styles.grow}>
            {noticesCopy.tags[n.tag]}
          </ThemedText>
          {tone ? <StatusPill label={noticesCopy.states[n.state]} tone={tone} /> : null}
        </View>
        <ThemedText variant="title" style={styles.title} selectable accessibilityRole="header">
          {n.title}
        </ThemedText>
        <ThemedText variant="meta">
          {[n.mine ? words.byYou : n.authorName, time, n.edited ? words.edited : null].filter(Boolean).join(" · ")}
        </ThemedText>
        <ThemedText variant="body" style={styles.words} selectable>
          {n.body}
        </ThemedText>
        <Files files={n.files} />
      </Card>

      <SectionLabel style={styles.label}>{n.state === "sent" ? words.sentTo : n.state === "taken_back" ? words.takenFrom : words.willGet}</SectionLabel>
      <Card style={styles.who}>
        <ThemedText variant="name">{audienceLine(n.audience, Infinity)}</ThemedText>
        {reach?.lines.map((line) => (
          <ThemedText key={line} variant="body" color={colors.muted}>
            {line}
          </ThemedText>
        ))}
      </Card>

      {n.may.reply || n.myMessages.length > 0 ? (
        <OwnReply n={n} now={now} draft={drafts[OWN] ?? null} setDraft={(d) => setDraft(OWN, d)} />
      ) : null}

      {mayShare || n.may.edit || n.may.takeBack ? (
        <Card padless style={styles.actions}>
          {n.may.edit ? (
            <LinkRow
              first
              icon="edit"
              title={n.state === "returned" ? words.editAgain : words.edit}
              onPress={() => router.push({ pathname: "/notices/write", params: { id: n.id } } as unknown as Href)}
              testID="notice-edit"
            />
          ) : null}
          {mayShare ? (
            <LinkRow first={!n.may.edit} icon="whatsapp" title={words.share} onPress={() => shareOnWhatsapp(groupMessage(n, school))} testID="notice-share" />
          ) : null}
          {n.may.takeBack ? (
            <LinkRow first={!n.may.edit && !mayShare} icon="resubmit" title={words.takeBack} onPress={() => onSheet("takeBack")} testID="notice-take-back" />
          ) : null}
        </Card>
      ) : null}
    </>
  );
}

/** Where a notice stands right after each act; a later visit by the same link says nothing. */
const DONE_STATE: Record<SendKind, NoticeDetail["state"][]> = {
  now: ["sent"],
  schedule: ["scheduled"],
  approval: ["waiting"],
  save: ["sent", "scheduled", "waiting"],
};

function Files({ files }: { files: readonly NoticeFile[] }) {
  const c = noticesCopy.files;
  const photos = files.filter((f) => f.kind === "photo");
  const pdfs = files.filter((f) => f.kind === "pdf");
  if (files.length === 0) return null;
  return (
    <View style={styles.files}>
      <PhotoStrip size={104} photos={photos.map((f) => ({ id: f.objectId, url: f.url, thumbUrl: f.thumbUrl, width: f.width, height: f.height }))} />
      {pdfs.map((f) => (
        <Pressable
          key={f.objectId}
          accessibilityRole="link"
          accessibilityLabel={c.openPdf(f.name)}
          onPress={() => void Linking.openURL(f.url).catch(() => Alert.alert(c.openFailed))}
          style={({ pressed }) => [styles.pdf, pressed ? styles.pressed : null]}
          testID={`notice-pdf-${f.objectId}`}
        >
          <AppIcon name="document" size={20} color={colors.muted} />
          <ThemedText variant="bodyStrong" numberOfLines={1} ellipsizeMode="middle" style={styles.grow}>
            {f.name}
          </ThemedText>
          <AppIcon name="openOut" size={16} color={colors.muted} />
        </Pressable>
      ))}
    </View>
  );
}

/** A staff member who got it writes back, privately. */
function OwnReply({ n, now, draft, setDraft }: { n: NoticeDetail; now: Date; draft: Drafts[string] | null; setDraft: (d: Drafts[string] | null) => void }) {
  const { scope } = useNoticeScope();
  const refresh = useRefreshNotices();
  const reply = trpc.notice.reply.useMutation();
  const send = () => {
    if (!draft?.text.trim() || reply.isPending) return;
    reply.mutate(
      { ...scope, noticeId: n.id, clientKey: draft.key, body: draft.text.trim() },
      {
        onSuccess: (messages) => {
          setDraft(afterSend(draft, messages));
          void refresh();
        },
      },
    );
  };
  return (
    <>
      <SectionLabel style={styles.label}>{words.yourReply}</SectionLabel>
      <Card style={styles.own}>
        {n.myMessages.length > 0 ? <Messages messages={n.myMessages} now={now} schoolSide={false} /> : null}
        {n.may.reply ? (
          <>
            {n.myMessages.length === 0 ? <ThemedText variant="meta">{words.yourReplyHelp}</ThemedText> : null}
            <Composer placeholder={words.replyPlaceholder} draft={draft} setDraft={setDraft} busy={reply.isPending} onSend={send} />
            {reply.isError ? (
              <ThemedText variant="meta" color={colors.tone.critical.fg} accessibilityLiveRegion="polite">
                {errorMessage(reply.error)}
              </ThemedText>
            ) : null}
          </>
        ) : null}
      </Card>
    </>
  );
}

function TakeBack({ n, onClose }: { n: NoticeDetail; onClose: () => void }) {
  const c = noticesCopy.takeBackSheet;
  const { scope } = useNoticeScope();
  const refresh = useRefreshNotices();
  const run = trpc.notice.takeBack.useMutation({
    onSuccess: () => {
      void refresh();
      onClose();
    },
  });
  return (
    <ConfirmSheet
      title={c.title}
      body={n.state === "sent" ? c.sent : c.notSent}
      confirmLabel={c.confirm}
      keepLabel={c.keep}
      tone="destructive"
      submitting={run.isPending}
      error={run.error}
      onConfirm={() => run.mutate({ ...scope, noticeId: n.id })}
      onClose={onClose}
      testIDPrefix="notice-take-back-sheet"
    />
  );
}

function Approve({ n, onClose }: { n: NoticeDetail; onClose: () => void }) {
  const c = noticesCopy.approveSheet;
  const { scope } = useNoticeScope();
  const refresh = useRefreshNotices();
  const [now] = useState(() => new Date());
  const run = trpc.notice.approve.useMutation({
    onSuccess: () => {
      void refresh();
      onClose();
    },
    // Someone else decided first: show where it stands.
    onError: () => void refresh(),
  });
  const later = n.publishAt && new Date(n.publishAt) > now ? new Date(n.publishAt) : null;
  const quiet = alertWaitsForMorning(later ?? now) ? (later ? noticesCopy.review.quietLater : noticesCopy.review.quietNow) : null;
  return (
    <ConfirmSheet
      title={c.title}
      body={[later ? c.later(midSentence(noticeTime(later.toISOString(), now))) : c.now, quiet].filter(Boolean).join(" ")}
      confirmLabel={later ? c.confirmLater : c.confirm}
      keepLabel={c.keep}
      submitting={run.isPending}
      error={run.error}
      onConfirm={() => run.mutate({ ...scope, noticeId: n.id })}
      onClose={onClose}
      testIDPrefix="notice-approve-sheet"
    />
  );
}

function SendBack({ n, onClose }: { n: NoticeDetail; onClose: () => void }) {
  const c = noticesCopy.sendBackSheet;
  const { scope } = useNoticeScope();
  const refresh = useRefreshNotices();
  const [note, setNote] = useState("");
  const [asked, setAsked] = useState(false);
  const run = trpc.notice.sendBack.useMutation({
    onSuccess: () => {
      void refresh();
      onClose();
    },
    onError: () => void refresh(),
  });
  return (
    <FormSheet
      title={c.title}
      onClose={onClose}
      testIDPrefix="notice-send-back-sheet"
      footer={
        <CapsuleButton
          title={c.confirm}
          loading={run.isPending}
          onPress={() => {
            setAsked(true);
            if (note.trim()) run.mutate({ ...scope, noticeId: n.id, note: note.trim() });
          }}
          style={styles.stretch}
          testID="notice-send-back-confirm"
        />
      }
    >
      <FormField
        label={c.label(n.authorName)}
        value={note}
        onChangeText={setNote}
        placeholder={c.placeholder}
        multiline
        maxLength={RETURN_NOTE_MAX}
        error={run.isError ? errorMessage(run.error) : asked && !note.trim() ? c.needNote : undefined}
        testID="notice-send-back-note"
      />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  grow: { flex: 1, minWidth: 0 },
  stretch: { alignSelf: "stretch" },
  decide: { flexDirection: "row", gap: spacing.sm },
  tabs: { marginBottom: spacing.lg },
  top: { marginBottom: spacing.md },
  paper: { gap: spacing.sm },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 26 },
  title: { fontSize: fontSize.title, letterSpacing: -0.3 },
  words: { marginTop: spacing.sm, fontSize: fontSize.callout, lineHeight: 25 },
  files: { marginTop: spacing.sm, gap: spacing.sm },
  pdf: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 52,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  pressed: { opacity: 0.6 },
  label: { marginTop: spacing.xl, marginBottom: spacing.sm },
  who: { gap: spacing.xs },
  own: { gap: spacing.md },
  actions: { marginTop: spacing.xl },
});
