import type { GlinkEmbedOptions } from "./types.js";

const DEFAULT_GLINK_BASE_URL = "https://glink.so";

/**
 * Builds a properly encoded Glink embed URL for widgets, request forms,
 * changelog summaries, and version-range summaries.
 */
export function buildGlinkEmbedUrl(options: GlinkEmbedOptions): string {
  const baseUrl = (options.baseUrl ?? DEFAULT_GLINK_BASE_URL).replace(
    /\/+$/,
    "",
  );
  const username = encodeURIComponent(options.username.trim());
  const projectSlug = encodeURIComponent(options.projectSlug.trim());

  let path: string;
  switch (options.kind) {
    case "widget":
      path = `/${username}/${projectSlug}/widget`;
      break;
    case "create-request":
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

  const query = params.toString();
  return query ? `${baseUrl}${path}?${query}` : `${baseUrl}${path}`;
}

export function extractOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}
