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
const MAX_DIAGNOSTICS_LENGTH = 16_000;
const DEFAULT_DIAGNOSTICS_TIMEOUT_MS = 5_000;
const DIAGNOSTICS_SECTION_PREFIX = "\n\n---\nDiagnostics:\n```text\n";
const DIAGNOSTICS_SECTION_SUFFIX = "\n```";
const UNSAFE_CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function sanitizeDiagnosticsText(raw: string, maxLength: number): string {
  if (maxLength <= 0) return "";
  const normalized = raw
    .replace(/\r\n?/g, "\n")
    .replace(UNSAFE_CONTROL_CHAR_RE, "")
    .replace(/```/g, "` ` `")
    .trim();
  if (!normalized) return "";
  if (normalized.length <= maxLength) {
    return normalized;
  }
  const suffix = "\n…[truncated]";
  if (maxLength <= suffix.length) {
    return normalized.slice(0, maxLength);
  }
  return `${normalized.slice(0, maxLength - suffix.length).trimEnd()}${suffix}`;
}

function appendDiagnosticsToContent(
  content: string,
  rawDiagnostics: string,
  maxTotalLength: number,
): string {
  const overhead =
    DIAGNOSTICS_SECTION_PREFIX.length + DIAGNOSTICS_SECTION_SUFFIX.length;
  const available = Math.min(
    MAX_DIAGNOSTICS_LENGTH,
    maxTotalLength - content.length - overhead,
  );
  if (available <= 0) {
    return content;
  }
  const clean = sanitizeDiagnosticsText(rawDiagnostics, available);
  if (!clean) {
    return content;
  }
  return `${content}${DIAGNOSTICS_SECTION_PREFIX}${clean}${DIAGNOSTICS_SECTION_SUFFIX}`;
}

async function collectDiagnosticsWithTimeout(
  provider: GlinkDiagnosticsProvider,
  timeoutMs: number,
): Promise<string | null> {
  if (timeoutMs <= 0) return null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const work = Promise.resolve()
      .then(() => provider())
      .catch(() => null);
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        timer = null;
        resolve(null);
      }, timeoutMs);
    });
    return await Promise.race([work, timeout]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

const FALLBACK_CATEGORIES: GlinkCategory[] = [
  { id: "bug", name: "Bug" },
  { id: "feature", name: "Feature" },
  { id: "improvement", name: "Improvement" },
];

export type GlinkDiagnosticsProvider = () =>
  | Promise<string | null>
  | string
  | null;

export interface GlinkReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultCategory?: "bug" | "feature" | "improvement" | (string & {});
  collectMeta?: () => Record<string, unknown>;
  /**
   * Optional async diagnostics collector. Runs strictly asynchronously on submit
   * only when the user opts in via the "Include diagnostics" checkbox. Never touches
   * the system clipboard or blocks dialog open.
   */
  diagnosticsProvider?: GlinkDiagnosticsProvider;
  /** Maximum ms to wait for `diagnosticsProvider` before submitting without diagnostics. @default 5000 */
  diagnosticsTimeoutMs?: number;
  /** Initial checked state for the "Include diagnostics" checkbox. @default false */
  defaultIncludeDiagnostics?: boolean;
  onSubmitted?: (created: GlinkCreatedRequest) => void;
  theme?: GlinkThemeMode;
  className?: string;
}

