import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import type { GlinkCategory, GlinkCreatedRequest } from "../core/types.js";
import {
  useComposerUploads,
  useGlink,
  useGlinkAccount,
  useGlinkContext,
  useGlinkRequests,
  useGlinkStatus,
  type GlinkFileOptions,
  type GlinkReporterDefaults,
  type GlinkThemeMode,
} from "./context.js";
import { mediaKind } from "./composer.js";
import { ClaimLink } from "./Intake.js";
import { sanitizeIntakeMeta } from "../core/intake.js";
import type { IntakeClaimLink } from "../core/intake-types.js";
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
const UNSAFE_CONTROL_CHAR_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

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
  Promise<string | null> | string | null;

// Intake accepts bare addresses with a dotted domain. Go's net/mail rejects
// empty atoms, and the server measures the normalized address in UTF-8 bytes.
function validReporterEmail(email: string): boolean {
  if (!email || new TextEncoder().encode(email.toLowerCase()).length > 320)
    return false;
  const [local, domain, extra] = email.split("@");
  if (!local || !domain?.includes(".") || extra !== undefined) return false;
  const isAtom = (part: string) =>
    part.length > 0 &&
    !/[\u0000-\u0020\u007f-\u009f()<>\[\]:;\\,"]/u.test(part);
  if (!local.split(".").every(isAtom)) return false;
  if (domain.startsWith("[") && domain.endsWith("]")) {
    const octets = domain.slice(1, -1).split(".");
    return (
      octets.length === 4 &&
      octets.every(
        (part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255,
      )
    );
  }
  return domain.split(".").every(isAtom);
}

function normalizeReporterName(name: string): string {
  return name
    .replace(/\r\n?|\n/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
}

function redactReporterContacts(
  diagnostics: string,
  email: string,
  name: string,
  defaults: GlinkReporterDefaults,
): string {
  const defaultName = defaults.defaultReporterName?.trim() ?? "";
  const names = [name, defaultName, normalizeReporterName(defaultName)].filter(
    (value) => Array.from(value).length >= 3,
  );
  const candidates = [
    email,
    defaults.defaultReporterEmail?.trim(),
    ...names,
  ].filter((value): value is string => !!value);
  if (!candidates.length) return diagnostics;

  // Match complete contacts before shorter prefixes, without revisiting replacements.
  const alternatives = [...new Set(candidates)]
    .sort((a, b) => b.length - a.length)
    .map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const contacts = new RegExp(
    "\\[redacted\\]|(?<![\\p{L}\\p{N}_])(?:" +
      alternatives +
      ")(?![\\p{L}\\p{N}_])",
    "giu",
  );
  return diagnostics.replace(contacts, "[redacted]");
}

function IntakeContactFields({
  defaultReporterEmail,
  defaultReporterName,
  disabled,
}: GlinkReporterDefaults & { disabled: boolean }) {
  // Undefined follows the host. An empty string is an explicit user edit.
  // Closing the dialog unmounts these fields and discards both edits.
  const [editedEmail, setEditedEmail] = useState<string>();
  const [editedName, setEditedName] = useState<string>();
  const email =
    editedEmail ?? defaultReporterEmail?.replace(/[\r\n]/g, " ") ?? "";
  const name = normalizeReporterName(editedName ?? defaultReporterName ?? "");

  return (
    <>
      <div className="glink-field">
        <input
          className="glink-input"
          name="reporterName"
          autoComplete="name"
          aria-label="Name (optional)"
          placeholder="Name (optional)"
          disabled={disabled}
          value={Array.from(name).slice(0, 100).join("")}
          onChange={(e) => setEditedName(e.target.value)}
        />
      </div>
      <div className="glink-field">
        <input
          className="glink-input"
          name="reporterEmail"
          inputMode="email"
          autoComplete="email"
          aria-label="Email (optional)"
          placeholder="Email for replies (optional)"
          disabled={disabled}
          value={email}
          onChange={(e) => setEditedEmail(e.target.value)}
        />
        {email.trim() && (
          <small>
            {validReporterEmail(email.trim())
              ? "Check the address. Anyone with access to this inbox can claim the report."
              : "Invalid email. The report will be sent without it."}
          </small>
        )}
      </div>
    </>
  );
}

export interface GlinkReportDialogProps
  extends GlinkReporterDefaults, GlinkFileOptions {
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
  defaultReporterEmail,
  defaultReporterName,
  prepareFile,
  maxRawFileBytes,
  onSubmitted,
  theme: themeProp,
  className,
}: GlinkReportDialogProps) {
  const {
    theme: providerTheme,
    desktopMode,
    client: { intake },
  } = useGlink();
  const defaults = useGlinkContext();
  const contactDefaults = {
    defaultReporterEmail: defaultReporterEmail ?? defaults.defaultReporterEmail,
    defaultReporterName: defaultReporterName ?? defaults.defaultReporterName,
  };
  const [submitted, setSubmitted] = useState<
    (IntakeClaimLink & { id: string }) | null
  >(null);
  const [directCategories, setDirectCategories] = useState<GlinkCategory[]>([]);
  const maxContent = intake ? 10_000 : MAX_CONTENT_LENGTH;
  useEffect(() => {
    if (!open || !intake) return;
    const controller = new AbortController();
    void intake
      .getCategories(controller.signal)
      .then(({ categories }) => {
        if (!controller.signal.aborted && categories)
          setDirectCategories(categories);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [intake, open]);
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
    flush,
    error: uploadError,
    uploadFiles,
    removeUpload,
    clearUploads,
    flushing,
    prepareFile: effectivePrepareFile,
  } = useComposerUploads({ prepareFile, maxRawFileBytes });

  const resolvedTheme = themeProp ?? providerTheme;
  const categories = useMemo(
    () =>
      intake
        ? directCategories
        : status?.categories && status.categories.length > 0
          ? status.categories
          : FALLBACK_CATEGORIES,
    [intake, status?.categories, directCategories],
  );
  const usingRealCategories = categories !== FALLBACK_CATEGORIES;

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

  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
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
    !intake &&
    !showDesktopAuth &&
    Boolean(status && !emailVerified && !glinkAccount);
  const authBlocked = showDesktopAuth || needsVerification;
  const busy = submitting || collectingDiagnostics || flushing;

  useDialogFocus(open, dialogRef, {
    trapFocus: true,
    initialFocusRef: titleInputRef,
  });

  // Handle closed <-> open transitions only (never reset user selections on background status refresh)
  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        dragDepth.current = 0;
        setDragging(false);
        wasOpenRef.current = false;
        dialogGenRef.current++;
        clearUploadsRef.current();
        setSubmitted(null);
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
        err instanceof Error
          ? err.message
          : "Failed to send verification code.",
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

  const canAttach = !authBlocked && !busy && !submitted;
  const hasFiles = (e: DragEvent) =>
    e.dataTransfer.types?.includes("Files") ||
    e.dataTransfer.files?.length ||
    Array.from(e.dataTransfer.items ?? []).some((item) => item.kind === "file");

  const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (!canAttach) return;
    const target = e.target;
    if (
      target instanceof HTMLElement &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable) &&
      e.clipboardData?.getData?.("text/plain")
    )
      return;

    const pastedFiles: File[] = [];
    if (e.clipboardData?.items) {
      for (const item of Array.from(e.clipboardData.items)) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
    }
    if (!pastedFiles.length && e.clipboardData?.files?.length) {
      pastedFiles.push(...Array.from(e.clipboardData.files));
    }

    const media = pastedFiles.filter(mediaKind);
    if (media.length > 0) {
      e.preventDefault();
      void uploadFiles(media);
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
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
    if (trimmedContent.length > maxContent) {
      setError(
        `Details must be ${maxContent.toLocaleString()} characters or fewer.`,
      );
      return;
    }

    const submitGen = dialogGenRef.current;
    const capturedCategoryId = usingRealCategories ? categoryId : undefined;

    const capturedEmailProof = emailProof ?? undefined;
    // Capture only rendered Intake inputs before disabling the form.
    const fields = intake ? new FormData(e.currentTarget) : null;
    const email = fields?.get("reporterEmail")?.toString().trim() ?? "";
    const name = normalizeReporterName(
      fields?.get("reporterName")?.toString() ?? "",
    ).trim();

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
            intake
              ? redactReporterContacts(
                  rawDiagnostics,
                  email,
                  name,
                  contactDefaults,
                )
              : rawDiagnostics,
            maxContent,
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
      const collected = collectMeta?.();
      const meta = intake ? sanitizeIntakeMeta(collected) : collected;
      const ids = await flush();
      if (dialogGenRef.current !== submitGen || !mountedRef.current) return;
      created = await createRequest({
        title: trimmedTitle,
        content: finalContent,
        categoryId: capturedCategoryId,
        imageIds: ids.length ? ids : undefined,
        ...(validReporterEmail(email) ? { reporterEmail: email } : {}),
        ...(name ? { reporterName: name } : {}),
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
      if (intake && created.claimUrl && created.claimExpiresAt) {
        setSubmitted({
          id: created.id,
          claimUrl: created.claimUrl,
          claimExpiresAt: created.claimExpiresAt,
        });
      }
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

    if (sameDialogOpening && !intake) {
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
        onPaste={handlePaste}
        onDragEnter={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          if (canAttach && ++dragDepth.current === 1) setDragging(true);
        }}
        onDragOver={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = canAttach ? "copy" : "none";
        }}
        onDragLeave={() => {
          if (dragDepth.current && --dragDepth.current === 0)
            setDragging(false);
        }}
        onDrop={(e) => {
          dragDepth.current = 0;
          setDragging(false);
          // The picker's own dropzone may already have handled this event.
          if (e.defaultPrevented || !hasFiles(e)) return;
          e.preventDefault();
          if (canAttach) void uploadFiles(e.dataTransfer.files);
        }}
      >
        {dragging && canAttach && (
          <div className="glink-drop-overlay">
            Drop images or videos to attach
          </div>
        )}
        {submitted ? (
          <div className="glink-dialog-body" role="status">
            <strong>Report sent</strong>
            <ClaimLink id={submitted.id} initial={submitted} />
            <button
              type="button"
              autoFocus
              className="glink-btn glink-btn-primary"
              onClick={() => onOpenChange(false)}
            >
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="glink-dialog-header">
              {categories.length > 0 ? (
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
              ) : (
                <strong>New report</strong>
              )}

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
                    initialEmail={reportingEmail ?? ""}
                    onAuthenticated={() => {
                      setError(null);
                    }}
                  />
                )}

                {needsVerification && (
                  <div
                    className="glink-verify-box"
                    data-testid="glink-verify-step"
                  >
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
                          autoFocus
                          maxLength={6}
                          placeholder="6-digit code"
                          aria-label="Verification code"
                          className="glink-input glink-otp-input"
                          value={otpCode}
                          onChange={(e) =>
                            setOtpCode(
                              e.target.value.replace(/\D/g, "").slice(0, 6),
                            )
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
                    maxLength={intake ? 200 : undefined}
                    placeholder="Summary"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={busy}
                    required
                  />
                </div>

                <div className="glink-field">
                  <label
                    className="glink-sr-only"
                    htmlFor="glink-report-content"
                  >
                    Description
                  </label>
                  <textarea
                    id="glink-report-content"
                    className="glink-textarea"
                    maxLength={intake ? maxContent : undefined}
                    rows={4}
                    placeholder="Details (paste screenshot anytime)"
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    disabled={busy}
                    required
                  />
                </div>

                {intake && (
                  <IntakeContactFields {...contactDefaults} disabled={busy} />
                )}
                <GlinkAttachmentPicker
                  intake={Boolean(intake)}
                  prepareFile={effectivePrepareFile}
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
                    : (reportingEmail ?? "")}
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
                        : uploading &&
                            !uploads.some((item) => item.status === "preparing")
                          ? "Uploading…"
                          : "Submit"}
                  </button>
                </div>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
