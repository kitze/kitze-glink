import { useCallback, useEffect, useRef, useState } from "react";
import { isGlinkVideoMime } from "../core/client.js";
import { isAllowedRemoteUrl, isSafeMediaOrLinkUrl } from "../core/embed.js";
import {
  useGlink,
  useGlinkAccount,
  useGlinkBell,
  useGlinkChangelogs,
  useGlinkRequests,
  useGlinkStatus,
  type GlinkThemeMode,
} from "./context.js";
import { useDialogFocus } from "./focus.js";
import { GlinkClaimModal } from "./GlinkClaimModal.js";
import { GlinkDesktopAuthPanel } from "./GlinkDesktopAuthPanel.js";
import {
  GlinkReportDialog,
  type GlinkDiagnosticsProvider,
} from "./GlinkReportDialog.js";
import { GlinkThreadView } from "./GlinkThreadView.js";
import {
  BellIcon,
  CheckCheckIcon,
  CheckIcon,
  ExternalLinkIcon,
  MessageSquareIcon,
  PlusIcon,
} from "./icons.js";
import { cn, formatRelativeDate, formatUnreadReason } from "./utils.js";

export type GlinkBellTab = "changelogs" | "requests";

export interface GlinkNotificationBellProps {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  defaultTab?: GlinkBellTab;
  activeTab?: GlinkBellTab;
  onTabChange?: (tab: GlinkBellTab) => void;
  onOpenReport?: (category?: string) => void;
  collectMeta?: () => Record<string, unknown>;
  diagnosticsProvider?: GlinkDiagnosticsProvider;
  defaultIncludeDiagnostics?: boolean;
  align?: "left" | "right";
  theme?: GlinkThemeMode;
  className?: string;
  buttonClassName?: string;
  popoverClassName?: string;
}

