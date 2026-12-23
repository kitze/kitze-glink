import {
  GlinkApiError,
  type GlinkEmbedKind,
  type GlinkEmbedOptions,
  type GlinkEmbedPrefill,
  type GlinkVisibilityMode,
} from "./types.js";

const DEFAULT_GLINK_BASE_URL = "https://glink.so";

const LOCAL_DEV_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

const SAFE_SCOPE_TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/**
 * Strictly validates a release channel, app, username, or project slug token.
 * Must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`.
 */
export function validateGlinkScopeToken(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed || !SAFE_SCOPE_TOKEN_RE.test(trimmed)) {
    throw new GlinkApiError(
      `Invalid Glink ${label} "${value}". Must match ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$.`,
      400,
      `INVALID_${label.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`,
    );
  }
  return trimmed;
}

/**
 * Strictly validates a release channel visibility mode (`"cumulative"` | `"exact"`).
 */
export function validateGlinkVisibilityMode(value: string): GlinkVisibilityMode {
  const normalized = value.trim().toLowerCase();
  if (normalized === "cumulative" || normalized === "exact") {
    return normalized;
  }
  throw new GlinkApiError(
    `Invalid Glink visibility mode "${value}". Expected "cumulative" or "exact".`,
    400,
    "INVALID_VISIBILITY_MODE",
  );
}

/**
 * Validates that a remote URL uses `https:` (or `http:` strictly for local dev
 * loopback hosts: localhost, 127.0.0.1, [::1]). Rejects `javascript:`, `data:`,
 * arbitrary `http:`, and malformed URLs.
 */
export function isAllowedRemoteUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") {
      return true;
    }
    if (parsed.protocol === "http:") {
      return LOCAL_DEV_HOSTS.has(parsed.hostname.toLowerCase());
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Validates URLs rendered in links or media (`<img>`, `<video>`, `<a>`).
 * Allows `https:`, loopback `http://localhost` / `http://127.0.0.1` / `http://[::1]`,
 * and safe same-origin relative paths starting with a single `/`.
 * Rejects protocol-relative `//`, `javascript:`, `data:`, and untrusted `http:`.
 */
export function isSafeMediaOrLinkUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return true;
  }
  return isAllowedRemoteUrl(trimmed);
}

const REQUEST_FORM_KINDS: ReadonlySet<GlinkEmbedKind> = new Set([
  "create-request",
  "bug",
  "feedback",
]);

// Mirrors the server-side prefill limits so oversized values never bloat the URL.
const PREFILL_LIMITS: Record<keyof GlinkEmbedPrefill, number> = {
  title: 200,
  description: 4000,
  category: 100,
  env: 300,
  guestEmail: 254,
};

const PREFILL_KEYS = Object.keys(PREFILL_LIMITS) as Array<keyof GlinkEmbedPrefill>;

/** True for embed kinds that render the public request form (`create-request`, `bug`, `feedback`). */
export function isGlinkRequestFormKind(kind: GlinkEmbedKind): boolean {
  return REQUEST_FORM_KINDS.has(kind);
}

/**
 * Writes request form prefill values onto `params` (trimmed, length-capped,
 * empty values skipped). `kind: "bug"` defaults `category` to `"bug"`.
 */
export function applyGlinkEmbedPrefill(
  params: URLSearchParams,
  kind: GlinkEmbedKind,
  prefill: GlinkEmbedPrefill | null | undefined,
): void {
  if (!isGlinkRequestFormKind(kind)) return;
  for (const key of PREFILL_KEYS) {
    const raw = prefill?.[key];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (value) {
      params.set(key, value.slice(0, PREFILL_LIMITS[key]));
    }
  }
  if (kind === "bug" && !params.has("category")) {
    params.set("category", "bug");
  }
}

/**
 * Builds a properly encoded Glink embed URL for widgets, request forms,
 * changelog summaries, and version-range summaries.
 */
export function buildGlinkEmbedUrl(options: GlinkEmbedOptions): string {
  const baseUrl = (options.baseUrl ?? DEFAULT_GLINK_BASE_URL).replace(
    /\/+$/,
    "",
  );
  if (!isAllowedRemoteUrl(baseUrl)) {
    throw new Error(
      `Invalid Glink embed baseUrl "${baseUrl}". Only https:// (or localhost http://) URLs are allowed.`,
    );
  }
  const username = encodeURIComponent(options.username.trim());
  const projectSlug = encodeURIComponent(options.projectSlug.trim());

  let path: string;
  switch (options.kind) {
    case "widget":
      path = `/${username}/${projectSlug}/widget`;
      break;
    case "create-request":
    case "bug":
    case "feedback":
      path = `/${username}/${projectSlug}/create-request/embed`;
      break;
    case "changelog-summary": {
      const slug = encodeURIComponent((options.slug ?? "latest").trim() || "latest");
      path = `/${username}/${projectSlug}/changelog/${slug}/summary`;
      break;
    }
    case "version-summary": {
      const from = options.versionFrom?.trim();
      const to = options.versionTo?.trim();
      if (from && to) {
        path = `/${username}/${projectSlug}/changelog/summary/${encodeURIComponent(from)}/${encodeURIComponent(to)}`;
      } else if (from) {
        path = `/${username}/${projectSlug}/changelog/v/${encodeURIComponent(from)}/summary`;
      } else {
        path = `/${username}/${projectSlug}/changelog/latest/summary`;
      }
      break;
    }
  }

  const params = new URLSearchParams();
  if (options.theme) {
    params.set("theme", options.theme);
  }
  if (options.backgroundColor) {
    params.set("backgroundColor", options.backgroundColor);
  }
  if (options.token) {
    params.set("token", options.token);
  }
  if (options.activationId) {
    params.set("activationId", options.activationId);
  }
  if (options.kind === "widget") {
    if (options.channel !== undefined && options.channel.trim() !== "") {
      params.set("channel", validateGlinkScopeToken(options.channel, "channel"));
    }
    if (options.app !== undefined && options.app.trim() !== "") {
      params.set("app", validateGlinkScopeToken(options.app, "app"));
    }
    if (options.mode !== undefined) {
      params.set("mode", validateGlinkVisibilityMode(options.mode));
    }
    if (options.switcher !== undefined) {
      params.set("switcher", options.switcher ? "true" : "false");
    }
  }

  applyGlinkEmbedPrefill(params, options.kind, options.prefill);

  const query = params.toString();
  return query ? `${baseUrl}${path}?${query}` : `${baseUrl}${path}`;
}

/** Alias for `buildGlinkEmbedUrl`. */
export const buildEmbedUrl = buildGlinkEmbedUrl;

export function extractOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}
