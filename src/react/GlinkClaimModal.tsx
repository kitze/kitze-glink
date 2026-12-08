import { useEffect, useRef, useState } from "react";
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
import { cn, formatRelativeDate } from "./utils.js";

export interface GlinkClaimModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialHandoff?: GlinkClaimHandoff | null;
  theme?: GlinkThemeMode;
  className?: string;
  onCompleted?: (result: GlinkClaimConfirmResult) => void;
}

export function GlinkClaimModal({
  open,
  onOpenChange,
  initialHandoff = null,
  theme: themeProp,
  className,
  onCompleted,
}: GlinkClaimModalProps) {
  const { store, theme: providerTheme, openExternalUrl } = useGlink();
  const {
    glinkAccount,
    connect,
    startClaimHandoff,
    previewClaim,
    confirmClaim,
  } = useGlinkAccount();

  const resolvedTheme = themeProp ?? providerTheme;

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [handoff, setHandoff] = useState<GlinkClaimHandoff | null>(initialHandoff);
  const [preview, setPreview] = useState<GlinkClaimPreview | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<GlinkClaimConfirmResult | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const glinkAccountRef = useRef(glinkAccount);
  const startClaimHandoffRef = useRef(startClaimHandoff);
  const previewClaimRef = useRef(previewClaim);
  const connectingRef = useRef(false);
  const previewedKeyRef = useRef<string | null>(null);

  glinkAccountRef.current = glinkAccount;
  startClaimHandoffRef.current = startClaimHandoff;
  previewClaimRef.current = previewClaim;

  useDialogFocus(open, dialogRef, { trapFocus: true });

  // Mint or load handoff ONCE per open — never re-mint on glinkAccount/callback changes.
  useEffect(() => {
    if (!open) {
      previewedKeyRef.current = null;
      return;
    }

    let cancelled = false;
    setError(null);
    setResult(null);
    setPreview(null);
    previewedKeyRef.current = null;

    async function load() {
      setLoading(true);
      try {
        const activeHandoff =
          initialHandoff ?? (await startClaimHandoffRef.current());
        if (cancelled) return;
        setHandoff(activeHandoff);
        const ids = new Set(activeHandoff.requests.map((r) => r.id));
        setSelectedIds(ids);
        setDismissedIds(new Set());

        const account = glinkAccountRef.current;
        if (account && activeHandoff.claimableCount > 0) {
          const key = `${activeHandoff.handoffToken}:${account.id}`;
          previewedKeyRef.current = key;
          const prev = await previewClaimRef.current(activeHandoff.handoffToken);
          if (cancelled) return;
          setPreview(prev);
          setSelectedIds(new Set(prev.requests.map((r) => r.id)));
        }
      } catch (err) {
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
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, initialHandoff]);

  // If glinkAccount finishes loading asynchronously after handoff was fetched
  // (e.g. initial status fetch resolved), preview the EXISTING handoff token
  // without minting a duplicate handoff or racing with handleConnectAndPreview.
  useEffect(() => {
    if (!open || !glinkAccount || !handoff || handoff.claimableCount <= 0) {
      return;
    }
    if (connectingRef.current) return;

    const key = `${handoff.handoffToken}:${glinkAccount.id}`;
    if (previewedKeyRef.current === key) return;
    previewedKeyRef.current = key;

    let cancelled = false;
    setLoading(true);
    setError(null);

    void previewClaimRef
      .current(handoff.handoffToken)
      .then((prev) => {
        if (cancelled) return;
        setPreview(prev);
        setSelectedIds(new Set(prev.requests.map((r) => r.id)));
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
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, glinkAccount?.id, handoff]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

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
      if (!res.ok) {
        if (res.error) setError(res.error);
        return;
      }
      if (handoff) {
        const connectedAccountId =
          store.getSnapshot().status?.glinkAccount?.id ?? "connected";
        previewedKeyRef.current = `${handoff.handoffToken}:${connectedAccountId}`;
        const prev = await previewClaim(handoff.handoffToken);
        setPreview(prev);
        setSelectedIds(new Set(prev.requests.map((r) => r.id)));
        setDismissedIds(new Set());
      }
    } catch (err) {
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
      setConnecting(false);
    }
  };

  const handleConfirm = async () => {
    if (!handoff) return;
    setSubmitting(true);
    setError(null);
    try {
      const claimList = Array.from(selectedIds);
      const dismissList = Array.from(dismissedIds);
      const confirmed = await confirmClaim(
        handoff.handoffToken,
        claimList,
        dismissList,
      );
      setResult(confirmed);
      onCompleted?.(confirmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to confirm claim.");
    } finally {
      setSubmitting(false);
    }
  };

  const claimCount = selectedIds.size;
  const dismissCount = dismissedIds.size;
  const canConfirm = Boolean(glinkAccount && handoff && !error && (claimCount > 0 || dismissCount > 0));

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
                          <span>{formatRelativeDate(req.createdAt)}</span>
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
