import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  GLINK_ALLOWED_UPLOAD_TYPES,
  isGlinkImageMime,
  isGlinkVideoMime,
} from "../core/client.js";
import type { GlinkUploadItem } from "./context.js";
import { PaperclipIcon, VideoIcon, XIcon } from "./icons.js";
import { cn } from "./utils.js";

const ACCEPT_ATTR = GLINK_ALLOWED_UPLOAD_TYPES.join(",");

export interface GlinkAttachmentPickerProps {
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
  intake = false,
  className,
}: GlinkAttachmentPickerProps) {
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
        accept={
          intake ? ACCEPT_ATTR.replace(",video/quicktime", "") : ACCEPT_ATTR
        }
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
            {intake ? "5 files · 5 MiB each" : "10 MB img · 100 MB vid"}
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
                  {(item.status === "uploading" ||
                    item.status === "queued") && (
                    <div
                      className="glink-progress-track"
                      aria-label={
                        item.status === "queued" ? "Queued" : "Uploading"
                      }
                    >
                      <div
                        className="glink-progress-fill"
                        style={{
                          width:
                            item.status === "queued"
                              ? "8%"
                              : `${Math.max(12, Math.round(item.progress * 100))}%`,
                        }}
                      />
                    </div>
                  )}
                  {item.status === "error" && item.error && (
                    <span className="glink-upload-error">{item.error}</span>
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
