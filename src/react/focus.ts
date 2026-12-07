import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  );
  return nodes.filter((el) => {
    if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") {
      return false;
    }
    return true;
  });
}

export interface UseDialogFocusOptions {
  /** Trap Tab/Shift+Tab within the container while open. @default true */
  trapFocus?: boolean;
  /** Optional element to focus on open instead of the first focusable element. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Optional explicit element to restore focus to on close (defaults to previously active element). */
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Suspend trapping/focusing (e.g. while a nested child modal is open). */
  paused?: boolean;
}

/**
 * Manages accessible keyboard focus for dialogs and popovers:
 * - Saves the previously focused element on open and restores focus on close.
 * - Optionally traps Tab / Shift+Tab inside the dialog container.
 */
export function useDialogFocus(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  options: UseDialogFocusOptions = {},
): void {
  const {
    trapFocus = true,
    initialFocusRef,
    returnFocusRef,
    paused = false,
  } = options;

  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  // Capture previously focused element when opening; restore focus when closing
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      if (typeof document !== "undefined") {
        const active = document.activeElement;
        previousFocusRef.current =
          active instanceof HTMLElement ? active : null;
      }

      const timer = setTimeout(() => {
        const container = containerRef.current;
        if (!container) return;
        const initialTarget = initialFocusRef?.current;
        if (initialTarget && typeof initialTarget.focus === "function") {
          initialTarget.focus();
          return;
        }
        if (
          typeof document !== "undefined" &&
          container.contains(document.activeElement)
        ) {
          return;
        }
        const focusables = getFocusableElements(container);
        if (focusables.length > 0) {
          focusables[0]!.focus();
        } else {
          container.focus();
        }
      }, 0);

      return () => clearTimeout(timer);
    }

    if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      const target = returnFocusRef?.current ?? previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && target.isConnected && typeof target.focus === "function") {
        target.focus();
      }
    }
  }, [open, containerRef, initialFocusRef, returnFocusRef]);

  // Trap Tab / Shift+Tab inside modal container
  useEffect(() => {
    if (!open || !trapFocus || paused) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || active === first || !container.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (!active || active === last || !container.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, trapFocus, paused, containerRef]);
}
