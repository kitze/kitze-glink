import { useCallback, useEffect, useRef, useState } from "react";
import { isGlinkImageMime } from "../core/client.js";
import { validateIntakeFile } from "../core/intake.js";
import { useGlink, useGlinkUpload, type GlinkUploadItem } from "./context.js";

// Keep Intake attachments local until send. Reuse successful uploads if a later
// file or the submission fails, without sharing pending IDs across composers.
export function useComposerUploads() {
  const {
    client: { intake },
  } = useGlink();
  const legacy = useGlinkUpload();
  const files = useRef(
    new Map<
      string,
      { file: File; previewUrl: string | null; imageId?: string }
    >(),
  );
  const [uploads, setUploads] = useState<GlinkUploadItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const reset = useCallback(() => {
    controller.current?.abort();
    for (const { previewUrl } of files.current.values())
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    files.current.clear();
  }, []);
  useEffect(() => reset, [reset]);
  if (!intake) return { ...legacy, flush: async () => legacy.readyImageIds };

  return {
    uploads,
    uploading,
    error,
    uploadFiles(list: FileList | File[]) {
      setError(null);
      const selected = Array.from(list);
      try {
        if (files.current.size + selected.length > 5)
          throw new Error("Choose up to 5 files.");
        selected.forEach(validateIntakeFile);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Invalid file.");
        return;
      }
      const items = selected.map((file) => {
        const localId = crypto.randomUUID();
        const previewUrl = isGlinkImageMime(file.type)
          ? (URL.createObjectURL?.(file) ?? null)
          : null;
        files.current.set(localId, { file, previewUrl });
        return {
          localId,
          fileName: file.name,
          fileType: file.type,
          fileSize: file.size,
          status: "ready" as const,
          progress: 1,
          previewUrl,
        };
      });
      setUploads((prev) => [...prev, ...items]);
    },
    removeUpload(id: string) {
      const url = files.current.get(id)?.previewUrl;
      if (url) URL.revokeObjectURL(url);
      files.current.delete(id);
      setUploads((prev) => prev.filter((item) => item.localId !== id));
      setError(null);
    },
    clearUploads() {
      reset();
      setUploads([]);
      setError(null);
    },
    async flush() {
      const ids: string[] = [];
      if (!files.current.size) return ids;
      const abort = new AbortController();
      controller.current = abort;
      setUploading(true);
      try {
        for (const item of files.current.values()) {
          item.imageId ??= (
            await intake.uploadAttachment(item.file, abort.signal)
          ).id;
          abort.signal.throwIfAborted();
          ids.push(item.imageId);
        }
        return ids;
      } finally {
        if (controller.current === abort) setUploading(false);
      }
    },
  };
}
