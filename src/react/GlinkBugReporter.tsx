import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import type { GlinkEmbedPrefill } from "../core/types.js";
import {
  useOptionalGlinkContext,
  type GlinkFileOptions,
  type GlinkThemeMode,
} from "./context.js";
import { useDialogFocus } from "./focus.js";
import { GlinkEmbed } from "./GlinkEmbed.js";
import { BugIcon, XIcon } from "./icons.js";
import { cn } from "./utils.js";

export type GlinkBugReporterKind = "bug" | "feedback";

export interface GlinkBugReporterTriggerState {
  open: boolean;
}

export type GlinkBugReporterTriggerProps =
  ButtonHTMLAttributes<HTMLButtonElement> & {
    ref: Ref<HTMLButtonElement>;
  };

export interface GlinkBugReporterProps extends GlinkFileOptions {
  /** Glink username that owns the project. */
  username: string;
  /** Glink project slug. */
  projectSlug: string;
  /** Glink server origin. @default "https://glink.so" */
  baseUrl?: string;
  /** `"bug"` pre-selects the bug category; `"feedback"` leaves it open. @default "bug" */
  kind?: GlinkBugReporterKind;
  prefill?: GlinkEmbedPrefill;
  /** Defaults to the surrounding `<GlinkProvider>` theme, or `"auto"` without one. */
  theme?: GlinkThemeMode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Called with the new request id after a successful submission. */
  onCreated?: (requestId: string) => void;
  /** Close the dialog as soon as the request is created. @default false */
  closeOnCreated?: boolean;
  /** Trigger button text and dialog heading. Defaults to `"Report bug"` / `"Send feedback"`. */
  label?: ReactNode;
  /** Custom trigger. Spread `triggerProps` onto a `<button>`. */
  trigger?: (
    state: GlinkBugReporterTriggerState,
    triggerProps: GlinkBugReporterTriggerProps,
  ) => ReactElement;
  /** Embed height in px (capped to the viewport). @default 640 */
  height?: number;
  className?: string;
  dialogClassName?: string;
  onError?: (error: Error) => void;
}

/**
 * Trigger button + modal with the public Glink request form embedded.
 * Talks to Glink directly: no `<GlinkProvider>` and no `/api/glink/*` BFF needed.
 */
export function GlinkBugReporter({
  username,
  projectSlug,
  baseUrl = "https://glink.so",
  kind = "bug",
  prefill,
  prepareFile,
  maxRawFileBytes,
  theme: themeProp,
  defaultOpen = false,
  open: openProp,
  onOpenChange,
  onCreated,
  closeOnCreated = false,
  label,
  trigger,
  height = 640,
  className,
  dialogClassName,
  onError,
}: GlinkBugReporterProps) {
  const provider = useOptionalGlinkContext();
  const theme = themeProp ?? provider?.theme ?? "auto";

  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = openProp ?? internalOpen;
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();

  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const onCreatedRef = useRef(onCreated);
  onCreatedRef.current = onCreated;

  const setOpen = useCallback((next: boolean) => {
    setInternalOpen(next);
    onOpenChangeRef.current?.(next);
  }, []);

  useDialogFocus(open && mounted, dialogRef, {
    trapFocus: true,
    initialFocusRef: closeRef,
    returnFocusRef: triggerRef,
  });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);

  const handleCreated = useCallback(
    (requestId: string) => {
      onCreatedRef.current?.(requestId);
      if (closeOnCreated) setOpen(false);
    },
    [closeOnCreated, setOpen],
  );

  const heading = label ?? (kind === "bug" ? "Report bug" : "Send feedback");
  const safeHeight =
    Number.isFinite(height) && height > 0 ? Math.round(height) : 640;

  const triggerProps: GlinkBugReporterTriggerProps = {
    ref: triggerRef,
    type: "button",
    "aria-haspopup": "dialog",
    "aria-expanded": open,
    onClick: () => setOpen(!open),
  };

  const triggerNode = trigger ? (
    trigger({ open }, triggerProps)
  ) : (
    <button
      {...triggerProps}
      className={cn(
        "glink-btn glink-btn-secondary glink-bug-reporter-trigger",
        className,
      )}
      data-glink-theme={theme}
    >
      <BugIcon size={14} />
      <span>{heading}</span>
    </button>
  );

  const dialogNode =
    open && mounted && typeof document !== "undefined"
      ? createPortal(
          <div
            className="glink-overlay glink-bug-reporter-overlay"
            data-glink-theme={theme}
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <div
              ref={dialogRef}
              tabIndex={-1}
              className={cn("glink-dialog glink-bug-reporter", dialogClassName)}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
            >
              <div className="glink-dialog-header">
                <h2 id={titleId} className="glink-dialog-title">
                  {heading}
                </h2>
                <button
                  ref={closeRef}
                  type="button"
                  className="glink-icon-btn"
                  aria-label="Close"
                  onClick={() => setOpen(false)}
                >
                  <XIcon size={15} />
                </button>
              </div>
              <GlinkEmbed
                kind={kind}
                username={username}
                projectSlug={projectSlug}
                baseUrl={baseUrl}
                theme={theme === "auto" ? undefined : theme}
                prefill={prefill}
                prepareFile={prepareFile ?? provider?.prepareFile}
                maxRawFileBytes={maxRawFileBytes ?? provider?.maxRawFileBytes}
                title={typeof heading === "string" ? heading : undefined}
                minHeight={safeHeight}
                maxHeight={safeHeight}
                autoResize={false}
                className="glink-bug-reporter-embed"
                onCreated={handleCreated}
                onError={onError}
              />
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      {triggerNode}
      {dialogNode}
    </>
  );
}
