import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

function isElementEffectivelyDisabled(el: HTMLElement): boolean {
  if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") {
    return true;
  }
  try {
    if (el.matches(":disabled")) {
      return true;
    }
  } catch {
    // Ignore unsupported pseudo-selector
  }
  return false;
}

function isElementVisibleAndActive(
  el: HTMLElement,
  container: HTMLElement,
): boolean {
  if (el.closest("[inert], [hidden]")) {
    return false;
  }

  let current: HTMLElement | null = el;
  while (current) {
    if (
      current.hasAttribute("hidden") ||
      current.hasAttribute("inert") ||
      (current as { inert?: boolean }).inert === true
    ) {
      return false;
    }
    if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
      const style = window.getComputedStyle(current);
      if (style.display === "none") {
        return false;
      }
      if (
        current === el &&
        (style.visibility === "hidden" || style.visibility === "collapse")
      ) {
        return false;
      }
    }
    if (current === container) break;
    current = current.parentElement;
  }

  return true;
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  );
  return nodes.filter((el) => {
    if (isElementEffectivelyDisabled(el)) {
      return false;
    }
    return isElementVisibleAndActive(el, container);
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
  const didInitialFocusRef = useRef(false);

  // Capture previously focused element when opening; schedule initial focus safely across StrictMode replays; restore focus when closing
  useEffect(() => {
    if (open) {
      if (!wasOpenRef.current) {
        wasOpenRef.current = true;
        if (typeof document !== "undefined") {
          const active = document.activeElement;
          previousFocusRef.current =
            active instanceof HTMLElement ? active : null;
        }
      }

      if (!didInitialFocusRef.current) {
        const focusInitial = () => {
          const container = containerRef.current;
          if (!container) return;
          didInitialFocusRef.current = true;
          const initialTarget = initialFocusRef?.current;
          if (
            initialTarget &&
            typeof initialTarget.focus === "function" &&
            !isElementEffectivelyDisabled(initialTarget) &&
            isElementVisibleAndActive(initialTarget, container)
          ) {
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
        };
        if (initialFocusRef?.current) {
          focusInitial();
          return;
        }
        const timer = setTimeout(focusInitial, 0);
        return () => clearTimeout(timer);
      }
      return;
    }

    didInitialFocusRef.current = false;
    if (wasOpenRef.current) {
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
