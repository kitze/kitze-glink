import type { GlinkPrepareFileContext } from "../core/types.js";

const EDGES = [3072, 2048, 1600, 1280];
const QUALITIES = [0.85, 0.72, 0.55];

export function compressImage(file: File, context: GlinkPrepareFileContext) {
  if (
    (file.type === "image/gif" && file.size <= context.maxBytes) ||
    typeof document === "undefined" ||
    typeof createImageBitmap !== "function"
  )
    return file;

  return encodeImage(file, context);
}

async function encodeImage(
  file: File,
  { signal, maxBytes, onProgress }: GlinkPrepareFileContext,
): Promise<File> {
  const canvas = document.createElement("canvas");
  let bitmap: ImageBitmap | undefined;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx || !canvas.toBlob) return file;
    bitmap = await createImageBitmap(file);
    const longest = Math.max(bitmap.width, bitmap.height);
    const png = file.type === "image/png";
    const encode = (type: string, quality?: number) =>
      new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, type, quality),
      );

    // Re-encode even small images to remove source metadata.
    let previous = 0;
    for (const [index, edge] of EDGES.entries()) {
      signal.throwIfAborted();
      const scale = Math.min(1, edge / longest);
      if (scale === previous) continue;
      previous = scale;
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      onProgress((index + 0.5) / EDGES.length);
      if (png) {
        const blob = await encode("image/png");
        if (blob?.size && blob.size <= maxBytes)
          return new File([blob], file.name, { type: blob.type });
      }
      for (const quality of QUALITIES) {
        for (const type of ["image/webp", "image/jpeg"]) {
          signal.throwIfAborted();
          const blob = await encode(type, quality);
          if (!blob?.size || blob.type !== type || blob.size > maxBytes)
            continue;
          const name =
            file.name.replace(/\.[^.]*$/, "") +
            (type === "image/webp" ? ".webp" : ".jpg");
          return new File([blob], name, { type });
        }
      }
    }
  } catch {
    // Unsupported codecs or missing Canvas support fall through to validation.
    signal.throwIfAborted();
  } finally {
    bitmap?.close?.();
    canvas.width = canvas.height = 0;
  }
  return file;
}
