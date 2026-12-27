import type { GlinkRequestListItem } from "../core/types.js";
import { useGlinkRequests } from "./context.js";
import { CheckIcon, MessageSquareIcon } from "./icons.js";
import { RelativeDate } from "./RelativeDate.js";
import { cn, formatUnreadReason } from "./utils.js";

export function RequestList({
  requests,
  onSelect,
  showReadButton = false,
  showZeroComments = false,
}: {
  requests: GlinkRequestListItem[];
  onSelect: (id: string) => void;
  showReadButton?: boolean;
  showZeroComments?: boolean;
}) {
  const { markRead: markRequestRead, markUnread: markRequestUnread } =
    useGlinkRequests();
  return (
    <ul className="glink-request-list">
      {requests.map((req) => (
        <li
          key={req.id}
          className={cn(
            "glink-request-row",
            req.unread && "glink-request-row-unread",
          )}
        >
          <div
            role="button"
            tabIndex={0}
            className="glink-request-main"
            onClick={() => onSelect(req.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(req.id);
              }
            }}
          >
            <div className="glink-request-top">
              <span className="glink-request-title">{req.title}</span>
              {req.unread && (
                <span
                  className="glink-unread-dot"
                  aria-label={formatUnreadReason(req.unreadReason)}
                />
              )}
            </div>

            <div className="glink-request-meta">
              <span className="glink-status-badge">
                <span
                  className="glink-status-dot"
                  style={
                    req.statusColor
                      ? { backgroundColor: req.statusColor }
                      : undefined
                  }
                />
                {req.statusLabel}
              </span>

              {req.category && (
                <span className="glink-pill glink-pill-muted">
                  {req.category.name}
                </span>
              )}

              {(req.commentCount > 0 || showZeroComments) && (
                <span className="glink-meta-inline">
                  <MessageSquareIcon size={11} />
                  {req.commentCount}
                </span>
              )}

              <RelativeDate className="glink-date" iso={req.updatedAt} />
            </div>
          </div>

          {showReadButton && (
            <button
              type="button"
              className="glink-icon-btn glink-request-read-btn"
              title={req.unread ? "Mark read" : "Mark unread"}
              aria-label={
                req.unread
                  ? `Mark ${req.title} read`
                  : `Mark ${req.title} unread`
              }
              onClick={(e) => {
                e.stopPropagation();
                if (req.unread) {
                  void markRequestRead(req.id).catch(() => {});
                } else {
                  void markRequestUnread(req.id).catch(() => {});
                }
              }}
            >
              <CheckIcon size={13} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
