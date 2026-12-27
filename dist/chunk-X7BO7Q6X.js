// src/core/types.ts
var GlinkApiError = class extends Error {
  status;
  code;
  details;
  constructor(message, status, code, details) {
    super(message);
    this.name = "GlinkApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
};

// src/core/embed.ts
var DEFAULT_GLINK_BASE_URL = "https://glink.so";
var LOCAL_DEV_HOSTS = /* @__PURE__ */ new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
var SAFE_SCOPE_TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
function validateGlinkScopeToken(value, label) {
  const trimmed = value.trim();
  if (!trimmed || !SAFE_SCOPE_TOKEN_RE.test(trimmed)) {
    throw new GlinkApiError(
      `Invalid Glink ${label} "${value}". Must match ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$.`,
      400,
      `INVALID_${label.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`
    );
  }
  return trimmed;
}
function validateGlinkVisibilityMode(value) {
  const normalized = value.trim().toLowerCase();
  if (normalized === "cumulative" || normalized === "exact") {
    return normalized;
  }
  throw new GlinkApiError(
    `Invalid Glink visibility mode "${value}". Expected "cumulative" or "exact".`,
    400,
    "INVALID_VISIBILITY_MODE"
  );
}
function isAllowedRemoteUrl(rawUrl) {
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
function isSafeMediaOrLinkUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return true;
  }
  return isAllowedRemoteUrl(trimmed);
}
var REQUEST_FORM_KINDS = /* @__PURE__ */ new Set([
  "create-request",
  "bug",
  "feedback"
]);
var PREFILL_LIMITS = {
  title: 200,
  description: 4e3,
  category: 100,
  env: 300,
  guestEmail: 254
};
var PREFILL_KEYS = Object.keys(PREFILL_LIMITS);
function isGlinkRequestFormKind(kind) {
  return REQUEST_FORM_KINDS.has(kind);
}
function applyGlinkEmbedPrefill(params, kind, prefill) {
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
function buildGlinkEmbedUrl(options) {
  const baseUrl = (options.baseUrl ?? DEFAULT_GLINK_BASE_URL).replace(
    /\/+$/,
    ""
  );
  if (!isAllowedRemoteUrl(baseUrl)) {
    throw new Error(
      `Invalid Glink embed baseUrl "${baseUrl}". Only https:// (or localhost http://) URLs are allowed.`
    );
  }
  const username = encodeURIComponent(options.username.trim());
  const projectSlug = encodeURIComponent(options.projectSlug.trim());
  let path;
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
    if (options.channel !== void 0 && options.channel.trim() !== "") {
      params.set("channel", validateGlinkScopeToken(options.channel, "channel"));
    }
    if (options.app !== void 0 && options.app.trim() !== "") {
      params.set("app", validateGlinkScopeToken(options.app, "app"));
    }
    if (options.mode !== void 0) {
      params.set("mode", validateGlinkVisibilityMode(options.mode));
    }
    if (options.switcher !== void 0) {
      params.set("switcher", options.switcher ? "true" : "false");
    }
  }
  applyGlinkEmbedPrefill(params, options.kind, options.prefill);
  const query = params.toString();
  return query ? `${baseUrl}${path}?${query}` : `${baseUrl}${path}`;
}
var buildEmbedUrl = buildGlinkEmbedUrl;
function extractOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

