import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from "react";
import type { GlinkCategory, GlinkCreatedRequest } from "../core/types.js";
import {
  useGlink,
  useGlinkAccount,
  useGlinkRequests,
  useGlinkStatus,
  useGlinkUpload,
  type GlinkThemeMode,
} from "./context.js";
import { GlinkAttachmentPicker } from "./GlinkAttachmentPicker.js";
import { GlinkDesktopAuthPanel } from "./GlinkDesktopAuthPanel.js";
import { useDialogFocus } from "./focus.js";
import { XIcon } from "./icons.js";
import { cn, resolveCategoryId } from "./utils.js";

const MAX_CONTENT_LENGTH = 50_000;

const FALLBACK_CATEGORIES: GlinkCategory[] = [
  { id: "bug", name: "Bug" },
  { id: "feature", name: "Feature" },
  { id: "improvement", name: "Improvement" },
];

export interface GlinkReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultCategory?: "bug" | "feature" | "improvement" | (string & {});
  collectMeta?: () => Record<string, unknown>;
  onSubmitted?: (created: GlinkCreatedRequest) => void;
  theme?: GlinkThemeMode;
  className?: string;
}

export function GlinkReportDialog({
  open,
  onOpenChange,
  defaultCategory = "bug",
  collectMeta,
  onSubmitted,
  theme: themeProp,
  className,
}: GlinkReportDialogProps) {
  const { theme: providerTheme, desktopMode } = useGlink();
  const {
    status,
    loading: statusLoading,
    error: statusError,
    refresh: refreshStatus,
  } = useGlinkStatus();
  const { createRequest, submitting } = useGlinkRequests();
  const {
    glinkAccount,
    reportingEmail,
    emailVerified,
    emailProof,
    needsDesktopAuth,
    checkEmailProofExpiry,
    startVerify,
    confirmVerify,
  } = useGlinkAccount();
  const {
    uploads,
    uploading,
    readyImageIds,
    error: uploadError,
    uploadFiles,
    removeUpload,
    clearUploads,
  } = useGlinkUpload();

  const resolvedTheme = themeProp ?? providerTheme;
  const categories = useMemo(
    () =>
      status?.categories && status.categories.length > 0
        ? status.categories
        : FALLBACK_CATEGORIES,
    [status?.categories],
  );
  const usingRealCategories = Boolean(
    status?.categories && status.categories.length > 0,
  );

  const [categoryId, setCategoryId] = useState<string | undefined>(() =>
    resolveCategoryId(categories, defaultCategory),
  );
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Inline 6-digit OTP verification state (only shown when !emailVerified && !glinkAccount)
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [sendingCode, setSendingCode] = useState(false);
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const showDesktopAuth = desktopMode && needsDesktopAuth;
  const needsVerification =
    !showDesktopAuth && Boolean(status && !emailVerified && !glinkAccount);
  const authBlocked = showDesktopAuth || needsVerification;

  useDialogFocus(open, dialogRef, {
    trapFocus: true,
    initialFocusRef: titleInputRef,
  });

  useEffect(() => {
    if (!open) {
      clearUploads();
      setChallengeId(null);
      setOtpCode("");
      setResendCooldown(0);
      setVerifyError(null);
      setError(null);
      return;
    }
    checkEmailProofExpiry();
    setCategoryId(resolveCategoryId(categories, defaultCategory));
    setError(null);
    setVerifyError(null);
    if (desktopMode && !status && !statusLoading && !statusError) {
      void refreshStatus().catch(() => {});
    }
  }, [
    open,
    defaultCategory,
    categories,
    clearUploads,
    checkEmailProofExpiry,
    desktopMode,
    status,
    statusLoading,
    statusError,
    refreshStatus,
  ]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

  const handleSendCode = async () => {
    setSendingCode(true);
    setVerifyError(null);
    try {
      const res = await startVerify();
      setChallengeId(res.challengeId);
      setResendCooldown(res.resendAfterSeconds || 60);
    } catch (err) {
      setVerifyError(
        err instanceof Error ? err.message : "Failed to send verification code.",
      );
    } finally {
      setSendingCode(false);
    }
  };

  const handleVerifyCode = async () => {
    if (!challengeId || otpCode.length !== 6) return;
    setVerifyingCode(true);
    setVerifyError(null);
    try {
      await confirmVerify(challengeId, otpCode);
      setChallengeId(null);
      setOtpCode("");
    } catch (err) {
      setVerifyError(
        err instanceof Error ? err.message : "Invalid verification code.",
      );
    } finally {
      setVerifyingCode(false);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (authBlocked || submitting) return;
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (checkEmailProofExpiry()) return;
    if (authBlocked || submitting || uploading) return;

    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle) {
      setError("Title is required.");
      return;
    }
    if (!trimmedContent) {
      setError("Details are required.");
      return;
    }
    if (trimmedContent.length > MAX_CONTENT_LENGTH) {
      setError(`Details must be ${MAX_CONTENT_LENGTH.toLocaleString()} characters or fewer.`);
      return;
    }

    setError(null);
    try {
      const meta = collectMeta ? collectMeta() : undefined;
      const created = await createRequest({
        title: trimmedTitle,
        content: trimmedContent,
        categoryId: usingRealCategories ? categoryId : undefined,
        imageIds: readyImageIds.length > 0 ? readyImageIds : undefined,
        meta,
        emailProof: emailProof ?? undefined,
      });

      setTitle("");
      setContent("");
      clearUploads();
      onSubmitted?.(created);
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to submit request.",
      );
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
        className={cn("glink-dialog glink-report-dialog", className)}
        role="dialog"
        aria-modal="true"
        aria-label="New report"
      >
        <div className="glink-dialog-header">
          <div
            className="glink-segmented"
            role="radiogroup"
            aria-label="Category"
          >
            {categories.map((cat) => {
              const active = categoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={cn(
                    "glink-segmented-btn",
                    active && "glink-segmented-btn-active",
                  )}
                  onClick={() => setCategoryId(cat.id)}
                >
                  {cat.name}
                </button>
              );
            })}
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

        <form onSubmit={handleSubmit}>
          <div className="glink-dialog-body">
            {showDesktopAuth && (
              <GlinkDesktopAuthPanel
                onAuthenticated={() => {
                  setError(null);
                }}
              />
            )}

            {needsVerification && (
              <div className="glink-verify-box" data-testid="glink-verify-step">
                <div className="glink-verify-row">
                  <span className="glink-verify-label">
                    Verify {reportingEmail ?? "email"}
                  </span>
                  <button
                    type="button"
                    className="glink-btn glink-btn-secondary glink-btn-xs"
                    onClick={handleSendCode}
                    disabled={sendingCode || resendCooldown > 0}
                  >
                    {sendingCode
                      ? "Sending…"
                      : resendCooldown > 0
                        ? `Resend (${resendCooldown}s)`
                        : challengeId
                          ? "Resend code"
                          : "Send code"}
                  </button>
                </div>

                {challengeId && (
                  <div className="glink-verify-input-row">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="6-digit code"
                      aria-label="Verification code"
                      className="glink-input glink-otp-input"
                      value={otpCode}
                      onChange={(e) =>
                        setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                    />
                    <button
                      type="button"
                      className="glink-btn glink-btn-primary glink-btn-xs"
                      onClick={handleVerifyCode}
                      disabled={otpCode.length !== 6 || verifyingCode}
                    >
                      {verifyingCode ? "Verifying…" : "Verify"}
                    </button>
                  </div>
                )}

                {verifyError && (
                  <div className="glink-field-error" role="alert">
                    {verifyError}
                  </div>
                )}
              </div>
            )}

            <div className="glink-field">
              <label className="glink-sr-only" htmlFor="glink-report-title">
                Title
              </label>
              <input
                ref={titleInputRef}
                id="glink-report-title"
                type="text"
                className="glink-input glink-title-input"
                placeholder="Summary"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={submitting}
                required
              />
            </div>

            <div className="glink-field">
              <label className="glink-sr-only" htmlFor="glink-report-content">
                Description
              </label>
              <textarea
                id="glink-report-content"
                className="glink-textarea"
                rows={4}
                placeholder="Details (paste screenshot anytime)"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                onPaste={handlePaste}
                disabled={submitting}
                required
              />
            </div>

            <GlinkAttachmentPicker
              uploads={uploads}
              onAddFiles={(files) => void uploadFiles(files)}
              onRemove={removeUpload}
              disabled={submitting || authBlocked}
            />

            {(error || uploadError) && (
              <div className="glink-alert glink-alert-error" role="alert">
                {error ?? uploadError}
              </div>
            )}
          </div>

          <div className="glink-dialog-footer">
            <div className="glink-footer-meta">
              {glinkAccount
                ? `@${glinkAccount.username ?? glinkAccount.email}`
                : reportingEmail ?? ""}
            </div>

            <div className="glink-footer-actions">
              <button
                type="button"
                className="glink-btn glink-btn-secondary"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="glink-btn glink-btn-primary"
                disabled={
                  authBlocked ||
                  submitting ||
                  uploading ||
                  !title.trim() ||
                  !content.trim()
                }
              >
                {submitting
                  ? "Submitting…"
                  : uploading
                    ? "Uploading…"
                    : "Submit"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