export function GlinkNotificationBell({
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  defaultTab = "changelogs",
  activeTab: controlledTab,
  onTabChange,
  onOpenReport,
  collectMeta,
  diagnosticsProvider,
  defaultIncludeDiagnostics,
  align = "right",
  theme: themeProp,
  className,
  buttonClassName,
  popoverClassName,
}: GlinkNotificationBellProps) {
  const {
    store,
    theme: providerTheme,
    autoFetch,
    desktopMode,
    openExternalUrl,
  } = useGlink();
  const {
    status,
    loading: statusLoading,
    error: statusError,
    refresh: refreshStatus,
  } = useGlinkStatus();
  const { totalUnread, unreadChangelogs, unreadRequests, badgeText } =
    useGlinkBell();
  const {
    changelogs,
    loaded: changelogsLoaded,
    channel,
    app,
    visibilityMode,
    loading: changelogsLoading,
    error: changelogsError,
    refresh: refreshChangelogs,
    markSeen: markChangelogsSeen,
    markRead: markChangelogsRead,
    markUnread: markChangelogsUnread,
    markAllRead: markAllChangelogsRead,
  } = useGlinkChangelogs();
  const {
    requests,
    loaded: requestsLoaded,
    loading: requestsLoading,
    error: requestsError,
    refresh: refreshRequests,
    markRead: markRequestRead,
    markUnread: markRequestUnread,
  } = useGlinkRequests();
  const {
    glinkAccount,
    reportingEmail,
    needsDesktopAuth,
    hasDesktopSession,
    connect,
    disconnect,
    signOutDesktop,
  } = useGlinkAccount();

  const resolvedTheme = themeProp ?? providerTheme;

  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = controlledOpen ?? uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );

  const [uncontrolledTab, setUncontrolledTab] =
    useState<GlinkBellTab>(defaultTab);
  const tab = controlledTab ?? uncontrolledTab;
  const setTab = (next: GlinkBellTab) => {
    if (controlledTab === undefined) setUncontrolledTab(next);
    onTabChange?.(next);
  };

  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(
    null,
  );
  const [internalReportOpen, setInternalReportOpen] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [signingOutDesktop, setSigningOutDesktop] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const seenSentOnOpenRef = useRef(false);
  const statusAttemptedOnOpenRef = useRef(false);

  const isDisabled = Boolean(status && !status.enabled);
  const showDesktopAuth = desktopMode && needsDesktopAuth;
  const showReportButton = !showDesktopAuth && (!status || status.canReport);

  useDialogFocus(isOpen && !isDisabled, popoverRef, {
    trapFocus: true,
    returnFocusRef: triggerRef,
    paused: internalReportOpen || claimOpen,
  });

  // Close popover on outside click or Escape (unless a child modal is open)
  useEffect(() => {
    if (!isOpen || isDisabled) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (internalReportOpen || claimOpen) return;
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (internalReportOpen || claimOpen) return;
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, isDisabled, internalReportOpen, claimOpen, setOpen]);

  // Reset seen-sent guard, status retry guard, open thread view, and footer errors when closed or store/scope changes
  useEffect(() => {
    if (!isOpen) {
      seenSentOnOpenRef.current = false;
      statusAttemptedOnOpenRef.current = false;
      setSelectedRequestId(null);
      setAccountError(null);
    }
  }, [isOpen]);

  useEffect(() => {
    seenSentOnOpenRef.current = false;
    statusAttemptedOnOpenRef.current = false;
  }, [store, channel, app, visibilityMode]);

  // Fetch status and active pane data when open.
  // Wait for status to confirm `enabled` before firing /changelogs or /requests.
  useEffect(() => {
    if (!isOpen || isDisabled) return;

    if (!status) {
      if (
        !statusLoading &&
        !statusAttemptedOnOpenRef.current &&
        (!autoFetch || statusError)
      ) {
        statusAttemptedOnOpenRef.current = true;
        void refreshStatus().catch(() => {});
      }
      return;
    }

    if (
      tab === "changelogs" &&
      !changelogsLoaded &&
      !changelogsLoading &&
      !changelogsError
    ) {
      void refreshChangelogs().catch(() => {});
    } else if (
      tab === "requests" &&
      !requestsLoaded &&
      !requestsLoading &&
      !requestsError
    ) {
      void refreshRequests().catch(() => {});
    }
  }, [
    isOpen,
    isDisabled,
    status,
    autoFetch,
    statusLoading,
    statusError,
    refreshStatus,
    tab,
    changelogsLoaded,
    changelogsLoading,
    changelogsError,
    requestsLoaded,
    requestsLoading,
    requestsError,
    refreshChangelogs,
    refreshRequests,
  ]);

  // Mark changelogs SEEN only (never READ!) strictly while the changelogs pane is actively visible and loaded
  useEffect(() => {
    if (
      !isOpen ||
      isDisabled ||
      showDesktopAuth ||
      !status ||
      tab !== "changelogs" ||
      !changelogsLoaded ||
      seenSentOnOpenRef.current
    ) {
      return;
    }
    seenSentOnOpenRef.current = true;
    const unseenIds = changelogs.filter((c) => !c.seen).map((c) => c.id);
    if (unseenIds.length > 0) {
      void markChangelogsSeen(unseenIds).catch(() => {});
    }
  }, [
    isOpen,
    isDisabled,
    showDesktopAuth,
    status,
    tab,
    changelogsLoaded,
    changelogs,
    markChangelogsSeen,
  ]);

  const handleOpenReport = () => {
    if (onOpenReport) {
      onOpenReport();
    } else {
      setInternalReportOpen(true);
    }
  };

  const handleConnect = async () => {
    setConnecting(true);
    setAccountError(null);
    try {
      const res = await connect();
      if (!res.ok && res.error) {
        setAccountError(res.error);
      }
    } catch (err) {
      setAccountError(
        err instanceof Error ? err.message : "Failed to connect Glink account.",
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    setAccountError(null);
    try {
      await disconnect();
    } catch (err) {
      setAccountError(
        err instanceof Error
          ? err.message
          : "Failed to disconnect Glink account.",
      );
    } finally {
      setDisconnecting(false);
    }
  };

  const handleSignOutDesktop = async () => {
    setSigningOutDesktop(true);
    setAccountError(null);
    try {
      await signOutDesktop();
      setSelectedRequestId(null);
    } catch (err) {
      setAccountError(
        err instanceof Error ? err.message : "Failed to sign out.",
      );
    } finally {
      setSigningOutDesktop(false);
    }
  };

  if (isDisabled) {
    return null;
  }

  return (
    <div
      ref={rootRef}
      className={cn("glink-bell-root", className)}
      data-glink-theme={resolvedTheme}
    >
      <button
        ref={triggerRef}
        type="button"
        className={cn("glink-bell-trigger", buttonClassName)}
        onClick={() => setOpen(!isOpen)}
        aria-label={
          totalUnread > 0
            ? `Notifications (${totalUnread} unread)`
            : "Notifications"
        }
        aria-expanded={isOpen}
        aria-haspopup="dialog"
      >
        <BellIcon size={17} />
        {badgeText && (
          <span className="glink-bell-badge" data-testid="glink-bell-badge">
            {badgeText}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          ref={popoverRef}
          tabIndex={-1}
          className={cn(
            "glink-popover",
            align === "left" ? "glink-popover-left" : "glink-popover-right",
            popoverClassName,
          )}
          role="dialog"
          aria-label="Glink notifications"
        >
          <div className="glink-popover-header">
            <div className="glink-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "changelogs"}
                className={cn(
                  "glink-tab",
                  tab === "changelogs" && "glink-tab-active",
                )}
                onClick={() => {
                  setTab("changelogs");
                  setSelectedRequestId(null);
                }}
              >
                <span>What&apos;s new</span>
                {unreadChangelogs > 0 && (
                  <span className="glink-tab-count">{unreadChangelogs}</span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={tab === "requests"}
                className={cn(
                  "glink-tab",
                  tab === "requests" && "glink-tab-active",
                )}
                onClick={() => setTab("requests")}
              >
                <span>Requests</span>
                {unreadRequests > 0 && (
                  <span className="glink-tab-count">{unreadRequests}</span>
                )}
              </button>
            </div>

            {showReportButton && (
              <button
                type="button"
                className="glink-btn glink-btn-secondary glink-btn-xs"
                onClick={handleOpenReport}
              >
                <PlusIcon size={13} />
                Report
              </button>
            )}
          </div>

          <div className="glink-popover-body">
            {showDesktopAuth ? (
              <div className="glink-desktop-auth-pane">
                <GlinkDesktopAuthPanel
                  onAuthenticated={() => {
                    seenSentOnOpenRef.current = false;
                  }}
                />
              </div>
            ) : !status && statusError ? (
              <div className="glink-empty">
                <div className="glink-alert glink-alert-error" role="alert">
                  {statusError.message}
                </div>
                <button
                  type="button"
                  className="glink-btn glink-btn-secondary glink-btn-xs"
                  onClick={() => void refreshStatus().catch(() => {})}
                >
                  Retry
                </button>
              </div>
            ) : !status ? (
              <div className="glink-empty">Loading…</div>
            ) : tab === "changelogs" ? (
              <div className="glink-changelog-pane">
                {unreadChangelogs > 0 && (
                  <div className="glink-pane-bar">
                    <span className="glink-pane-count">
                      {unreadChangelogs} unread
                    </span>
                    <button
                      type="button"
                      className="glink-btn glink-btn-ghost glink-btn-xs"
                      onClick={() => void markAllChangelogsRead().catch(() => {})}
                    >
                      <CheckCheckIcon size={13} />
                      Mark all read
                    </button>
                  </div>
                )}

                {changelogsLoading && changelogs.length === 0 ? (
                  <div className="glink-empty">Loading updates…</div>
                ) : changelogsError && changelogs.length === 0 ? (
                  <div className="glink-alert glink-alert-error">
                    {changelogsError.message}
                  </div>
                ) : changelogs.length === 0 ? (
                  <div className="glink-empty">No updates yet.</div>
                ) : (
                  <ul className="glink-changelog-list">
                    {changelogs.map((item) => (
                      <li
                        key={item.id}
                        className={cn(
                          "glink-changelog-card",
                          !item.read && "glink-changelog-card-unread",
                        )}
                      >
                        <div className="glink-changelog-top">
                          <div className="glink-changelog-meta">
                            {!item.read && (
                              <span
                                className="glink-unread-dot"
                                aria-label="Unread"
                              />
                            )}
                            {item.version && (
                              <span className="glink-pill glink-pill-version">
                                v{item.version.replace(/^v/i, "")}
                              </span>
                            )}
                            <span className="glink-date">
                              {formatRelativeDate(item.publishedAt)}
                            </span>
                          </div>

                          <button
                            type="button"
                            className="glink-btn glink-btn-ghost glink-btn-xs"
                            onClick={() => {
                              if (item.read) {
                                void markChangelogsUnread([item.id]).catch(
                                  () => {},
                                );
                              } else {
                                void markChangelogsRead([item.id]).catch(
                                  () => {},
                                );
                              }
                            }}
                          >
                            <CheckIcon size={12} />
                            {item.read ? "Mark unread" : "Mark read"}
                          </button>
                        </div>

                        {isSafeMediaOrLinkUrl(item.url) ? (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            referrerPolicy="no-referrer"
                            className="glink-changelog-title"
                            onClick={
                              openExternalUrl && isAllowedRemoteUrl(item.url)
                                ? (e) => {
                                    e.preventDefault();
                                    void Promise.resolve(
                                      openExternalUrl(item.url),
                                    ).catch(() => {});
                                  }
                                : undefined
                            }
                          >
                            <span>{item.title}</span>
                            <ExternalLinkIcon size={12} />
                          </a>
                        ) : (
                          <span className="glink-changelog-title">
                            <span>{item.title}</span>
                          </span>
                        )}

                        {item.changes.length > 0 && (
                          <ul className="glink-change-items">
                            {item.changes.map((chg) => (
                              <li key={chg.id} className="glink-change-row">
                                {chg.tag && (
                                  <span className="glink-pill glink-pill-muted">
                                    {chg.tag}
                                  </span>
                                )}
                                <span>{chg.title}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        {item.entries.length > 0 && (
                          <div className="glink-entry-list">
                            {item.entries.map((entry) => (
                              <div key={entry.id} className="glink-entry">
                                <p className="glink-entry-text">
                                  {entry.emoji && (
                                    <span className="glink-entry-emoji">
                                      {entry.emoji}
                                    </span>
                                  )}
                                  {entry.content}
                                </p>
                                {entry.media && entry.media.length > 0 && (() => {
                                  const safeMedia = entry.media.filter((m) =>
                                    isSafeMediaOrLinkUrl(m.url),
                                  );
                                  if (safeMedia.length === 0) return null;
                                  return (
                                    <div className="glink-media-grid">
                                      {safeMedia.map((m, idx) =>
                                        isGlinkVideoMime(m.mimeType) ? (
                                          <video
                                            key={`${entry.id}-${idx}`}
                                            src={m.url}
                                            controls
                                            playsInline
                                            preload="metadata"
                                            className="glink-media-video"
                                          />
                                        ) : (
                                          <img
                                            key={`${entry.id}-${idx}`}
                                            src={m.url}
                                            alt=""
                                            referrerPolicy="no-referrer"
                                            className="glink-media-img"
                                            loading="lazy"
                                          />
                                        ),
                                      )}
                                    </div>
                                  );
                                })()}
                              </div>
                            ))}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : selectedRequestId ? (
              <GlinkThreadView
                requestId={selectedRequestId}
                onBack={() => setSelectedRequestId(null)}
              />
            ) : (
              <div className="glink-requests-pane">
                {requestsLoading && requests.length === 0 ? (
                  <div className="glink-empty">Loading requests…</div>
                ) : requestsError && requests.length === 0 ? (
                  <div className="glink-alert glink-alert-error">
                    {requestsError.message}
                  </div>
                ) : requests.length === 0 ? (
                  <div className="glink-empty">No requests yet.</div>
                ) : (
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
                          onClick={() => setSelectedRequestId(req.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedRequestId(req.id);
                            }
                          }}
                        >
                          <div className="glink-request-top">
                            <span className="glink-request-title">
                              {req.title}
                            </span>
                            {req.unread && (
                              <span className="glink-pill glink-pill-unread">
                                {formatUnreadReason(req.unreadReason)}
                              </span>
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

                            {req.commentCount > 0 && (
                              <span className="glink-meta-inline">
                                <MessageSquareIcon size={11} />
                                {req.commentCount}
                              </span>
                            )}

                            <span className="glink-date">
                              {formatRelativeDate(req.updatedAt)}
                            </span>
                          </div>
                        </div>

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
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {!showDesktopAuth && (
            <div className="glink-popover-footer-wrap">
              <div className="glink-popover-footer">
                {glinkAccount ? (
                  <>
                    <span className="glink-account-label" title={glinkAccount.email}>
                      Connected as{" "}
                      <strong>
                        {glinkAccount.username
                          ? `@${glinkAccount.username}`
                          : glinkAccount.email}
                      </strong>
                    </span>
                    <div className="glink-account-actions">
                      <button
                        type="button"
                        className="glink-link-btn"
                        onClick={() => setClaimOpen(true)}
                      >
                        Claim requests
                      </button>
                      <span className="glink-dot-sep">·</span>
                      <button
                        type="button"
                        className="glink-link-btn"
                        onClick={handleDisconnect}
                        disabled={disconnecting}
                      >
                        {disconnecting ? "Disconnecting…" : "Disconnect"}
                      </button>
                      {desktopMode && hasDesktopSession && (
                        <>
                          <span className="glink-dot-sep">·</span>
                          <button
                            type="button"
                            className="glink-link-btn"
                            onClick={handleSignOutDesktop}
                            disabled={signingOutDesktop}
                          >
                            {signingOutDesktop ? "Signing out…" : "Sign out"}
                          </button>
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <span
                      className="glink-account-label"
                      title={reportingEmail ?? undefined}
                    >
                      {reportingEmail ? (
                        <>
                          Reporting as <strong>{reportingEmail}</strong>
                        </>
                      ) : (
                        "Glink account"
                      )}
                    </span>
                    <div className="glink-account-actions">
                      <button
                        type="button"
                        className="glink-link-btn"
                        onClick={handleConnect}
                        disabled={connecting}
                      >
                        {connecting ? "Connecting…" : "Sign in with Glink"}
                      </button>
                      {reportingEmail && (
                        <>
                          <span className="glink-dot-sep">·</span>
                          <button
                            type="button"
                            className="glink-link-btn"
                            onClick={() => setClaimOpen(true)}
                          >
                            Claim on Glink
                          </button>
                        </>
                      )}
                      {desktopMode && hasDesktopSession && (
                        <>
                          <span className="glink-dot-sep">·</span>
                          <button
                            type="button"
                            className="glink-link-btn"
                            onClick={handleSignOutDesktop}
                            disabled={signingOutDesktop}
                          >
                            {signingOutDesktop ? "Signing out…" : "Sign out"}
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
              {accountError && (
                <div className="glink-footer-error" role="alert">
                  {accountError}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!onOpenReport && (
        <GlinkReportDialog
          open={internalReportOpen}
          onOpenChange={setInternalReportOpen}
          collectMeta={collectMeta}
          diagnosticsProvider={diagnosticsProvider}
          defaultIncludeDiagnostics={defaultIncludeDiagnostics}
          theme={resolvedTheme}
        />
      )}

      <GlinkClaimModal
        open={claimOpen}
        onOpenChange={setClaimOpen}
        theme={resolvedTheme}
      />
    </div>
  );
}