export function GlinkReportDialog({
  open,
  onOpenChange,
  defaultCategory = "bug",
  collectMeta,
  diagnosticsProvider,
  diagnosticsTimeoutMs = DEFAULT_DIAGNOSTICS_TIMEOUT_MS,
  defaultIncludeDiagnostics = false,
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
  const [includeDiagnostics, setIncludeDiagnostics] = useState(
    defaultIncludeDiagnostics,
  );
  const [collectingDiagnostics, setCollectingDiagnostics] = useState(false);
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
  const mountedRef = useRef(true);
  const wasOpenRef = useRef(false);
  const dialogGenRef = useRef(0);
  const prevCategoriesRef = useRef<readonly GlinkCategory[]>(categories);
  const categoriesRef = useRef(categories);
  const defaultCategoryRef = useRef(defaultCategory);
  const defaultIncludeDiagnosticsRef = useRef(defaultIncludeDiagnostics);
  const clearUploadsRef = useRef(clearUploads);
  const checkEmailProofExpiryRef = useRef(checkEmailProofExpiry);

  categoriesRef.current = categories;
  defaultCategoryRef.current = defaultCategory;
  defaultIncludeDiagnosticsRef.current = defaultIncludeDiagnostics;
  clearUploadsRef.current = clearUploads;
  checkEmailProofExpiryRef.current = checkEmailProofExpiry;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      dialogGenRef.current++;
    };
  }, []);

  const showDesktopAuth = desktopMode && needsDesktopAuth;
  const needsVerification =
    !showDesktopAuth && Boolean(status && !emailVerified && !glinkAccount);
  const authBlocked = showDesktopAuth || needsVerification;
  const busy = submitting || collectingDiagnostics;

  useDialogFocus(open, dialogRef, {
    trapFocus: true,
    initialFocusRef: titleInputRef,
  });

  // Handle closed <-> open transitions only (never reset user selections on background status refresh)
  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        dialogGenRef.current++;
        clearUploadsRef.current();
        setChallengeId(null);
        setOtpCode("");
        setResendCooldown(0);
        setVerifyError(null);
        setError(null);
        setIncludeDiagnostics(defaultIncludeDiagnosticsRef.current);
        setCollectingDiagnostics(false);
      }
      return;
    }

    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      dialogGenRef.current++;
      checkEmailProofExpiryRef.current();
      setCategoryId(
        resolveCategoryId(categoriesRef.current, defaultCategoryRef.current),
      );
      setIncludeDiagnostics(defaultIncludeDiagnosticsRef.current);
      setError(null);
      setVerifyError(null);
    }
  }, [open]);

  // Reconcile selected category only if the current selection is no longer present in categories
  useEffect(() => {
    const prevCats = prevCategoriesRef.current;
    prevCategoriesRef.current = categories;
    if (!open) return;

    setCategoryId((currentId) => {
      if (currentId && categories.some((c) => c.id === currentId)) {
        return currentId;
      }
      const prevSelected = prevCats.find((c) => c.id === currentId);
      return resolveCategoryId(
        categories,
        prevSelected?.name ?? defaultCategory,
      );
    });
  }, [open, categories, defaultCategory]);

  // Fetch status in desktop mode when dialog opens without status
  useEffect(() => {
    if (open && desktopMode && !status && !statusLoading && !statusError) {
      void refreshStatus().catch(() => {});
    }
  }, [open, desktopMode, status, statusLoading, statusError, refreshStatus]);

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
    const gen = dialogGenRef.current;
    setSendingCode(true);
    setVerifyError(null);
    try {
      const res = await startVerify();
      if (dialogGenRef.current !== gen || !mountedRef.current) return;
      setChallengeId(res.challengeId);
      setResendCooldown(res.resendAfterSeconds || 60);
    } catch (err) {
      if (dialogGenRef.current !== gen || !mountedRef.current) return;
      setVerifyError(
        err instanceof Error ? err.message : "Failed to send verification code.",
      );
    } finally {
      if (dialogGenRef.current === gen && mountedRef.current) {
        setSendingCode(false);
      }
    }
  };

  const handleVerifyCode = async () => {
    if (!challengeId || otpCode.length !== 6) return;
    const gen = dialogGenRef.current;
    setVerifyingCode(true);
    setVerifyError(null);
    try {
      await confirmVerify(challengeId, otpCode);
      if (dialogGenRef.current !== gen || !mountedRef.current) return;
      setChallengeId(null);
      setOtpCode("");
    } catch (err) {
      if (dialogGenRef.current !== gen || !mountedRef.current) return;
      setVerifyError(
        err instanceof Error ? err.message : "Invalid verification code.",
      );
    } finally {
      if (dialogGenRef.current === gen && mountedRef.current) {
        setVerifyingCode(false);
      }
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (authBlocked || busy) return;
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
    if (authBlocked || busy || uploading) return;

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
      setError(
        `Details must be ${MAX_CONTENT_LENGTH.toLocaleString()} characters or fewer.`,
      );
      return;
    }

    const submitGen = dialogGenRef.current;
    const capturedCategoryId = usingRealCategories ? categoryId : undefined;
    const capturedImageIds =
      readyImageIds.length > 0 ? [...readyImageIds] : undefined;
    const capturedEmailProof = emailProof ?? undefined;

    setError(null);

    let finalContent = trimmedContent;
    if (diagnosticsProvider && includeDiagnostics) {
      setCollectingDiagnostics(true);
      try {
        const rawDiagnostics = await collectDiagnosticsWithTimeout(
          diagnosticsProvider,
          diagnosticsTimeoutMs,
        );
        if (dialogGenRef.current !== submitGen || !mountedRef.current) {
          return;
        }
        if (typeof rawDiagnostics === "string" && rawDiagnostics.trim()) {
          finalContent = appendDiagnosticsToContent(
            trimmedContent,
            rawDiagnostics,
            MAX_CONTENT_LENGTH,
          );
        }
      } finally {
        if (dialogGenRef.current === submitGen && mountedRef.current) {
          setCollectingDiagnostics(false);
        }
      }
    }

    if (dialogGenRef.current !== submitGen || !mountedRef.current) {
      return;
    }

    let created: GlinkCreatedRequest;
    try {
      const meta = collectMeta ? collectMeta() : undefined;
      created = await createRequest({
        title: trimmedTitle,
        content: finalContent,
        categoryId: capturedCategoryId,
        imageIds: capturedImageIds,
        meta,
        emailProof: capturedEmailProof,
      });
    } catch (err) {
      if (dialogGenRef.current === submitGen && mountedRef.current) {
        setError(
          err instanceof Error ? err.message : "Failed to submit request.",
        );
      }
      return;
    }

    // Mutation succeeded on the server: complete internal transition independently of consumer callbacks
    const sameDialogOpening =
      dialogGenRef.current === submitGen && mountedRef.current;
    if (sameDialogOpening) {
      setTitle("");
      setContent("");
      clearUploads();
    }

    if (onSubmitted) {
      try {
        onSubmitted(created);
      } catch (cbErr) {
        if (
          typeof console !== "undefined" &&
          typeof console.error === "function"
        ) {
          console.error("[glink] onSubmitted callback threw:", cbErr);
        }
      }
    }

    if (sameDialogOpening) {
      try {
        onOpenChange(false);
      } catch (cbErr) {
        if (
          typeof console !== "undefined" &&
          typeof console.error === "function"
        ) {
          console.error("[glink] onOpenChange callback threw:", cbErr);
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
                  disabled={busy}
                  className={cn(
                    "glink-segmented-btn",
                    active && "glink-segmented-btn-active",
                  )}
                  onClick={() => {
                    if (!busy) setCategoryId(cat.id);
                  }}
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
                disabled={busy}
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
                disabled={busy}
                required
              />
            </div>

            <GlinkAttachmentPicker
              uploads={uploads}
              onAddFiles={(files) => void uploadFiles(files)}
              onRemove={removeUpload}
              disabled={busy || authBlocked}
            />

            {diagnosticsProvider && (
              <label className="glink-diagnostics-toggle">
                <input
                  type="checkbox"
                  checked={includeDiagnostics}
                  onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                  disabled={busy || authBlocked}
                />
                <span>Include diagnostics</span>
              </label>
            )}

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
                  busy ||
                  uploading ||
                  !title.trim() ||
                  !content.trim()
                }
              >
                {collectingDiagnostics
                  ? "Collecting diagnostics…"
                  : submitting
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
