import { useState } from "react";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import type { NoticeFile } from "@repo/contracts";

import { copy } from "../../lib/copy";
import { errorMessage } from "../../lib/errors";
import { UploadFailedError, prepareImage, putToUploadLink } from "../../lib/image-upload";
import { openLocalFile } from "../../lib/local-file";
import { newId } from "../../lib/new-id";
import { FILES_MAX, FILE_MAX_BYTES, acceptFiles } from "../../lib/notices";
import { noticesCopy } from "../../lib/notices-copy";
import { trpc } from "../../lib/trpc";
import { useNoticeScope } from "./use-notices";

const words = noticesCopy.files;

export type FileDraft = {
  key: string;
  kind: "photo" | "pdf";
  name: string;
  uri: string;
  width: number;
  height: number;
  status: "uploading" | "ready" | "failed";
  objectId: string | null;
};

const fromSaved = (file: NoticeFile): FileDraft => ({
  key: file.objectId,
  kind: file.kind,
  name: file.name,
  uri: file.thumbUrl ?? file.url,
  width: file.width ?? 0,
  height: file.height ?? 0,
  status: "ready",
  objectId: file.objectId,
});

/**
 * A notice's photos and PDFs (ADR-063). Each goes to the bucket the moment it
 * is picked, so sending only names files already there.
 */
export function useNoticeFiles(saved: readonly NoticeFile[], noticeId: string | undefined) {
  const { scope } = useNoticeScope();
  const link = trpc.notice.fileUpload.useMutation();
  const complete = trpc.storage.complete.useMutation();
  const [files, setFiles] = useState<FileDraft[]>(() => saved.map(fromSaved));
  const [message, setMessage] = useState<string | null>(null);

  const update = (key: string, patch: Partial<FileDraft>) => setFiles((all) => all.map((f) => (f.key === key ? { ...f, ...patch } : f)));

  const upload = async (file: FileDraft) => {
    update(file.key, { status: "uploading" });
    try {
      const ready =
        file.kind === "photo"
          ? await prepareImage(file.uri, file.width, file.height, 2000)
          : { uri: file.uri, sizeBytes: (await openLocalFile(file.uri)).sizeBytes, contentType: "application/pdf" as const };
      if (ready.sizeBytes > FILE_MAX_BYTES) {
        setFiles((all) => all.filter((f) => f.key !== file.key));
        setMessage(words.tooBig);
        return;
      }
      const [ticket] = await link.mutateAsync({
        ...scope,
        noticeId,
        files: [{ contentType: ready.contentType, sizeBytes: ready.sizeBytes }],
      });
      if (!ticket) throw new Error(copy.uploads.failed);
      await putToUploadLink(ticket, ready);
      await complete.mutateAsync({ objectIds: [ticket.objectId] });
      update(file.key, { status: "ready", objectId: ticket.objectId });
    } catch (cause) {
      update(file.key, { status: "failed" });
      setMessage(cause instanceof UploadFailedError ? words.notUploaded : errorMessage(cause));
    }
  };

  const take = (picked: (Omit<FileDraft, "key" | "status" | "objectId"> & { sizeBytes?: number | null })[]) => {
    const { take: fits, message: said } = acceptFiles(picked, files.length);
    setMessage(said);
    const added = fits.map(({ sizeBytes: _size, ...file }): FileDraft => ({ ...file, key: newId(), status: "uploading", objectId: null }));
    setFiles((all) => [...all, ...added]);
    for (const file of added) void upload(file);
  };

  const addPhotos = async (source: "camera" | "library") => {
    const room = FILES_MAX - files.length;
    if (source === "camera" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
      setMessage(copy.profilePhoto.cameraDenied);
      return;
    }
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ["images"],
      quality: 1,
      exif: false,
      allowsMultipleSelection: source === "library" && room > 1,
      selectionLimit: room,
    };
    const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled) return;
    const before = files.filter((f) => f.kind === "photo").length;
    // No size check on the picked photo: it is made smaller before it goes.
    take(
      result.assets.map((asset, i) => ({
        kind: "photo",
        name: (asset.fileName ?? words.photoName(before + i + 1)).slice(-160),
        uri: asset.uri,
        width: asset.width,
        height: asset.height,
      })),
    );
  };

  const addPdf = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: "application/pdf", multiple: true, copyToCacheDirectory: true });
    if (result.canceled) return;
    take(
      result.assets.map((asset) => ({ kind: "pdf", name: asset.name.slice(-160), uri: asset.uri, width: 0, height: 0, sizeBytes: asset.size })),
    );
  };

  return {
    files,
    message,
    addPhotos,
    addPdf,
    remove: (key: string) => {
      setMessage(null);
      setFiles((all) => all.filter((f) => f.key !== key));
    },
    retry: (file: FileDraft) => {
      setMessage(null);
      void upload(file);
    },
    full: files.length >= FILES_MAX,
    busy: files.some((f) => f.status === "uploading"),
    failed: files.some((f) => f.status === "failed"),
    /** What create and update take. */
    ready: files.flatMap((f) => (f.objectId ? [{ objectId: f.objectId, name: f.name }] : [])),
  };
}

export type NoticeFiles = ReturnType<typeof useNoticeFiles>;
