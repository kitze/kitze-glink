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
      return void 0;
    }
    return await res.json();
  }
  function fetchChangelogsList(opts) {
    const params = new URLSearchParams();
    if (opts?.limit !== void 0) {
      params.set("limit", String(opts.limit));
    }
    if (opts?.channel !== void 0 && opts.channel.trim() !== "") {
      params.set("channel", validateGlinkScopeToken(opts.channel, "channel"));
    }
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
    getStatus(signal) {
      return requestJson("/status", { signal });
    },
    getChangelogs(opts) {
      return fetchChangelogsList(opts);
    },
    listChangelogs(opts) {
      return fetchChangelogsList(opts);
    },
    markChangelogsSeen(ids) {
      return requestJson("/changelogs/seen", {
        method: "POST",
        body: ids ? { ids } : {}
      });
    },
    markChangelogsRead(ids) {
      return requestJson("/changelogs/read", {
        method: "POST",
        body: ids ? { ids } : {}
      });
    },
    markChangelogsUnread(ids) {
      return requestJson("/changelogs/unread", {
        method: "POST",
        body: { ids }
      });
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
    markRequestRead(id) {
      return requestJson(
        `/requests/${encodeURIComponent(id)}/read`,
        { method: "POST" }
      );
    },
    markRequestUnread(id) {
      return requestJson(
        `/requests/${encodeURIComponent(id)}/unread`,
        { method: "POST" }
      );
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
      opts.onProgress?.(0);
      const fileName = file.name || `upload-${Date.now()}`;
      const fileType = file.type;
      const init = await client.createUpload({
        fileName,
        fileType,
        fileSize: file.size,
        emailProof: opts.emailProof,
        signal: opts.signal
      });
      opts.onProgress?.(0.2);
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
      opts.onProgress?.(1);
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
    disconnectAccount() {
      return requestJson("/account", {
        method: "DELETE"
      });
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
      params.set("kind", query.kind);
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

// src/core/widget.ts
var DEFAULT_WIDGET_BASE_URL = "https://glink.so";
var CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
var LOOPBACK_HOSTS = /* @__PURE__ */ new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
var VALID_CROSS_ORIGIN = /* @__PURE__ */ new Set(["", "anonymous", "use-credentials"]);
function isDefaultAllowedWidgetOrigin(url) {
  const host = url.hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host)) {
    return true;
  }
  if (url.protocol !== "https:") {
    return false;
  }
  if (host === "glink.so") {
    return true;
  }
  return host.endsWith(".glink.so") && host.length > ".glink.so".length && !host.startsWith(".");
}
function escapeHtmlAttr(value) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function resolveWidgetAttrs(options) {
  const rawBaseUrl = (options.baseUrl ?? DEFAULT_WIDGET_BASE_URL).replace(
    /\/+$/,
    ""
  );
  if (!isAllowedRemoteUrl(rawBaseUrl)) {
    throw new GlinkApiError(
      `Invalid Glink widget baseUrl "${rawBaseUrl}". Only https:// (or localhost http://) URLs are allowed.`,
      400,
      "INVALID_BASE_URL"
    );
  }
  const parsedBaseUrl = new URL(rawBaseUrl);
  if (!options.allowCustomOrigin && !isDefaultAllowedWidgetOrigin(parsedBaseUrl)) {
    throw new GlinkApiError(
      `Disallowed Glink widget baseUrl origin "${parsedBaseUrl.origin}". Only glink.so, *.glink.so, and loopback hosts are allowed by default; pass allowCustomOrigin: true to opt into custom origins.`,
      400,
      "DISALLOWED_WIDGET_ORIGIN"
    );
  }
  let integrity;
  if (options.integrity !== void 0) {
    const trimmedIntegrity = options.integrity.trim();
    if (trimmedIntegrity) {
      if (trimmedIntegrity.length > 512 || CONTROL_CHAR_RE.test(trimmedIntegrity)) {
        throw new GlinkApiError(
          "Invalid Glink widget integrity attribute.",
          400,
          "INVALID_INTEGRITY"
        );
      }
      integrity = trimmedIntegrity;
    }
  }
  let crossOrigin;
  if (options.crossOrigin !== void 0) {
    if (!VALID_CROSS_ORIGIN.has(options.crossOrigin)) {
      throw new GlinkApiError(
        `Invalid Glink widget crossOrigin "${String(options.crossOrigin)}". Expected "", "anonymous", or "use-credentials".`,
        400,
        "INVALID_CROSS_ORIGIN"
      );
    }
    crossOrigin = options.crossOrigin;
  }
  const username = validateGlinkScopeToken(options.username, "username");
  const rawProject = options.project ?? options.projectSlug ?? "";
  const project = validateGlinkScopeToken(rawProject, "project");
  const dataAttributes = [
    ["data-username", username],
    ["data-project", project]
  ];
  if (options.channel !== void 0 && options.channel.trim() !== "") {
    dataAttributes.push([
      "data-channel",
      validateGlinkScopeToken(options.channel, "channel")
    ]);
  }
  if (options.app !== void 0 && options.app.trim() !== "") {
    dataAttributes.push(["data-app", validateGlinkScopeToken(options.app, "app")]);
  }
  if (options.mode !== void 0) {
    dataAttributes.push(["data-mode", validateGlinkVisibilityMode(options.mode)]);
  }
  if (options.switcher !== void 0) {
    dataAttributes.push([
      "data-switcher",
      options.switcher ? "true" : "false"
    ]);
  }
  if (options.theme !== void 0) {
    const normalizedTheme = options.theme.trim().toLowerCase();
    if (normalizedTheme !== "light" && normalizedTheme !== "dark") {
      throw new GlinkApiError(
        `Invalid Glink widget theme "${options.theme}". Expected "light" or "dark".`,
        400,
        "INVALID_THEME"
      );
    }
    dataAttributes.push(["data-theme", normalizedTheme]);
  }
  if (options.mountSelector !== void 0) {
    const selector = options.mountSelector.trim();
    if (selector) {
      if (selector.length > 256 || CONTROL_CHAR_RE.test(selector)) {
        throw new GlinkApiError(
          "Invalid Glink widget mountSelector.",
          400,
          "INVALID_MOUNT_SELECTOR"
        );
      }
      dataAttributes.push(["data-mount", selector]);
    }
  }
  return {
    src: `${rawBaseUrl}/widget.js`,
    async: options.async ?? true,
    defer: options.defer ?? false,
    integrity,
    crossOrigin,
    dataAttributes
  };
}
function buildWidgetScriptTag(options) {
  const resolved = resolveWidgetAttrs(options);
  const attrs = [`src="${escapeHtmlAttr(resolved.src)}"`];
  if (resolved.integrity !== void 0) {
    attrs.push(`integrity="${escapeHtmlAttr(resolved.integrity)}"`);
  }
  if (resolved.crossOrigin !== void 0) {
    attrs.push(`crossorigin="${escapeHtmlAttr(resolved.crossOrigin)}"`);
  }
  for (const [name, value] of resolved.dataAttributes) {
    attrs.push(`${name}="${escapeHtmlAttr(value)}"`);
  }
  if (resolved.async) {
    attrs.push("async");
  }
  if (resolved.defer) {
    attrs.push("defer");
  }
  return `<script ${attrs.join(" ")}></script>`;
}
function mountGlinkWidget(options) {
  const doc = options.document ?? (typeof document !== "undefined" ? document : void 0);
  if (!doc) {
    throw new GlinkApiError(
      "Cannot mount Glink widget without a DOM document.",
      0,
      "NO_DOCUMENT"
    );
  }
  const resolved = resolveWidgetAttrs(options);
  const script = doc.createElement("script");
  script.src = resolved.src;
  script.async = resolved.async;
  script.defer = resolved.defer;
  if (resolved.integrity !== void 0) {
    script.setAttribute("integrity", resolved.integrity);
  }
  if (resolved.crossOrigin !== void 0) {
    script.setAttribute("crossorigin", resolved.crossOrigin);
  }
  for (const [name, value] of resolved.dataAttributes) {
    script.setAttribute(name, value);
  }
  const container = options.target ?? doc.body ?? doc.head ?? doc.documentElement;
  if (!container) {
    throw new GlinkApiError(
      "Cannot mount Glink widget: target container not found.",
      0,
      "NO_MOUNT_TARGET"
    );
  }
  container.appendChild(script);
  return {
    script,
    src: resolved.src,
    unmount() {
      script.remove();
    }
  };
}

// src/core/store.ts
function isDesktopCapableClient(client) {
  if (!client || typeof client !== "object") return false;
  const candidate = client;
  return candidate.isDesktop === true || typeof candidate.startDesktopAuth === "function" && typeof candidate.confirmDesktopAuth === "function" && typeof candidate.connectAccountDesktop === "function";
}
function toApiError(err) {
  if (err instanceof GlinkApiError) return err;
  if (err instanceof Error) {
    return new GlinkApiError(err.message, 0, "CLIENT_ERROR");
  }
  return new GlinkApiError(String(err), 0, "CLIENT_ERROR");
}
var MAX_CACHED_THREADS = 25;
var MAX_TIMEOUT_MS = 2147483647;
function setCachedThread(threadsById, id, thread, activeThreadId) {
  const next = {};
  for (const [key, value] of Object.entries(threadsById)) {
    if (key !== id) {
      next[key] = value;
    }
  }
  next[id] = thread;
  const keys = Object.keys(next);
  if (keys.length > MAX_CACHED_THREADS) {
    let overflow = keys.length - MAX_CACHED_THREADS;
    for (const key of keys) {
      if (overflow <= 0) break;
      if (key === id || key === activeThreadId) continue;
      delete next[key];
      overflow--;
    }
  }
  return next;
}
function createInitialSnapshot(scope = {}) {
  return {
    status: null,
    channel: scope.channel ?? null,
    app: scope.app ?? null,
    visibilityMode: scope.visibilityMode ?? null,
    changelogs: [],
    changelogsLoaded: false,
    unseenChangelogsCount: 0,
    unreadChangelogsCount: 0,
    requests: [],
    requestsLoaded: false,
    unreadRequestsCount: 0,
    activeThreadId: null,
    activeThread: null,
    threadsById: {},
    emailProof: null,
    emailProofExpiresAt: null,
    needsDesktopAuth: false,
    hasDesktopSession: false,
    loading: {
      status: false,
      changelogs: false,
      requests: false,
      thread: false,
      submitting: false
    },
    errors: {
      status: null,
      changelogs: null,
      requests: null,
      thread: null
    },
    lastSyncedAt: null
  };
}
var SERVER_SNAPSHOT = Object.freeze(createInitialSnapshot());
function normalizeOptionalScopeToken(value, label) {
  if (value === null || value === void 0) return null;
  if (value.trim() === "") return null;
  return validateGlinkScopeToken(value, label);
}
function normalizeOptionalVisibilityMode(value) {
  if (value === null || value === void 0) return null;
  return validateGlinkVisibilityMode(value);
}
var GlinkStore = class {
  client;
  desktopMode;
  openExternalUrl;
  snapshot = createInitialSnapshot();
  listeners = /* @__PURE__ */ new Set();
  pollIntervalMs;
  refreshOnFocus;
  focusRefreshThrottleMs;
  pollTimer = null;
  focusCleanup = null;
  emailProofTimer = null;
  lastFocusRefreshAt = 0;
  statusSeq = 0;
  changelogsSeq = 0;
  requestsSeq = 0;
  threadSeq = 0;
  localEventCounter = 0;
  constructor(options = {}) {
    this.client = options.client ?? createGlinkClient(options);
    const desktopClient = isDesktopCapableClient(this.client) ? this.client : null;
    this.desktopMode = options.desktopMode ?? Boolean(desktopClient);
    this.openExternalUrl = options.openExternalUrl ?? desktopClient?.openExternalUrl;
    this.pollIntervalMs = options.pollIntervalMs ?? 6e4;
    this.refreshOnFocus = options.refreshOnFocus ?? true;
    this.focusRefreshThrottleMs = options.focusRefreshThrottleMs ?? 15e3;
    this.snapshot = createInitialSnapshot({
      channel: normalizeOptionalScopeToken(options.channel, "channel"),
      app: normalizeOptionalScopeToken(options.app, "app"),
      visibilityMode: normalizeOptionalVisibilityMode(options.visibilityMode)
    });
  }
  /** Updates the active release channel scope and invalidates loaded changelogs if changed. */
  setChannel(channel) {
    const normalized = normalizeOptionalScopeToken(channel, "channel");
    if (normalized === this.snapshot.channel) return;
    this.changelogsSeq++;
    this.setSnapshot((prev) => ({
      ...prev,
      channel: normalized,
      changelogsLoaded: false,
      errors: { ...prev.errors, changelogs: null }
    }));
  }
  /** Updates the active app scope and invalidates loaded changelogs if changed. */
  setApp(app) {
    const normalized = normalizeOptionalScopeToken(app, "app");
    if (normalized === this.snapshot.app) return;
    this.changelogsSeq++;
    this.setSnapshot((prev) => ({
      ...prev,
      app: normalized,
      changelogsLoaded: false,
      errors: { ...prev.errors, changelogs: null }
    }));
  }
  /** Updates the active release channel visibility mode and invalidates loaded changelogs if changed. */
  setVisibilityMode(mode) {
    const normalized = normalizeOptionalVisibilityMode(mode);
    if (normalized === this.snapshot.visibilityMode) return;
    this.changelogsSeq++;
    this.setSnapshot((prev) => ({
      ...prev,
      visibilityMode: normalized,
      changelogsLoaded: false,
      errors: { ...prev.errors, changelogs: null }
    }));
  }
  subscribe = (listener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.snapshot;
  getServerSnapshot = () => SERVER_SNAPSHOT;
  setSnapshot(updater) {
    const next = updater(this.snapshot);
    if (next === this.snapshot) return;
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener();
    }
  }
  startPolling(intervalMs) {
    if (typeof window === "undefined") return;
    const ms = intervalMs ?? this.pollIntervalMs;
    if (ms > 0 && this.pollTimer === null) {
      this.pollTimer = setInterval(() => {
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          return;
        }
        void this.fetchStatus().catch(() => {
        });
      }, ms);
    }
    if (this.refreshOnFocus && this.focusCleanup === null) {
      const handleFocus = () => {
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          return;
        }
        const now = Date.now();
        if (now - this.lastFocusRefreshAt < this.focusRefreshThrottleMs) {
          return;
        }
        this.lastFocusRefreshAt = now;
        void this.fetchStatus().catch(() => {
        });
      };
      window.addEventListener("focus", handleFocus);
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", handleFocus);
      }
      this.focusCleanup = () => {
        window.removeEventListener("focus", handleFocus);
        if (typeof document !== "undefined") {
          document.removeEventListener("visibilitychange", handleFocus);
        }
      };
    }
  }
  stopPolling() {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.focusCleanup !== null) {
      this.focusCleanup();
      this.focusCleanup = null;
    }
  }
  destroy() {
    this.stopPolling();
    if (this.emailProofTimer !== null) {
      clearTimeout(this.emailProofTimer);
      this.emailProofTimer = null;
    }
    this.listeners.clear();
  }
  /** Returns true when a stored OTP emailProof exists and has passed its expiresAt timestamp. */
  isEmailProofExpired(now = Date.now()) {
    const { emailProof, emailProofExpiresAt } = this.snapshot;
    return Boolean(
      emailProof && emailProofExpiresAt !== null && now >= emailProofExpiresAt
    );
  }
  /**
   * Checks if the stored OTP emailProof has expired. If so, clears it and marks
   * emailVerified=false (unless a Glink account is linked) so UI prompts re-verification.
   * Returns true if an expired proof was cleared.
   */
  checkEmailProofExpiry(now = Date.now()) {
    if (!this.isEmailProofExpired(now)) {
      return false;
    }
    if (this.emailProofTimer !== null) {
      clearTimeout(this.emailProofTimer);
      this.emailProofTimer = null;
    }
    this.setSnapshot((prev) => ({
      ...prev,
      emailProof: null,
      emailProofExpiresAt: null,
      status: prev.status ? {
        ...prev.status,
        emailVerified: Boolean(prev.status.glinkAccount),
        canReport: Boolean(prev.status.glinkAccount)
      } : null
    }));
    return true;
  }
  /** Returns the current OTP emailProof if non-expired, or clears it and returns null. */
  getValidEmailProof(now = Date.now()) {
    if (this.checkEmailProofExpiry(now)) {
      return null;
    }
    return this.snapshot.emailProof;
  }
  async fetchStatus(signal) {
    const seq = ++this.statusSeq;
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, status: true },
      errors: { ...prev.errors, status: null }
    }));
    try {
      const status = await this.client.getStatus(signal);
      const hasDesktopSession = isDesktopCapableClient(this.client) ? await this.client.hasDesktopSession().catch(() => false) : false;
      if (seq !== this.statusSeq) {
        return status;
      }
      const now = Date.now();
      this.setSnapshot((prev) => {
        const hasProof = Boolean(prev.emailProof);
        const proofExpired = Boolean(
          hasProof && prev.emailProofExpiresAt !== null && now >= prev.emailProofExpiresAt
        );
        const keepProof = hasProof && !proofExpired;
        const effectiveStatus = keepProof && !status.emailVerified ? {
          ...status,
          emailVerified: true,
          canReport: true
        } : status;
        return {
          ...prev,
          status: effectiveStatus,
          emailProof: keepProof ? prev.emailProof : null,
          emailProofExpiresAt: keepProof ? prev.emailProofExpiresAt : null,
          needsDesktopAuth: false,
          hasDesktopSession,
          unreadChangelogsCount: effectiveStatus.unreadChangelogs,
          unseenChangelogsCount: effectiveStatus.unseenChangelogs,
          unreadRequestsCount: effectiveStatus.unreadRequests,
          loading: { ...prev.loading, status: false },
          errors: { ...prev.errors, status: null },
          lastSyncedAt: now
        };
      });
      return status;
    } catch (err) {
      const apiErr = toApiError(err);
      if (seq !== this.statusSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        hasDesktopSession: desktopUnauthorized ? false : prev.hasDesktopSession,
        loading: { ...prev.loading, status: false },
        errors: { ...prev.errors, status: apiErr }
      }));
      throw apiErr;
    }
  }
  async fetchChangelogs(options) {
    const seq = ++this.changelogsSeq;
    const channel = options?.channel !== void 0 ? options.channel : this.snapshot.channel ?? void 0;
    const app = options?.app !== void 0 ? options.app : this.snapshot.app ?? void 0;
    const mode = options?.mode ?? options?.visibilityMode ?? (this.snapshot.visibilityMode ?? void 0);
    const requestOptions = options?.limit !== void 0 || channel !== void 0 || app !== void 0 || mode !== void 0 || options?.signal !== void 0 ? {
      limit: options?.limit,
      channel,
      app,
      mode,
      signal: options?.signal
    } : void 0;
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, changelogs: true },
      errors: { ...prev.errors, changelogs: null }
    }));
    try {
      const res = typeof this.client.listChangelogs === "function" ? await this.client.listChangelogs(requestOptions) : await this.client.getChangelogs(requestOptions);
      if (seq !== this.changelogsSeq) {
        return res.changelogs;
      }
      this.setSnapshot((prev) => {
        const nextStatus = prev.status ? {
          ...prev.status,
          unseenChangelogs: res.unseenCount,
          unreadChangelogs: res.unreadCount,
          totalUnread: res.unreadCount + prev.status.unreadRequests
        } : null;
        return {
          ...prev,
          status: nextStatus,
          changelogs: res.changelogs,
          changelogsLoaded: true,
          unseenChangelogsCount: res.unseenCount,
          unreadChangelogsCount: res.unreadCount,
          loading: { ...prev.loading, changelogs: false },
          errors: { ...prev.errors, changelogs: null },
          lastSyncedAt: Date.now()
        };
      });
      return res.changelogs;
    } catch (err) {
      const apiErr = toApiError(err);
      if (seq !== this.changelogsSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        loading: { ...prev.loading, changelogs: false },
        errors: { ...prev.errors, changelogs: apiErr }
      }));
      throw apiErr;
    }
  }
  /**
   * Marks changelogs as SEEN only (`seen_at`).
   * Deliberately preserves `read` state and the red Bell unread badge!
   */
  async markChangelogsSeen(ids) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const idSet = ids ? new Set(ids) : null;
    const previousById = /* @__PURE__ */ new Map();
    let changedUnseen = 0;
    this.setSnapshot((curr) => {
      const nextChangelogs = curr.changelogs.map((item) => {
        if (idSet && !idSet.has(item.id)) return item;
        if (item.seen) return item;
        previousById.set(item.id, { seen: item.seen, seenAt: item.seenAt });
        changedUnseen++;
        return { ...item, seen: true, seenAt: item.seenAt ?? now };
      });
      if (!curr.changelogsLoaded) {
        changedUnseen = idSet ? Math.min(curr.unseenChangelogsCount, idSet.size) : curr.unseenChangelogsCount;
      }
      const unseenCount = curr.changelogsLoaded ? nextChangelogs.filter((c) => !c.seen).length : Math.max(0, curr.unseenChangelogsCount - changedUnseen);
      return {
        ...curr,
        changelogs: nextChangelogs,
        unseenChangelogsCount: unseenCount,
        // Explicitly DO NOT change unreadChangelogs or totalUnread!
        status: curr.status ? {
          ...curr.status,
          unseenChangelogs: unseenCount
        } : null
      };
    });
    try {
      await this.client.markChangelogsSeen(ids);
    } catch (err) {
      this.setSnapshot((curr) => {
        const revertedChangelogs = previousById.size > 0 ? curr.changelogs.map((item) => {
          const prevItem = previousById.get(item.id);
          if (!prevItem) return item;
          return {
            ...item,
            seen: prevItem.seen,
            seenAt: prevItem.seenAt
          };
        }) : curr.changelogs;
        const unseenCount = curr.changelogsLoaded ? revertedChangelogs.filter((c) => !c.seen).length : curr.unseenChangelogsCount + changedUnseen;
        return {
          ...curr,
          changelogs: revertedChangelogs,
          unseenChangelogsCount: unseenCount,
          status: curr.status ? {
            ...curr.status,
            unseenChangelogs: unseenCount
          } : null
        };
      });
      throw toApiError(err);
    }
  }
  /**
   * Explicitly marks changelogs as READ (`read_at` and `seen_at`),
   * decrementing the Bell unread badge optimistically and syncing to the BFF.
   */
  async markChangelogsRead(ids) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const idSet = ids ? new Set(ids) : null;
    const previousById = /* @__PURE__ */ new Map();
    let changedUnseen = 0;
    let changedUnread = 0;
    this.setSnapshot((curr) => {
      const nextChangelogs = curr.changelogs.map((item) => {
        if (idSet && !idSet.has(item.id)) return item;
        if (item.seen && item.read) return item;
        previousById.set(item.id, {
          seen: item.seen,
          seenAt: item.seenAt,
          read: item.read,
          readAt: item.readAt
        });
        if (!item.seen) changedUnseen++;
        if (!item.read) changedUnread++;
        return {
          ...item,
          seen: true,
          seenAt: item.seenAt ?? now,
          read: true,
          readAt: now
        };
      });
      if (!curr.changelogsLoaded) {
        changedUnread = idSet ? Math.min(curr.unreadChangelogsCount, idSet.size) : curr.unreadChangelogsCount;
        changedUnseen = idSet ? Math.min(curr.unseenChangelogsCount, idSet.size) : curr.unseenChangelogsCount;
      }
      const unreadCount = curr.changelogsLoaded ? nextChangelogs.filter((c) => !c.read).length : Math.max(0, curr.unreadChangelogsCount - changedUnread);
      const unseenCount = curr.changelogsLoaded ? nextChangelogs.filter((c) => !c.seen).length : Math.max(0, curr.unseenChangelogsCount - changedUnseen);
      const unreadRequests = curr.status?.unreadRequests ?? curr.unreadRequestsCount;
      return {
        ...curr,
        changelogs: nextChangelogs,
        unseenChangelogsCount: unseenCount,
        unreadChangelogsCount: unreadCount,
        status: curr.status ? {
          ...curr.status,
          unseenChangelogs: unseenCount,
          unreadChangelogs: unreadCount,
          totalUnread: unreadCount + unreadRequests
        } : null
      };
    });
    try {
      await this.client.markChangelogsRead(ids);
    } catch (err) {
      this.setSnapshot((curr) => {
        const revertedChangelogs = previousById.size > 0 ? curr.changelogs.map((item) => {
          const prevItem = previousById.get(item.id);
          if (!prevItem) return item;
          return {
            ...item,
            seen: prevItem.seen,
            seenAt: prevItem.seenAt,
            read: prevItem.read,
            readAt: prevItem.readAt
          };
        }) : curr.changelogs;
        const unreadCount = curr.changelogsLoaded ? revertedChangelogs.filter((c) => !c.read).length : curr.unreadChangelogsCount + changedUnread;
        const unseenCount = curr.changelogsLoaded ? revertedChangelogs.filter((c) => !c.seen).length : curr.unseenChangelogsCount + changedUnseen;
        const unreadRequests = curr.status?.unreadRequests ?? curr.unreadRequestsCount;
        return {
          ...curr,
          changelogs: revertedChangelogs,
          unseenChangelogsCount: unseenCount,
          unreadChangelogsCount: unreadCount,
          status: curr.status ? {
            ...curr.status,
            unseenChangelogs: unseenCount,
            unreadChangelogs: unreadCount,
            totalUnread: unreadCount + unreadRequests
          } : null
        };
      });
      throw toApiError(err);
    }
  }
  /**
   * Explicitly marks changelogs as UNREAD (`read_at = null`),
   * restoring them to the Bell unread count optimistically and syncing to the BFF.
   */
  async markChangelogsUnread(ids) {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const previousById = /* @__PURE__ */ new Map();
    let changedUnread = 0;
    this.setSnapshot((curr) => {
      const nextChangelogs = curr.changelogs.map((item) => {
        if (!idSet.has(item.id)) return item;
        if (!item.read) return item;
        previousById.set(item.id, { read: item.read, readAt: item.readAt });
        changedUnread++;
        return {
          ...item,
          read: false,
          readAt: null
        };
      });
      if (!curr.changelogsLoaded) {
        changedUnread = idSet.size;
      }
      const unreadCount = curr.changelogsLoaded ? nextChangelogs.filter((c) => !c.read).length : curr.unreadChangelogsCount + changedUnread;
      const unreadRequests = curr.status?.unreadRequests ?? curr.unreadRequestsCount;
      return {
        ...curr,
        changelogs: nextChangelogs,
        unreadChangelogsCount: unreadCount,
        status: curr.status ? {
          ...curr.status,
          unreadChangelogs: unreadCount,
          totalUnread: unreadCount + unreadRequests
        } : null
      };
    });
    try {
      await this.client.markChangelogsUnread(ids);
    } catch (err) {
      this.setSnapshot((curr) => {
        const revertedChangelogs = previousById.size > 0 ? curr.changelogs.map((item) => {
          const prevItem = previousById.get(item.id);
          if (!prevItem) return item;
          return {
            ...item,
            read: prevItem.read,
            readAt: prevItem.readAt
          };
        }) : curr.changelogs;
        const unreadCount = curr.changelogsLoaded ? revertedChangelogs.filter((c) => !c.read).length : Math.max(0, curr.unreadChangelogsCount - changedUnread);
        const unreadRequests = curr.status?.unreadRequests ?? curr.unreadRequestsCount;
        return {
          ...curr,
          changelogs: revertedChangelogs,
          unreadChangelogsCount: unreadCount,
          status: curr.status ? {
            ...curr.status,
            unreadChangelogs: unreadCount,
            totalUnread: unreadCount + unreadRequests
          } : null
        };
      });
      throw toApiError(err);
    }
  }
  async fetchRequests(options) {
    const seq = ++this.requestsSeq;
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, requests: true },
      errors: { ...prev.errors, requests: null }
    }));
    try {
      const res = await this.client.getRequests(options);
      if (seq !== this.requestsSeq) {
        return res.requests;
      }
      this.setSnapshot((prev) => {
        const unreadChangelogs = prev.status?.unreadChangelogs ?? prev.unreadChangelogsCount;
        return {
          ...prev,
          requests: res.requests,
          requestsLoaded: true,
          unreadRequestsCount: res.unreadCount,
          status: prev.status ? {
            ...prev.status,
            unreadRequests: res.unreadCount,
            totalUnread: unreadChangelogs + res.unreadCount
          } : null,
          loading: { ...prev.loading, requests: false },
          errors: { ...prev.errors, requests: null },
          lastSyncedAt: Date.now()
        };
      });
      return res.requests;
    } catch (err) {
      const apiErr = toApiError(err);
      if (seq !== this.requestsSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        loading: { ...prev.loading, requests: false },
        errors: { ...prev.errors, requests: apiErr }
      }));
      throw apiErr;
    }
  }
  async openThread(id, options) {
    const seq = ++this.threadSeq;
    this.setSnapshot((prev) => ({
      ...prev,
      activeThreadId: id,
      activeThread: prev.threadsById[id] ?? null,
      loading: { ...prev.loading, thread: true },
      errors: { ...prev.errors, thread: null }
    }));
    try {
      const thread = await this.client.getRequest(id, options);
      if (seq !== this.threadSeq) {
        return thread;
      }
      this.setSnapshot((prev) => {
        const nextRequests = prev.requests.map(
          (r) => r.id === id ? {
            ...r,
            seen: thread.seen,
            read: thread.read,
            unread: thread.unread,
            unreadReason: thread.unreadReason,
            closed: thread.closed,
            statusLabel: thread.statusLabel,
            statusColor: thread.statusColor,
            commentCount: thread.comments.length
          } : r
        );
        const unreadRequests = prev.requestsLoaded ? nextRequests.filter((r) => r.unread).length : prev.unreadRequestsCount;
        const unreadChangelogs = prev.status?.unreadChangelogs ?? prev.unreadChangelogsCount;
        return {
          ...prev,
          activeThreadId: id,
          activeThread: thread,
          threadsById: setCachedThread(prev.threadsById, id, thread, id),
          requests: nextRequests,
          unreadRequestsCount: unreadRequests,
          status: prev.status ? {
            ...prev.status,
            unreadRequests,
            totalUnread: unreadChangelogs + unreadRequests
          } : null,
          loading: { ...prev.loading, thread: false },
          errors: { ...prev.errors, thread: null }
        };
      });
      return thread;
    } catch (err) {
      const apiErr = toApiError(err);
      if (seq !== this.threadSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        loading: { ...prev.loading, thread: false },
        errors: { ...prev.errors, thread: apiErr }
      }));
      throw apiErr;
    }
  }
  closeActiveThread() {
    this.setSnapshot((prev) => ({
      ...prev,
      activeThreadId: null,
      activeThread: null
    }));
  }
  async markRequestRead(id) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let prevReqState = null;
    let prevThreadState = null;
    let decrementedUnloaded = 0;
    this.setSnapshot((curr) => {
      const nextRequests = curr.requests.map((r) => {
        if (r.id !== id) return r;
        prevReqState = {
          seen: r.seen,
          seenAt: r.seenAt,
          read: r.read,
          readAt: r.readAt,
          unread: r.unread,
          unreadReason: r.unreadReason
        };
        return {
          ...r,
          seen: true,
          seenAt: r.seenAt ?? now,
          read: true,
          readAt: now,
          unread: false,
          unreadReason: null
        };
      });
      const existingThread = curr.threadsById[id];
      let nextThread;
      if (existingThread) {
        prevThreadState = {
          seen: existingThread.seen,
          read: existingThread.read,
          unread: existingThread.unread,
          unreadReason: existingThread.unreadReason
        };
        nextThread = {
          ...existingThread,
          seen: true,
          read: true,
          unread: false,
          unreadReason: null
        };
      }
      if (!curr.requestsLoaded && curr.unreadRequestsCount > 0) {
        decrementedUnloaded = 1;
      }
      const unreadRequests = curr.requestsLoaded ? nextRequests.filter((r) => r.unread).length : Math.max(0, curr.unreadRequestsCount - decrementedUnloaded);
      const unreadChangelogs = curr.status?.unreadChangelogs ?? curr.unreadChangelogsCount;
      return {
        ...curr,
        requests: nextRequests,
        unreadRequestsCount: unreadRequests,
        activeThread: curr.activeThreadId === id && nextThread ? nextThread : curr.activeThread,
        threadsById: nextThread ? setCachedThread(curr.threadsById, id, nextThread, curr.activeThreadId) : curr.threadsById,
        status: curr.status ? {
          ...curr.status,
          unreadRequests,
          totalUnread: unreadChangelogs + unreadRequests
        } : null
      };
    });
    try {
      await this.client.markRequestRead(id);
    } catch (err) {
      this.setSnapshot((curr) => {
        const revertedRequests = prevReqState ? curr.requests.map(
          (r) => r.id === id ? { ...r, ...prevReqState } : r
        ) : curr.requests;
        const existingThread = curr.threadsById[id];
        const revertedThread = existingThread && prevThreadState ? { ...existingThread, ...prevThreadState } : void 0;
        const unreadRequests = curr.requestsLoaded ? revertedRequests.filter((r) => r.unread).length : curr.unreadRequestsCount + decrementedUnloaded;
        const unreadChangelogs = curr.status?.unreadChangelogs ?? curr.unreadChangelogsCount;
        return {
          ...curr,
          requests: revertedRequests,
          unreadRequestsCount: unreadRequests,
          activeThread: curr.activeThreadId === id && revertedThread ? revertedThread : curr.activeThread,
          threadsById: revertedThread ? setCachedThread(curr.threadsById, id, revertedThread, curr.activeThreadId) : curr.threadsById,
          status: curr.status ? {
            ...curr.status,
            unreadRequests,
            totalUnread: unreadChangelogs + unreadRequests
          } : null
        };
      });
      throw toApiError(err);
    }
  }
  async markRequestUnread(id) {
    let prevReqState = null;
    let prevThreadState = null;
    let incrementedUnloaded = 0;
    this.setSnapshot((curr) => {
      const nextRequests = curr.requests.map((r) => {
        if (r.id !== id) return r;
        prevReqState = {
          read: r.read,
          readAt: r.readAt,
          unread: r.unread,
          unreadReason: r.unreadReason
        };
        return {
          ...r,
          read: false,
          readAt: null,
          unread: true,
          unreadReason: r.unreadReason ?? r.lastOwnerActivityKind ?? "unread"
        };
      });
      const existingThread = curr.threadsById[id];
      let nextThread;
      if (existingThread) {
        prevThreadState = {
          read: existingThread.read,
          unread: existingThread.unread,
          unreadReason: existingThread.unreadReason
        };
        nextThread = {
          ...existingThread,
          read: false,
          unread: true,
          unreadReason: existingThread.unreadReason ?? "unread"
        };
      }
      if (!curr.requestsLoaded) {
        incrementedUnloaded = 1;
      }
      const unreadRequests = curr.requestsLoaded ? nextRequests.filter((r) => r.unread).length : curr.unreadRequestsCount + incrementedUnloaded;
      const unreadChangelogs = curr.status?.unreadChangelogs ?? curr.unreadChangelogsCount;
      return {
        ...curr,
        requests: nextRequests,
        unreadRequestsCount: unreadRequests,
        activeThread: curr.activeThreadId === id && nextThread ? nextThread : curr.activeThread,
        threadsById: nextThread ? setCachedThread(curr.threadsById, id, nextThread, curr.activeThreadId) : curr.threadsById,
        status: curr.status ? {
          ...curr.status,
          unreadRequests,
          totalUnread: unreadChangelogs + unreadRequests
        } : null
      };
    });
    try {
      await this.client.markRequestUnread(id);
    } catch (err) {
      this.setSnapshot((curr) => {
        const revertedRequests = prevReqState ? curr.requests.map(
          (r) => r.id === id ? { ...r, ...prevReqState } : r
        ) : curr.requests;
        const existingThread = curr.threadsById[id];
        const revertedThread = existingThread && prevThreadState ? { ...existingThread, ...prevThreadState } : void 0;
        const unreadRequests = curr.requestsLoaded ? revertedRequests.filter((r) => r.unread).length : Math.max(0, curr.unreadRequestsCount - incrementedUnloaded);
        const unreadChangelogs = curr.status?.unreadChangelogs ?? curr.unreadChangelogsCount;
        return {
          ...curr,
          requests: revertedRequests,
          unreadRequestsCount: unreadRequests,
          activeThread: curr.activeThreadId === id && revertedThread ? revertedThread : curr.activeThread,
          threadsById: revertedThread ? setCachedThread(curr.threadsById, id, revertedThread, curr.activeThreadId) : curr.threadsById,
          status: curr.status ? {
            ...curr.status,
            unreadRequests,
            totalUnread: unreadChangelogs + unreadRequests
          } : null
        };
      });
      throw toApiError(err);
    }
  }
  async createRequest(input) {
    const expired = this.checkEmailProofExpiry();
    if (expired && !input.emailProof && !this.snapshot.status?.glinkAccount) {
      throw new GlinkApiError(
        "Email verification has expired. Please verify your email again.",
        401,
        "EMAIL_PROOF_EXPIRED"
      );
    }
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, submitting: true }
    }));
    try {
      const payload = {
        ...input,
        emailProof: input.emailProof ?? this.getValidEmailProof() ?? void 0
      };
      const created = await this.client.createRequest(payload);
      const listItem = {
        id: created.id,
        title: created.title,
        contentPreview: created.content.slice(0, 280),
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
        closed: created.closed,
        public: created.public,
        statusLabel: created.statusLabel,
        statusColor: null,
        category: created.category,
        commentCount: 0,
        lastCommentAt: null,
        lastCommentByOwner: false,
        lastStatusChangeAt: null,
        lastOwnerActivityAt: null,
        lastOwnerActivityKind: null,
        claimed: created.claimed,
        seen: true,
        seenAt: created.createdAt,
        read: true,
        readAt: created.createdAt,
        unread: false,
        unreadReason: null
      };
      this.setSnapshot((prev) => ({
        ...prev,
        requests: [listItem, ...prev.requests.filter((r) => r.id !== created.id)],
        loading: { ...prev.loading, submitting: false }
      }));
      return created;
    } catch (err) {
      const apiErr = toApiError(err);
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401 && apiErr.code !== "EMAIL_PROOF_EXPIRED";
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        loading: { ...prev.loading, submitting: false }
      }));
      throw apiErr;
    }
  }
  async addComment(requestId, input) {
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, submitting: true }
    }));
    try {
      const comment = await this.client.addComment(requestId, input);
      const now = (/* @__PURE__ */ new Date()).toISOString();
      this.setSnapshot((prev) => {
        const existingThread = prev.threadsById[requestId];
        const nextThread = existingThread ? {
          ...existingThread,
          updatedAt: comment.createdAt,
          seen: true,
          read: true,
          unread: false,
          unreadReason: null,
          comments: [...existingThread.comments, comment]
        } : void 0;
        const nextRequests = prev.requests.map(
          (r) => r.id === requestId ? {
            ...r,
            updatedAt: comment.createdAt,
            commentCount: r.commentCount + 1,
            lastCommentAt: comment.createdAt,
            lastCommentByOwner: comment.author.kind === "owner",
            seen: true,
            seenAt: r.seenAt ?? now,
            read: true,
            readAt: now,
            unread: false,
            unreadReason: null
          } : r
        );
        const unreadRequests = prev.requestsLoaded ? nextRequests.filter((r) => r.unread).length : prev.unreadRequestsCount;
        const unreadChangelogs = prev.status?.unreadChangelogs ?? prev.unreadChangelogsCount;
        return {
          ...prev,
          requests: nextRequests,
          unreadRequestsCount: unreadRequests,
          activeThread: prev.activeThreadId === requestId && nextThread ? nextThread : prev.activeThread,
          threadsById: nextThread ? setCachedThread(prev.threadsById, requestId, nextThread, prev.activeThreadId) : prev.threadsById,
          status: prev.status ? {
            ...prev.status,
            unreadRequests,
            totalUnread: unreadChangelogs + unreadRequests
          } : null,
          loading: { ...prev.loading, submitting: false }
        };
      });
      return comment;
    } catch (err) {
      const apiErr = toApiError(err);
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401 && apiErr.code !== "EMAIL_PROOF_EXPIRED";
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        loading: { ...prev.loading, submitting: false }
      }));
      throw apiErr;
    }
  }
  async closeRequest(id) {
    const res = await this.client.closeRequest(id);
    this.applyClosedState(id, res.closed);
  }
  async reopenRequest(id) {
    const res = await this.client.reopenRequest(id);
    this.applyClosedState(id, res.closed);
  }
  applyClosedState(id, closed) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const statusLabel = closed ? "Closed" : "Open";
    this.setSnapshot((prev) => {
      const existing = prev.threadsById[id];
      const nextThread = existing ? {
        ...existing,
        closed,
        statusLabel,
        updatedAt: now,
        events: [
          ...existing.events,
          {
            id: `local-${Date.now()}-${++this.localEventCounter}`,
            event: closed ? "Closed" : "Reopen",
            createdAt: now,
            byOwner: false
          }
        ]
      } : void 0;
      return {
        ...prev,
        requests: prev.requests.map(
          (r) => r.id === id ? { ...r, closed, statusLabel, updatedAt: now } : r
        ),
        activeThread: prev.activeThreadId === id && nextThread ? nextThread : prev.activeThread,
        threadsById: nextThread ? setCachedThread(prev.threadsById, id, nextThread, prev.activeThreadId) : prev.threadsById
      };
    });
  }
  async startVerify() {
    return this.client.startVerify();
  }
  async confirmVerify(challengeId, code) {
    const res = await this.client.confirmVerify({ challengeId, code });
    if (res.verified) {
      const parsedExpiry = res.expiresAt ? Date.parse(res.expiresAt) : NaN;
      const emailProofExpiresAt = Number.isFinite(parsedExpiry) ? parsedExpiry : null;
      if (this.emailProofTimer !== null) {
        clearTimeout(this.emailProofTimer);
        this.emailProofTimer = null;
      }
      const now = Date.now();
      const alreadyExpired = emailProofExpiresAt !== null && now >= emailProofExpiresAt;
      if (alreadyExpired) {
        this.setSnapshot((prev) => ({
          ...prev,
          emailProof: null,
          emailProofExpiresAt: null,
          status: prev.status ? {
            ...prev.status,
            emailVerified: Boolean(prev.status.glinkAccount),
            canReport: Boolean(prev.status.glinkAccount)
          } : null
        }));
      } else {
        this.setSnapshot((prev) => ({
          ...prev,
          emailProof: res.emailProof,
          emailProofExpiresAt,
          status: prev.status ? {
            ...prev.status,
            emailVerified: true,
            canReport: true,
            reportingEmail: res.email || prev.status.reportingEmail
          } : null
        }));
        if (emailProofExpiresAt !== null) {
          const delay = emailProofExpiresAt - now;
          if (delay > 0 && delay <= MAX_TIMEOUT_MS) {
            this.emailProofTimer = setTimeout(() => {
              this.emailProofTimer = null;
              this.checkEmailProofExpiry();
            }, delay);
          }
        }
      }
    }
    return res;
  }
  async startDesktopAuth(email, deviceName) {
    if (!isDesktopCapableClient(this.client)) {
      throw new GlinkApiError(
        "Desktop authentication requires a desktop client.",
        0,
        "NOT_DESKTOP_CLIENT"
      );
    }
    return this.client.startDesktopAuth(email, deviceName);
  }
  async confirmDesktopAuth(input) {
    if (!isDesktopCapableClient(this.client)) {
      throw new GlinkApiError(
        "Desktop authentication requires a desktop client.",
        0,
        "NOT_DESKTOP_CLIENT"
      );
    }
    const session = await this.client.confirmDesktopAuth(input);
    const shouldRefreshChangelogs = Boolean(
      this.snapshot.changelogsLoaded || this.snapshot.errors.changelogs
    );
    const shouldRefreshRequests = Boolean(
      this.snapshot.requestsLoaded || this.snapshot.errors.requests
    );
    this.setSnapshot((prev) => ({
      ...prev,
      needsDesktopAuth: false,
      hasDesktopSession: true,
      errors: {
        status: null,
        changelogs: null,
        requests: null,
        thread: null
      }
    }));
    await Promise.allSettled([
      this.fetchStatus(),
      shouldRefreshChangelogs ? this.fetchChangelogs() : Promise.resolve(),
      shouldRefreshRequests ? this.fetchRequests() : Promise.resolve()
    ]);
    return session;
  }
  async signOutDesktop() {
    if (!isDesktopCapableClient(this.client)) {
      throw new GlinkApiError(
        "Desktop sign-out requires a desktop client.",
        0,
        "NOT_DESKTOP_CLIENT"
      );
    }
    await this.client.signOutDesktop();
    if (this.emailProofTimer !== null) {
      clearTimeout(this.emailProofTimer);
      this.emailProofTimer = null;
    }
    this.setSnapshot((prev) => ({
      ...prev,
      status: null,
      changelogs: [],
      changelogsLoaded: false,
      unseenChangelogsCount: 0,
      unreadChangelogsCount: 0,
      requests: [],
      requestsLoaded: false,
      unreadRequestsCount: 0,
      activeThreadId: null,
      activeThread: null,
      threadsById: {},
      emailProof: null,
      emailProofExpiresAt: null,
      hasDesktopSession: false,
      errors: {
        status: null,
        changelogs: null,
        requests: null,
        thread: null
      }
    }));
    await this.fetchStatus().catch(() => {
    });
  }
  async connectAccountViaDesktop(desktopClient, options) {
    const result = await desktopClient.connectAccountDesktop({
      pollIntervalMs: options.pollIntervalMs,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
      deepLinkScheme: options.deepLinkScheme
    });
    if (result.ok) {
      await this.fetchStatus().catch(() => {
      });
    }
    return result;
  }
  /**
   * Opens the Glink OAuth 2.0 + PKCE connect flow.
   * In desktop mode, launches the system browser via `connectAccountDesktop` and polls.
   * In web mode, opens a centered popup window using `BroadcastChannel("glink:oauth")`
   * (with `noopener,noreferrer`) or strict same-origin + source-verified `postMessage`.
   */
  connectAccount(options = {}) {
    if (this.desktopMode && isDesktopCapableClient(this.client)) {
      return this.connectAccountViaDesktop(this.client, options);
    }
    if (typeof window === "undefined") {
      return Promise.resolve({
        ok: false,
        error: "OAuth popup requires a browser environment."
      });
    }
    const width = options.width ?? 520;
    const height = options.height ?? 640;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    const url = this.client.getAccountConnectUrl({ popup: true });
    const hasBroadcastChannel = typeof BroadcastChannel === "function";
    let channel = null;
    if (hasBroadcastChannel) {
      try {
        channel = new BroadcastChannel("glink:oauth");
      } catch {
        channel = null;
      }
    }
    const features = channel ? `popup=yes,width=${width},height=${height},left=${left},top=${top},noopener,noreferrer` : `popup=yes,width=${width},height=${height},left=${left},top=${top}`;
    let popup = null;
    try {
      popup = window.open(url, "glink_oauth_connect", features);
    } catch (err) {
      channel?.close();
      return Promise.resolve({
        ok: false,
        error: err instanceof Error ? err.message : "Failed to open OAuth popup."
      });
    }
    if (!channel && !popup) {
      return Promise.resolve({
        ok: false,
        error: "Popup was blocked by the browser."
      });
    }
    const timeoutMs = options.timeoutMs ?? 5 * 6e4;
    return new Promise((resolve) => {
      let settled = false;
      let closedPoll = null;
      const finish = (result, shouldRefresh) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("message", onMessage);
        if (channel) {
          channel.onmessage = null;
          try {
            channel.close();
          } catch {
          }
        }
        if (closedPoll !== null) {
          clearInterval(closedPoll);
          closedPoll = null;
        }
        clearTimeout(timeoutId);
        if (shouldRefresh) {
          void this.fetchStatus().catch(() => {
          }).finally(() => resolve(result));
        } else {
          resolve(result);
        }
      };
      const handlePayload = (data) => {
        if (!data || typeof data !== "object") {
          return;
        }
        const payload = data;
        if (payload.type !== "glink:oauth") {
          return;
        }
        if (popup) {
          try {
            popup.close();
          } catch {
          }
        }
        const ok = payload.ok !== false && !payload.error;
        const error = typeof payload.error === "string" ? payload.error : void 0;
        finish({ ok, error }, ok);
      };
      const onMessage = (event) => {
        if (event.origin !== window.location.origin) {
          return;
        }
        if (!popup || event.source !== popup) {
          return;
        }
        handlePayload(event.data);
      };
      if (channel) {
        channel.onmessage = (event) => {
          handlePayload(event.data);
        };
      }
      if (popup) {
        window.addEventListener("message", onMessage);
        closedPoll = setInterval(() => {
          if (popup?.closed) {
            finish({ ok: false, closed: true }, false);
          }
        }, 400);
      }
      const timeoutId = setTimeout(() => {
        finish({ ok: false, error: "OAuth connect timed out." }, false);
      }, timeoutMs);
    });
  }
  async disconnectAccount() {
    await this.client.disconnectAccount();
    this.setSnapshot((prev) => ({
      ...prev,
      status: prev.status ? {
        ...prev.status,
        glinkAccount: null
      } : null
    }));
    await this.fetchStatus().catch(() => {
    });
  }
  async startClaimHandoff() {
    return this.client.startClaimHandoff();
  }
  async previewClaim(token) {
    return this.client.previewClaim(token);
  }
  async confirmClaim(token, requestIds, dismissIds = []) {
    const res = await this.client.confirmClaim({
      handoffToken: token,
      requestIds,
      dismissIds
    });
    await Promise.allSettled([
      this.fetchStatus(),
      this.snapshot.requestsLoaded ? this.fetchRequests() : Promise.resolve()
    ]);
    return res;
  }
};
function createGlinkStore(options) {
  return new GlinkStore(options);
}
export {
  GLINK_ALLOWED_IMAGE_TYPES,
  GLINK_ALLOWED_UPLOAD_TYPES,
  GLINK_ALLOWED_VIDEO_TYPES,
  GLINK_MAX_IMAGE_BYTES,
  GLINK_MAX_VIDEO_BYTES,
  GlinkApiError,
  GlinkStore,
  buildEmbedUrl,
  buildGlinkEmbedUrl,
  buildWidgetScriptTag,
  createGlinkClient,
  createGlinkStore,
  extractOrigin,
  isAllowedRemoteUrl,
  isGlinkImageMime,
  isGlinkVideoMime,
  isSafeMediaOrLinkUrl,
  mountGlinkWidget,
  validateGlinkScopeToken,
  validateGlinkUploadFile,
  validateGlinkVisibilityMode
};
//# sourceMappingURL=core.js.map