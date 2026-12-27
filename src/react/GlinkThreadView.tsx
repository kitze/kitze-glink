import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { isGlinkVideoMime } from "../core/client.js";
import { isAllowedRemoteUrl, isSafeMediaOrLinkUrl } from "../core/embed.js";
import type { GlinkAttachment } from "../core/types.js";
import { ClaimLink, PrivateMedia } from "./Intake.js";
import {
  useComposerUploads,
  useGlink,
  useGlinkThread,
  type GlinkFileOptions,
} from "./context.js";
import { GlinkAttachmentPicker } from "./GlinkAttachmentPicker.js";
import { ArrowLeftIcon, CheckIcon, RotateCcwIcon, SendIcon } from "./icons.js";
import { RelativeDate } from "./RelativeDate.js";
import { cn } from "./utils.js";

export interface GlinkThreadViewProps extends GlinkFileOptions {
  requestId: string;
  onBack?: () => void;
  className?: string;
}

function AttachmentGrid({
  images,
  openExternalUrl,
}: {
  images: GlinkAttachment[];
  openExternalUrl?: (url: string) => Promise<void> | void;
}) {
  const safeImages = (images ?? []).filter(
    (att) => att.requiresAuth || isSafeMediaOrLinkUrl(att.url),
  );
  if (safeImages.length === 0) return null;
  return (
    <div className="glink-media-grid">
      {safeImages.map((att) =>
        att.requiresAuth ? (
          <PrivateMedia key={att.id} attachment={att} />
        ) : isGlinkVideoMime(att.mimeType) ? (
          <video
            key={att.id}
            src={att.url}
            controls
            playsInline
            preload="metadata"
            className="glink-media-video"
          />
        ) : (
          <a
            key={att.id}
            href={att.url}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="glink-media-link"
            onClick={
              openExternalUrl && isAllowedRemoteUrl(att.url)
                ? (e) => {
                    e.preventDefault();
                    void Promise.resolve(openExternalUrl(att.url)).catch(
                      () => {},
                    );
                  }
                : undefined
            }
          >
            <img
              src={att.url}
              alt={att.fileName ?? "Attachment"}
              referrerPolicy="no-referrer"
              className="glink-media-img"
              loading="lazy"
            />
          </a>
        ),
      )}
    </div>
  );
}

export function GlinkThreadView(props: GlinkThreadViewProps) {
  return <GlinkThreadViewInner key={props.requestId} {...props} />;
}

