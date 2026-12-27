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
  "image/heic",
  ".heic",
  "image/heif",
  ".heif",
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

export function prepareAttachment(
  file: File,
  { prepareFile, maxRawFileBytes }: GlinkFileOptions,
  intake: boolean,
  signal: AbortSignal,
  progress: (value: number) => void,
): File | Promise<File> {
  const video =
    file.type.startsWith("video/") ||
    /\.(mov|m4v|mkv|mp4|webm|avi|mpg|mpeg|3gp)$/i.test(file.name);
  const image =
    file.type.startsWith("image/") ||
    /\.(heic|heif|tiff?|bmp|png|jpe?g|gif|webp|avif)$/i.test(file.name);
  const rawMax = video
    ? (maxRawFileBytes?.video ??
      (prepareFile ? GLINK_DEFAULT_MAX_RAW_VIDEO_BYTES : 250 * 1024 ** 2))
    : (maxRawFileBytes?.image ?? GLINK_DEFAULT_MAX_RAW_IMAGE_BYTES);
  if (file.size > rawMax) {
    const limit =
      rawMax < 1024 ** 2 ? `${rawMax} bytes` : `${rawMax / 1024 ** 2} MiB`;
    throw new Error(`Choose a file up to ${limit} before compression.`);
  }

  const limits = mediaLimits(intake);
  const context: GlinkPrepareFileContext = {
    signal,
    maxBytes: video ? limits.video : limits.image,
    allowedMimeTypes: limits.allowedMimeTypes,
    intake,
    onProgress: (value) => {
      if (!signal.aborted) progress(Math.min(1, Math.max(0, value || 0)));
    },
  };
  const result = prepareFile
    ? prepareFile(file, context)
    : image && !video
      ? compressImage(file, context)
      : file;

  function validate(output: File) {
    signal.throwIfAborted();
    if (intake) validateIntakeFile(output);
    else validateGlinkUploadFile(output);
    if (output.size > context.maxBytes)
      throw new Error(
        `File exceeds ${context.maxBytes / 1024 ** 2} MiB limit.`,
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
