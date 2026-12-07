import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { buildGlinkEmbedUrl, extractOrigin } from "../core/embed.js";
import type { GlinkEmbedKind, GlinkEmbedTheme } from "../core/types.js";
import { useOptionalGlinkContext } from "./context.js";
import { cn } from "./utils.js";

const DEFAULT_SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-popups";

export interface GlinkEmbedProps {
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
  /**
   * When true, asks the host app BFF (`GET /api/glink/embed-url`) to build
   * the themed embed URL and optionally mint a short-lived reporter session token.
   */
  authenticated?: boolean;
  title?: string;
  minHeight?: number;
  maxHeight?: number;
  autoResize?: boolean;
  sandbox?: string;
  className?: string;
  style?: CSSProperties;
  onResize?: (height: number) => void;
  onLoad?: () => void;
  onError?: (error: Error) => void;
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
  authenticated = false,
  title,
  minHeight = 360,
  maxHeight = 4000,
  autoResize = true,
  sandbox = DEFAULT_SANDBOX,
  className,
  style,
  onResize,
  onLoad,
  onError,
}: GlinkEmbedProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [loadingUrl, setLoadingUrl] = useState(authenticated);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [height, setHeight] = useState<number>(minHeight);
  const [error, setError] = useState<string | null>(null);

  const glinkCtx = useOptionalGlinkContext();
  const client = authenticated ? (glinkCtx?.store.client ?? null) : null;

  const directUrl = useMemo(() => {
    if (authenticated) return null;
    if (!username || !projectSlug) return null;
    return buildGlinkEmbedUrl({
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
    });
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
  ]);

  useEffect(() => {
    if (!authenticated) {
      setResolvedUrl(directUrl);
      setLoadingUrl(false);
      setError(null);
      return;
    }

    if (!client) {
      const e = new Error(
        "<GlinkEmbed authenticated /> must be rendered inside a <GlinkProvider>.",
      );
      setError(e.message);
      setLoadingUrl(false);
      onError?.(e);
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
        authenticated: true,
        activationId,
        signal: controller.signal,
      })
      .then((res) => {
        setResolvedUrl(res.url);
        setLoadingUrl(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        const e =
          err instanceof Error ? err : new Error("Failed to load embed URL.");
        setError(e.message);
        setLoadingUrl(false);
        onError?.(e);
      });

    return () => controller.abort();
  }, [
    authenticated,
    directUrl,
    client,
    kind,
    slug,
    versionFrom,
    versionTo,
    theme,
    backgroundColor,
    activationId,
    onError,
  ]);

  const expectedOrigin = useMemo(
    () => extractOrigin(resolvedUrl ?? baseUrl),
    [resolvedUrl, baseUrl],
  );

  useEffect(() => {
    if (!autoResize || !expectedOrigin) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== expectedOrigin) return;
      if (
        iframeRef.current?.contentWindow &&
        event.source !== iframeRef.current.contentWindow
      ) {
        return;
      }

      const data = event.data;
      if (!data || typeof data !== "object") return;
      const payload = data as { type?: unknown; height?: unknown };

      if (
        (payload.type === "glink:resize" || payload.type === "resize") &&
        typeof payload.height === "number" &&
        Number.isFinite(payload.height)
      ) {
        const clamped = Math.min(
          maxHeight,
          Math.max(minHeight, Math.round(payload.height)),
        );
        setHeight(clamped);
        onResize?.(clamped);
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [autoResize, expectedOrigin, minHeight, maxHeight, onResize]);

  const iframeTitle = title ?? `Glink ${kind}`;

  if (error) {
    return (
      <div className={cn("glink-embed-frame glink-alert glink-alert-error", className)}>
        {error}
      </div>
    );
  }

  return (
    <div
      className={cn("glink-embed-frame", className)}
      style={{ minHeight, ...style }}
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
          className={cn(
            "glink-embed-iframe",
            !iframeLoaded && "glink-embed-iframe-hidden",
          )}
          style={{ height }}
          onLoad={() => {
            setIframeLoaded(true);
            onLoad?.();
          }}
        />
      )}
    </div>
  );
}
