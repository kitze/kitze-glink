import { useEffect, useRef, useState, type RefObject } from "react";
import { isAllowedRemoteUrl } from "../core/embed.js";
import { GlinkApiError } from "../core/types.js";
import type {
  GlinkClaimConfirmResult,
  GlinkClaimHandoff,
  GlinkClaimPreview,
} from "../core/types.js";
import { useGlink, useGlinkAccount, type GlinkThemeMode } from "./context.js";
import { useDialogFocus } from "./focus.js";
import { CheckIcon, ExternalLinkIcon, LinkIcon, XIcon } from "./icons.js";
import { RelativeDate } from "./RelativeDate.js";
import { cn } from "./utils.js";

export interface GlinkClaimModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialHandoff?: GlinkClaimHandoff | null;
  theme?: GlinkThemeMode;
  className?: string;
  onCompleted?: (result: GlinkClaimConfirmResult) => void;
}

export function GlinkClaimModal(props: GlinkClaimModalProps) {
  const { open } = props;
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogFocus(open, dialogRef, { trapFocus: true });

  if (!open) return null;

  return <GlinkClaimModalContent {...props} dialogRef={dialogRef} />;
}

interface GlinkClaimModalContentProps extends GlinkClaimModalProps {
  dialogRef: RefObject<HTMLDivElement | null>;
}

