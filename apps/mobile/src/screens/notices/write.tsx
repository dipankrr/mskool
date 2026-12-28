import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { Href } from "expo-router";
import { Image } from "expo-image";
import type { NoticeDetail, NoticeOptions, NoticeTag } from "@repo/contracts";

import { AppIcon } from "../../components/app-icon";
import type { AppIconName } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { DateField } from "../../components/date-field";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { SectionLabel } from "../../components/section-label";
import { SegmentBar } from "../../components/segment-bar";
import { Skeleton } from "../../components/skeleton";
import { SwitchRow } from "../../components/switch-row";
import { ThemedText } from "../../components/themed-text";
import { TimeField } from "../../components/time-field";
import { usePermissions } from "../../hooks/use-permissions";
import { useUnsavedChanges } from "../../hooks/use-unsaved-changes";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { errorMessage, isConflict, isLostReply } from "../../lib/errors";
import { todayIso } from "../../lib/format";
import { newId } from "../../lib/new-id";
import {
  BODY_MAX,
  TAGS,
  TAG_ICON,
  TITLE_MAX,
  audienceLine,
  audienceOf,
  pickFrom,
  pickedLabels,
  publishAtOf,
  sendKind,
  startingPick,
  startingWhen,
  type Picked,
  type When,
} from "../../lib/notices";
import { noticesCopy } from "../../lib/notices-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing, touch } from "../../theme/tokens";
import { AudienceSheet } from "./audience-sheet";
import { ReviewSheet } from "./review-sheet";
import { useNoticeFiles, type FileDraft, type NoticeFiles } from "./use-notice-files";
import { useNoticeScope, useRefreshNotices } from "./use-notices";

const words = noticesCopy.form;

/** Write a notice, or change one (`?id=`). */
export function NoticeWriteScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { has } = usePermissions();
  const { scope, ready } = useNoticeScope();
  const mayWrite = has("announcement:create");
  const options = trpc.notice.options.useQuery(scope, { enabled: ready && mayWrite, staleTime: 0 });
  // Fields start from what is saved now, never from an old copy on the phone.
  const saved = trpc.notice.get.useQuery({ ...scope, noticeId: id ?? "" }, { enabled: ready && mayWrite && Boolean(id), refetchOnMount: "always" });
  const title = id ? words.editTitle : words.newTitle;
  const failed = options.isError && !options.data ? options : id && saved.isError && !saved.data ? saved : null;

  if (mayWrite && !failed && options.data && (!id || (saved.data && saved.isFetchedAfterMount))) {
    const o = options.data;
    const canWrite = o.mayStaff || o.mayWholeSchool || o.classes.length > 0;
    if (id ? saved.data?.may.edit : canWrite) return <NoticeForm key={id ?? "new"} options={o} editing={(id && saved.data) || null} />;
    return (
      <ScreenFrame title={title} backAccessibilityLabel={copy.common.back}>
        {id ? (
          <EmptyState icon="lock" title={words.cantEditTitle} message={words.cantEditBody} />
        ) : (
          <EmptyState icon="stack" title={words.noClassesTitle} message={words.noClassesBody} testID="notice-no-classes" />
        )}
      </ScreenFrame>
    );
  }
  return (
    <ScreenFrame title={title} compactTitle titleInTopRow backAccessibilityLabel={copy.common.back}>
      {!mayWrite ? (
        <EmptyState icon="lock" title={copy.errors.forbidden} />
      ) : failed ? (
        <ErrorCard cause={failed.error} onRetry={() => void failed.refetch()} />
      ) : (
        <View style={styles.loading}>
          <Skeleton height={230} />
          <Skeleton height={44} />
          <Skeleton height={170} />
        </View>
      )}
    </ScreenFrame>
  );
}