// src/core/client.ts
var GLINK_ALLOWED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif"
];
var GLINK_ALLOWED_VIDEO_TYPES = [
  "video/mp4",
  "video/webm",
  "video/quicktime"
];
var GLINK_ALLOWED_UPLOAD_TYPES = [
  ...GLINK_ALLOWED_IMAGE_TYPES,
  ...GLINK_ALLOWED_VIDEO_TYPES
];
var GLINK_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
var GLINK_MAX_VIDEO_BYTES = 100 * 1024 * 1024;
var GLINK_DEFAULT_MAX_RAW_IMAGE_BYTES = 50 * 1024 * 1024;
var GLINK_DEFAULT_MAX_RAW_VIDEO_BYTES = 500 * 1024 * 1024;
var IMAGE_TYPE_SET = new Set(GLINK_ALLOWED_IMAGE_TYPES);
var VIDEO_TYPE_SET = new Set(GLINK_ALLOWED_VIDEO_TYPES);
function isGlinkImageMime(mimeType) {
  return IMAGE_TYPE_SET.has(mimeType.toLowerCase());
}
function isGlinkVideoMime(mimeType) {
  return VIDEO_TYPE_SET.has(mimeType.toLowerCase());
}
function validateGlinkUploadFile(file) {
  const mime = (file.type || "").toLowerCase();
  const isImage = IMAGE_TYPE_SET.has(mime);
  const isVideo = VIDEO_TYPE_SET.has(mime);
  if (!isImage && !isVideo) {
    throw new GlinkApiError(
      `Unsupported file type "${file.type || "unknown"}". Allowed: PNG, JPEG, GIF, WebP, AVIF, MP4, WebM, MOV.`,
      400,
      "INVALID_FILE_TYPE"
    );
  }
  if (file.size <= 0) {
    throw new GlinkApiError("File is empty.", 400, "EMPTY_FILE");
  }
  if (isImage && file.size > GLINK_MAX_IMAGE_BYTES) {
    throw new GlinkApiError(
      `Image exceeds 10 MiB limit (${(file.size / (1024 * 1024)).toFixed(1)} MiB).`,
      400,
      "FILE_TOO_LARGE"
    );
  }
  if (isVideo && file.size > GLINK_MAX_VIDEO_BYTES) {
    throw new GlinkApiError(
      `Video exceeds 100 MiB limit (${(file.size / (1024 * 1024)).toFixed(1)} MiB).`,
      400,
      "FILE_TOO_LARGE"
    );
  }
}
function notifyUploadProgress(onProgress, progress, onProgressError) {
  if (!onProgress) return;
  try {
    onProgress(progress);
  } catch (err) {
    if (onProgressError) {
      try {
        onProgressError(err);
      } catch {
      }
    } else if (typeof console !== "undefined" && typeof console.error === "function") {
      console.error("[glink] upload onProgress callback failed:", err);
    }
  }
}
function assertNoRedirect(res) {
  if (res.type === "opaqueredirect" || res.status >= 300 && res.status < 400) {
    throw new GlinkApiError(
      "Unexpected redirect",
      res.status || 0,
      "REDIRECT_REJECTED"
    );
  }
}
async function parseGlinkErrorResponse(res) {
  let body = null;
  let message = `Request failed with status ${res.status}`;
  let code;
  try {
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      body = await res.json();
      if (body && typeof body === "object") {
        const record = body;
        if (typeof record.error === "string" && record.error.trim()) {
          message = record.error;
        } else if (typeof record.message === "string" && record.message.trim()) {
          message = record.message;
        }
        if (typeof record.code === "string" && record.code.trim()) {
          code = record.code;
        }
      }
    } else {
      const text = await res.text();
      if (text.trim()) {
        message = text.trim().slice(0, 300);
      }
    }
  } catch {
  }
  return new GlinkApiError(message, res.status, code, body);
}
function createGlinkClient(options = {}) {
  const baseUrl = (options.baseUrl ?? "/api/glink").replace(/\/+$/, "");
  const credentials = options.credentials ?? "include";
  const defaultHeaders = options.headers ?? {};
  const resolveFetch = () => {
    const fn = options.fetchImpl ?? globalThis.fetch;
    if (typeof fn !== "function") {
      throw new GlinkApiError("fetch implementation is not available.", 0, "NO_FETCH");
    }
    return fn;
  };
  async function requestJson(path, init = {}) {
    const fetchFn = resolveFetch();
    const dynamicHeaders = options.getHeaders ? await options.getHeaders() : void 0;
    const headers = {
      Accept: "application/json",
      ...defaultHeaders,
      ...dynamicHeaders,
      ...init.headers,
      "X-Requested-With": "glink"
    };
    let serializedBody;
    if (init.body !== void 0) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(init.body);
    }
    const res = await fetchFn(`${baseUrl}${path}`, {
      method: init.method ?? "GET",
      credentials,
      redirect: "manual",
      headers,
      body: serializedBody,
      signal: init.signal
    });
    assertNoRedirect(res);
    if (!res.ok) {
      throw await parseGlinkErrorResponse(res);
    }
    if (res.status === 204) {
      if (init.allowEmptyResponse) {
        return void 0;
      }
      throw new GlinkApiError(
        "Unexpected empty response (204 No Content).",
        204,
        "EMPTY_RESPONSE"
      );
    }
    return await res.json();
  }
  function fetchChangelogsList(opts) {
    const params = new URLSearchParams();
    if (opts?.limit !== void 0) {
      params.set("limit", String(opts.limit));
    }
    params.set("channel", validateGlinkScopeToken(opts?.channel?.trim() || "stable", "channel"));
    if (opts?.app !== void 0 && opts.app.trim() !== "") {
      params.set("app", validateGlinkScopeToken(opts.app, "app"));
    }
    const mode = opts?.mode ?? opts?.visibilityMode;
    if (mode !== void 0) {
      params.set("mode", validateGlinkVisibilityMode(mode));
    }
    const query = params.toString();
    return requestJson(
      query ? `/changelogs?${query}` : "/changelogs",
      { signal: opts?.signal }
    );
  }
  const client = {
    baseUrl,
    getStatus(signal, scope) {
      const params = new URLSearchParams({
        channel: validateGlinkScopeToken(scope?.channel?.trim() || "stable", "channel")
      });
      if (scope?.app) params.set("app", validateGlinkScopeToken(scope.app, "app"));
      const mode = scope?.mode ?? scope?.visibilityMode;
      if (mode) params.set("mode", validateGlinkVisibilityMode(mode));
      return requestJson(`/status?${params}`, { signal });
    },
    getChangelogs(opts) {
      return fetchChangelogsList(opts);
    },
    listChangelogs(opts) {
      return fetchChangelogsList(opts);
    },
    async markChangelogsSeen(ids) {
      const res = await requestJson(
        "/changelogs/seen",
        {
          method: "POST",
          body: ids ? { ids } : {},
          allowEmptyResponse: true
        }
      );
      return res ?? { ok: true, count: 0 };
    },
    async markChangelogsRead(ids) {
      const res = await requestJson(
        "/changelogs/read",
        {
          method: "POST",
          body: ids ? { ids } : {},
          allowEmptyResponse: true
        }
      );
      return res ?? { ok: true, count: 0 };
    },
    async markChangelogsUnread(ids) {
      const res = await requestJson(
        "/changelogs/unread",
        {
          method: "POST",
          body: { ids },
          allowEmptyResponse: true
        }
      );
      return res ?? { ok: true, count: 0 };
    },
    getRequests(opts) {
      const params = new URLSearchParams();
      if (opts?.status) {
        params.set("status", opts.status);
      }
      const query = params.toString();
      return requestJson(
        query ? `/requests?${query}` : "/requests",
        { signal: opts?.signal }
      );
    },
    createRequest(input) {
      return requestJson("/requests", {
        method: "POST",
        body: input
      });
    },
    getRequest(id, opts) {
      const encodedId = encodeURIComponent(id);
      return requestJson(`/requests/${encodedId}`, {
        signal: opts?.signal
      });
    },
    async markRequestRead(id) {
      const res = await requestJson(
        `/requests/${encodeURIComponent(id)}/read`,
        { method: "POST", allowEmptyResponse: true }
      );
      return res ?? { ok: true };
    },
    async markRequestUnread(id) {
      const res = await requestJson(
        `/requests/${encodeURIComponent(id)}/unread`,
        { method: "POST", allowEmptyResponse: true }
      );
      return res ?? { ok: true };
    },
    addComment(requestId, input) {
      return requestJson(
        `/requests/${encodeURIComponent(requestId)}/comments`,
        {
          method: "POST",
          body: input
        }
      );
    },
    closeRequest(id) {
      return requestJson(
        `/requests/${encodeURIComponent(id)}/close`,
        { method: "POST" }
      );
    },
    reopenRequest(id) {
      return requestJson(
        `/requests/${encodeURIComponent(id)}/reopen`,
        { method: "POST" }
      );
    },
    createUpload(input) {
      const { signal, ...payload } = input;
      return requestJson("/uploads", {
        method: "POST",
        body: payload,
        signal
      });
    },
    async uploadFile(file, opts = {}) {
      validateGlinkUploadFile(file);
      notifyUploadProgress(opts.onProgress, 0, opts.onProgressError);
      const fileName = file.name || `upload-${Date.now()}`;
      const fileType = file.type;
      const init = await client.createUpload({
        fileName,
        fileType,
        fileSize: file.size,
        emailProof: opts.emailProof,
        signal: opts.signal
      });
      notifyUploadProgress(opts.onProgress, 0.2, opts.onProgressError);
      if (!isAllowedRemoteUrl(init.uploadUrl)) {
        throw new GlinkApiError(
          `Invalid presigned upload URL "${init.uploadUrl}". Only https:// (or localhost http://) URLs are allowed.`,
          0,
          "INVALID_UPLOAD_URL"
        );
      }
      const fetchFn = resolveFetch();
      const putRes = await fetchFn(init.uploadUrl, {
        method: "PUT",
        credentials: "omit",
        redirect: "manual",
        headers: {
          "Content-Type": fileType
        },
        body: file,
        signal: opts.signal
      });
      assertNoRedirect(putRes);
      if (!putRes.ok) {
        throw await parseGlinkErrorResponse(putRes);
      }
      notifyUploadProgress(opts.onProgress, 1, opts.onProgressError);
      return {
        imageId: init.imageId,
        publicUrl: init.publicUrl,
        fileName,
        fileType
      };
    },
    startVerify() {
      return requestJson("/verify/start", {
        method: "POST"
      });
    },
    confirmVerify(input) {
      return requestJson("/verify/confirm", {
        method: "POST",
        body: input
      });
    },
    getAccountConnectUrl(opts = {}) {
      const params = new URLSearchParams();
      if (opts.popup) {
        params.set("popup", "1");
      }
      if (opts.returnTo) {
        params.set("returnTo", opts.returnTo);
      }
      const query = params.toString();
      return query ? `${baseUrl}/account/connect?${query}` : `${baseUrl}/account/connect`;
    },
    async disconnectAccount() {
      const res = await requestJson("/account", {
        method: "DELETE",
        allowEmptyResponse: true
      });
      return res ?? { ok: true };
    },
    startClaimHandoff() {
      return requestJson("/account/claim-handoff", {
        method: "POST"
      });
    },
    previewClaim(handoffToken) {
      return requestJson("/account/claim/preview", {
        method: "POST",
        body: { handoffToken }
      });
    },
    confirmClaim(input) {
      return requestJson("/account/claim/confirm", {
        method: "POST",
        body: {
          handoffToken: input.handoffToken,
          requestIds: input.requestIds,
          dismissIds: input.dismissIds ?? []
        }
      });
    },
    getEmbedUrl(query) {
      const params = new URLSearchParams();
      params.set(
        "kind",
        query.kind === "bug" || query.kind === "feedback" ? "create-request" : query.kind
      );
      if (query.slug) params.set("slug", query.slug);
      if (query.versionFrom) params.set("versionFrom", query.versionFrom);
      if (query.versionTo) params.set("versionTo", query.versionTo);
      if (query.theme) params.set("theme", query.theme);
      if (query.backgroundColor) params.set("backgroundColor", query.backgroundColor);
      if (query.channel !== void 0 && query.channel.trim() !== "") {
        params.set("channel", validateGlinkScopeToken(query.channel, "channel"));
      }
      if (query.app !== void 0 && query.app.trim() !== "") {
        params.set("app", validateGlinkScopeToken(query.app, "app"));
      }
      if (query.mode !== void 0) {
        params.set("mode", validateGlinkVisibilityMode(query.mode));
      }
      if (query.switcher !== void 0) {
        params.set("switcher", query.switcher ? "true" : "false");
      }
      const shouldAuth = query.authenticated ?? query.mintSession ?? false;
      params.set("authenticated", shouldAuth ? "1" : "0");
      if (query.mintSession !== void 0) {
        params.set("mintSession", query.mintSession ? "1" : "0");
      }
      if (query.activationId) params.set("activationId", query.activationId);
      return requestJson(
        `/embed-url?${params.toString()}`,
        { signal: query.signal }
      );
    }
  };
  return client;
}

