"use client";

import type { UploadTicket } from "@repo/contracts";
import { useCallback, useEffect, useRef, useState } from "react";

import { errorMessage } from "@/lib/errors";
import { locale } from "@/lib/i18n";
import { prepareImage, putToUploadLink } from "@/lib/image-upload";
import { translateServerMessage } from "@/lib/server-messages.bn";
import { trpc } from "@/lib/trpc/client";

import { noticesCopy as t } from "./copy";
import { useNoticeScope, type Detail } from "./data";
import { FILES_MAX, FILE_BYTES_MAX } from "./lib";

export type DraftFile = {
  key: string;
  name: string;
  kind: "photo" | "pdf";
  /** A picture to show: the notice's own thumbnail, or the chosen file itself. */
  preview: string | null;
  status: "uploading" | "ready" | "failed";
  objectId: string | null;
  error: string | null;
  /** False when the same file would only fail again. */
  canRetry: boolean;
};

const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
const isPhoto = (f: File) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);

/**
 * The notice's files while it is written. Each goes up as soon as it is picked
 * (ADR-063), so sending never waits on a slow connection; one that fails stays
 * in its place with a way to try again.
 */
export function useNoticeFiles(notice: Pick<Detail, "id" | "files"> | null) {
  const { scope } = useNoticeScope();
  const link = trpc.notice.fileUpload.useMutation();
  const complete = trpc.storage.complete.useMutation();
  const [files, setFiles] = useState<DraftFile[]>(() =>
    (notice?.files ?? []).map((f) => ({ key: f.objectId, name: f.name, kind: f.kind, preview: f.thumbUrl, status: "ready", objectId: f.objectId, error: null, canRetry: false })),
  );
  const [refused, setRefused] = useState<string | null>(null);
  const picked = useRef(new Map<string, File>());
  const urls = useRef<string[]>([]);
  useEffect(() => {
    const made = urls.current;
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const patch = (key: string, to: Partial<DraftFile>) => setFiles((now) => now.map((f) => (f.key === key ? { ...f, ...to } : f)));

  async function send(key: string) {
    const file = picked.current.get(key);
    if (!file) return;
    patch(key, { status: "uploading", error: null });
    const fail = (error: string, canRetry = true) => patch(key, { status: "failed", error, canRetry });

    const pdf = isPdf(file);
    const image = pdf ? null : await prepareImage(file, 2000, file.type === "image/png" ? "png" : "jpeg");
    if (!pdf && !image) return fail(t.form.fileErr.unreadable, false);
    const body = image ?? { blob: file, sizeBytes: file.size, contentType: "application/pdf" as const };
    if (body.sizeBytes > FILE_BYTES_MAX) return fail(t.form.fileErr.tooBig, false);

    let ticket: UploadTicket;
    try {
      [ticket] = (await link.mutateAsync({ ...scope, noticeId: notice?.id, files: [{ contentType: body.contentType, sizeBytes: body.sizeBytes }] })) as [UploadTicket];
    } catch (e) {
      return fail(errorMessage(e));
    }
    try {
      await putToUploadLink(ticket, body);
    } catch {
      return fail(t.form.fileErr.upload);
    }
    try {
      const [done] = await complete.mutateAsync({ objectIds: [ticket.objectId] });
      if (!done?.ok) return done ? fail(locale === "bn" ? translateServerMessage(done.reason) : done.reason) : fail(t.form.fileErr.upload);
    } catch (e) {
      return fail(errorMessage(e));
    }
    patch(key, { status: "ready", objectId: ticket.objectId });
  }

  function add(list: readonly File[]) {
    setRefused(null);
    const good = list.filter((f) => isPdf(f) || isPhoto(f));
    const room = FILES_MAX - files.length;
    if (good.length < list.length) setRefused(t.form.fileErr.wrongKind);
    if (good.length > room) setRefused(t.form.fileErr.tooMany);
    const next = good.slice(0, Math.max(0, room)).map((file): DraftFile => {
      const key = crypto.randomUUID();
      picked.current.set(key, file);
      const pdf = isPdf(file);
      const preview = pdf ? null : URL.createObjectURL(file);
      if (preview) urls.current.push(preview);
      return { key, name: file.name.slice(0, 160), kind: pdf ? "pdf" : "photo", preview, status: "uploading", objectId: null, error: null, canRetry: false };
    });
    if (next.length === 0) return;
    setFiles((now) => [...now, ...next]);
    next.forEach((f) => void send(f.key));
  }

  const remove = useCallback((key: string) => {
    picked.current.delete(key);
    setRefused(null);
    setFiles((now) => now.filter((f) => f.key !== key));
  }, []);

  return { files, refused, add, remove, retry: (key: string) => void send(key) };
}
