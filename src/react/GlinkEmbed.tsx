import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import {
  applyGlinkEmbedPrefill,
  buildGlinkEmbedUrl,
  extractOrigin,
  isAllowedRemoteUrl,
  isGlinkRequestFormKind,
} from "../core/embed.js";
import type {
  GlinkEmbedKind,
  GlinkEmbedPrefill,
  GlinkEmbedTheme,
  GlinkVisibilityMode,
} from "../core/types.js";
import { cancelled, createVideoQueue, prepareAttachment } from "./composer.js";
import { useOptionalGlinkContext, type GlinkFileOptions } from "./context.js";
import { cn } from "./utils.js";

const DEFAULT_SANDBOX = "allow-scripts allow-forms allow-popups";
const CROSS_ORIGIN_FORM_SANDBOX = `${DEFAULT_SANDBOX} allow-same-origin`;
const NOOP_SUBSCRIBE = () => () => {};
const NULL_SNAPSHOT = () => null;

export interface GlinkEmbedProps extends GlinkFileOptions {
  kind: GlinkEmbedKind;
  /** Glink username (required when `authenticated` is false). */
  username?: string;
  /** Glink project slug (required when `authenticated` is false). */
  projectSlug?: string;
  /** Glink server origin. @default "https://glink.so" */
  baseUrl?: string;
  slug?: string;
  versionFrom?: string;
  versionTo?: string;
  theme?: GlinkEmbedTheme;
  backgroundColor?: string;
  token?: string;
  activationId?: string;
  /** Optional release channel slug (used on `widget` embeds). */
  channel?: string;
  /** Optional product/app slug scope (used on `widget` embeds). */
  app?: string;
  /** Optional release channel visibility mode (`cumulative` | `exact`, used on `widget` embeds). */
  mode?: GlinkVisibilityMode;
  /** Optional channel switcher toggle (`true` | `false`, used on `widget` embeds). */
  switcher?: boolean;
  /**
   * Request form prefill (used on `create-request`, `bug`, `feedback` embeds).
   * `kind="bug"` defaults `category` to `"bug"`.
   */
  prefill?: GlinkEmbedPrefill;
  /**
   * When true, asks the host app BFF (`GET /api/glink/embed-url`) to build
   * the themed embed URL and optionally mint a short-lived reporter session token.
   */
  authenticated?: boolean;
  title?: string;
  minHeight?: number;
  maxHeight?: number;
  /**
   * Listen for strict origin-verified `glink:resize` messages from the iframe.
   * Note: the default sandbox omits `allow-same-origin` for isolation, which gives
   * browsers an opaque origin (`"null"`). Cross-origin consumers requiring browser
   * postMessage auto-resize can pass `sandbox="allow-scripts allow-forms allow-popups allow-same-origin"`.
   * @default true
   */
  autoResize?: boolean;
  /**
   * iframe `sandbox` attribute. Defaults to `"allow-scripts allow-forms allow-popups"`
   * (without `allow-same-origin` to prevent sandbox escape on same-origin hosts).
   * `bug` / `feedback` embeds add `allow-same-origin` when the embed origin differs
   * from the host page, so the form can submit and report `glink:request-created`.
   */
  sandbox?: string;
  className?: string;
  style?: CSSProperties;
  onResize?: (height: number) => void;
  onLoad?: () => void;
  onError?: (error: Error) => void;
  /**
   * Called with the new request id when the embedded request form posts a strict
   * origin-verified `glink:request-created` message (`create-request`, `bug`, `feedback`).
   * `create-request` needs `allow-same-origin` in `sandbox` for the origin check to pass.
   */
  onCreated?: (requestId: string) => void;
}