function GlinkThreadViewInner({
  requestId,
  prepareFile,
  maxRawFileBytes,
  onBack,
  className,
}: GlinkThreadViewProps) {
  const {
    openExternalUrl,
    client: { intake },
  } = useGlink();
  const {
    thread,
    loading,
    submitting,
    error,
    addComment,
    close,
    reopen,
    markRead,
    markUnread,
  } = useGlinkThread(requestId);
  const {
    uploads,
    uploading,
    flush,
    error: uploadError,
    uploadFiles,
    removeUpload,
    clearUploads,
    flushing,
    prepareFile: effectivePrepareFile,
  } = useComposerUploads({ prepareFile, maxRawFileBytes });

  const [replyText, setReplyText] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [togglingState, setTogglingState] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const timeline = useMemo(() => {
    if (!thread) return [];
    const items: Array<
      | {
          kind: "event";
          id: string;
          createdAt: string;
          event: string;
          byOwner: boolean;
        }
      | {
          kind: "comment";
          id: string;
          createdAt: string;
          text: string;
          authorKind: "guest" | "owner" | "user";
          authorName: string;
          images: GlinkAttachment[];
        }
    > = [
      ...thread.events.map((ev) => ({
        kind: "event" as const,
        id: ev.id,
        createdAt: ev.createdAt,
        event: ev.event,
        byOwner: ev.byOwner,
      })),
      ...thread.comments.map((cmt) => ({
        kind: "comment" as const,
        id: cmt.id,
        createdAt: cmt.createdAt,
        text: cmt.text,
        authorKind: cmt.author.kind,
        authorName:
          cmt.author.kind === "owner"
            ? cmt.author.name || "Team"
            : cmt.author.name || "You",
        images: cmt.images,
      })),
    ];

    items.sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    return items;
  }, [thread]);

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles: File[] = [];
    if (e.clipboardData?.items) {
      for (const item of Array.from(e.clipboardData.items)) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
    } else if (e.clipboardData?.files?.length) {
      pastedFiles.push(...Array.from(e.clipboardData.files));
    }

    if (pastedFiles.length > 0) {
      e.preventDefault();
      void uploadFiles(pastedFiles);
    }
  };

  const submitReply = async () => {
    const trimmed = replyText.trim();
    if (!trimmed || submitting || uploading) return;
    setActionError(null);
    try {
      const ids = await flush();
      await addComment({
        text: trimmed,
        imageIds: ids.length > 0 ? ids : undefined,
      });
      if (!mountedRef.current) return;
      setReplyText("");
      clearUploads();
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(
        err instanceof Error ? err.message : "Failed to send reply.",
      );
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitReply();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void submitReply();
    }
  };

  const handleToggleClosed = async () => {
    if (!thread || togglingState) return;
    setTogglingState(true);
    setActionError(null);
    try {
      if (thread.closed) {
        await reopen();
      } else {
        await close();
      }
    } catch (err) {
      if (mountedRef.current) {
        setActionError(
          err instanceof Error ? err.message : "Failed to update request.",
        );
      }
    } finally {
      if (mountedRef.current) {
        setTogglingState(false);
      }
    }
  };

  const handleToggleRead = async () => {
    if (!thread) return;
    setActionError(null);
    try {
      if (thread.unread) {
        await markRead();
      } else {
        await markUnread();
      }
    } catch (err) {
      if (mountedRef.current) {
        setActionError(
          err instanceof Error ? err.message : "Failed to update read state.",
        );
      }
    }
  };

  if (loading && !thread) {
    return (
      <div className={cn("glink-thread", className)}>
        <div className="glink-thread-toolbar">
          {onBack && (
            <button
              type="button"
              className="glink-btn glink-btn-ghost glink-btn-xs"
              onClick={onBack}
            >
              <ArrowLeftIcon size={14} />
              Back
            </button>
          )}
        </div>
        <div className="glink-empty">Loading thread…</div>
      </div>
    );
  }

  if (error && !thread) {
    return (
      <div className={cn("glink-thread", className)}>
        <div className="glink-thread-toolbar">
          {onBack && (
            <button
              type="button"
              className="glink-btn glink-btn-ghost glink-btn-xs"
              onClick={onBack}
            >
              <ArrowLeftIcon size={14} />
              Back
            </button>
          )}
        </div>
        <div className="glink-alert glink-alert-error">{error.message}</div>
      </div>
    );
  }

  if (!thread) return null;

  return (
    <div className={cn("glink-thread", className)}>
      <div className="glink-thread-toolbar">
        <div className="glink-thread-toolbar-left">
          {onBack && (
            <button
              type="button"
              className="glink-btn glink-btn-ghost glink-btn-xs"
              onClick={onBack}
            >
              <ArrowLeftIcon size={14} />
              Back
            </button>
          )}
          <span className="glink-status-badge">
            <span
              className="glink-status-dot"
              style={
                thread.statusColor
                  ? { backgroundColor: thread.statusColor }
                  : undefined
              }
            />
            {thread.statusLabel}
          </span>
        </div>

        {!intake && (
          <div className="glink-thread-toolbar-right">
            <button
              type="button"
              className="glink-btn glink-btn-ghost glink-btn-xs"
              onClick={handleToggleRead}
            >
              <CheckIcon size={13} />
              {thread.unread ? "Mark read" : "Mark unread"}
            </button>
            <button
              type="button"
              className="glink-btn glink-btn-secondary glink-btn-xs"
              onClick={handleToggleClosed}
              disabled={togglingState}
            >
              {thread.closed ? (
                <>
                  <RotateCcwIcon size={12} />
                  Reopen
                </>
              ) : (
                "Close"
              )}
            </button>
          </div>
        )}
      </div>

      <div className="glink-thread-scroll">
        {intake && !thread.claimed && <ClaimLink id={thread.id} />}
        <div className="glink-thread-op">
          <h3 className="glink-thread-title">{thread.title}</h3>
          <div className="glink-thread-meta">
            {thread.category && (
              <span className="glink-pill glink-pill-muted">
                {thread.category.name}
              </span>
            )}
            <RelativeDate iso={thread.createdAt} />
          </div>
          {thread.content && (
            <p className="glink-thread-content">{thread.content}</p>
          )}
          <AttachmentGrid
            images={thread.images}
            openExternalUrl={openExternalUrl}
          />
        </div>

        {timeline.length > 0 && (
          <div className="glink-thread-timeline">
            {timeline.map((item) =>
              item.kind === "event" ? (
                <div key={item.id} className="glink-thread-event">
                  <span className="glink-thread-event-label">{item.event}</span>
                  <RelativeDate
                    className="glink-thread-event-time"
                    iso={item.createdAt}
                  />
                </div>
              ) : (
                <div
                  key={item.id}
                  className={cn(
                    "glink-comment",
                    item.authorKind === "owner" && "glink-comment-owner",
                  )}
                >
                  <div className="glink-comment-header">
                    <span className="glink-comment-author">
                      {item.authorName}
                    </span>
                    {item.authorKind === "owner" && (
                      <span className="glink-pill glink-pill-accent">
                        Owner
                      </span>
                    )}
                    <RelativeDate
                      className="glink-comment-time"
                      iso={item.createdAt}
                    />
                  </div>
                  <p className="glink-comment-text">{item.text}</p>
                  <AttachmentGrid
                    images={item.images}
                    openExternalUrl={openExternalUrl}
                  />
                </div>
              ),
            )}
          </div>
        )}
      </div>

      {(actionError || uploadError) && (
        <div className="glink-alert glink-alert-error" role="alert">
          {actionError ?? uploadError}
        </div>
      )}

      {thread.locked ? (
        <div className="glink-empty">Replies are locked.</div>
      ) : (
        <form className="glink-reply-form" onSubmit={handleSubmit}>
          <textarea
            className="glink-textarea glink-reply-input"
            maxLength={intake ? 4000 : undefined}
            rows={2}
            placeholder="Write a reply…"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            disabled={submitting || flushing}
          />
          <div className="glink-reply-actions">
            <GlinkAttachmentPicker
              intake={Boolean(intake)}
              prepareFile={effectivePrepareFile}
              uploads={uploads}
              onAddFiles={(files) => void uploadFiles(files)}
              onRemove={removeUpload}
              disabled={submitting || flushing}
              compact
            />
            <button
              type="submit"
              className="glink-btn glink-btn-primary glink-btn-xs"
              disabled={!replyText.trim() || submitting || uploading}
            >
              <SendIcon size={12} />
              {submitting ? "Sending…" : "Reply"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