function NoticeForm({ options, editing }: { options: NoticeOptions; editing: NoticeDetail | null }) {
  const { scope } = useNoticeScope();
  const utils = trpc.useUtils();
  const refresh = useRefreshNotices();
  const [tag, setTag] = useState<NoticeTag>(editing?.tag ?? "general");
  const [title, setTitle] = useState(editing?.title ?? "");
  const [body, setBody] = useState(editing?.body ?? "");
  const [picked, setPicked] = useState<Picked>(() => (editing ? pickFrom(editing, options) : startingPick(options)));
  const [when, setWhen] = useState<When>(() => startingWhen(editing?.publishAt ?? null, new Date()));
  const [repliesOn, setRepliesOn] = useState(editing?.repliesOn ?? true);
  const files = useNoticeFiles(editing?.files ?? [], editing?.id);
  const [sheet, setSheet] = useState<"who" | "review" | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [timePassed, setTimePassed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<Href | null>(null);
  // One id per written notice: pressing again after a lost reply is the same send.
  const [clientKey] = useState(newId);
  const lostWords = useRef<string | null>(null);
  const titleBox = useRef<TextInput>(null);
  const bodyBox = useRef<TextInput>(null);
  const tagBar = useRef<ScrollView>(null);

  const create = trpc.notice.create.useMutation();
  const update = trpc.notice.update.useMutation();

  // It can go out while it is being edited; from then on only the words change.
  const out = editing !== null && !editing.may.editAudience;
  const audience = audienceOf(picked);
  const who = audience ? audienceLine({ ...audience, labels: pickedLabels(picked, options) }) : null;
  const kind = sendKind({
    editing: editing && { state: editing.state, mine: editing.mine },
    needsApproval: options.needsApproval,
    later: when.later,
  });
  const waits = options.needsApproval || (editing?.state === "waiting" && !editing.mine);

  const written = JSON.stringify([tag, title, body, picked, when, repliesOn, files.files.map((f) => f.key)]);
  const [start] = useState({ written, tag });
  useUnsavedChanges(written !== start.written && !done, {
    title: words.leaveTitle,
    body: words.leaveBody,
    keepEditing: copy.forms.keepEditing,
    discard: copy.forms.discard,
  });
  // After the guard above has let go.
  useEffect(() => {
    if (done) router.dismissTo(done);
  }, [done]);

  const errors = {
    title: title.trim() ? null : words.errors.title,
    body: body.trim() ? null : words.errors.body,
    who: out || audience ? null : words.errors.who,
    when: !out && timePassed ? words.errors.when : null,
    files: files.busy ? words.errors.uploading : files.failed ? words.errors.failed : null,
  };

  const next = () => {
    setShowErrors(true);
    const at = publishAtOf(when);
    const late = !out && at !== null && hasPassed(at);
    setTimePassed(late);
    // The first gap may be scrolled out of sight: go to it.
    if (errors.title) titleBox.current?.focus();
    else if (errors.body) bodyBox.current?.focus();
    else if (errors.who) setSheet("who");
    if (errors.title || errors.body || errors.who || errors.files || late) return;
    setError(null);
    if (out) void submit();
    else setSheet("review");
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const content = { ...scope, tag, title: title.trim(), body: body.trim(), repliesOn, files: files.ready };
    const sentWords = JSON.stringify([content.title, content.body]);
    try {
      const result = editing
        ? await update.mutateAsync({ ...content, noticeId: editing.id, ...(out || !audience ? {} : { audience, publishAt: publishAtOf(when) }) })
        : await create.mutateAsync({ ...content, clientKey, audience: audience!, publishAt: publishAtOf(when) });
      // An earlier press may have gone through with other words; the server then kept those.
      if (!editing && lostWords.current && lostWords.current !== sentWords) {
        const kept = await utils.notice.get.fetch({ ...scope, noticeId: result.id }).catch(() => null);
        if (kept && (kept.title !== content.title || kept.body !== content.body)) Alert.alert(words.earlierWentTitle, words.earlierWentBody);
      }
      void refresh();
      setSheet(null);
      setDone({ pathname: "/notices/[id]", params: { id: result.id, did: kind } } as unknown as Href);
    } catch (cause) {
      if (isLostReply(cause)) lostWords.current ??= sentWords;
      // Decided, sent or taken back meanwhile: read where it stands now.
      if (editing && isConflict(cause)) void utils.notice.get.invalidate({ noticeId: editing.id });
      setError(cause);
      setBusy(false);
    }
  };

  return (
    <ScreenFrame
      title={editing ? words.editTitle : words.newTitle}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={copy.common.back}
      footer={
        <View style={styles.footer}>
          {showErrors && errors.files ? <ErrorLine text={errors.files} /> : null}
          {out && error ? <Notice tone="critical" message={errorMessage(error)} testID="notice-form-error" /> : null}
          <CapsuleButton
            title={out ? noticesCopy.review.send.save : words.next[kind]}
            onPress={next}
            loading={out && busy}
            style={styles.stretch}
            testID="notice-next"
          />
        </View>
      }
    >
      <Card style={styles.paper}>
        <TextInput
          ref={titleBox}
          value={title}
          onChangeText={setTitle}
          placeholder={words.titleLabel}
          placeholderTextColor={colors.muted}
          accessibilityLabel={words.titleLabel}
          accessibilityHint={showErrors ? (errors.title ?? undefined) : undefined}
          maxLength={TITLE_MAX}
          // Enter goes on to the message; a title is one line of words that may wrap.
          multiline
          submitBehavior="blurAndSubmit"
          returnKeyType="next"
          {...growOnWeb}
          style={styles.titleInput}
          testID="notice-title"
        />
        <Hint error={showErrors ? errors.title : null} left={TITLE_MAX - title.length} from={20} />
        <View style={styles.rule} />
        <MessageInput ref={bodyBox} value={body} onChange={setBody} />
        <Hint error={showErrors ? errors.body : null} left={BODY_MAX - body.length} from={200} />
      </Card>

      <SectionLabel style={styles.label}>{words.about}</SectionLabel>
      <ScrollView
        ref={tagBar}
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.tagsScroll}
        contentContainerStyle={styles.tags}
      >
        {TAGS.map((t) => {
          const on = t === tag;
          return (
            <Pressable
              key={t}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={noticesCopy.tags[t]}
              // An edited notice's own tag may start off the screen.
              onLayout={t === start.tag ? (e) => tagBar.current?.scrollTo({ x: e.nativeEvent.layout.x - spacing.xl, animated: false }) : undefined}
              onPress={() => setTag(t)}
              style={[styles.tag, on ? styles.tagOn : null]}
              testID={`notice-tag-${t}`}
            >
              <AppIcon name={TAG_ICON[t]} size={17} color={on ? colors.onAccent : colors.muted} />
              <ThemedText variant="chip" color={on ? colors.onAccent : colors.ink}>
                {noticesCopy.tags[t]}
              </ThemedText>
            </Pressable>
          );
        })}
      </ScrollView>

      <SectionLabel style={styles.label}>{noticesCopy.files.title}</SectionLabel>
      <Files files={files} />

      {out ? <Notice message={words.sentNote} icon="info" style={styles.sentNote} /> : null}

      <Card padless style={styles.settings}>
        {out ? null : (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${words.who}. ${who ?? words.whoEmpty}`}
              onPress={() => setSheet("who")}
              style={({ pressed }) => [styles.whoRow, pressed ? styles.pressed : null]}
              testID="notice-who"
            >
              <View style={styles.grow}>
                <ThemedText variant="meta">{words.who}</ThemedText>
                <ThemedText variant="name" color={who ? undefined : colors.muted} numberOfLines={2}>
                  {who ?? (options.mayStaff ? words.whoEmpty : words.whoEmptyClasses)}
                </ThemedText>
                {showErrors && errors.who ? <ErrorLine text={errors.who} /> : null}
              </View>
              <AppIcon name="chevronRight" size={18} color={colors.chevron} />
            </Pressable>
            <View style={[styles.block, styles.blockRule]}>
              <ThemedText variant="meta">{words.when}</ThemedText>
              <SegmentBar
                label={words.when}
                value={when.later ? "later" : "now"}
                options={[
                  { value: "now", label: words.now, testID: "notice-when-now" },
                  { value: "later", label: words.later, testID: "notice-when-later" },
                ]}
                onChange={(v) => {
                  setTimePassed(false);
                  setWhen((w) => ({ ...w, later: v === "later" }));
                }}
              />
              {when.later ? (
                <View>
                  <DateField
                    label={words.date}
                    value={when.day}
                    minimumDate={todayIso()}
                    onChange={(day) => {
                      setTimePassed(false);
                      setWhen((w) => ({ ...w, day }));
                    }}
                    testID="notice-date"
                  />
                  <TimeField
                    label={words.time}
                    value={when.time}
                    error={errors.when ?? undefined}
                    onChange={(time) => {
                      setTimePassed(false);
                      setWhen((w) => ({ ...w, time }));
                    }}
                    testID="notice-time"
                  />
                </View>
              ) : null}
            </View>
          </>
        )}
        <View style={[styles.replies, out ? null : styles.blockRule]}>
          <SwitchRow label={words.replies} help={words.repliesHelp} value={repliesOn} onChange={setRepliesOn} testID="notice-replies" />
        </View>
      </Card>

      {sheet === "who" ? <AudienceSheet options={options} picked={picked} onChange={setPicked} onClose={() => setSheet(null)} /> : null}
      {sheet === "review" && audience && !out ? (
        <ReviewSheet
          kind={kind}
          audience={audience}
          who={who ?? ""}
          publishAt={publishAtOf(when)}
          waits={waits}
          submitting={busy}
          error={error}
          onSubmit={() => void submit()}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </ScreenFrame>
  );
}

const hasPassed = (iso: string) => new Date(iso).getTime() <= Date.now();

/** Phones grow a multiline box by themselves; a browser needs telling. */
const growOnWeb = Platform.OS === "web" ? { numberOfLines: 1 } : {};

function MessageInput({ ref, value, onChange }: { ref: RefObject<TextInput | null>; value: string; onChange: (next: string) => void }) {
  const [height, setHeight] = useState(0);
  return (
    <TextInput
      ref={ref}
      value={value}
      onChangeText={onChange}
      placeholder={words.bodyPlaceholder}
      placeholderTextColor={colors.muted}
      accessibilityLabel={words.bodyLabel}
      multiline
      scrollEnabled={false}
      textAlignVertical="top"
      maxLength={BODY_MAX}
      onContentSizeChange={Platform.OS === "web" ? (e) => setHeight(e.nativeEvent.contentSize.height) : undefined}
      style={[styles.bodyInput, height > MESSAGE_HEIGHT ? { height } : null]}
      testID="notice-body"
    />
  );
}

function ErrorLine({ text }: { text: string }) {
  return (
    <ThemedText variant="meta" color={colors.tone.critical.fg} accessibilityLiveRegion="polite">
      {text}
    </ThemedText>
  );
}

/** What is wrong, or how much room is left once it runs short. */
function Hint({ error, left, from }: { error: string | null; left: number; from: number }) {
  if (error) return <ErrorLine text={error} />;
  return left <= from ? <ThemedText variant="meta">{words.left(left)}</ThemedText> : null;
}

function Files({ files }: { files: NoticeFiles }) {
  const c = noticesCopy.files;
  return (
    <View style={styles.files}>
      {files.files.length > 0 ? (
        <Card padless>
          {files.files.map((file, i) => (
            <FileRow key={file.key} file={file} first={i === 0} onRetry={() => files.retry(file)} onRemove={() => files.remove(file.key)} />
          ))}
        </Card>
      ) : null}
      {files.full ? null : (
        <View style={styles.adds}>
          <Add icon="camera" label={c.camera} onPress={() => void files.addPhotos("camera")} testID="notice-add-camera" />
          <Add icon="photos" label={c.photos} onPress={() => void files.addPhotos("library")} testID="notice-add-photos" />
          <Add icon="document" label={c.pdf} onPress={() => void files.addPdf()} testID="notice-add-pdf" />
        </View>
      )}
      {files.message ? <ErrorLine text={files.message} /> : null}
    </View>
  );
}

function Add({ icon, label, onPress, testID }: { icon: AppIconName; label: string; onPress: () => void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.add, pressed ? styles.pressed : null]} testID={testID}>
      <AppIcon name={icon} size={20} color={colors.accentDeep} />
      <ThemedText variant="chip" numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function FileRow({ file, first, onRetry, onRemove }: { file: FileDraft; first: boolean; onRetry: () => void; onRemove: () => void }) {
  const c = noticesCopy.files;
  const failed = file.status === "failed";
  return (
    <View style={[styles.file, first ? null : styles.blockRule]}>
      <Pressable
        accessibilityRole={failed ? "button" : undefined}
        accessibilityLabel={failed ? c.retry(file.name) : file.name}
        disabled={!failed}
        onPress={onRetry}
        style={styles.fileMain}
        testID="notice-file"
      >
        {file.kind === "photo" ? (
          <Image source={{ uri: file.uri }} cachePolicy="disk" recyclingKey={file.key} style={styles.thumb} contentFit="cover" />
        ) : (
          <View style={[styles.thumb, styles.thumbPdf]}>
            <AppIcon name="document" size={20} color={colors.muted} />
          </View>
        )}
        <View style={styles.grow}>
          <ThemedText variant="bodyStrong" numberOfLines={1} ellipsizeMode="middle">
            {file.name}
          </ThemedText>
          {file.status === "ready" ? null : (
            <ThemedText variant="meta" color={failed ? colors.tone.critical.fg : undefined}>
              {failed ? c.failed : c.uploading}
            </ThemedText>
          )}
        </View>
        {file.status === "uploading" ? <ActivityIndicator color={colors.accent} /> : null}
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={c.remove(file.name)} onPress={onRemove} style={styles.removeFile} testID="notice-file-remove">
        <AppIcon name="close" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const MESSAGE_HEIGHT = 150;

const input = {
  padding: 0,
  color: colors.ink,
  // A browser's own focus ring; the card is the field's edge here.
  outlineStyle: "solid",
  outlineWidth: 0,
} as const;

const styles = StyleSheet.create({
  loading: { gap: spacing.lg },
  grow: { flex: 1, minWidth: 0, gap: spacing.xxs },
  stretch: { alignSelf: "stretch" },
  footer: { gap: spacing.sm },
  label: { marginTop: spacing.xl, marginBottom: spacing.sm },
  paper: { gap: spacing.md },
  titleInput: { ...input, fontFamily: fontFamily.semibold, fontSize: fontSize.title, minHeight: 30 },
  bodyInput: { ...input, fontFamily: fontFamily.regular, fontSize: fontSize.callout, lineHeight: 24, minHeight: MESSAGE_HEIGHT },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.inputLine },
  tagsScroll: { marginHorizontal: -spacing.xl, flexGrow: 0 },
  tags: { gap: spacing.sm, paddingHorizontal: spacing.xl },
  tag: {
    minHeight: touch.min,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + spacing.xxs,
    paddingHorizontal: spacing.md + spacing.xxs,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
  },
  tagOn: { backgroundColor: colors.accent },
  files: { gap: spacing.sm },
  adds: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  add: {
    // Even thirds; with large text they wrap instead of squeezing.
    flexGrow: 1,
    flexBasis: 96,
    minWidth: "auto",
    paddingHorizontal: spacing.xs,
    minHeight: touch.comfortable,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs + spacing.xxs,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  file: { flexDirection: "row", alignItems: "center", paddingLeft: spacing.md },
  fileMain: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 64 },
  thumb: { width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.field },
  thumbPdf: { alignItems: "center", justifyContent: "center" },
  removeFile: { width: touch.comfortable, height: touch.comfortable, alignItems: "center", justifyContent: "center" },
  sentNote: { marginTop: spacing.xl },
  settings: { marginTop: spacing.xl },
  whoRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 68, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  block: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg, gap: spacing.sm },
  blockRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  replies: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  pressed: { backgroundColor: colors.field },
});