export function GlinkEmbed({
  kind,
  username,
  projectSlug,
  baseUrl = "https://glink.so",
  slug,
  versionFrom,
  versionTo,
  theme,
  backgroundColor,
  token,
  activationId,
  channel: channelProp,
  app: appProp,
  mode: modeProp,
  switcher,
  prefill,
  prepareFile,
  maxRawFileBytes,
  authenticated = false,
  title,
  minHeight = 360,
  maxHeight = 4000,
  autoResize = true,
  sandbox: sandboxProp,
  className,
  style,
  onResize,
  onLoad,
  onError,
  onCreated,
}: GlinkEmbedProps) {
  const isRequestForm = isGlinkRequestFormKind(kind);
  const prefillTitle = prefill?.title;
  const prefillDescription = prefill?.description;
  const prefillCategory = prefill?.category;
  const prefillEnv = prefill?.env;
  const prefillGuestEmail = prefill?.guestEmail;
  const safeMinHeight =
    Number.isFinite(minHeight) && minHeight > 0 ? Math.round(minHeight) : 360;
  const safeMaxHeight =
    Number.isFinite(maxHeight) && maxHeight >= safeMinHeight
      ? Math.round(maxHeight)
      : safeMinHeight;

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const fileOptionsRef = useRef({ prepareFile, maxRawFileBytes });
  fileOptionsRef.current = { prepareFile, maxRawFileBytes };
  const handlesFiles = Boolean(prepareFile || maxRawFileBytes);
  const onResizeRef = useRef(onResize);
  const onLoadRef = useRef(onLoad);
  const onErrorRef = useRef(onError);
  onResizeRef.current = onResize;
  onLoadRef.current = onLoad;
  onErrorRef.current = onError;
  const onCreatedRef = useRef(onCreated);
  onCreatedRef.current = onCreated;

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [loadingUrl, setLoadingUrl] = useState(authenticated);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [height, setHeight] = useState<number>(safeMinHeight);
  const [error, setError] = useState<string | null>(null);

  const glinkCtx = useOptionalGlinkContext();
  const store = glinkCtx?.store ?? null;
  const subscribeStore = useCallback(
    (cb: () => void) => (store ? store.subscribe(cb) : NOOP_SUBSCRIBE()),
    [store],
  );
  const storeSnapshot = useSyncExternalStore(
    subscribeStore,
    store ? store.getSnapshot : NULL_SNAPSHOT,
    store ? store.getServerSnapshot : NULL_SNAPSHOT,
  );
  const client = authenticated ? (store?.client ?? null) : null;

  const effectiveChannel =
    kind === "widget"
      ? (channelProp ?? storeSnapshot?.channel ?? undefined)
      : undefined;
  const effectiveApp =
    kind === "widget"
      ? (appProp ?? storeSnapshot?.app ?? undefined)
      : undefined;
  const effectiveMode =
    kind === "widget"
      ? (modeProp ?? storeSnapshot?.visibilityMode ?? undefined)
      : undefined;
  const effectiveSwitcher = kind === "widget" ? switcher : undefined;

  const allowedOrigin = useMemo(
    () => (isAllowedRemoteUrl(baseUrl) ? extractOrigin(baseUrl) : null),
    [baseUrl],
  );

  const directResult = useMemo<{
    url: string | null;
    error: Error | null;
  }>(() => {
    if (authenticated) return { url: null, error: null };
    if (!username?.trim() || !projectSlug?.trim()) {
      return {
        url: null,
        error: new Error(
          "<GlinkEmbed /> requires both `username` and `projectSlug` when `authenticated` is false.",
        ),
      };
    }
    try {
      const url = buildGlinkEmbedUrl({
        baseUrl,
        username,
        projectSlug,
        kind,
        slug,
        versionFrom,
        versionTo,
        theme,
        backgroundColor,
        token,
        activationId,
        channel: effectiveChannel,
        app: effectiveApp,
        mode: effectiveMode,
        switcher: effectiveSwitcher,
        prefill: {
          title: prefillTitle,
          description: prefillDescription,
          category: prefillCategory,
          env: prefillEnv,
          guestEmail: prefillGuestEmail,
        },
      });
      return { url, error: null };
    } catch (err) {
      return {
        url: null,
        error: err instanceof Error ? err : new Error("Invalid embed URL."),
      };
    }
  }, [
    authenticated,
    baseUrl,
    username,
    projectSlug,
    kind,
    slug,
    versionFrom,
    versionTo,
    theme,
    backgroundColor,
    token,
    activationId,
    effectiveChannel,
    effectiveApp,
    effectiveMode,
    effectiveSwitcher,
    prefillTitle,
    prefillDescription,
    prefillCategory,
    prefillEnv,
    prefillGuestEmail,
  ]);

  useEffect(() => {
    if (!authenticated) {
      if (directResult.error) {
        setResolvedUrl(null);
        setError(directResult.error.message);
        setLoadingUrl(false);
        onErrorRef.current?.(directResult.error);
        return;
      }
      setResolvedUrl(directResult.url);
      setLoadingUrl(false);
      setError(null);
      return;
    }

    if (!allowedOrigin) {
      const e = new Error(
        `Invalid Glink embed baseUrl "${baseUrl}". Only https:// (or localhost http://) URLs are allowed.`,
      );
      setResolvedUrl(null);
      setError(e.message);
      setLoadingUrl(false);
      onErrorRef.current?.(e);
      return;
    }

    if (!client) {
      const e = new Error(
        "<GlinkEmbed authenticated /> must be rendered inside a <GlinkProvider>.",
      );
      setResolvedUrl(null);
      setError(e.message);
      setLoadingUrl(false);
      onErrorRef.current?.(e);
      return;
    }
    const controller = new AbortController();
    setLoadingUrl(true);
    setError(null);

    void client
      .getEmbedUrl({
        kind,
        slug,
        versionFrom,
        versionTo,
        theme,
        backgroundColor,
        channel: effectiveChannel,
        app: effectiveApp,
        mode: effectiveMode,
        switcher: effectiveSwitcher,
        authenticated: true,
        activationId,
        signal: controller.signal,
      })
      .then((res) => {
        if (controller.signal.aborted) return;
        const candidateUrl = res?.url;
        const candidateOrigin =
          typeof candidateUrl === "string" && isAllowedRemoteUrl(candidateUrl)
            ? extractOrigin(candidateUrl)
            : null;

        if (!candidateOrigin || candidateOrigin !== allowedOrigin) {
          const e = new Error(
            "Rejected untrusted embed URL returned by server.",
          );
          setResolvedUrl(null);
          setError(e.message);
          setLoadingUrl(false);
          onErrorRef.current?.(e);
          return;
        }

        let finalUrl: string = candidateUrl as string;
        if (isRequestForm) {
          const parsed = new URL(finalUrl);
          applyGlinkEmbedPrefill(parsed.searchParams, kind, {
            title: prefillTitle,
            description: prefillDescription,
            category: prefillCategory,
            env: prefillEnv,
            guestEmail: prefillGuestEmail,
          });
          finalUrl = parsed.toString();
        }

        setResolvedUrl(finalUrl);
        setLoadingUrl(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        const e =
          err instanceof Error ? err : new Error("Failed to load embed URL.");
        setResolvedUrl(null);
        setError(e.message);
        setLoadingUrl(false);
        onErrorRef.current?.(e);
      });

    return () => controller.abort();
  }, [
    authenticated,
    baseUrl,
    allowedOrigin,
    directResult.url,
    directResult.error,
    client,
    kind,
    slug,
    versionFrom,
    versionTo,
    theme,
    backgroundColor,
    activationId,
    effectiveChannel,
    effectiveApp,
    effectiveMode,
    effectiveSwitcher,
    isRequestForm,
    prefillTitle,
    prefillDescription,
    prefillCategory,
    prefillEnv,
    prefillGuestEmail,
  ]);

  // Reset iframe loaded state whenever the resolved URL changes
  useEffect(() => {
    setIframeLoaded(false);
  }, [resolvedUrl]);

  // Keep height clamped if minHeight/maxHeight props change
  useEffect(() => {
    setHeight((prev) => Math.min(safeMaxHeight, Math.max(safeMinHeight, prev)));
  }, [safeMinHeight, safeMaxHeight]);

  const expectedOrigin = useMemo(
    () => (resolvedUrl ? extractOrigin(resolvedUrl) : allowedOrigin),
    [resolvedUrl, allowedOrigin],
  );

  const sandbox = useMemo(() => {
    if (sandboxProp !== undefined) return sandboxProp;
    if (
      (kind === "bug" || kind === "feedback") &&
      expectedOrigin &&
      typeof window !== "undefined" &&
      window.location.origin !== expectedOrigin
    ) {
      return CROSS_ORIGIN_FORM_SANDBOX;
    }
    return DEFAULT_SANDBOX;
  }, [sandboxProp, kind, expectedOrigin]);

  // Hosted request forms own their file inputs. Only the pinned frame may
  // request preparation, and the callback itself never crosses origins.
  useEffect(() => {
    if (!isRequestForm || !expectedOrigin || !handlesFiles) return;
    const enqueueVideo = createVideoQueue();
    const pending = new Map<string, AbortController>();
    const handleFile = async (event: MessageEvent) => {
      const frame = iframeRef.current?.contentWindow;
      if (!frame || event.source !== frame || event.origin !== expectedOrigin)
        return;
      const { type, id, file } = event.data ?? {};
      if (typeof id !== "string" || !id) return;
      if (type === "glink:cancel-file") {
        pending.get(id)?.abort();
        return;
      }
      if (
        type !== "glink:prepare-file" ||
        !(file instanceof File) ||
        pending.has(id)
      )
        return;
      const controller = new AbortController();
      pending.set(id, controller);
      const { signal } = controller;
      const sendCancelled = () => {
        if (pending.get(id) !== controller) return;
        pending.delete(id);
        frame.postMessage(
          { type: "glink:file-error", id, error: "Cancelled." },
          expectedOrigin,
        );
      };
      signal.addEventListener("abort", sendCancelled, { once: true });
      try {
        const output = await prepareAttachment(
          file,
          fileOptionsRef.current,
          false,
          signal,
          (progress) => {
            if (pending.get(id) === controller)
              frame.postMessage(
                { type: "glink:file-progress", id, progress },
                expectedOrigin,
              );
          },
          enqueueVideo,
        );
        if (!signal.aborted)
          frame.postMessage(
            { type: "glink:file-prepared", id, file: output },
            expectedOrigin,
          );
      } catch (error) {
        if (cancelled(error, signal)) sendCancelled();
        else
          frame.postMessage(
            { type: "glink:file-error", id, error: "Could not prepare file." },
            expectedOrigin,
          );
      } finally {
        signal.removeEventListener("abort", sendCancelled);
        if (pending.get(id) === controller) pending.delete(id);
      }
    };
    window.addEventListener("message", handleFile);
    return () => {
      window.removeEventListener("message", handleFile);
      for (const controller of pending.values()) controller.abort();
    };
  }, [isRequestForm, expectedOrigin, resolvedUrl, handlesFiles]);

  useEffect(() => {
    if ((!autoResize && !isRequestForm) || !expectedOrigin) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== expectedOrigin) return;
      const contentWindow = iframeRef.current?.contentWindow;
      if (!contentWindow || event.source !== contentWindow) {
        return;
      }

      const data = event.data;
      if (!data || typeof data !== "object") return;
      const payload = data as {
        type?: unknown;
        height?: unknown;
        requestId?: unknown;
      };

      if (payload.type === "glink:request-created") {
        if (
          isRequestForm &&
          typeof payload.requestId === "string" &&
          payload.requestId.trim() !== ""
        ) {
          onCreatedRef.current?.(payload.requestId);
        }
        return;
      }

      if (
        autoResize &&
        payload.type === "glink:resize" &&
        typeof payload.height === "number" &&
        Number.isFinite(payload.height)
      ) {
        const clamped = Math.min(
          safeMaxHeight,
          Math.max(safeMinHeight, Math.round(payload.height)),
        );
        setHeight(clamped);
        onResizeRef.current?.(clamped);
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [autoResize, isRequestForm, expectedOrigin, safeMinHeight, safeMaxHeight]);

  const iframeTitle = title ?? `Glink ${kind}`;

  if (error) {
    return (
      <div
        className={cn(
          "glink-embed-frame glink-alert glink-alert-error",
          className,
        )}
      >
        {error}
      </div>
    );
  }

  return (
    <div
      className={cn("glink-embed-frame", className)}
      style={{ minHeight: safeMinHeight, ...style }}
    >
      {(loadingUrl || !iframeLoaded) && (
        <div className="glink-embed-loading" aria-live="polite">
          Loading…
        </div>
      )}

      {resolvedUrl && (
        <iframe
          ref={iframeRef}
          src={resolvedUrl}
          title={iframeTitle}
          sandbox={sandbox}
          referrerPolicy="no-referrer"
          className={cn(
            "glink-embed-iframe",
            !iframeLoaded && "glink-embed-iframe-hidden",
          )}
          style={{ height }}
          onLoad={() => {
            setIframeLoaded(true);
            onLoadRef.current?.();
          }}
        />
      )}
    </div>
  );
}
