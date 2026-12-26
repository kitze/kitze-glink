import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { isGlinkVideoMime } from "../core/client.js";
import { isAllowedRemoteUrl, isSafeMediaOrLinkUrl } from "../core/embed.js";
import {
  useGlink,
  useGlinkAccount,
  useGlinkBell,
  useGlinkChangelogs,
  useGlinkRequests,
  useGlinkStatus,
  type GlinkReporterDefaults,
  type GlinkThemeMode,
} from "./context.js";
import { useDialogFocus } from "./focus.js";
import { GlinkDigestView } from "./Intake.js";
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
  MegaphoneIcon,
  MessageSquareIcon,
  PlusIcon,
  XIcon,
} from "./icons.js";
import { RelativeDate } from "./RelativeDate.js";
import { cn, formatChangeTag, formatUnreadReason } from "./utils.js";

export type GlinkBellTab = "changelogs" | "requests";

export type GlinkUpdatesBadgeMode = "dot" | "count" | "none";

export type GlinkUpdatesPlacement =
  | "bottom-start"
  | "bottom-end"
  | "top-start"
  | "top-end"
  | "right-start"
  | "right-end"
  | "left-start"
  | "left-end";

export type GlinkUpdatesPresentation = "auto" | "popover" | "sheet";

export interface GlinkUpdatesTriggerState {
  open: boolean;
  totalUnread: number;
  unreadChangelogs: number;
  unreadRequests: number;
  hasUnread: boolean;
}

export type GlinkUpdatesTriggerProps =
  ButtonHTMLAttributes<HTMLButtonElement> & {
    ref: Ref<HTMLButtonElement>;
  };

export interface GlinkNotificationBellProps extends GlinkReporterDefaults {
  requestsHelpText?: ReactNode;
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
  icon?: ReactNode;
  label?: ReactNode;
  ariaLabel?: string;
  badge?: GlinkUpdatesBadgeMode;
  placement?: GlinkUpdatesPlacement;
  presentation?: GlinkUpdatesPresentation;
  sideOffset?: number;
  collisionPadding?: number;
  portalContainer?: HTMLElement | null;
  renderTrigger?: (
    state: GlinkUpdatesTriggerState,
    triggerProps: GlinkUpdatesTriggerProps,
  ) => ReactElement;
}

export type GlinkUpdatesProps = GlinkNotificationBellProps;

const MOBILE_SHEET_BREAKPOINT = 640;
const DEFAULT_SIDE_OFFSET = 12;
const DEFAULT_COLLISION_PADDING = 16;

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function getIsNarrowViewport(): boolean {
  return (
    typeof window !== "undefined" && window.innerWidth < MOBILE_SHEET_BREAKPOINT
  );
}

function buildUnreadAriaLabel(
  base: string,
  totalUnread: number,
  unreadChangelogs: number,
  unreadRequests: number,
): string {
  if (totalUnread <= 0) return base;
  const parts: string[] = [];
  if (unreadChangelogs > 0) {
    parts.push(
      `${unreadChangelogs} unread ${unreadChangelogs === 1 ? "update" : "updates"}`,
    );
  }
  if (unreadRequests > 0) {
    parts.push(
      `${unreadRequests} unread ${unreadRequests === 1 ? "request" : "requests"}`,
    );
  }
  if (parts.length === 0) {
    return `${base}, ${totalUnread} unread`;
  }
  return `${base}, ${parts.join(", ")}`;
}