function GlinkClaimModalContent({
  onOpenChange,
  initialHandoff = null,
  theme: themeProp,
  className,
  onCompleted,
  dialogRef,
}: GlinkClaimModalContentProps) {
  const { store, theme: providerTheme, openExternalUrl } = useGlink();
  const {
    glinkAccount,
    connect,
    startClaimHandoff,
    previewClaim,
    confirmClaim,
  } = useGlinkAccount();

  const resolvedTheme = themeProp ?? providerTheme;

  const [handoffLoading, setHandoffLoading] = useState(!initialHandoff);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [handoff, setHandoff] = useState<GlinkClaimHandoff | null>(
    initialHandoff,
  );
  const [preview, setPreview] = useState<GlinkClaimPreview | null>(null);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() =>
    initialHandoff
      ? new Set(initialHandoff.requests.map((r) => r.id))
      : new Set(),
  );
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<GlinkClaimConfirmResult | null>(null);

  const mountedRef = useRef(true);
  const startClaimHandoffRef = useRef(startClaimHandoff);
  const previewClaimRef = useRef(previewClaim);
  const connectingRef = useRef(false);
  const previewedKeyRef = useRef<string | null>(null);

  startClaimHandoffRef.current = startClaimHandoff;
  previewClaimRef.current = previewClaim;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Mint or adopt handoff ONCE per modal open (or when initialHandoff changes)
  useEffect(() => {
    let cancelled = false;
    setError(null);
    setResult(null);
    setPreview(null);
    setPreviewKey(null);
    previewedKeyRef.current = null;

    if (initialHandoff) {
      setHandoff(initialHandoff);
      setSelectedIds(new Set(initialHandoff.requests.map((r) => r.id)));
      setDismissedIds(new Set());
      setHandoffLoading(false);
      return;
    }

    setHandoff(null);
    setSelectedIds(new Set());
    setDismissedIds(new Set());
    setHandoffLoading(true);

    void startClaimHandoffRef
      .current()
      .then((activeHandoff) => {
        if (cancelled) return;
        setHandoff(activeHandoff);
        setSelectedIds(new Set(activeHandoff.requests.map((r) => r.id)));
        setDismissedIds(new Set());
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof GlinkApiError && err.code === "EMAIL_MISMATCH") {
          setError(err.message);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load claimable requests.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setHandoffLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [initialHandoff]);

  // Preview the active handoff whenever a Glink account is available.
  // Explicitly resets previewLoading when no preview is required (e.g. account removed mid-flight).
  useEffect(() => {
    if (!glinkAccount || !handoff || handoff.claimableCount <= 0) {
      setPreviewLoading(false);
      if (!glinkAccount) {
        setPreview(null);
        setPreviewKey(null);
        previewedKeyRef.current = null;
      }
      return;
    }
    if (connectingRef.current) return;

    const key = `${handoff.handoffToken}:${glinkAccount.id}`;
    if (previewedKeyRef.current === key) {
      setPreviewLoading(false);
      return;
    }
    previewedKeyRef.current = key;

    let cancelled = false;
    setPreviewLoading(true);
    setPreview(null);
    setPreviewKey(null);
    setError(null);

    void previewClaimRef
      .current(handoff.handoffToken)
      .then((prev) => {
        if (cancelled) return;
        setPreview(prev);
        setPreviewKey(key);
        setSelectedIds(new Set(prev.requests.map((r) => r.id)));
        setDismissedIds(new Set());
      })
      .catch((err) => {
        if (cancelled) return;
        setPreview(null);
        setPreviewKey(null);
        if (err instanceof GlinkApiError && err.code === "EMAIL_MISMATCH") {
          setError(err.message);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load claimable requests.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [glinkAccount?.id, handoff]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onOpenChange]);

  const expectedPreviewKey =
    glinkAccount && handoff && handoff.claimableCount > 0
      ? `${handoff.handoffToken}:${glinkAccount.id}`
      : null;
  const previewReady = Boolean(
    expectedPreviewKey && preview && previewKey === expectedPreviewKey,
  );
  const loading = handoffLoading || previewLoading;
  const requests = preview?.requests ?? handoff?.requests ?? [];

  const toggleClaim = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    setDismissedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const toggleDismiss = (id: string) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleConnectAndPreview = async () => {
    connectingRef.current = true;
    setConnecting(true);
    setError(null);
    try {
      const res = await connect();
      if (!mountedRef.current) return;
      if (!res.ok) {
        if (res.error) setError(res.error);
        return;
      }
      if (handoff && handoff.claimableCount > 0) {
        const connectedAccountId =
          store.getSnapshot().status?.glinkAccount?.id ?? "connected";
        const key = `${handoff.handoffToken}:${connectedAccountId}`;
        previewedKeyRef.current = key;
        setPreviewLoading(true);
        try {
          const prev = await previewClaim(handoff.handoffToken);
          if (!mountedRef.current) return;
          setPreview(prev);
          setPreviewKey(key);
          setSelectedIds(new Set(prev.requests.map((r) => r.id)));
          setDismissedIds(new Set());
        } finally {
          if (mountedRef.current) {
            setPreviewLoading(false);
          }
        }
      }
    } catch (err) {
      if (!mountedRef.current) return;
      if (err instanceof GlinkApiError && err.code === "EMAIL_MISMATCH") {
        setError(err.message);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to connect Glink account.",
        );
      }
    } finally {
      connectingRef.current = false;
      if (mountedRef.current) {
        setConnecting(false);
      }
    }
  };

  const claimCount = selectedIds.size;
  const dismissCount = dismissedIds.size;
  const canConfirm = Boolean(
    glinkAccount &&
      handoff &&
      previewReady &&
      !loading &&
      !connecting &&
      !submitting &&
      !error &&
      (claimCount > 0 || dismissCount > 0),
  );

  const handleConfirm = async () => {
    if (!canConfirm || !handoff) return;
    setSubmitting(true);
    setError(null);
    let confirmed: GlinkClaimConfirmResult;
    try {
      const claimList = Array.from(selectedIds);
      const dismissList = Array.from(dismissedIds);
      confirmed = await confirmClaim(
        handoff.handoffToken,
        claimList,
        dismissList,
      );
    } catch (err) {
      if (mountedRef.current) {
        setError(
          err instanceof Error ? err.message : "Failed to confirm claim.",
        );
      }
      return;
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }

    if (mountedRef.current) {
      setResult(confirmed);
    }

    if (onCompleted) {
      try {
        onCompleted(confirmed);
      } catch (cbErr) {
        if (
          typeof console !== "undefined" &&
          typeof console.error === "function"
        ) {
          console.error("[glink] onCompleted callback threw:", cbErr);
        }
      }
    }
  };

  return (
    <div
      className="glink-overlay"
      data-glink-theme={resolvedTheme}
      onClick={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={cn("glink-dialog glink-claim-dialog", className)}
        role="dialog"
        aria-modal="true"
        aria-label="Claim requests"
      >
        <div className="glink-dialog-header">
          <div className="glink-dialog-title-row">
            <LinkIcon size={15} />
            <h2 className="glink-dialog-title">Claim requests</h2>
            {handoff?.email && (
              <span className="glink-pill glink-pill-muted">{handoff.email}</span>
            )}
          </div>
          <button
            type="button"
            className="glink-icon-btn"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
          >
            <XIcon size={15} />
          </button>
        </div>

        <div className="glink-dialog-body">
          {loading ? (
            <div className="glink-empty">Loading verified requests…</div>
          ) : result ? (
            <div className="glink-claim-done">
              <div className="glink-claim-done-icon">
                <CheckIcon size={16} />
              </div>
              <div className="glink-claim-done-text">
                {result.claimedCount > 0 && (
                  <span>
                    {result.claimedCount}{" "}
                    {result.claimedCount === 1 ? "request" : "requests"} claimed
                  </span>
                )}
                {result.claimedCount > 0 && result.dismissedCount > 0 && " · "}
                {result.dismissedCount > 0 && (
                  <span>{result.dismissedCount} dismissed</span>
                )}
              </div>
            </div>
          ) : error ? (
            <div className="glink-alert glink-alert-error" role="alert">
              {error}
            </div>
          ) : requests.length === 0 ? (
            <div className="glink-empty">No unclaimed requests found.</div>
          ) : (
            <ul className="glink-claim-list">
              {requests.map((req) => {
                const isSelected = selectedIds.has(req.id);
                const isDismissed = dismissedIds.has(req.id);
                return (
                  <li
                    key={req.id}
                    className={cn(
                      "glink-claim-row",
                      isDismissed && "glink-claim-row-dismissed",
                    )}
                  >
                    <label className="glink-claim-check">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={!glinkAccount || submitting}
                        onChange={() => toggleClaim(req.id)}
                      />
                      <span className="glink-claim-item-body">
                        <span className="glink-claim-item-title">{req.title}</span>
                        <span className="glink-claim-item-meta">
                          {req.category && (
                            <span className="glink-pill glink-pill-muted">
                              {req.category.name}
                            </span>
                          )}
                          {req.sourceApp && <span>{req.sourceApp}</span>}
                          <RelativeDate iso={req.createdAt} />
                        </span>
                      </span>
                    </label>
                    {glinkAccount && (
                      <button
                        type="button"
                        className={cn(
                          "glink-btn glink-btn-ghost glink-btn-xs",
                          isDismissed && "glink-btn-danger-ghost",
                        )}
                        onClick={() => toggleDismiss(req.id)}
                        disabled={submitting}
                      >
                        {isDismissed ? "Undo" : "Not mine"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="glink-dialog-footer">
          <div className="glink-footer-meta">
            {glinkAccount
              ? `Connected as ${glinkAccount.username ? `@${glinkAccount.username}` : glinkAccount.email}`
              : "Not connected"}
          </div>

          <div className="glink-footer-actions">
            {result ? (
              <button
                type="button"
                className="glink-btn glink-btn-primary"
                onClick={() => onOpenChange(false)}
              >
                Done
              </button>
            ) : !glinkAccount ? (
              <>
                {handoff?.claimUrl && isAllowedRemoteUrl(handoff.claimUrl) && (
                  <a
                    href={handoff.claimUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    className="glink-btn glink-btn-secondary"
                    onClick={
                      openExternalUrl
                        ? (e) => {
                            e.preventDefault();
                            void Promise.resolve(
                              openExternalUrl(handoff.claimUrl),
                            ).catch(() => {});
                          }
                        : undefined
                    }
                  >
                    Claim on Glink
                    <ExternalLinkIcon size={13} />
                  </a>
                )}
                <button
                  type="button"
                  className="glink-btn glink-btn-primary"
                  onClick={handleConnectAndPreview}
                  disabled={connecting || loading}
                >
                  {connecting ? "Connecting…" : "Sign in with Glink"}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="glink-btn glink-btn-secondary"
                  onClick={() => onOpenChange(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="glink-btn glink-btn-primary"
                  onClick={handleConfirm}
                  disabled={!canConfirm || submitting}
                >
                  {submitting
                    ? "Confirming…"
                    : claimCount > 0 && dismissCount > 0
                      ? `Claim ${claimCount}, dismiss ${dismissCount}`
                      : claimCount > 0
                        ? `Claim ${claimCount}`
                        : dismissCount > 0
                          ? `Dismiss ${dismissCount}`
                          : "Confirm"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
