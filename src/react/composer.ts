import type { ClipboardEvent } from "react";
import {
  GLINK_ALLOWED_UPLOAD_TYPES,
  GLINK_DEFAULT_MAX_RAW_IMAGE_BYTES,
  GLINK_DEFAULT_MAX_RAW_VIDEO_BYTES,
  GLINK_MAX_IMAGE_BYTES,
  GLINK_MAX_VIDEO_BYTES,
  validateGlinkUploadFile,
} from "../core/client.js";
import {
  GLINK_INTAKE_MAX_IMAGE_BYTES,
  GLINK_INTAKE_MAX_VIDEO_BYTES,
  GLINK_INTAKE_UPLOAD_TYPES,
  intakeFileMime,
  validateIntakeFile,
} from "../core/intake.js";
import type { GlinkPrepareFileContext } from "../core/types.js";
import type { GlinkFileOptions } from "./context.js";
import { compressImage } from "./image-compress.js";

export const GLINK_PREPARE_FILE_EXTRA_ACCEPT = [
  "video/quicktime",
  ".mov",
  ".m4v",
  ".mkv",
  "image/tiff",
  ".tif",
  ".tiff",
  "image/bmp",
  ".bmp",
] as const;

export function mediaLimits(intake: boolean) {
  return intake
    ? {
        image: GLINK_INTAKE_MAX_IMAGE_BYTES,
        video: GLINK_INTAKE_MAX_VIDEO_BYTES,
        allowedMimeTypes: GLINK_INTAKE_UPLOAD_TYPES,
      }
    : {
        image: GLINK_MAX_IMAGE_BYTES,
        video: GLINK_MAX_VIDEO_BYTES,
        allowedMimeTypes: GLINK_ALLOWED_UPLOAD_TYPES,
      };
}

export function inputMediaLimits(
  limits: ReturnType<typeof mediaLimits>,
  { prepareFile, maxRawFileBytes }: GlinkFileOptions,
) {
  return {
    image: maxRawFileBytes?.image ?? GLINK_DEFAULT_MAX_RAW_IMAGE_BYTES,
    video: prepareFile
      ? (maxRawFileBytes?.video ?? GLINK_DEFAULT_MAX_RAW_VIDEO_BYTES)
      : Math.min(maxRawFileBytes?.video ?? limits.video, limits.video),
  };
}

export function formatMediaSize(bytes: number) {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  const mib = bytes >= 1024 ** 2;
  const size = bytes / (mib ? 1024 ** 2 : 1024);
  return `${Number(size.toFixed(2))} ${mib ? "MiB" : "KiB"}`;
}

export function mediaKind(file: File) {
  if (
    file.type.startsWith("video/") ||
    /\.(mov|m4v|mkv|mp4|webm|avi|mpg|mpeg|3gp)$/i.test(file.name)
  )
    return "video";
  if (
    file.type.startsWith("image/") ||
    /\.(heic|heif|tiff?|bmp|png|jpe?g|gif|webp|avif)$/i.test(file.name)
  )
    return "image";
  return null;
}

export function pasteMedia(
  event: ClipboardEvent<HTMLElement>,
  uploadFiles: (files: File[]) => void,
) {
  const { target, clipboardData } = event;
  if (
    target instanceof HTMLElement &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.isContentEditable) &&
    clipboardData?.getData?.("text/plain")
  )
    return;

  const files: File[] = [];
  for (const item of Array.from(clipboardData?.items ?? [])) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  if (!files.length) files.push(...Array.from(clipboardData?.files ?? []));
  const media = files.filter(mediaKind);
  if (!media.length) return;
  event.preventDefault();
  uploadFiles(media);
}

type VideoStatusCallback = (status: "queued" | "preparing") => void;

// Serialize expensive video encodes across selections in the same composer.
// Synchronous hooks and independent image work need no waiting.
export function createVideoQueue() {
  let tail: Promise<void> | undefined;
  return (
    signal: AbortSignal,
    run: () => File | Promise<File>,
    onStatus?: VideoStatusCallback,
  ) => {
    const previous = tail;
    if (previous) onStatus?.("queued");
    const start = () => {
      signal.throwIfAborted();
      if (previous) onStatus?.("preparing");
      const result = run();
      if (result instanceof File) return result;
      // Only race the active job. Cancelling a waiting job must not let the
      // next encode start while its predecessor is still running.
      return new Promise<File>((resolve, reject) => {
        const abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
        result.then(resolve, reject).finally(() => {
          signal.removeEventListener("abort", abort);
        });
      });
    };
    const job = previous ? previous.then(start) : start();
    if (job instanceof File) return job;
    const release = () => {
      if (tail === pending) tail = undefined;
    };
    const pending = job.then(release, release);
    tail = pending;
    return job;
  };
}

export function prepareAttachment(
  file: File,
  options: GlinkFileOptions,
  intake: boolean,
  signal: AbortSignal,
  progress: (value: number) => void,
  enqueueVideo: ReturnType<typeof createVideoQueue>,
  onVideoStatus?: VideoStatusCallback,
): File | Promise<File> {
  const { prepareFile } = options;
  const kind = mediaKind(file);
  const video = kind === "video";
  const limits = mediaLimits(intake);
  const rawMax = inputMediaLimits(limits, options)[video ? "video" : "image"];
  if (file.size > rawMax) {
    if (video && !prepareFile)
      throw new Error(`Video exceeds ${formatMediaSize(rawMax)} limit.`);
    throw new Error(
      `Choose a file up to ${formatMediaSize(rawMax)} before compression.`,
    );
  }

  const context: GlinkPrepareFileContext = {
    signal,
    maxBytes: video ? limits.video : limits.image,
    allowedMimeTypes: limits.allowedMimeTypes,
    intake,
    onProgress: (value) => {
      if (!signal.aborted) progress(Math.min(1, Math.max(0, value || 0)));
    },
  };
  let result: File | Promise<File> = file;
  if (prepareFile) {
    const run = () => prepareFile(file, context);
    result = video ? enqueueVideo(signal, run, onVideoStatus) : run();
  } else if (kind === "image") {
    const mime = intake && !file.type && intakeFileMime(file);
    const input = mime ? new File([file], file.name, { type: mime }) : file;
    result = compressImage(input, context);
  }

  function validate(output: File) {
    signal.throwIfAborted();
    if (intake) validateIntakeFile(output);
    else validateGlinkUploadFile(output);
    if (output.size > context.maxBytes)
      throw new Error(
        `File exceeds ${formatMediaSize(context.maxBytes)} limit.`,
      );
    return output;
  }
  return result instanceof File
    ? validate(result)
    : Promise.resolve(result).then(validate);
}

export function cancelled(error: unknown, signal: AbortSignal) {
  return (
    signal.aborted ||
    (typeof error === "object" &&
      error !== null &&
      "name" in error &&
      error.name === "AbortError")
  );
}