function computePortaledPopoverPosition(
  triggerRect: DOMRect,
  popoverRect: DOMRect,
  placement: GlinkUpdatesPlacement,
  sideOffset: number,
  collisionPadding: number,
): { top: number; left: number } {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;

  const popWidth =
    popoverRect.width > 0
      ? popoverRect.width
      : Math.min(380, Math.max(200, vw - collisionPadding * 2));
  const popHeight =
    popoverRect.height > 0
      ? popoverRect.height
      : Math.min(560, Math.max(200, vh - collisionPadding * 2));

  const [rawSide, alignment] = placement.split("-") as [
    "bottom" | "top" | "right" | "left",
    "start" | "end",
  ];

  let side = rawSide;
  if (
    side === "right" &&
    triggerRect.right + sideOffset + popWidth > vw - collisionPadding &&
    triggerRect.left - sideOffset - popWidth >= collisionPadding
  ) {
    side = "left";
  } else if (
    side === "left" &&
    triggerRect.left - sideOffset - popWidth < collisionPadding &&
    triggerRect.right + sideOffset + popWidth <= vw - collisionPadding
  ) {
    side = "right";
  } else if (
    side === "bottom" &&
    triggerRect.bottom + sideOffset + popHeight > vh - collisionPadding &&
    triggerRect.top - sideOffset - popHeight >= collisionPadding
  ) {
    side = "top";
  } else if (
    side === "top" &&
    triggerRect.top - sideOffset - popHeight < collisionPadding &&
    triggerRect.bottom + sideOffset + popHeight <= vh - collisionPadding
  ) {
    side = "bottom";
  }

  let top = collisionPadding;
  let left = collisionPadding;

  if (side === "bottom") {
    top = triggerRect.bottom + sideOffset;
    left =
      alignment === "start" ? triggerRect.left : triggerRect.right - popWidth;
  } else if (side === "top") {
    top = triggerRect.top - sideOffset - popHeight;
    left =
      alignment === "start" ? triggerRect.left : triggerRect.right - popWidth;
  } else if (side === "right") {
    left = triggerRect.right + sideOffset;
    top =
      alignment === "start" ? triggerRect.top : triggerRect.bottom - popHeight;
  } else {
    left = triggerRect.left - sideOffset - popWidth;
    top =
      alignment === "start" ? triggerRect.top : triggerRect.bottom - popHeight;
  }

  const maxLeft = Math.max(collisionPadding, vw - collisionPadding - popWidth);
  const maxTop = Math.max(collisionPadding, vh - collisionPadding - popHeight);

  return {
    left: Math.round(Math.min(Math.max(left, collisionPadding), maxLeft)),
    top: Math.round(Math.min(Math.max(top, collisionPadding), maxTop)),
  };
}

interface GlinkUpdatesSurfaceProps extends GlinkNotificationBellProps {
  variant: "bell" | "updates";
}