// src/core/desktop-guard.ts
function isDesktopClient(client) {
  if (!client || typeof client !== "object") return false;
  const candidate = client;
  return typeof candidate.startDesktopAuth === "function" && typeof candidate.confirmDesktopAuth === "function" && typeof candidate.signOutDesktop === "function" && typeof candidate.startDesktopOAuth === "function" && typeof candidate.pollDesktopOAuth === "function" && typeof candidate.connectAccountDesktop === "function" && typeof candidate.hasDesktopSession === "function" && typeof candidate.openExternalUrl === "function";
}

export {
  GlinkApiError,
  validateGlinkScopeToken,
  validateGlinkVisibilityMode,
  isAllowedRemoteUrl,
  isSafeMediaOrLinkUrl,
  isGlinkRequestFormKind,
  applyGlinkEmbedPrefill,
  buildGlinkEmbedUrl,
  buildEmbedUrl,
  extractOrigin,
  GLINK_ALLOWED_IMAGE_TYPES,
  GLINK_ALLOWED_VIDEO_TYPES,
  GLINK_ALLOWED_UPLOAD_TYPES,
  GLINK_MAX_IMAGE_BYTES,
  GLINK_MAX_VIDEO_BYTES,
  GLINK_DEFAULT_MAX_RAW_IMAGE_BYTES,
  GLINK_DEFAULT_MAX_RAW_VIDEO_BYTES,
  isGlinkImageMime,
  isGlinkVideoMime,
  validateGlinkUploadFile,
  assertNoRedirect,
  parseGlinkErrorResponse,
  createGlinkClient,
  isDesktopClient
};
//# sourceMappingURL=chunk-X7BO7Q6X.js.map