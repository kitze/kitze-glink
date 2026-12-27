import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { isGlinkImageMime, isGlinkVideoMime } from "../core/client.js";
import { GLINK_INTAKE_MAX_FILES } from "../core/intake.js";
import {
  GLINK_PREPARE_FILE_EXTRA_ACCEPT,
  formatMediaSize,
  inputMediaLimits,
  mediaLimits,
} from "./composer.js";
import {
  useGlinkFileOptions,
  type GlinkFileOptions,
  type GlinkUploadItem,
} from "./context.js";
import { PaperclipIcon, VideoIcon, XIcon } from "./icons.js";
import { cn } from "./utils.js";

export interface GlinkAttachmentPickerProps extends GlinkFileOptions {
  uploads: GlinkUploadItem[];
  onAddFiles: (files: FileList | File[]) => void;
  onRemove: (localId: string) => void;
  disabled?: boolean;
  compact?: boolean;
  intake?: boolean;
  className?: string;
}

export function GlinkAttachmentPicker({
  uploads,
  onAddFiles,
  onRemove,
  disabled = false,
  compact = false,
  intake: intakeProp,
  className,
  ...options
}: GlinkAttachmentPickerProps) {
  const fileOptions = useGlinkFileOptions(options);
  const intake = intakeProp ?? fileOptions.intake;
  const limits = mediaLimits(intake);
  const input = inputMediaLimits(limits, fileOptions);
  const accept = new Set<string>(limits.allowedMimeTypes);
  if (fileOptions.prepareFile)
    GLINK_PREPARE_FILE_EXTRA_ACCEPT.forEach((type) => accept.add(type));
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (disabled) {
      e.target.value = "";
      return;
    }
    if (e.target.files && e.target.files.length > 0) {
      onAddFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    if (!disabled) setDragging(true);
  };

  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className={cn("glink-attachments", className)}>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={[...accept].join(",")}
        onChange={handleInputChange}
        disabled={disabled}
        className="glink-sr-only"
        aria-label="Attach files"
      />

      {compact ? (
        <button
          type="button"
          className="glink-icon-btn"
          onClick={() => inputRef.current?.click()}
          disabled={disabled}
          aria-label="Attach image or video"
          title="Attach image or video"
        >
          <PaperclipIcon size={15} />
        </button>
      ) : (
        <div
          className={cn(
            "glink-dropzone",
            dragging && "glink-dropzone-active",
            disabled && "glink-disabled",
          )}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => !disabled && inputRef.current?.click()}
          role="button"
          tabIndex={disabled ? -1 : 0}
          onKeyDown={(e) => {
            if (!disabled && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
        >
          <PaperclipIcon size={14} />
          <span>Drop or paste image / video</span>
          <span className="glink-dropzone-meta">
            {intake && `${GLINK_INTAKE_MAX_FILES} files · `}
            {`${formatMediaSize(input.image)} img / ${formatMediaSize(input.video)} vid`}
          </span>
        </div>
      )}

      {uploads.length > 0 && (
        <div className="glink-upload-list">
          {uploads.map((item) => {
            const isImage = isGlinkImageMime(item.fileType);
            const isVideo = isGlinkVideoMime(item.fileType);
            const src = item.publicUrl || item.previewUrl;

            return (
              <div
                key={item.localId}
                className={cn(
                  "glink-upload-chip",
                  item.status === "error" && "glink-upload-chip-error",
                )}
              >
                <div className="glink-upload-thumb">
                  {isImage && src ? (
                    <img src={src} alt={item.fileName} />
                  ) : isVideo ? (
                    <VideoIcon size={14} />
                  ) : (
                    <PaperclipIcon size={14} />
                  )}
                </div>

                <div className="glink-upload-info">
                  <span className="glink-upload-name" title={item.fileName}>
                    {item.fileName}
                  </span>
                  {item.status === "queued" && <span>Waiting...</span>}
                  {item.status === "preparing" && <span>Compressing...</span>}
                  {(item.status === "preparing" ||
                    item.status === "uploading" ||
                    item.status === "queued") && (
                    <div
                      className="glink-progress-track"
                      role="progressbar"
                      aria-valuenow={
                        item.status === "queued"
                          ? undefined
                          : Math.round(item.progress * 100)
                      }
                      aria-label={
                        item.status === "preparing"
                          ? "Compressing"
                          : item.status === "queued"
                            ? "Waiting"
                            : "Uploading"
                      }
                    >
                      <div
                        className="glink-progress-fill"
                        style={{
                          width: `${Math.round(item.progress * 100)}%`,
                        }}
                      />
                    </div>
                  )}
                  {item.status === "error" && item.error && (
                    <span role="alert" className="glink-upload-error">
                      {item.error}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  className="glink-upload-remove"
                  disabled={disabled}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (disabled) return;
                    onRemove(item.localId);
                  }}
                  aria-label={`Remove ${item.fileName}`}
                >
                  <XIcon size={12} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