function GlinkUpdatesSurface({
  variant,
  requestsHelpText,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  defaultTab,
  activeTab: controlledTab,
  onTabChange,
  onOpenReport,
  collectMeta,
  diagnosticsProvider,
  defaultIncludeDiagnostics,
  defaultReporterEmail,
  defaultReporterName,
  align = "right",
  theme: themeProp,
  className,
  buttonClassName,
  popoverClassName,
  icon,
  label,
  ariaLabel,
  badge,
  placement,
  presentation,
  sideOffset = DEFAULT_SIDE_OFFSET,
  collisionPadding = DEFAULT_COLLISION_PADDING,
  portalContainer,
  renderTrigger,
}: GlinkUpdatesSurfaceProps) {
  const isUpdates = variant === "updates";
  const hasLabel = label !== undefined && label !== null && label !== false;

  const {
    store,
    client: { intake },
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
    digest,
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
    nextCursor,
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
  const effectiveBadge: GlinkUpdatesBadgeMode =
    badge ?? (isUpdates ? "dot" : "count");
  const effectivePresentationMode: GlinkUpdatesPresentation =
    presentation ?? (isUpdates ? "auto" : "popover");

  const [isNarrowViewport, setIsNarrowViewport] =
    useState<boolean>(getIsNarrowViewport);

  useEffect(() => {
    if (effectivePresentationMode !== "auto" || typeof window === "undefined") {
      return;
    }
    const updateViewport = () => {
      setIsNarrowViewport(getIsNarrowViewport());
    };
    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => {
      window.removeEventListener("resize", updateViewport);
    };
  }, [effectivePresentationMode]);

  const resolvedPresentation: "popover" | "sheet" =
    effectivePresentationMode === "sheet"
      ? "sheet"
      : effectivePresentationMode === "popover"
        ? "popover"
        : isNarrowViewport
          ? "sheet"
          : "popover";

  const effectivePlacement: GlinkUpdatesPlacement | undefined =
    placement ??
    (hasLabel
      ? "right-end"
      : isUpdates
        ? align === "left"
          ? "bottom-start"
          : "bottom-end"
        : undefined);

  const shouldPortal = Boolean(
    isUpdates ||
    effectivePlacement !== undefined ||
    resolvedPresentation === "sheet" ||
    portalContainer !== undefined,
  );

  const portalTarget: HTMLElement | null = shouldPortal
    ? (portalContainer ??
      (typeof document !== "undefined" ? document.body : null))
    : null;

  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = controlledOpen ?? uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );

  const [uncontrolledTab, setUncontrolledTab] = useState<GlinkBellTab>(
    defaultTab ?? "changelogs",
  );
  const tab = controlledTab ?? uncontrolledTab;
  const userSelectedTabRef = useRef(false);
  const wasOpenRef = useRef(false);
  const smartTabResolvedForOpenRef = useRef(false);

  const setTab = useCallback(
    (next: GlinkBellTab, fromUser = false) => {
      if (fromUser) {
        userSelectedTabRef.current = true;
      }
      if (controlledTab === undefined) setUncontrolledTab(next);
      onTabChange?.(next);
    },
    [controlledTab, onTabChange],
  );

  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(
    null,
  );
  const [internalReportOpen, setInternalReportOpen] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [signingOutDesktop, setSigningOutDesktop] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [popoverCoords, setPopoverCoords] = useState<{
    top: number;
    left: number;
  }>({ top: collisionPadding, left: collisionPadding });

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const seenSentOnOpenRef = useRef(false);
  const statusAttemptedOnOpenRef = useRef(false);

  const isDisabled = Boolean(status && !status.enabled);
  const inRequests = tab === "requests";
  const verifyRequests =
    inRequests &&
    ((status && !status.emailVerified && !glinkAccount) ||
      requestsError?.code === "EMAIL_NOT_VERIFIED" ||
      requestsError?.code === "EMAIL_PROOF_EXPIRED");
  const showDesktopAuth =
    desktopMode && Boolean(needsDesktopAuth || verifyRequests);
  const showReportButton =
    !showDesktopAuth && Boolean(intake || status?.canReport);

  useDialogFocus(isOpen && !isDisabled, popoverRef, {
    trapFocus: true,
    returnFocusRef: triggerRef,
    paused: internalReportOpen || claimOpen,
  });

  // Smart initial tab for GlinkUpdates when uncontrolled & defaultTab is not explicitly forced:
  // If unreadRequests > 0 when opening (or when status first resolves while open before user switches tabs),
  // default to "requests"; otherwise "changelogs".
  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (!isOpen) {
      userSelectedTabRef.current = false;
      smartTabResolvedForOpenRef.current = false;
      return;
    }

    if (!isUpdates || controlledTab !== undefined || defaultTab !== undefined) {
      return;
    }

    if (justOpened && !userSelectedTabRef.current) {
      if (status) {
        smartTabResolvedForOpenRef.current = true;
        setUncontrolledTab(unreadRequests > 0 ? "requests" : "changelogs");
      } else {
        smartTabResolvedForOpenRef.current = false;
      }
      return;
    }

    if (
      status &&
      !smartTabResolvedForOpenRef.current &&
      !userSelectedTabRef.current
    ) {
      smartTabResolvedForOpenRef.current = true;
      setUncontrolledTab(unreadRequests > 0 ? "requests" : "changelogs");
    }
  }, [isOpen, isUpdates, controlledTab, defaultTab, status, unreadRequests]);

  const updatePopoverPosition = useCallback(() => {
    const popover = popoverRef.current;
    if (!isOpen || resolvedPresentation !== "popover" || !popover) return;

    if (!shouldPortal && rootRef.current) {
      // Measure from the unshifted anchor so repeated updates cannot drift.
      const root = rootRef.current.getBoundingClientRect();
      const viewport = document.documentElement.clientWidth || window.innerWidth;
      const padding = viewport <= 480 ? 12 : 8;
      // Unlike 100vw, clientWidth excludes a vertical scrollbar.
      popover.style.setProperty(
        "--glink-popover-max-width",
        `${viewport - 2 * padding}px`,
      );
      const edge = align === "left" ? root.left : viewport - root.right;
      const maxEdge = viewport - popover.getBoundingClientRect().width - padding;
      const clamped = Math.max(padding, Math.min(edge, maxEdge));
      popover.style.setProperty("--glink-popover-inset", `${clamped - edge}px`);
      return;
    }

    if (!triggerRef.current || !effectivePlacement) return;
    const next = computePortaledPopoverPosition(
      triggerRef.current.getBoundingClientRect(),
      popover.getBoundingClientRect(),
      effectivePlacement,
      sideOffset,
      collisionPadding,
    );
    setPopoverCoords((prev) =>
      prev.top === next.top && prev.left === next.left ? prev : next,
    );
  }, [
    isOpen,
    align,
    shouldPortal,
    resolvedPresentation,
    effectivePlacement,
    sideOffset,
    collisionPadding,
  ]);

  useIsomorphicLayoutEffect(() => {
    if (!isOpen || resolvedPresentation !== "popover") {
      return;
    }
    updatePopoverPosition();

    const handleReposition = () => {
      updatePopoverPosition();
    };

    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, {
      capture: true,
      passive: true,
    });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && popoverRef.current) {
      resizeObserver = new ResizeObserver(handleReposition);
      resizeObserver.observe(popoverRef.current);
      if (rootRef.current) resizeObserver.observe(rootRef.current);
    }

    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, { capture: true });
      resizeObserver?.disconnect();
    };
  }, [
    isOpen,
    resolvedPresentation,
    updatePopoverPosition,
    tab,
    selectedRequestId,
    changelogs.length,
    requests.length,
  ]);

  // Close popover/sheet on outside click or Escape (unless a child modal is open)
  useEffect(() => {
    if (!isOpen || isDisabled) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (internalReportOpen || claimOpen) return;
      const target = e.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest('[data-glink-portal-dialog="true"]')
      ) {
        return;
      }
      setOpen(false);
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
      inRequests &&
      !showDesktopAuth &&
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
    inRequests,
    showDesktopAuth,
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

  const handleToggleOpen = useCallback(() => {
    const next = !isOpen;
    if (
      next &&
      isUpdates &&
      controlledTab === undefined &&
      defaultTab === undefined &&
      status
    ) {
      userSelectedTabRef.current = false;
      smartTabResolvedForOpenRef.current = true;
      setUncontrolledTab(unreadRequests > 0 ? "requests" : "changelogs");
    }
    setOpen(next);
  }, [
    isOpen,
    isUpdates,
    controlledTab,
    defaultTab,
    status,
    unreadRequests,
    setOpen,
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

  const baseAriaLabel =
    ariaLabel ?? (isUpdates ? "Updates & feedback" : "Updates and feedback");
  const triggerAriaLabel =
    isUpdates || ariaLabel !== undefined
      ? buildUnreadAriaLabel(
          baseAriaLabel,
          totalUnread,
          unreadChangelogs,
          unreadRequests,
        )
      : totalUnread > 0
        ? `Updates and feedback (${totalUnread} unread)`
        : "Updates and feedback";

  const dialogAriaLabel = baseAriaLabel;
  const requestsTabLabel = "My requests";
  const reportButtonLabel = isUpdates ? "Send feedback" : "Report";
  const resolvedIcon =
    icon !== undefined ? (
      icon
    ) : isUpdates ? (
      <MegaphoneIcon size={17} />
    ) : (
      <BellIcon size={17} />
    );

  const triggerState: GlinkUpdatesTriggerState = {
    open: isOpen,
    totalUnread,
    unreadChangelogs,
    unreadRequests,
    hasUnread: totalUnread > 0,
  };

  const triggerProps: GlinkUpdatesTriggerProps = {
    ref: triggerRef,
    type: "button",
    onClick: handleToggleOpen,
    title: triggerAriaLabel,
    "aria-label": triggerAriaLabel,
    "aria-expanded": isOpen,
    "aria-haspopup": "dialog",
  };

  const panelInner = (
    <>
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
              setTab("changelogs", true);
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
            onClick={() => setTab("requests", true)}
          >
            <span>{requestsTabLabel}</span>
            {unreadRequests > 0 && (
              <span className="glink-tab-count">{unreadRequests}</span>
            )}
          </button>
        </div>

        <div className="glink-popover-header-actions">
          {showReportButton && (
            <button
              type="button"
              className="glink-btn glink-btn-secondary glink-btn-xs"
              onClick={handleOpenReport}
            >
              <PlusIcon size={13} />
              {reportButtonLabel}
            </button>
          )}
          {resolvedPresentation === "sheet" && (
            <button
              type="button"
              className="glink-icon-btn"
              aria-label="Close"
              onClick={() => setOpen(false)}
            >
              <XIcon size={15} />
            </button>
          )}
        </div>
      </div>

      {inRequests &&
        (showDesktopAuth || !selectedRequestId) &&
        requestsHelpText && (
          <p className="glink-requests-help">{requestsHelpText}</p>
        )}
      <div className="glink-popover-body">
        {showDesktopAuth ? (
          <div className="glink-desktop-auth-pane">
            <GlinkDesktopAuthPanel
              initialEmail={reportingEmail ?? ""}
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
            {(unreadChangelogs > 0 || digest) && (
              <div className="glink-pane-bar">
                <span className="glink-pane-count">
                  {unreadChangelogs > 0
                    ? `${unreadChangelogs} unread`
                    : `${digest?.releaseCount} ${digest?.releaseCount === 1 ? "release" : "releases"}`}
                </span>
                <button
                  type="button"
                  className="glink-btn glink-btn-ghost glink-btn-xs"
                  onClick={() => void markAllChangelogsRead().catch(() => {})}
                >
                  <CheckCheckIcon size={13} />
                  {unreadChangelogs > 0 ? "Mark all read" : "Dismiss"}
                </button>
              </div>
            )}

            {changelogsLoading && changelogs.length === 0 ? (
              <div className="glink-empty">Loading updates…</div>
            ) : changelogsError && changelogs.length === 0 ? (
              <div className="glink-alert glink-alert-error">
                {changelogsError.message}
              </div>
            ) : digest ? (
              <GlinkDigestView digest={digest} />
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
                        <RelativeDate
                          className="glink-date"
                          iso={item.publishedAt}
                        />
                      </div>

                      {!intake && (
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
                      )}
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
                        {item.changes.map((chg) => {
                          const tag = formatChangeTag(chg.tag ?? "");
                          return (
                            <li key={chg.id} className="glink-change-row">
                              {tag && (
                                <span className="glink-pill glink-pill-muted">
                                  {tag}
                                </span>
                              )}
                              <span>{chg.title}</span>
                            </li>
                          );
                        })}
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
                            {entry.media &&
                              entry.media.length > 0 &&
                              (() => {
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
            {intake && unreadRequests > 0 && (
              <div className="glink-pane-bar">
                <span className="glink-pane-count">
                  {unreadRequests} unread
                </span>
                <button
                  type="button"
                  className="glink-btn glink-btn-ghost glink-btn-xs"
                  onClick={() => {
                    store.client.markRepliesRead?.();
                    void refreshStatus().catch(() => {});
                    void refreshRequests().catch(() => {});
                  }}
                >
                  Mark replies read
                </button>
              </div>
            )}
            {((!requestsLoaded && !requestsError) || requestsLoading) &&
            requests.length === 0 ? (
              <div className="glink-empty">Loading requests…</div>
            ) : requestsError && requests.length === 0 ? (
              <div className="glink-alert glink-alert-error">
                {requestsError.message}
              </div>
            ) : requests.length === 0 ? (
              <div className="glink-empty">
                No requests yet.
                {showReportButton &&
                  ` Use ${reportButtonLabel} to send your first one.`}
              </div>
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

                        {req.commentCount > 0 && (
                          <span className="glink-meta-inline">
                            <MessageSquareIcon size={11} />
                            {req.commentCount}
                          </span>
                        )}

                        <RelativeDate
                          className="glink-date"
                          iso={req.updatedAt}
                        />
                      </div>
                    </div>

                    {!intake && (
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
            )}
            {intake && nextCursor && (
              <button
                type="button"
                className="glink-btn glink-btn-ghost"
                disabled={requestsLoading}
                onClick={() =>
                  void store
                    .fetchRequests({ cursor: nextCursor })
                    .catch(() => {})
                }
              >
                {requestsLoading ? "Loading…" : "Load more"}
              </button>
            )}
            {requestsError && requests.length > 0 && (
              <div role="alert" className="glink-alert glink-alert-error">
                {requestsError.message}
              </div>
            )}
          </div>
        )}
      </div>

      {!intake &&
        !showDesktopAuth &&
        (inRequests || hasDesktopSession || glinkAccount) && (
          <div className="glink-popover-footer-wrap">
            <div className="glink-popover-footer">
              {glinkAccount ? (
                <>
                  <span
                    className="glink-account-label"
                    title={glinkAccount.email}
                  >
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
                      Link past reports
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
                      title="Linking a Glink account is optional."
                      onClick={handleConnect}
                      disabled={connecting}
                    >
                      {connecting ? "Connecting…" : "Link Glink account"}
                    </button>
                    {reportingEmail && (
                      <>
                        <span className="glink-dot-sep">·</span>
                        <button
                          type="button"
                          className="glink-link-btn"
                          onClick={() => setClaimOpen(true)}
                        >
                          Link past reports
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
    </>
  );

  const renderPanel = () => {
    if (!isOpen) return null;

    if (resolvedPresentation === "sheet") {
      const sheetNode = (
        <div
          className="glink-portal-root glink-sheet-backdrop"
          data-glink-theme={resolvedTheme}
          data-testid="glink-sheet-backdrop"
          onMouseDown={(e) => {
            if (
              e.target === e.currentTarget &&
              !internalReportOpen &&
              !claimOpen
            ) {
              setOpen(false);
            }
          }}
        >
          <div
            ref={popoverRef}
            tabIndex={-1}
            className={cn("glink-sheet", popoverClassName)}
            role="dialog"
            aria-modal="true"
            aria-label={dialogAriaLabel}
            data-glink-presentation="sheet"
          >
            <div className="glink-sheet-handle" aria-hidden="true" />
            {panelInner}
          </div>
        </div>
      );
      return portalTarget ? createPortal(sheetNode, portalTarget) : sheetNode;
    }

    if (shouldPortal && portalTarget) {
      return createPortal(
        <div
          ref={popoverRef}
          tabIndex={-1}
          className={cn(
            "glink-portal-root glink-popover glink-popover-portaled",
            popoverClassName,
          )}
          style={{ top: popoverCoords.top, left: popoverCoords.left }}
          role="dialog"
          aria-label={dialogAriaLabel}
          data-glink-theme={resolvedTheme}
          data-glink-presentation="popover"
          data-glink-placement={effectivePlacement}
        >
          {panelInner}
        </div>,
        portalTarget,
      );
    }

    return (
      <div
        ref={popoverRef}
        tabIndex={-1}
        className={cn(
          "glink-popover",
          align === "left" ? "glink-popover-left" : "glink-popover-right",
          popoverClassName,
        )}
        role="dialog"
        aria-label={dialogAriaLabel}
      >
        {panelInner}
      </div>
    );
  };

  const childDialogs = (
    <>
      {!onOpenReport && (
        <GlinkReportDialog
          open={internalReportOpen}
          onOpenChange={setInternalReportOpen}
          collectMeta={collectMeta}
          diagnosticsProvider={diagnosticsProvider}
          defaultIncludeDiagnostics={defaultIncludeDiagnostics}
          defaultReporterEmail={defaultReporterEmail}
          defaultReporterName={defaultReporterName}
          theme={resolvedTheme}
        />
      )}

      <GlinkClaimModal
        open={claimOpen}
        onOpenChange={setClaimOpen}
        theme={resolvedTheme}
      />
    </>
  );

  return (
    <div
      ref={rootRef}
      className={cn(
        "glink-bell-root",
        hasLabel && "glink-updates-root-labeled",
        className,
      )}
      data-glink-theme={resolvedTheme}
    >
      {renderTrigger ? (
        renderTrigger(triggerState, triggerProps)
      ) : (
        <button
          {...triggerProps}
          className={cn(
            isUpdates ? "glink-updates-trigger" : "glink-bell-trigger",
            hasLabel && "glink-updates-trigger-labeled",
            buttonClassName,
          )}
        >
          {resolvedIcon}
          {hasLabel && <span className="glink-updates-label">{label}</span>}
          {effectiveBadge === "dot" && totalUnread > 0 && (
            <span
              className={cn(
                "glink-updates-dot",
                !hasLabel && "glink-updates-dot-corner",
              )}
              data-testid="glink-updates-dot"
              aria-hidden="true"
            />
          )}
          {effectiveBadge === "count" && badgeText && (
            <span
              className={hasLabel ? "glink-updates-count" : "glink-bell-badge"}
              data-testid="glink-bell-badge"
            >
              {badgeText}
            </span>
          )}
        </button>
      )}

      {renderPanel()}

      {shouldPortal && portalTarget && (internalReportOpen || claimOpen)
        ? createPortal(
            <div
              className="glink-portal-root"
              data-glink-theme={resolvedTheme}
              data-glink-portal-dialog="true"
            >
              {childDialogs}
            </div>,
            portalTarget,
          )
        : childDialogs}
    </div>
  );
}

export function GlinkNotificationBell(props: GlinkNotificationBellProps) {
  return <GlinkUpdatesSurface {...props} variant="bell" />;
}

export function GlinkUpdates(props: GlinkUpdatesProps) {
  return <GlinkUpdatesSurface {...props} variant="updates" />;
}
