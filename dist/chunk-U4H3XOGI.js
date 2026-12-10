"use client";

// src/react/context.tsx
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from "react";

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
var SAFE_SCOPE_TOKEN_RE = /^[A-Za-z0-9._-]{1,64}$/;
function validateGlinkScopeToken(value, label) {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "." || trimmed === ".." || !SAFE_SCOPE_TOKEN_RE.test(trimmed)) {
    throw new GlinkApiError(
      `Invalid Glink ${label} "${value}". Must match ^[A-Za-z0-9._-]{1,64}$.`,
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
      const fetchFn = typeof this.client.listChangelogs === "function" ? this.client.listChangelogs : this.client.getChangelogs;
      const res = await fetchFn(requestOptions);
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

// src/react/context.tsx
import { jsx } from "react/jsx-runtime";
var GlinkContext = createContext(null);
function GlinkProvider({
  store: externalStore,
  client,
  desktopMode,
  openExternalUrl,
  baseUrl,
  fetchImpl,
  credentials,
  headers,
  getHeaders,
  pollIntervalMs = 6e4,
  refreshOnFocus = true,
  autoFetch = true,
  theme = "auto",
  channel,
  app,
  visibilityMode,
  children
}) {
  const internalStoreRef = useRef(null);
  const scopeRef = useRef({ channel, app, visibilityMode });
  scopeRef.current = { channel, app, visibilityMode };
  const store = useMemo(() => {
    if (externalStore) {
      return externalStore;
    }
    const opts = {
      client,
      desktopMode,
      openExternalUrl,
      baseUrl,
      fetchImpl,
      credentials,
      headers,
      getHeaders,
      pollIntervalMs,
      refreshOnFocus,
      channel: scopeRef.current.channel,
      app: scopeRef.current.app,
      visibilityMode: scopeRef.current.visibilityMode
    };
    const created = new GlinkStore(opts);
    internalStoreRef.current = created;
    return created;
  }, [
    externalStore,
    client,
    desktopMode,
    openExternalUrl,
    baseUrl,
    fetchImpl,
    credentials,
    headers,
    getHeaders,
    pollIntervalMs,
    refreshOnFocus
  ]);
  useEffect(() => {
    if (!externalStore || channel !== void 0) {
      store.setChannel(channel);
    }
  }, [store, externalStore, channel]);
  useEffect(() => {
    if (!externalStore || app !== void 0) {
      store.setApp(app);
    }
  }, [store, externalStore, app]);
  useEffect(() => {
    if (!externalStore || visibilityMode !== void 0) {
      store.setVisibilityMode(visibilityMode);
    }
  }, [store, externalStore, visibilityMode]);
  useEffect(() => {
    if (autoFetch) {
      void store.fetchStatus().catch(() => {
      });
      store.startPolling(pollIntervalMs);
    }
    return () => {
      store.stopPolling();
      if (!externalStore && internalStoreRef.current === store) {
        store.destroy();
      }
    };
  }, [store, autoFetch, pollIntervalMs, externalStore]);
  const value = useMemo(
    () => ({ store, theme, autoFetch }),
    [store, theme, autoFetch]
  );
  return /* @__PURE__ */ jsx(GlinkContext.Provider, { value, children });
}
function useOptionalGlinkContext() {
  return useContext(GlinkContext);
}
function useGlinkContext() {
  const ctx = useContext(GlinkContext);
  if (!ctx) {
    throw new Error("useGlink hooks must be used inside a <GlinkProvider>.");
  }
  return ctx;
}
function useGlink() {
  const { store, theme, autoFetch } = useGlinkContext();
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot
  );
  return {
    store,
    client: store.client,
    snapshot,
    theme,
    autoFetch,
    desktopMode: store.desktopMode,
    openExternalUrl: store.openExternalUrl
  };
}
function useGlinkStatus() {
  const { store, snapshot } = useGlink();
  const refresh = useCallback(() => store.fetchStatus(), [store]);
  return {
    status: snapshot.status,
    loading: snapshot.loading.status,
    error: snapshot.errors.status,
    refresh
  };
}
function useGlinkBell() {
  const { store, snapshot } = useGlink();
  const unreadChangelogs = snapshot.status?.unreadChangelogs ?? snapshot.unreadChangelogsCount;
  const unseenChangelogs = snapshot.status?.unseenChangelogs ?? snapshot.unseenChangelogsCount;
  const unreadRequests = snapshot.status?.unreadRequests ?? snapshot.unreadRequestsCount;
  const totalUnread = snapshot.status?.totalUnread ?? unreadChangelogs + unreadRequests;
  const badgeText = totalUnread > 99 ? "99+" : totalUnread > 0 ? String(totalUnread) : null;
  const refresh = useCallback(() => store.fetchStatus(), [store]);
  return {
    totalUnread,
    unreadChangelogs,
    unseenChangelogs,
    unreadRequests,
    badgeText,
    refresh
  };
}
function useGlinkChangelogs() {
  const { store, snapshot } = useGlink();
  const refresh = useCallback(
    (options) => store.fetchChangelogs(
      typeof options === "number" ? { limit: options } : options
    ),
    [store]
  );
  const setChannel = useCallback(
    (channel) => store.setChannel(channel),
    [store]
  );
  const markSeen = useCallback(
    (ids) => store.markChangelogsSeen(ids),
    [store]
  );
  const markRead = useCallback(
    (ids) => store.markChangelogsRead(ids),
    [store]
  );
  const markUnread = useCallback(
    (ids) => store.markChangelogsUnread(ids),
    [store]
  );
  const markAllRead = useCallback(() => store.markChangelogsRead(), [store]);
  return {
    changelogs: snapshot.changelogs,
    loaded: snapshot.changelogsLoaded,
    channel: snapshot.channel,
    app: snapshot.app,
    visibilityMode: snapshot.visibilityMode,
    unseenCount: snapshot.unseenChangelogsCount,
    unreadCount: snapshot.unreadChangelogsCount,
    loading: snapshot.loading.changelogs,
    error: snapshot.errors.changelogs,
    refresh,
    setChannel,
    markSeen,
    markRead,
    markUnread,
    markAllRead
  };
}
function useGlinkRequests() {
  const { store, snapshot } = useGlink();
  const refresh = useCallback(
    (status) => store.fetchRequests({ status }),
    [store]
  );
  const createRequest = useCallback(
    (input) => store.createRequest(input),
    [store]
  );
  const markRead = useCallback((id) => store.markRequestRead(id), [store]);
  const markUnread = useCallback(
    (id) => store.markRequestUnread(id),
    [store]
  );
  const closeRequest = useCallback((id) => store.closeRequest(id), [store]);
  const reopenRequest = useCallback(
    (id) => store.reopenRequest(id),
    [store]
  );
  return {
    requests: snapshot.requests,
    loaded: snapshot.requestsLoaded,
    unreadCount: snapshot.unreadRequestsCount,
    loading: snapshot.loading.requests,
    submitting: snapshot.loading.submitting,
    error: snapshot.errors.requests,
    refresh,
    createRequest,
    markRead,
    markUnread,
    closeRequest,
    reopenRequest
  };
}
function useGlinkThread(id) {
  const { store, snapshot } = useGlink();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void store.openThread(id, { signal: controller.signal }).catch(() => {
    });
    return () => {
      controller.abort();
    };
  }, [store, id]);
  const thread = id ? snapshot.threadsById[id] ?? null : null;
  const refresh = useCallback(() => {
    if (!id) return Promise.resolve(null);
    return store.openThread(id);
  }, [store, id]);
  const addComment = useCallback(
    (input) => {
      if (!id) return Promise.reject(new Error("No active thread ID."));
      return store.addComment(id, input);
    },
    [store, id]
  );
  const close = useCallback(() => {
    if (!id) return Promise.resolve();
    return store.closeRequest(id);
  }, [store, id]);
  const reopen = useCallback(() => {
    if (!id) return Promise.resolve();
    return store.reopenRequest(id);
  }, [store, id]);
  const markRead = useCallback(() => {
    if (!id) return Promise.resolve();
    return store.markRequestRead(id);
  }, [store, id]);
  const markUnread = useCallback(() => {
    if (!id) return Promise.resolve();
    return store.markRequestUnread(id);
  }, [store, id]);
  return {
    thread,
    loading: snapshot.loading.thread,
    submitting: snapshot.loading.submitting,
    error: snapshot.errors.thread,
    refresh,
    addComment,
    close,
    reopen,
    markRead,
    markUnread
  };
}
function useGlinkUpload() {
  const { store, snapshot } = useGlink();
  const [uploads, setUploads] = useState([]);
  const [error, setError] = useState(null);
  const previewUrlsRef = useRef(/* @__PURE__ */ new Set());
  useEffect(() => {
    return () => {
      for (const url of previewUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {
        }
      }
      previewUrlsRef.current.clear();
    };
  }, []);
  const uploadFiles = useCallback(
    async (files, emailProof) => {
      const list = Array.from(files);
      if (list.length === 0) return [];
      setError(null);
      const proof = emailProof ?? store.getValidEmailProof() ?? void 0;
      const results = await Promise.all(
        list.map(async (file) => {
          const localId = `up-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          let previewUrl = null;
          if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" && isGlinkImageMime(file.type)) {
            previewUrl = URL.createObjectURL(file);
            previewUrlsRef.current.add(previewUrl);
          }
          setUploads((prev) => [
            ...prev,
            {
              localId,
              fileName: file.name || "attachment",
              fileType: file.type,
              fileSize: file.size,
              previewUrl,
              status: "uploading",
              progress: 0
            }
          ]);
          try {
            const uploaded = await store.client.uploadFile(file, {
              emailProof: proof,
              onProgress: (progress) => {
                setUploads(
                  (prev) => prev.map(
                    (item) => item.localId === localId ? { ...item, progress } : item
                  )
                );
              }
            });
            setUploads(
              (prev) => prev.map(
                (item) => item.localId === localId ? {
                  ...item,
                  status: "ready",
                  progress: 1,
                  imageId: uploaded.imageId,
                  publicUrl: uploaded.publicUrl
                } : item
              )
            );
            return uploaded;
          } catch (err) {
            const message = err instanceof Error ? err.message : "Upload failed.";
            setError(message);
            setUploads(
              (prev) => prev.map(
                (item) => item.localId === localId ? {
                  ...item,
                  status: "error",
                  error: message
                } : item
              )
            );
            return null;
          }
        })
      );
      return results.filter((r) => r !== null);
    },
    [store, snapshot.emailProof]
  );
  const removeUpload = useCallback((localId) => {
    setUploads((prev) => {
      const target = prev.find((item) => item.localId === localId);
      if (target?.previewUrl && previewUrlsRef.current.has(target.previewUrl)) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {
        }
        previewUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((item) => item.localId !== localId);
    });
  }, []);
  const clearUploads = useCallback(() => {
    for (const url of previewUrlsRef.current) {
      try {
        URL.revokeObjectURL(url);
      } catch {
      }
    }
    previewUrlsRef.current.clear();
    setUploads([]);
    setError(null);
  }, []);
  const uploading = uploads.some((u) => u.status === "uploading");
  const readyImageIds = uploads.filter((u) => u.status === "ready" && u.imageId).map((u) => u.imageId);
  return {
    uploads,
    uploading,
    readyImageIds,
    error,
    uploadFiles,
    removeUpload,
    clearUploads
  };
}
function useGlinkAccount() {
  const { store, snapshot } = useGlink();
  const connect = useCallback(
    (options) => store.connectAccount(options),
    [store]
  );
  const disconnect = useCallback(() => store.disconnectAccount(), [store]);
  const startVerify = useCallback(() => store.startVerify(), [store]);
  const confirmVerify = useCallback(
    (challengeId, code) => store.confirmVerify(challengeId, code),
    [store]
  );
  const startClaimHandoff = useCallback(
    () => store.startClaimHandoff(),
    [store]
  );
  const previewClaim = useCallback(
    (token) => store.previewClaim(token),
    [store]
  );
  const confirmClaim = useCallback(
    (token, requestIds, dismissIds = []) => store.confirmClaim(token, requestIds, dismissIds),
    [store]
  );
  const checkEmailProofExpiry = useCallback(
    () => store.checkEmailProofExpiry(),
    [store]
  );
  const startDesktopAuth = useCallback(
    (email, deviceName) => store.startDesktopAuth(email, deviceName),
    [store]
  );
  const confirmDesktopAuth = useCallback(
    (input) => store.confirmDesktopAuth(input),
    [store]
  );
  const signOutDesktop = useCallback(() => store.signOutDesktop(), [store]);
  const proofExpired = Boolean(
    snapshot.emailProof && snapshot.emailProofExpiresAt !== null && Date.now() >= snapshot.emailProofExpiresAt
  );
  const glinkAccount = snapshot.status?.glinkAccount ?? null;
  const emailVerified = proofExpired ? Boolean(glinkAccount) : snapshot.status?.emailVerified ?? false;
  const canReport = proofExpired ? Boolean(glinkAccount) : snapshot.status?.canReport ?? false;
  return {
    glinkAccount,
    reportingEmail: snapshot.status?.reportingEmail ?? null,
    emailVerified,
    canReport,
    emailProof: proofExpired ? null : snapshot.emailProof,
    emailProofExpiresAt: proofExpired ? null : snapshot.emailProofExpiresAt,
    desktopMode: store.desktopMode,
    needsDesktopAuth: snapshot.needsDesktopAuth,
    hasDesktopSession: snapshot.hasDesktopSession,
    checkEmailProofExpiry,
    connect,
    disconnect,
    startVerify,
    confirmVerify,
    startDesktopAuth,
    confirmDesktopAuth,
    signOutDesktop,
    startClaimHandoff,
    previewClaim,
    confirmClaim
  };
}

// src/react/GlinkNotificationBell.tsx
import { useEffect as useEffect6, useRef as useRef6, useState as useState7 } from "react";

// src/react/focus.ts
import { useEffect as useEffect2, useRef as useRef2 } from "react";
var FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])'
].join(", ");
function getFocusableElements(container) {
  const nodes = Array.from(
    container.querySelectorAll(FOCUSABLE_SELECTOR)
  );
  return nodes.filter((el) => {
    if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") {
      return false;
    }
    return true;
  });
}
function useDialogFocus(open, containerRef, options = {}) {
  const {
    trapFocus = true,
    initialFocusRef,
    returnFocusRef,
    paused = false
  } = options;
  const previousFocusRef = useRef2(null);
  const wasOpenRef = useRef2(false);
  useEffect2(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      if (typeof document !== "undefined") {
        const active = document.activeElement;
        previousFocusRef.current = active instanceof HTMLElement ? active : null;
      }
      const timer = setTimeout(() => {
        const container = containerRef.current;
        if (!container) return;
        const initialTarget = initialFocusRef?.current;
        if (initialTarget && typeof initialTarget.focus === "function") {
          initialTarget.focus();
          return;
        }
        if (typeof document !== "undefined" && container.contains(document.activeElement)) {
          return;
        }
        const focusables = getFocusableElements(container);
        if (focusables.length > 0) {
          focusables[0].focus();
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
  useEffect2(() => {
    if (!open || !trapFocus || paused) return;
    const handleKeyDown = (e) => {
      if (e.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;
      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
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

// src/react/GlinkClaimModal.tsx
import { useEffect as useEffect3, useRef as useRef3, useState as useState2 } from "react";

// src/react/icons.tsx
import { jsx as jsx2, jsxs } from "react/jsx-runtime";
function Svg({
  size = 16,
  children,
  ...props
}) {
  return /* @__PURE__ */ jsx2(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 2,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      ...props,
      children
    }
  );
}
function BellIcon(props) {
  return /* @__PURE__ */ jsxs(Svg, { ...props, children: [
    /* @__PURE__ */ jsx2("path", { d: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" }),
    /* @__PURE__ */ jsx2("path", { d: "M10.3 21a1.94 1.94 0 0 0 3.4 0" })
  ] });
}
function PlusIcon(props) {
  return /* @__PURE__ */ jsxs(Svg, { ...props, children: [
    /* @__PURE__ */ jsx2("path", { d: "M5 12h14" }),
    /* @__PURE__ */ jsx2("path", { d: "M12 5v14" })
  ] });
}
function CheckIcon(props) {
  return /* @__PURE__ */ jsx2(Svg, { ...props, children: /* @__PURE__ */ jsx2("path", { d: "M20 6 9 17l-5-5" }) });
}
function CheckCheckIcon(props) {
  return /* @__PURE__ */ jsxs(Svg, { ...props, children: [
    /* @__PURE__ */ jsx2("path", { d: "M18 6 7 17l-5-5" }),
    /* @__PURE__ */ jsx2("path", { d: "m22 10-7.5 7.5L13 16" })
  ] });
}
function XIcon(props) {
  return /* @__PURE__ */ jsxs(Svg, { ...props, children: [
    /* @__PURE__ */ jsx2("path", { d: "M18 6 6 18" }),
    /* @__PURE__ */ jsx2("path", { d: "m6 6 12 12" })
  ] });
}
function ArrowLeftIcon(props) {
  return /* @__PURE__ */ jsxs(Svg, { ...props, children: [
    /* @__PURE__ */ jsx2("path", { d: "m12 19-7-7 7-7" }),
    /* @__PURE__ */ jsx2("path", { d: "M19 12H5" })
  ] });
}
function PaperclipIcon(props) {
  return /* @__PURE__ */ jsx2(Svg, { ...props, children: /* @__PURE__ */ jsx2("path", { d: "m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" }) });
}
function SendIcon(props) {
  return /* @__PURE__ */ jsxs(Svg, { ...props, children: [
    /* @__PURE__ */ jsx2("path", { d: "m22 2-7 20-4-9-9-4Z" }),
    /* @__PURE__ */ jsx2("path", { d: "M22 2 11 13" })
  ] });
}
function ExternalLinkIcon(props) {
  return /* @__PURE__ */ jsxs(Svg, { ...props, children: [
    /* @__PURE__ */ jsx2("path", { d: "M15 3h6v6" }),
    /* @__PURE__ */ jsx2("path", { d: "M10 14 21 3" }),
    /* @__PURE__ */ jsx2("path", { d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" })
  ] });
}
function VideoIcon(props) {
  return /* @__PURE__ */ jsxs(Svg, { ...props, children: [
    /* @__PURE__ */ jsx2("path", { d: "m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" }),
    /* @__PURE__ */ jsx2("rect", { x: "2", y: "6", width: "14", height: "12", rx: "2" })
  ] });
}
function MessageSquareIcon(props) {
  return /* @__PURE__ */ jsx2(Svg, { ...props, children: /* @__PURE__ */ jsx2("path", { d: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" }) });
}
function LinkIcon(props) {
  return /* @__PURE__ */ jsxs(Svg, { ...props, children: [
    /* @__PURE__ */ jsx2("path", { d: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" }),
    /* @__PURE__ */ jsx2("path", { d: "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" })
  ] });
}
function RotateCcwIcon(props) {
  return /* @__PURE__ */ jsxs(Svg, { ...props, children: [
    /* @__PURE__ */ jsx2("path", { d: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" }),
    /* @__PURE__ */ jsx2("path", { d: "M3 3v5h5" })
  ] });
}

// src/react/utils.ts
function cn(...values) {
  return values.filter(Boolean).join(" ");
}
function formatRelativeDate(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.floor(diffMs / 1e3);
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d`;
  return date.toLocaleDateString(void 0, {
    month: "short",
    day: "numeric"
  });
}
function resolveCategoryId(categories, target) {
  if (!target || categories.length === 0) {
    return categories[0]?.id;
  }
  const normalized = target.trim().toLowerCase();
  const byId = categories.find((c) => c.id === target);
  if (byId) return byId.id;
  const exact = categories.find((c) => c.name.trim().toLowerCase() === normalized);
  if (exact) return exact.id;
  const partial = categories.find(
    (c) => c.name.trim().toLowerCase().includes(normalized)
  );
  if (partial) return partial.id;
  return categories[0]?.id;
}
function formatUnreadReason(reason) {
  if (reason === "owner_reply") return "New reply";
  if (reason === "status_change") return "Status updated";
  return "Unread";
}

// src/react/GlinkClaimModal.tsx
import { Fragment, jsx as jsx3, jsxs as jsxs2 } from "react/jsx-runtime";
function GlinkClaimModal({
  open,
  onOpenChange,
  initialHandoff = null,
  theme: themeProp,
  className,
  onCompleted
}) {
  const { store, theme: providerTheme, openExternalUrl } = useGlink();
  const {
    glinkAccount,
    connect,
    startClaimHandoff,
    previewClaim,
    confirmClaim
  } = useGlinkAccount();
  const resolvedTheme = themeProp ?? providerTheme;
  const [loading, setLoading] = useState2(false);
  const [submitting, setSubmitting] = useState2(false);
  const [connecting, setConnecting] = useState2(false);
  const [error, setError] = useState2(null);
  const [handoff, setHandoff] = useState2(initialHandoff);
  const [preview, setPreview] = useState2(null);
  const [selectedIds, setSelectedIds] = useState2(/* @__PURE__ */ new Set());
  const [dismissedIds, setDismissedIds] = useState2(/* @__PURE__ */ new Set());
  const [result, setResult] = useState2(null);
  const dialogRef = useRef3(null);
  const glinkAccountRef = useRef3(glinkAccount);
  const startClaimHandoffRef = useRef3(startClaimHandoff);
  const previewClaimRef = useRef3(previewClaim);
  const connectingRef = useRef3(false);
  const previewedKeyRef = useRef3(null);
  glinkAccountRef.current = glinkAccount;
  startClaimHandoffRef.current = startClaimHandoff;
  previewClaimRef.current = previewClaim;
  useDialogFocus(open, dialogRef, { trapFocus: true });
  useEffect3(() => {
    if (!open) {
      previewedKeyRef.current = null;
      return;
    }
    let cancelled = false;
    setError(null);
    setResult(null);
    setPreview(null);
    previewedKeyRef.current = null;
    async function load() {
      setLoading(true);
      try {
        const activeHandoff = initialHandoff ?? await startClaimHandoffRef.current();
        if (cancelled) return;
        setHandoff(activeHandoff);
        const ids = new Set(activeHandoff.requests.map((r) => r.id));
        setSelectedIds(ids);
        setDismissedIds(/* @__PURE__ */ new Set());
        const account = glinkAccountRef.current;
        if (account && activeHandoff.claimableCount > 0) {
          const key = `${activeHandoff.handoffToken}:${account.id}`;
          previewedKeyRef.current = key;
          const prev = await previewClaimRef.current(activeHandoff.handoffToken);
          if (cancelled) return;
          setPreview(prev);
          setSelectedIds(new Set(prev.requests.map((r) => r.id)));
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof GlinkApiError && err.code === "EMAIL_MISMATCH") {
          setError(err.message);
        } else {
          setError(
            err instanceof Error ? err.message : "Failed to load claimable requests."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, initialHandoff]);
  useEffect3(() => {
    if (!open || !glinkAccount || !handoff || handoff.claimableCount <= 0) {
      return;
    }
    if (connectingRef.current) return;
    const key = `${handoff.handoffToken}:${glinkAccount.id}`;
    if (previewedKeyRef.current === key) return;
    previewedKeyRef.current = key;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void previewClaimRef.current(handoff.handoffToken).then((prev) => {
      if (cancelled) return;
      setPreview(prev);
      setSelectedIds(new Set(prev.requests.map((r) => r.id)));
      setDismissedIds(/* @__PURE__ */ new Set());
    }).catch((err) => {
      if (cancelled) return;
      if (err instanceof GlinkApiError && err.code === "EMAIL_MISMATCH") {
        setError(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : "Failed to load claimable requests."
        );
      }
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, glinkAccount?.id, handoff]);
  useEffect3(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);
  if (!open) return null;
  const requests = preview?.requests ?? handoff?.requests ?? [];
  const toggleClaim = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    setDismissedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };
  const toggleDismiss = (id) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };
  const handleConnectAndPreview = async () => {
    connectingRef.current = true;
    setConnecting(true);
    setError(null);
    try {
      const res = await connect();
      if (!res.ok) {
        if (res.error) setError(res.error);
        return;
      }
      if (handoff) {
        const connectedAccountId = store.getSnapshot().status?.glinkAccount?.id ?? "connected";
        previewedKeyRef.current = `${handoff.handoffToken}:${connectedAccountId}`;
        const prev = await previewClaim(handoff.handoffToken);
        setPreview(prev);
        setSelectedIds(new Set(prev.requests.map((r) => r.id)));
        setDismissedIds(/* @__PURE__ */ new Set());
      }
    } catch (err) {
      if (err instanceof GlinkApiError && err.code === "EMAIL_MISMATCH") {
        setError(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : "Failed to connect Glink account."
        );
      }
    } finally {
      connectingRef.current = false;
      setConnecting(false);
    }
  };
  const handleConfirm = async () => {
    if (!handoff) return;
    setSubmitting(true);
    setError(null);
    try {
      const claimList = Array.from(selectedIds);
      const dismissList = Array.from(dismissedIds);
      const confirmed = await confirmClaim(
        handoff.handoffToken,
        claimList,
        dismissList
      );
      setResult(confirmed);
      onCompleted?.(confirmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to confirm claim.");
    } finally {
      setSubmitting(false);
    }
  };
  const claimCount = selectedIds.size;
  const dismissCount = dismissedIds.size;
  const canConfirm = Boolean(glinkAccount && handoff && !error && (claimCount > 0 || dismissCount > 0));
  return /* @__PURE__ */ jsx3(
    "div",
    {
      className: "glink-overlay",
      "data-glink-theme": resolvedTheme,
      onClick: (e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      },
      children: /* @__PURE__ */ jsxs2(
        "div",
        {
          ref: dialogRef,
          tabIndex: -1,
          className: cn("glink-dialog glink-claim-dialog", className),
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "Claim requests",
          children: [
            /* @__PURE__ */ jsxs2("div", { className: "glink-dialog-header", children: [
              /* @__PURE__ */ jsxs2("div", { className: "glink-dialog-title-row", children: [
                /* @__PURE__ */ jsx3(LinkIcon, { size: 15 }),
                /* @__PURE__ */ jsx3("h2", { className: "glink-dialog-title", children: "Claim requests" }),
                handoff?.email && /* @__PURE__ */ jsx3("span", { className: "glink-pill glink-pill-muted", children: handoff.email })
              ] }),
              /* @__PURE__ */ jsx3(
                "button",
                {
                  type: "button",
                  className: "glink-icon-btn",
                  onClick: () => onOpenChange(false),
                  "aria-label": "Close",
                  children: /* @__PURE__ */ jsx3(XIcon, { size: 15 })
                }
              )
            ] }),
            /* @__PURE__ */ jsx3("div", { className: "glink-dialog-body", children: loading ? /* @__PURE__ */ jsx3("div", { className: "glink-empty", children: "Loading verified requests\u2026" }) : result ? /* @__PURE__ */ jsxs2("div", { className: "glink-claim-done", children: [
              /* @__PURE__ */ jsx3("div", { className: "glink-claim-done-icon", children: /* @__PURE__ */ jsx3(CheckIcon, { size: 16 }) }),
              /* @__PURE__ */ jsxs2("div", { className: "glink-claim-done-text", children: [
                result.claimedCount > 0 && /* @__PURE__ */ jsxs2("span", { children: [
                  result.claimedCount,
                  " ",
                  result.claimedCount === 1 ? "request" : "requests",
                  " claimed"
                ] }),
                result.claimedCount > 0 && result.dismissedCount > 0 && " \xB7 ",
                result.dismissedCount > 0 && /* @__PURE__ */ jsxs2("span", { children: [
                  result.dismissedCount,
                  " dismissed"
                ] })
              ] })
            ] }) : error ? /* @__PURE__ */ jsx3("div", { className: "glink-alert glink-alert-error", role: "alert", children: error }) : requests.length === 0 ? /* @__PURE__ */ jsx3("div", { className: "glink-empty", children: "No unclaimed requests found." }) : /* @__PURE__ */ jsx3("ul", { className: "glink-claim-list", children: requests.map((req) => {
              const isSelected = selectedIds.has(req.id);
              const isDismissed = dismissedIds.has(req.id);
              return /* @__PURE__ */ jsxs2(
                "li",
                {
                  className: cn(
                    "glink-claim-row",
                    isDismissed && "glink-claim-row-dismissed"
                  ),
                  children: [
                    /* @__PURE__ */ jsxs2("label", { className: "glink-claim-check", children: [
                      /* @__PURE__ */ jsx3(
                        "input",
                        {
                          type: "checkbox",
                          checked: isSelected,
                          disabled: !glinkAccount || submitting,
                          onChange: () => toggleClaim(req.id)
                        }
                      ),
                      /* @__PURE__ */ jsxs2("span", { className: "glink-claim-item-body", children: [
                        /* @__PURE__ */ jsx3("span", { className: "glink-claim-item-title", children: req.title }),
                        /* @__PURE__ */ jsxs2("span", { className: "glink-claim-item-meta", children: [
                          req.category && /* @__PURE__ */ jsx3("span", { className: "glink-pill glink-pill-muted", children: req.category.name }),
                          req.sourceApp && /* @__PURE__ */ jsx3("span", { children: req.sourceApp }),
                          /* @__PURE__ */ jsx3("span", { children: formatRelativeDate(req.createdAt) })
                        ] })
                      ] })
                    ] }),
                    glinkAccount && /* @__PURE__ */ jsx3(
                      "button",
                      {
                        type: "button",
                        className: cn(
                          "glink-btn glink-btn-ghost glink-btn-xs",
                          isDismissed && "glink-btn-danger-ghost"
                        ),
                        onClick: () => toggleDismiss(req.id),
                        disabled: submitting,
                        children: isDismissed ? "Undo" : "Not mine"
                      }
                    )
                  ]
                },
                req.id
              );
            }) }) }),
            /* @__PURE__ */ jsxs2("div", { className: "glink-dialog-footer", children: [
              /* @__PURE__ */ jsx3("div", { className: "glink-footer-meta", children: glinkAccount ? `Connected as ${glinkAccount.username ? `@${glinkAccount.username}` : glinkAccount.email}` : "Not connected" }),
              /* @__PURE__ */ jsx3("div", { className: "glink-footer-actions", children: result ? /* @__PURE__ */ jsx3(
                "button",
                {
                  type: "button",
                  className: "glink-btn glink-btn-primary",
                  onClick: () => onOpenChange(false),
                  children: "Done"
                }
              ) : !glinkAccount ? /* @__PURE__ */ jsxs2(Fragment, { children: [
                handoff?.claimUrl && isAllowedRemoteUrl(handoff.claimUrl) && /* @__PURE__ */ jsxs2(
                  "a",
                  {
                    href: handoff.claimUrl,
                    target: "_blank",
                    rel: "noopener noreferrer",
                    referrerPolicy: "no-referrer",
                    className: "glink-btn glink-btn-secondary",
                    onClick: openExternalUrl ? (e) => {
                      e.preventDefault();
                      void Promise.resolve(
                        openExternalUrl(handoff.claimUrl)
                      ).catch(() => {
                      });
                    } : void 0,
                    children: [
                      "Claim on Glink",
                      /* @__PURE__ */ jsx3(ExternalLinkIcon, { size: 13 })
                    ]
                  }
                ),
                /* @__PURE__ */ jsx3(
                  "button",
                  {
                    type: "button",
                    className: "glink-btn glink-btn-primary",
                    onClick: handleConnectAndPreview,
                    disabled: connecting || loading,
                    children: connecting ? "Connecting\u2026" : "Sign in with Glink"
                  }
                )
              ] }) : /* @__PURE__ */ jsxs2(Fragment, { children: [
                /* @__PURE__ */ jsx3(
                  "button",
                  {
                    type: "button",
                    className: "glink-btn glink-btn-secondary",
                    onClick: () => onOpenChange(false),
                    children: "Cancel"
                  }
                ),
                /* @__PURE__ */ jsx3(
                  "button",
                  {
                    type: "button",
                    className: "glink-btn glink-btn-primary",
                    onClick: handleConfirm,
                    disabled: !canConfirm || submitting,
                    children: submitting ? "Confirming\u2026" : claimCount > 0 && dismissCount > 0 ? `Claim ${claimCount}, dismiss ${dismissCount}` : claimCount > 0 ? `Claim ${claimCount}` : dismissCount > 0 ? `Dismiss ${dismissCount}` : "Confirm"
                  }
                )
              ] }) })
            ] })
          ]
        }
      )
    }
  );
}

// src/react/GlinkDesktopAuthPanel.tsx
import { useEffect as useEffect4, useState as useState3 } from "react";
import { jsx as jsx4, jsxs as jsxs3 } from "react/jsx-runtime";
function GlinkDesktopAuthPanel({
  onAuthenticated
}) {
  const { startDesktopAuth, confirmDesktopAuth } = useGlinkAccount();
  const [email, setEmail] = useState3("");
  const [sentEmail, setSentEmail] = useState3(null);
  const [challengeId, setChallengeId] = useState3(null);
  const [otpCode, setOtpCode] = useState3("");
  const [sending, setSending] = useState3(false);
  const [verifying, setVerifying] = useState3(false);
  const [resendCooldown, setResendCooldown] = useState3(0);
  const [error, setError] = useState3(null);
  useEffect4(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => prev <= 1 ? 0 : prev - 1);
    }, 1e3);
    return () => clearInterval(timer);
  }, [resendCooldown]);
  const trimmedEmail = email.trim();
  const canSend = trimmedEmail.length > 3 && trimmedEmail.includes("@");
  const handleSendCode = async () => {
    if (!canSend || sending || resendCooldown > 0) return;
    setSending(true);
    setError(null);
    try {
      const res = await startDesktopAuth(trimmedEmail);
      setChallengeId(res.challengeId);
      setSentEmail(trimmedEmail);
      setResendCooldown(res.resendAfterSeconds || 60);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to send verification code."
      );
    } finally {
      setSending(false);
    }
  };
  const handleVerifyCode = async () => {
    if (!challengeId || !sentEmail || otpCode.length !== 6 || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      await confirmDesktopAuth({
        challengeId,
        email: sentEmail,
        code: otpCode
      });
      setChallengeId(null);
      setSentEmail(null);
      setOtpCode("");
      setResendCooldown(0);
      onAuthenticated?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Invalid verification code."
      );
    } finally {
      setVerifying(false);
    }
  };
  const handleEmailKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void handleSendCode();
    }
  };
  const handleOtpKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void handleVerifyCode();
    }
  };
  return /* @__PURE__ */ jsxs3(
    "div",
    {
      className: "glink-verify-box glink-desktop-auth",
      "data-testid": "glink-desktop-auth",
      children: [
        /* @__PURE__ */ jsx4("div", { className: "glink-verify-row", children: /* @__PURE__ */ jsx4("span", { className: "glink-verify-label", children: "Verify email" }) }),
        /* @__PURE__ */ jsxs3("div", { className: "glink-verify-input-row", children: [
          /* @__PURE__ */ jsx4(
            "input",
            {
              type: "email",
              autoComplete: "email",
              placeholder: "Email",
              "aria-label": "Email",
              className: "glink-input glink-desktop-email-input",
              value: email,
              disabled: sending || verifying,
              onChange: (e) => {
                const next = e.target.value;
                setEmail(next);
                if (sentEmail && next.trim() !== sentEmail) {
                  setChallengeId(null);
                  setSentEmail(null);
                  setOtpCode("");
                }
              },
              onKeyDown: handleEmailKeyDown
            }
          ),
          /* @__PURE__ */ jsx4(
            "button",
            {
              type: "button",
              className: "glink-btn glink-btn-secondary glink-btn-xs",
              onClick: handleSendCode,
              disabled: !canSend || sending || verifying || resendCooldown > 0,
              children: sending ? "Sending\u2026" : resendCooldown > 0 ? `Resend (${resendCooldown}s)` : challengeId ? "Resend code" : "Send code"
            }
          )
        ] }),
        challengeId && /* @__PURE__ */ jsxs3("div", { className: "glink-verify-input-row", children: [
          /* @__PURE__ */ jsx4(
            "input",
            {
              type: "text",
              inputMode: "numeric",
              autoComplete: "one-time-code",
              maxLength: 6,
              placeholder: "6-digit code",
              "aria-label": "Verification code",
              className: "glink-input glink-otp-input",
              value: otpCode,
              disabled: verifying,
              onChange: (e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6)),
              onKeyDown: handleOtpKeyDown
            }
          ),
          /* @__PURE__ */ jsx4(
            "button",
            {
              type: "button",
              className: "glink-btn glink-btn-primary glink-btn-xs",
              onClick: handleVerifyCode,
              disabled: otpCode.length !== 6 || verifying,
              children: verifying ? "Verifying\u2026" : "Verify"
            }
          )
        ] }),
        error && /* @__PURE__ */ jsx4("div", { className: "glink-field-error", role: "alert", children: error })
      ]
    }
  );
}

// src/react/GlinkReportDialog.tsx
import {
  useEffect as useEffect5,
  useMemo as useMemo2,
  useRef as useRef5,
  useState as useState5
} from "react";

// src/react/GlinkAttachmentPicker.tsx
import { useRef as useRef4, useState as useState4 } from "react";
import { jsx as jsx5, jsxs as jsxs4 } from "react/jsx-runtime";
var ACCEPT_ATTR = GLINK_ALLOWED_UPLOAD_TYPES.join(",");
function GlinkAttachmentPicker({
  uploads,
  onAddFiles,
  onRemove,
  disabled = false,
  compact = false,
  className
}) {
  const inputRef = useRef4(null);
  const [dragging, setDragging] = useState4(false);
  const handleInputChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddFiles(e.target.files);
      e.target.value = "";
    }
  };
  const handleDragOver = (e) => {
    e.preventDefault();
    if (!disabled) setDragging(true);
  };
  const handleDragLeave = (e) => {
    e.preventDefault();
    setDragging(false);
  };
  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };
  return /* @__PURE__ */ jsxs4("div", { className: cn("glink-attachments", className), children: [
    /* @__PURE__ */ jsx5(
      "input",
      {
        ref: inputRef,
        type: "file",
        multiple: true,
        accept: ACCEPT_ATTR,
        onChange: handleInputChange,
        disabled,
        className: "glink-sr-only",
        "aria-label": "Attach files"
      }
    ),
    compact ? /* @__PURE__ */ jsx5(
      "button",
      {
        type: "button",
        className: "glink-icon-btn",
        onClick: () => inputRef.current?.click(),
        disabled,
        "aria-label": "Attach image or video",
        title: "Attach image or video",
        children: /* @__PURE__ */ jsx5(PaperclipIcon, { size: 15 })
      }
    ) : /* @__PURE__ */ jsxs4(
      "div",
      {
        className: cn(
          "glink-dropzone",
          dragging && "glink-dropzone-active",
          disabled && "glink-disabled"
        ),
        onDragOver: handleDragOver,
        onDragLeave: handleDragLeave,
        onDrop: handleDrop,
        onClick: () => !disabled && inputRef.current?.click(),
        role: "button",
        tabIndex: disabled ? -1 : 0,
        onKeyDown: (e) => {
          if (!disabled && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            inputRef.current?.click();
          }
        },
        children: [
          /* @__PURE__ */ jsx5(PaperclipIcon, { size: 14 }),
          /* @__PURE__ */ jsx5("span", { children: "Drop or paste image / video" }),
          /* @__PURE__ */ jsx5("span", { className: "glink-dropzone-meta", children: "10 MB img \xB7 100 MB vid" })
        ]
      }
    ),
    uploads.length > 0 && /* @__PURE__ */ jsx5("div", { className: "glink-upload-list", children: uploads.map((item) => {
      const isImage = isGlinkImageMime(item.fileType);
      const isVideo = isGlinkVideoMime(item.fileType);
      const src = item.publicUrl ?? item.previewUrl;
      return /* @__PURE__ */ jsxs4(
        "div",
        {
          className: cn(
            "glink-upload-chip",
            item.status === "error" && "glink-upload-chip-error"
          ),
          children: [
            /* @__PURE__ */ jsx5("div", { className: "glink-upload-thumb", children: isImage && src ? /* @__PURE__ */ jsx5("img", { src, alt: item.fileName }) : isVideo ? /* @__PURE__ */ jsx5(VideoIcon, { size: 14 }) : /* @__PURE__ */ jsx5(PaperclipIcon, { size: 14 }) }),
            /* @__PURE__ */ jsxs4("div", { className: "glink-upload-info", children: [
              /* @__PURE__ */ jsx5("span", { className: "glink-upload-name", title: item.fileName, children: item.fileName }),
              item.status === "uploading" && /* @__PURE__ */ jsx5("div", { className: "glink-progress-track", "aria-label": "Uploading", children: /* @__PURE__ */ jsx5(
                "div",
                {
                  className: "glink-progress-fill",
                  style: {
                    width: `${Math.max(12, Math.round(item.progress * 100))}%`
                  }
                }
              ) }),
              item.status === "error" && item.error && /* @__PURE__ */ jsx5("span", { className: "glink-upload-error", children: item.error })
            ] }),
            /* @__PURE__ */ jsx5(
              "button",
              {
                type: "button",
                className: "glink-upload-remove",
                onClick: (e) => {
                  e.stopPropagation();
                  onRemove(item.localId);
                },
                "aria-label": `Remove ${item.fileName}`,
                children: /* @__PURE__ */ jsx5(XIcon, { size: 12 })
              }
            )
          ]
        },
        item.localId
      );
    }) })
  ] });
}

// src/react/GlinkReportDialog.tsx
import { jsx as jsx6, jsxs as jsxs5 } from "react/jsx-runtime";
var MAX_CONTENT_LENGTH = 5e4;
var MAX_DIAGNOSTICS_LENGTH = 16e3;
var DIAGNOSTICS_SECTION_PREFIX = "\n\n---\nDiagnostics:\n```text\n";
var DIAGNOSTICS_SECTION_SUFFIX = "\n```";
var UNSAFE_CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
function sanitizeDiagnosticsText(raw, maxLength) {
  if (maxLength <= 0) return "";
  const normalized = raw.replace(/\r\n?/g, "\n").replace(UNSAFE_CONTROL_CHAR_RE, "").replace(/```/g, "` ` `").trim();
  if (!normalized) return "";
  if (normalized.length <= maxLength) {
    return normalized;
  }
  const suffix = "\n\u2026[truncated]";
  if (maxLength <= suffix.length) {
    return normalized.slice(0, maxLength);
  }
  return `${normalized.slice(0, maxLength - suffix.length).trimEnd()}${suffix}`;
}
function appendDiagnosticsToContent(content, rawDiagnostics, maxTotalLength) {
  const overhead = DIAGNOSTICS_SECTION_PREFIX.length + DIAGNOSTICS_SECTION_SUFFIX.length;
  const available = Math.min(
    MAX_DIAGNOSTICS_LENGTH,
    maxTotalLength - content.length - overhead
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
var FALLBACK_CATEGORIES = [
  { id: "bug", name: "Bug" },
  { id: "feature", name: "Feature" },
  { id: "improvement", name: "Improvement" }
];
function GlinkReportDialog({
  open,
  onOpenChange,
  defaultCategory = "bug",
  collectMeta,
  diagnosticsProvider,
  defaultIncludeDiagnostics = false,
  onSubmitted,
  theme: themeProp,
  className
}) {
  const { theme: providerTheme, desktopMode } = useGlink();
  const {
    status,
    loading: statusLoading,
    error: statusError,
    refresh: refreshStatus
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
    confirmVerify
  } = useGlinkAccount();
  const {
    uploads,
    uploading,
    readyImageIds,
    error: uploadError,
    uploadFiles,
    removeUpload,
    clearUploads
  } = useGlinkUpload();
  const resolvedTheme = themeProp ?? providerTheme;
  const categories = useMemo2(
    () => status?.categories && status.categories.length > 0 ? status.categories : FALLBACK_CATEGORIES,
    [status?.categories]
  );
  const usingRealCategories = Boolean(
    status?.categories && status.categories.length > 0
  );
  const [categoryId, setCategoryId] = useState5(
    () => resolveCategoryId(categories, defaultCategory)
  );
  const [title, setTitle] = useState5("");
  const [content, setContent] = useState5("");
  const [includeDiagnostics, setIncludeDiagnostics] = useState5(
    defaultIncludeDiagnostics
  );
  const [collectingDiagnostics, setCollectingDiagnostics] = useState5(false);
  const [error, setError] = useState5(null);
  const [challengeId, setChallengeId] = useState5(null);
  const [otpCode, setOtpCode] = useState5("");
  const [sendingCode, setSendingCode] = useState5(false);
  const [verifyingCode, setVerifyingCode] = useState5(false);
  const [resendCooldown, setResendCooldown] = useState5(0);
  const [verifyError, setVerifyError] = useState5(null);
  const dialogRef = useRef5(null);
  const titleInputRef = useRef5(null);
  const mountedRef = useRef5(true);
  useEffect5(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const showDesktopAuth = desktopMode && needsDesktopAuth;
  const needsVerification = !showDesktopAuth && Boolean(status && !emailVerified && !glinkAccount);
  const authBlocked = showDesktopAuth || needsVerification;
  useDialogFocus(open, dialogRef, {
    trapFocus: true,
    initialFocusRef: titleInputRef
  });
  useEffect5(() => {
    if (!open) {
      clearUploads();
      setChallengeId(null);
      setOtpCode("");
      setResendCooldown(0);
      setVerifyError(null);
      setError(null);
      setIncludeDiagnostics(defaultIncludeDiagnostics);
      setCollectingDiagnostics(false);
      return;
    }
    checkEmailProofExpiry();
    setCategoryId(resolveCategoryId(categories, defaultCategory));
    setIncludeDiagnostics(defaultIncludeDiagnostics);
    setError(null);
    setVerifyError(null);
    if (desktopMode && !status && !statusLoading && !statusError) {
      void refreshStatus().catch(() => {
      });
    }
  }, [
    open,
    defaultCategory,
    defaultIncludeDiagnostics,
    categories,
    clearUploads,
    checkEmailProofExpiry,
    desktopMode,
    status,
    statusLoading,
    statusError,
    refreshStatus
  ]);
  useEffect5(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => prev <= 1 ? 0 : prev - 1);
    }, 1e3);
    return () => clearInterval(timer);
  }, [resendCooldown]);
  useEffect5(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);
  if (!open) return null;
  const handleSendCode = async () => {
    setSendingCode(true);
    setVerifyError(null);
    try {
      const res = await startVerify();
      setChallengeId(res.challengeId);
      setResendCooldown(res.resendAfterSeconds || 60);
    } catch (err) {
      setVerifyError(
        err instanceof Error ? err.message : "Failed to send verification code."
      );
    } finally {
      setSendingCode(false);
    }
  };
  const handleVerifyCode = async () => {
    if (!challengeId || otpCode.length !== 6) return;
    setVerifyingCode(true);
    setVerifyError(null);
    try {
      await confirmVerify(challengeId, otpCode);
      setChallengeId(null);
      setOtpCode("");
    } catch (err) {
      setVerifyError(
        err instanceof Error ? err.message : "Invalid verification code."
      );
    } finally {
      setVerifyingCode(false);
    }
  };
  const handlePaste = (e) => {
    if (authBlocked || submitting) return;
    const pastedFiles = [];
    if (e.clipboardData?.items) {
      for (const item of Array.from(e.clipboardData.items)) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
    } else if (e.clipboardData?.files?.length) {
      pastedFiles.push(...Array.from(e.clipboardData.files));
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void uploadFiles(pastedFiles);
    }
  };
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (checkEmailProofExpiry()) return;
    if (authBlocked || submitting || collectingDiagnostics || uploading) return;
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
    if (trimmedContent.length > MAX_CONTENT_LENGTH) {
      setError(`Details must be ${MAX_CONTENT_LENGTH.toLocaleString()} characters or fewer.`);
      return;
    }
    setError(null);
    try {
      let finalContent = trimmedContent;
      if (diagnosticsProvider && includeDiagnostics) {
        setCollectingDiagnostics(true);
        try {
          const rawDiagnostics = await Promise.resolve().then(
            () => diagnosticsProvider()
          );
          if (typeof rawDiagnostics === "string" && rawDiagnostics.trim()) {
            finalContent = appendDiagnosticsToContent(
              trimmedContent,
              rawDiagnostics,
              MAX_CONTENT_LENGTH
            );
          }
        } catch {
        } finally {
          if (mountedRef.current) {
            setCollectingDiagnostics(false);
          }
        }
      }
      const meta = collectMeta ? collectMeta() : void 0;
      const created = await createRequest({
        title: trimmedTitle,
        content: finalContent,
        categoryId: usingRealCategories ? categoryId : void 0,
        imageIds: readyImageIds.length > 0 ? readyImageIds : void 0,
        meta,
        emailProof: emailProof ?? void 0
      });
      if (mountedRef.current) {
        setTitle("");
        setContent("");
        clearUploads();
      }
      onSubmitted?.(created);
      onOpenChange(false);
    } catch (err) {
      if (mountedRef.current) {
        setError(
          err instanceof Error ? err.message : "Failed to submit request."
        );
      }
    }
  };
  return /* @__PURE__ */ jsx6(
    "div",
    {
      className: "glink-overlay",
      "data-glink-theme": resolvedTheme,
      onClick: (e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      },
      children: /* @__PURE__ */ jsxs5(
        "div",
        {
          ref: dialogRef,
          tabIndex: -1,
          className: cn("glink-dialog glink-report-dialog", className),
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "New report",
          children: [
            /* @__PURE__ */ jsxs5("div", { className: "glink-dialog-header", children: [
              /* @__PURE__ */ jsx6(
                "div",
                {
                  className: "glink-segmented",
                  role: "radiogroup",
                  "aria-label": "Category",
                  children: categories.map((cat) => {
                    const active = categoryId === cat.id;
                    return /* @__PURE__ */ jsx6(
                      "button",
                      {
                        type: "button",
                        role: "radio",
                        "aria-checked": active,
                        className: cn(
                          "glink-segmented-btn",
                          active && "glink-segmented-btn-active"
                        ),
                        onClick: () => setCategoryId(cat.id),
                        children: cat.name
                      },
                      cat.id
                    );
                  })
                }
              ),
              /* @__PURE__ */ jsx6(
                "button",
                {
                  type: "button",
                  className: "glink-icon-btn",
                  onClick: () => onOpenChange(false),
                  "aria-label": "Close",
                  children: /* @__PURE__ */ jsx6(XIcon, { size: 15 })
                }
              )
            ] }),
            /* @__PURE__ */ jsxs5("form", { onSubmit: handleSubmit, children: [
              /* @__PURE__ */ jsxs5("div", { className: "glink-dialog-body", children: [
                showDesktopAuth && /* @__PURE__ */ jsx6(
                  GlinkDesktopAuthPanel,
                  {
                    onAuthenticated: () => {
                      setError(null);
                    }
                  }
                ),
                needsVerification && /* @__PURE__ */ jsxs5("div", { className: "glink-verify-box", "data-testid": "glink-verify-step", children: [
                  /* @__PURE__ */ jsxs5("div", { className: "glink-verify-row", children: [
                    /* @__PURE__ */ jsxs5("span", { className: "glink-verify-label", children: [
                      "Verify ",
                      reportingEmail ?? "email"
                    ] }),
                    /* @__PURE__ */ jsx6(
                      "button",
                      {
                        type: "button",
                        className: "glink-btn glink-btn-secondary glink-btn-xs",
                        onClick: handleSendCode,
                        disabled: sendingCode || resendCooldown > 0,
                        children: sendingCode ? "Sending\u2026" : resendCooldown > 0 ? `Resend (${resendCooldown}s)` : challengeId ? "Resend code" : "Send code"
                      }
                    )
                  ] }),
                  challengeId && /* @__PURE__ */ jsxs5("div", { className: "glink-verify-input-row", children: [
                    /* @__PURE__ */ jsx6(
                      "input",
                      {
                        type: "text",
                        inputMode: "numeric",
                        autoComplete: "one-time-code",
                        maxLength: 6,
                        placeholder: "6-digit code",
                        "aria-label": "Verification code",
                        className: "glink-input glink-otp-input",
                        value: otpCode,
                        onChange: (e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                    ),
                    /* @__PURE__ */ jsx6(
                      "button",
                      {
                        type: "button",
                        className: "glink-btn glink-btn-primary glink-btn-xs",
                        onClick: handleVerifyCode,
                        disabled: otpCode.length !== 6 || verifyingCode,
                        children: verifyingCode ? "Verifying\u2026" : "Verify"
                      }
                    )
                  ] }),
                  verifyError && /* @__PURE__ */ jsx6("div", { className: "glink-field-error", role: "alert", children: verifyError })
                ] }),
                /* @__PURE__ */ jsxs5("div", { className: "glink-field", children: [
                  /* @__PURE__ */ jsx6("label", { className: "glink-sr-only", htmlFor: "glink-report-title", children: "Title" }),
                  /* @__PURE__ */ jsx6(
                    "input",
                    {
                      ref: titleInputRef,
                      id: "glink-report-title",
                      type: "text",
                      className: "glink-input glink-title-input",
                      placeholder: "Summary",
                      value: title,
                      onChange: (e) => setTitle(e.target.value),
                      disabled: submitting,
                      required: true
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxs5("div", { className: "glink-field", children: [
                  /* @__PURE__ */ jsx6("label", { className: "glink-sr-only", htmlFor: "glink-report-content", children: "Description" }),
                  /* @__PURE__ */ jsx6(
                    "textarea",
                    {
                      id: "glink-report-content",
                      className: "glink-textarea",
                      rows: 4,
                      placeholder: "Details (paste screenshot anytime)",
                      value: content,
                      onChange: (e) => setContent(e.target.value),
                      onPaste: handlePaste,
                      disabled: submitting,
                      required: true
                    }
                  )
                ] }),
                /* @__PURE__ */ jsx6(
                  GlinkAttachmentPicker,
                  {
                    uploads,
                    onAddFiles: (files) => void uploadFiles(files),
                    onRemove: removeUpload,
                    disabled: submitting || collectingDiagnostics || authBlocked
                  }
                ),
                diagnosticsProvider && /* @__PURE__ */ jsxs5("label", { className: "glink-diagnostics-toggle", children: [
                  /* @__PURE__ */ jsx6(
                    "input",
                    {
                      type: "checkbox",
                      checked: includeDiagnostics,
                      onChange: (e) => setIncludeDiagnostics(e.target.checked),
                      disabled: submitting || collectingDiagnostics || authBlocked
                    }
                  ),
                  /* @__PURE__ */ jsx6("span", { children: "Include diagnostics" })
                ] }),
                (error || uploadError) && /* @__PURE__ */ jsx6("div", { className: "glink-alert glink-alert-error", role: "alert", children: error ?? uploadError })
              ] }),
              /* @__PURE__ */ jsxs5("div", { className: "glink-dialog-footer", children: [
                /* @__PURE__ */ jsx6("div", { className: "glink-footer-meta", children: glinkAccount ? `@${glinkAccount.username ?? glinkAccount.email}` : reportingEmail ?? "" }),
                /* @__PURE__ */ jsxs5("div", { className: "glink-footer-actions", children: [
                  /* @__PURE__ */ jsx6(
                    "button",
                    {
                      type: "button",
                      className: "glink-btn glink-btn-secondary",
                      onClick: () => onOpenChange(false),
                      children: "Cancel"
                    }
                  ),
                  /* @__PURE__ */ jsx6(
                    "button",
                    {
                      type: "submit",
                      className: "glink-btn glink-btn-primary",
                      disabled: authBlocked || submitting || collectingDiagnostics || uploading || !title.trim() || !content.trim(),
                      children: collectingDiagnostics ? "Collecting diagnostics\u2026" : submitting ? "Submitting\u2026" : uploading ? "Uploading\u2026" : "Submit"
                    }
                  )
                ] })
              ] })
            ] })
          ]
        }
      )
    }
  );
}

// src/react/GlinkThreadView.tsx
import {
  useMemo as useMemo3,
  useState as useState6
} from "react";
import { Fragment as Fragment2, jsx as jsx7, jsxs as jsxs6 } from "react/jsx-runtime";
function AttachmentGrid({
  images,
  openExternalUrl
}) {
  const safeImages = (images ?? []).filter((att) => isSafeMediaOrLinkUrl(att.url));
  if (safeImages.length === 0) return null;
  return /* @__PURE__ */ jsx7("div", { className: "glink-media-grid", children: safeImages.map(
    (att) => isGlinkVideoMime(att.mimeType) ? /* @__PURE__ */ jsx7(
      "video",
      {
        src: att.url,
        controls: true,
        playsInline: true,
        preload: "metadata",
        className: "glink-media-video"
      },
      att.id
    ) : /* @__PURE__ */ jsx7(
      "a",
      {
        href: att.url,
        target: "_blank",
        rel: "noopener noreferrer",
        referrerPolicy: "no-referrer",
        className: "glink-media-link",
        onClick: openExternalUrl && isAllowedRemoteUrl(att.url) ? (e) => {
          e.preventDefault();
          void Promise.resolve(openExternalUrl(att.url)).catch(
            () => {
            }
          );
        } : void 0,
        children: /* @__PURE__ */ jsx7(
          "img",
          {
            src: att.url,
            alt: att.fileName ?? "Attachment",
            referrerPolicy: "no-referrer",
            className: "glink-media-img",
            loading: "lazy"
          }
        )
      },
      att.id
    )
  ) });
}
function GlinkThreadView({
  requestId,
  onBack,
  className
}) {
  const { openExternalUrl } = useGlink();
  const {
    thread,
    loading,
    submitting,
    error,
    addComment,
    close,
    reopen,
    markRead,
    markUnread
  } = useGlinkThread(requestId);
  const {
    uploads,
    uploading,
    readyImageIds,
    error: uploadError,
    uploadFiles,
    removeUpload,
    clearUploads
  } = useGlinkUpload();
  const [replyText, setReplyText] = useState6("");
  const [actionError, setActionError] = useState6(null);
  const [togglingState, setTogglingState] = useState6(false);
  const timeline = useMemo3(() => {
    if (!thread) return [];
    const items = [
      ...thread.events.map((ev) => ({
        kind: "event",
        id: ev.id,
        createdAt: ev.createdAt,
        event: ev.event,
        byOwner: ev.byOwner
      })),
      ...thread.comments.map((cmt) => ({
        kind: "comment",
        id: cmt.id,
        createdAt: cmt.createdAt,
        text: cmt.text,
        authorKind: cmt.author.kind,
        authorName: cmt.author.kind === "owner" ? cmt.author.name || "Team" : cmt.author.name || "You",
        images: cmt.images
      }))
    ];
    items.sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    return items;
  }, [thread]);
  const handlePaste = (e) => {
    const pastedFiles = [];
    if (e.clipboardData?.items) {
      for (const item of Array.from(e.clipboardData.items)) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
    } else if (e.clipboardData?.files?.length) {
      pastedFiles.push(...Array.from(e.clipboardData.files));
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void uploadFiles(pastedFiles);
    }
  };
  const submitReply = async () => {
    const trimmed = replyText.trim();
    if (!trimmed || submitting || uploading) return;
    setActionError(null);
    try {
      await addComment({
        text: trimmed,
        imageIds: readyImageIds.length > 0 ? readyImageIds : void 0
      });
      setReplyText("");
      clearUploads();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to send reply.");
    }
  };
  const handleSubmit = (e) => {
    e.preventDefault();
    void submitReply();
  };
  const handleKeyDown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void submitReply();
    }
  };
  const handleToggleClosed = async () => {
    if (!thread || togglingState) return;
    setTogglingState(true);
    setActionError(null);
    try {
      if (thread.closed) {
        await reopen();
      } else {
        await close();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update request.");
    } finally {
      setTogglingState(false);
    }
  };
  const handleToggleRead = async () => {
    if (!thread) return;
    setActionError(null);
    try {
      if (thread.unread) {
        await markRead();
      } else {
        await markUnread();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update read state.");
    }
  };
  if (loading && !thread) {
    return /* @__PURE__ */ jsxs6("div", { className: cn("glink-thread", className), children: [
      /* @__PURE__ */ jsx7("div", { className: "glink-thread-toolbar", children: onBack && /* @__PURE__ */ jsxs6(
        "button",
        {
          type: "button",
          className: "glink-btn glink-btn-ghost glink-btn-xs",
          onClick: onBack,
          children: [
            /* @__PURE__ */ jsx7(ArrowLeftIcon, { size: 14 }),
            "Back"
          ]
        }
      ) }),
      /* @__PURE__ */ jsx7("div", { className: "glink-empty", children: "Loading thread\u2026" })
    ] });
  }
  if (error && !thread) {
    return /* @__PURE__ */ jsxs6("div", { className: cn("glink-thread", className), children: [
      /* @__PURE__ */ jsx7("div", { className: "glink-thread-toolbar", children: onBack && /* @__PURE__ */ jsxs6(
        "button",
        {
          type: "button",
          className: "glink-btn glink-btn-ghost glink-btn-xs",
          onClick: onBack,
          children: [
            /* @__PURE__ */ jsx7(ArrowLeftIcon, { size: 14 }),
            "Back"
          ]
        }
      ) }),
      /* @__PURE__ */ jsx7("div", { className: "glink-alert glink-alert-error", children: error.message })
    ] });
  }
  if (!thread) return null;
  return /* @__PURE__ */ jsxs6("div", { className: cn("glink-thread", className), children: [
    /* @__PURE__ */ jsxs6("div", { className: "glink-thread-toolbar", children: [
      /* @__PURE__ */ jsxs6("div", { className: "glink-thread-toolbar-left", children: [
        onBack && /* @__PURE__ */ jsxs6(
          "button",
          {
            type: "button",
            className: "glink-btn glink-btn-ghost glink-btn-xs",
            onClick: onBack,
            children: [
              /* @__PURE__ */ jsx7(ArrowLeftIcon, { size: 14 }),
              "Back"
            ]
          }
        ),
        /* @__PURE__ */ jsxs6("span", { className: "glink-status-badge", children: [
          /* @__PURE__ */ jsx7(
            "span",
            {
              className: "glink-status-dot",
              style: thread.statusColor ? { backgroundColor: thread.statusColor } : void 0
            }
          ),
          thread.statusLabel
        ] })
      ] }),
      /* @__PURE__ */ jsxs6("div", { className: "glink-thread-toolbar-right", children: [
        /* @__PURE__ */ jsxs6(
          "button",
          {
            type: "button",
            className: "glink-btn glink-btn-ghost glink-btn-xs",
            onClick: handleToggleRead,
            children: [
              /* @__PURE__ */ jsx7(CheckIcon, { size: 13 }),
              thread.unread ? "Mark read" : "Mark unread"
            ]
          }
        ),
        /* @__PURE__ */ jsx7(
          "button",
          {
            type: "button",
            className: "glink-btn glink-btn-secondary glink-btn-xs",
            onClick: handleToggleClosed,
            disabled: togglingState,
            children: thread.closed ? /* @__PURE__ */ jsxs6(Fragment2, { children: [
              /* @__PURE__ */ jsx7(RotateCcwIcon, { size: 12 }),
              "Reopen"
            ] }) : "Close"
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs6("div", { className: "glink-thread-scroll", children: [
      /* @__PURE__ */ jsxs6("div", { className: "glink-thread-op", children: [
        /* @__PURE__ */ jsx7("h3", { className: "glink-thread-title", children: thread.title }),
        /* @__PURE__ */ jsxs6("div", { className: "glink-thread-meta", children: [
          thread.category && /* @__PURE__ */ jsx7("span", { className: "glink-pill glink-pill-muted", children: thread.category.name }),
          /* @__PURE__ */ jsx7("span", { children: formatRelativeDate(thread.createdAt) })
        ] }),
        thread.content && /* @__PURE__ */ jsx7("p", { className: "glink-thread-content", children: thread.content }),
        /* @__PURE__ */ jsx7(
          AttachmentGrid,
          {
            images: thread.images,
            openExternalUrl
          }
        )
      ] }),
      timeline.length > 0 && /* @__PURE__ */ jsx7("div", { className: "glink-thread-timeline", children: timeline.map(
        (item) => item.kind === "event" ? /* @__PURE__ */ jsxs6("div", { className: "glink-thread-event", children: [
          /* @__PURE__ */ jsx7("span", { className: "glink-thread-event-label", children: item.event }),
          /* @__PURE__ */ jsx7("span", { className: "glink-thread-event-time", children: formatRelativeDate(item.createdAt) })
        ] }, item.id) : /* @__PURE__ */ jsxs6(
          "div",
          {
            className: cn(
              "glink-comment",
              item.authorKind === "owner" && "glink-comment-owner"
            ),
            children: [
              /* @__PURE__ */ jsxs6("div", { className: "glink-comment-header", children: [
                /* @__PURE__ */ jsx7("span", { className: "glink-comment-author", children: item.authorName }),
                item.authorKind === "owner" && /* @__PURE__ */ jsx7("span", { className: "glink-pill glink-pill-accent", children: "Owner" }),
                /* @__PURE__ */ jsx7("span", { className: "glink-comment-time", children: formatRelativeDate(item.createdAt) })
              ] }),
              /* @__PURE__ */ jsx7("p", { className: "glink-comment-text", children: item.text }),
              /* @__PURE__ */ jsx7(
                AttachmentGrid,
                {
                  images: item.images,
                  openExternalUrl
                }
              )
            ]
          },
          item.id
        )
      ) })
    ] }),
    (actionError || uploadError) && /* @__PURE__ */ jsx7("div", { className: "glink-alert glink-alert-error", role: "alert", children: actionError ?? uploadError }),
    /* @__PURE__ */ jsxs6("form", { className: "glink-reply-form", onSubmit: handleSubmit, children: [
      /* @__PURE__ */ jsx7(
        "textarea",
        {
          className: "glink-textarea glink-reply-input",
          rows: 2,
          placeholder: "Write a reply\u2026",
          value: replyText,
          onChange: (e) => setReplyText(e.target.value),
          onPaste: handlePaste,
          onKeyDown: handleKeyDown,
          disabled: submitting
        }
      ),
      /* @__PURE__ */ jsxs6("div", { className: "glink-reply-actions", children: [
        /* @__PURE__ */ jsx7(
          GlinkAttachmentPicker,
          {
            uploads,
            onAddFiles: (files) => void uploadFiles(files),
            onRemove: removeUpload,
            disabled: submitting,
            compact: true
          }
        ),
        /* @__PURE__ */ jsxs6(
          "button",
          {
            type: "submit",
            className: "glink-btn glink-btn-primary glink-btn-xs",
            disabled: !replyText.trim() || submitting || uploading,
            children: [
              /* @__PURE__ */ jsx7(SendIcon, { size: 12 }),
              submitting ? "Sending\u2026" : "Reply"
            ]
          }
        )
      ] })
    ] })
  ] });
}

// src/react/GlinkNotificationBell.tsx
import { Fragment as Fragment3, jsx as jsx8, jsxs as jsxs7 } from "react/jsx-runtime";
function GlinkNotificationBell({
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  defaultTab = "changelogs",
  activeTab: controlledTab,
  onTabChange,
  onOpenReport,
  collectMeta,
  diagnosticsProvider,
  defaultIncludeDiagnostics,
  align = "right",
  theme: themeProp,
  className,
  buttonClassName,
  popoverClassName
}) {
  const {
    theme: providerTheme,
    autoFetch,
    desktopMode,
    openExternalUrl
  } = useGlink();
  const {
    status,
    loading: statusLoading,
    error: statusError,
    refresh: refreshStatus
  } = useGlinkStatus();
  const { totalUnread, unreadChangelogs, unreadRequests, badgeText } = useGlinkBell();
  const {
    changelogs,
    loaded: changelogsLoaded,
    loading: changelogsLoading,
    error: changelogsError,
    refresh: refreshChangelogs,
    markSeen: markChangelogsSeen,
    markRead: markChangelogsRead,
    markUnread: markChangelogsUnread,
    markAllRead: markAllChangelogsRead
  } = useGlinkChangelogs();
  const {
    requests,
    loaded: requestsLoaded,
    loading: requestsLoading,
    error: requestsError,
    refresh: refreshRequests,
    markRead: markRequestRead,
    markUnread: markRequestUnread
  } = useGlinkRequests();
  const {
    glinkAccount,
    reportingEmail,
    needsDesktopAuth,
    hasDesktopSession,
    connect,
    disconnect,
    signOutDesktop
  } = useGlinkAccount();
  const resolvedTheme = themeProp ?? providerTheme;
  const [uncontrolledOpen, setUncontrolledOpen] = useState7(defaultOpen);
  const isOpen = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next) => {
    if (controlledOpen === void 0) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const [uncontrolledTab, setUncontrolledTab] = useState7(defaultTab);
  const tab = controlledTab ?? uncontrolledTab;
  const setTab = (next) => {
    if (controlledTab === void 0) setUncontrolledTab(next);
    onTabChange?.(next);
  };
  const [selectedRequestId, setSelectedRequestId] = useState7(
    null
  );
  const [internalReportOpen, setInternalReportOpen] = useState7(false);
  const [claimOpen, setClaimOpen] = useState7(false);
  const [connecting, setConnecting] = useState7(false);
  const [disconnecting, setDisconnecting] = useState7(false);
  const [signingOutDesktop, setSigningOutDesktop] = useState7(false);
  const [accountError, setAccountError] = useState7(null);
  const rootRef = useRef6(null);
  const triggerRef = useRef6(null);
  const popoverRef = useRef6(null);
  const seenSentOnOpenRef = useRef6(false);
  const isDisabled = Boolean(status && !status.enabled);
  const showDesktopAuth = desktopMode && needsDesktopAuth;
  const showReportButton = !showDesktopAuth && (!status || status.canReport);
  useDialogFocus(isOpen && !isDisabled, popoverRef, {
    trapFocus: true,
    returnFocusRef: triggerRef,
    paused: internalReportOpen || claimOpen
  });
  useEffect6(() => {
    if (!isOpen || isDisabled) return;
    const handlePointerDown = (e) => {
      if (internalReportOpen || claimOpen) return;
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (internalReportOpen || claimOpen) return;
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, internalReportOpen, claimOpen]);
  useEffect6(() => {
    if (!isOpen) {
      seenSentOnOpenRef.current = false;
      setSelectedRequestId(null);
      setAccountError(null);
    }
  }, [isOpen]);
  useEffect6(() => {
    if (!isOpen || isDisabled) return;
    if (!status) {
      if (!autoFetch && !statusLoading && !statusError) {
        void refreshStatus().catch(() => {
        });
      }
      return;
    }
    if (tab === "changelogs") {
      if (!changelogsLoaded) {
        void refreshChangelogs().then((items) => {
          if (!seenSentOnOpenRef.current) {
            seenSentOnOpenRef.current = true;
            const unseenIds = items.filter((c) => !c.seen).map((c) => c.id);
            if (unseenIds.length > 0) {
              void markChangelogsSeen(unseenIds).catch(() => {
              });
            }
          }
        }).catch(() => {
        });
      } else if (!seenSentOnOpenRef.current) {
        seenSentOnOpenRef.current = true;
        const unseenIds = changelogs.filter((c) => !c.seen).map((c) => c.id);
        if (unseenIds.length > 0) {
          void markChangelogsSeen(unseenIds).catch(() => {
          });
        }
      }
    } else if (tab === "requests" && !requestsLoaded) {
      void refreshRequests().catch(() => {
      });
    }
  }, [
    isOpen,
    isDisabled,
    status,
    autoFetch,
    statusLoading,
    statusError,
    refreshStatus,
    tab,
    changelogsLoaded,
    requestsLoaded,
    changelogs,
    refreshChangelogs,
    markChangelogsSeen,
    refreshRequests
  ]);
  const handleOpenReport = () => {
    if (onOpenReport) {
      onOpenReport();
    } else {
      setInternalReportOpen(true);
    }
  };
  const handleConnect = async () => {
    setConnecting(true);
    setAccountError(null);
    try {
      const res = await connect();
      if (!res.ok && res.error) {
        setAccountError(res.error);
      }
    } catch (err) {
      setAccountError(
        err instanceof Error ? err.message : "Failed to connect Glink account."
      );
    } finally {
      setConnecting(false);
    }
  };
  const handleDisconnect = async () => {
    setDisconnecting(true);
    setAccountError(null);
    try {
      await disconnect();
    } catch (err) {
      setAccountError(
        err instanceof Error ? err.message : "Failed to disconnect Glink account."
      );
    } finally {
      setDisconnecting(false);
    }
  };
  const handleSignOutDesktop = async () => {
    setSigningOutDesktop(true);
    setAccountError(null);
    try {
      await signOutDesktop();
      setSelectedRequestId(null);
    } catch (err) {
      setAccountError(
        err instanceof Error ? err.message : "Failed to sign out."
      );
    } finally {
      setSigningOutDesktop(false);
    }
  };
  if (isDisabled) {
    return null;
  }
  return /* @__PURE__ */ jsxs7(
    "div",
    {
      ref: rootRef,
      className: cn("glink-bell-root", className),
      "data-glink-theme": resolvedTheme,
      children: [
        /* @__PURE__ */ jsxs7(
          "button",
          {
            ref: triggerRef,
            type: "button",
            className: cn("glink-bell-trigger", buttonClassName),
            onClick: () => setOpen(!isOpen),
            "aria-label": totalUnread > 0 ? `Notifications (${totalUnread} unread)` : "Notifications",
            "aria-expanded": isOpen,
            "aria-haspopup": "dialog",
            children: [
              /* @__PURE__ */ jsx8(BellIcon, { size: 17 }),
              badgeText && /* @__PURE__ */ jsx8("span", { className: "glink-bell-badge", "data-testid": "glink-bell-badge", children: badgeText })
            ]
          }
        ),
        isOpen && /* @__PURE__ */ jsxs7(
          "div",
          {
            ref: popoverRef,
            tabIndex: -1,
            className: cn(
              "glink-popover",
              align === "left" ? "glink-popover-left" : "glink-popover-right",
              popoverClassName
            ),
            role: "dialog",
            "aria-label": "Glink notifications",
            children: [
              /* @__PURE__ */ jsxs7("div", { className: "glink-popover-header", children: [
                /* @__PURE__ */ jsxs7("div", { className: "glink-tabs", role: "tablist", children: [
                  /* @__PURE__ */ jsxs7(
                    "button",
                    {
                      type: "button",
                      role: "tab",
                      "aria-selected": tab === "changelogs",
                      className: cn(
                        "glink-tab",
                        tab === "changelogs" && "glink-tab-active"
                      ),
                      onClick: () => {
                        setTab("changelogs");
                        setSelectedRequestId(null);
                      },
                      children: [
                        /* @__PURE__ */ jsx8("span", { children: "What's new" }),
                        unreadChangelogs > 0 && /* @__PURE__ */ jsx8("span", { className: "glink-tab-count", children: unreadChangelogs })
                      ]
                    }
                  ),
                  /* @__PURE__ */ jsxs7(
                    "button",
                    {
                      type: "button",
                      role: "tab",
                      "aria-selected": tab === "requests",
                      className: cn(
                        "glink-tab",
                        tab === "requests" && "glink-tab-active"
                      ),
                      onClick: () => setTab("requests"),
                      children: [
                        /* @__PURE__ */ jsx8("span", { children: "Requests" }),
                        unreadRequests > 0 && /* @__PURE__ */ jsx8("span", { className: "glink-tab-count", children: unreadRequests })
                      ]
                    }
                  )
                ] }),
                showReportButton && /* @__PURE__ */ jsxs7(
                  "button",
                  {
                    type: "button",
                    className: "glink-btn glink-btn-secondary glink-btn-xs",
                    onClick: handleOpenReport,
                    children: [
                      /* @__PURE__ */ jsx8(PlusIcon, { size: 13 }),
                      "Report"
                    ]
                  }
                )
              ] }),
              /* @__PURE__ */ jsx8("div", { className: "glink-popover-body", children: showDesktopAuth ? /* @__PURE__ */ jsx8("div", { className: "glink-desktop-auth-pane", children: /* @__PURE__ */ jsx8(
                GlinkDesktopAuthPanel,
                {
                  onAuthenticated: () => {
                    seenSentOnOpenRef.current = false;
                  }
                }
              ) }) : tab === "changelogs" ? /* @__PURE__ */ jsxs7("div", { className: "glink-changelog-pane", children: [
                unreadChangelogs > 0 && /* @__PURE__ */ jsxs7("div", { className: "glink-pane-bar", children: [
                  /* @__PURE__ */ jsxs7("span", { className: "glink-pane-count", children: [
                    unreadChangelogs,
                    " unread"
                  ] }),
                  /* @__PURE__ */ jsxs7(
                    "button",
                    {
                      type: "button",
                      className: "glink-btn glink-btn-ghost glink-btn-xs",
                      onClick: () => void markAllChangelogsRead().catch(() => {
                      }),
                      children: [
                        /* @__PURE__ */ jsx8(CheckCheckIcon, { size: 13 }),
                        "Mark all read"
                      ]
                    }
                  )
                ] }),
                changelogsLoading && changelogs.length === 0 ? /* @__PURE__ */ jsx8("div", { className: "glink-empty", children: "Loading updates\u2026" }) : changelogsError && changelogs.length === 0 ? /* @__PURE__ */ jsx8("div", { className: "glink-alert glink-alert-error", children: changelogsError.message }) : changelogs.length === 0 ? /* @__PURE__ */ jsx8("div", { className: "glink-empty", children: "No updates yet." }) : /* @__PURE__ */ jsx8("ul", { className: "glink-changelog-list", children: changelogs.map((item) => /* @__PURE__ */ jsxs7(
                  "li",
                  {
                    className: cn(
                      "glink-changelog-card",
                      !item.read && "glink-changelog-card-unread"
                    ),
                    children: [
                      /* @__PURE__ */ jsxs7("div", { className: "glink-changelog-top", children: [
                        /* @__PURE__ */ jsxs7("div", { className: "glink-changelog-meta", children: [
                          !item.read && /* @__PURE__ */ jsx8(
                            "span",
                            {
                              className: "glink-unread-dot",
                              "aria-label": "Unread"
                            }
                          ),
                          item.version && /* @__PURE__ */ jsxs7("span", { className: "glink-pill glink-pill-version", children: [
                            "v",
                            item.version.replace(/^v/i, "")
                          ] }),
                          /* @__PURE__ */ jsx8("span", { className: "glink-date", children: formatRelativeDate(item.publishedAt) })
                        ] }),
                        /* @__PURE__ */ jsxs7(
                          "button",
                          {
                            type: "button",
                            className: "glink-btn glink-btn-ghost glink-btn-xs",
                            onClick: () => {
                              if (item.read) {
                                void markChangelogsUnread([item.id]).catch(
                                  () => {
                                  }
                                );
                              } else {
                                void markChangelogsRead([item.id]).catch(
                                  () => {
                                  }
                                );
                              }
                            },
                            children: [
                              /* @__PURE__ */ jsx8(CheckIcon, { size: 12 }),
                              item.read ? "Mark unread" : "Mark read"
                            ]
                          }
                        )
                      ] }),
                      isSafeMediaOrLinkUrl(item.url) ? /* @__PURE__ */ jsxs7(
                        "a",
                        {
                          href: item.url,
                          target: "_blank",
                          rel: "noopener noreferrer",
                          referrerPolicy: "no-referrer",
                          className: "glink-changelog-title",
                          onClick: openExternalUrl && isAllowedRemoteUrl(item.url) ? (e) => {
                            e.preventDefault();
                            void Promise.resolve(
                              openExternalUrl(item.url)
                            ).catch(() => {
                            });
                          } : void 0,
                          children: [
                            /* @__PURE__ */ jsx8("span", { children: item.title }),
                            /* @__PURE__ */ jsx8(ExternalLinkIcon, { size: 12 })
                          ]
                        }
                      ) : /* @__PURE__ */ jsx8("span", { className: "glink-changelog-title", children: /* @__PURE__ */ jsx8("span", { children: item.title }) }),
                      item.changes.length > 0 && /* @__PURE__ */ jsx8("ul", { className: "glink-change-items", children: item.changes.map((chg) => /* @__PURE__ */ jsxs7("li", { className: "glink-change-row", children: [
                        chg.tag && /* @__PURE__ */ jsx8("span", { className: "glink-pill glink-pill-muted", children: chg.tag }),
                        /* @__PURE__ */ jsx8("span", { children: chg.title })
                      ] }, chg.id)) }),
                      item.entries.length > 0 && /* @__PURE__ */ jsx8("div", { className: "glink-entry-list", children: item.entries.map((entry) => /* @__PURE__ */ jsxs7("div", { className: "glink-entry", children: [
                        /* @__PURE__ */ jsxs7("p", { className: "glink-entry-text", children: [
                          entry.emoji && /* @__PURE__ */ jsx8("span", { className: "glink-entry-emoji", children: entry.emoji }),
                          entry.content
                        ] }),
                        entry.media && entry.media.length > 0 && (() => {
                          const safeMedia = entry.media.filter(
                            (m) => isSafeMediaOrLinkUrl(m.url)
                          );
                          if (safeMedia.length === 0) return null;
                          return /* @__PURE__ */ jsx8("div", { className: "glink-media-grid", children: safeMedia.map(
                            (m, idx) => isGlinkVideoMime(m.mimeType) ? /* @__PURE__ */ jsx8(
                              "video",
                              {
                                src: m.url,
                                controls: true,
                                playsInline: true,
                                preload: "metadata",
                                className: "glink-media-video"
                              },
                              `${entry.id}-${idx}`
                            ) : /* @__PURE__ */ jsx8(
                              "img",
                              {
                                src: m.url,
                                alt: "",
                                referrerPolicy: "no-referrer",
                                className: "glink-media-img",
                                loading: "lazy"
                              },
                              `${entry.id}-${idx}`
                            )
                          ) });
                        })()
                      ] }, entry.id)) })
                    ]
                  },
                  item.id
                )) })
              ] }) : selectedRequestId ? /* @__PURE__ */ jsx8(
                GlinkThreadView,
                {
                  requestId: selectedRequestId,
                  onBack: () => setSelectedRequestId(null)
                }
              ) : /* @__PURE__ */ jsx8("div", { className: "glink-requests-pane", children: requestsLoading && requests.length === 0 ? /* @__PURE__ */ jsx8("div", { className: "glink-empty", children: "Loading requests\u2026" }) : requestsError && requests.length === 0 ? /* @__PURE__ */ jsx8("div", { className: "glink-alert glink-alert-error", children: requestsError.message }) : requests.length === 0 ? /* @__PURE__ */ jsx8("div", { className: "glink-empty", children: "No requests yet." }) : /* @__PURE__ */ jsx8("ul", { className: "glink-request-list", children: requests.map((req) => /* @__PURE__ */ jsxs7(
                "li",
                {
                  className: cn(
                    "glink-request-row",
                    req.unread && "glink-request-row-unread"
                  ),
                  children: [
                    /* @__PURE__ */ jsxs7(
                      "div",
                      {
                        role: "button",
                        tabIndex: 0,
                        className: "glink-request-main",
                        onClick: () => setSelectedRequestId(req.id),
                        onKeyDown: (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedRequestId(req.id);
                          }
                        },
                        children: [
                          /* @__PURE__ */ jsxs7("div", { className: "glink-request-top", children: [
                            /* @__PURE__ */ jsx8("span", { className: "glink-request-title", children: req.title }),
                            req.unread && /* @__PURE__ */ jsx8("span", { className: "glink-pill glink-pill-unread", children: formatUnreadReason(req.unreadReason) })
                          ] }),
                          /* @__PURE__ */ jsxs7("div", { className: "glink-request-meta", children: [
                            /* @__PURE__ */ jsxs7("span", { className: "glink-status-badge", children: [
                              /* @__PURE__ */ jsx8(
                                "span",
                                {
                                  className: "glink-status-dot",
                                  style: req.statusColor ? { backgroundColor: req.statusColor } : void 0
                                }
                              ),
                              req.statusLabel
                            ] }),
                            req.category && /* @__PURE__ */ jsx8("span", { className: "glink-pill glink-pill-muted", children: req.category.name }),
                            req.commentCount > 0 && /* @__PURE__ */ jsxs7("span", { className: "glink-meta-inline", children: [
                              /* @__PURE__ */ jsx8(MessageSquareIcon, { size: 11 }),
                              req.commentCount
                            ] }),
                            /* @__PURE__ */ jsx8("span", { className: "glink-date", children: formatRelativeDate(req.updatedAt) })
                          ] })
                        ]
                      }
                    ),
                    /* @__PURE__ */ jsx8(
                      "button",
                      {
                        type: "button",
                        className: "glink-icon-btn glink-request-read-btn",
                        title: req.unread ? "Mark read" : "Mark unread",
                        "aria-label": req.unread ? `Mark ${req.title} read` : `Mark ${req.title} unread`,
                        onClick: (e) => {
                          e.stopPropagation();
                          if (req.unread) {
                            void markRequestRead(req.id).catch(() => {
                            });
                          } else {
                            void markRequestUnread(req.id).catch(() => {
                            });
                          }
                        },
                        children: /* @__PURE__ */ jsx8(CheckIcon, { size: 13 })
                      }
                    )
                  ]
                },
                req.id
              )) }) }) }),
              !showDesktopAuth && /* @__PURE__ */ jsxs7("div", { className: "glink-popover-footer-wrap", children: [
                /* @__PURE__ */ jsx8("div", { className: "glink-popover-footer", children: glinkAccount ? /* @__PURE__ */ jsxs7(Fragment3, { children: [
                  /* @__PURE__ */ jsxs7("span", { className: "glink-account-label", title: glinkAccount.email, children: [
                    "Connected as",
                    " ",
                    /* @__PURE__ */ jsx8("strong", { children: glinkAccount.username ? `@${glinkAccount.username}` : glinkAccount.email })
                  ] }),
                  /* @__PURE__ */ jsxs7("div", { className: "glink-account-actions", children: [
                    /* @__PURE__ */ jsx8(
                      "button",
                      {
                        type: "button",
                        className: "glink-link-btn",
                        onClick: () => setClaimOpen(true),
                        children: "Claim requests"
                      }
                    ),
                    /* @__PURE__ */ jsx8("span", { className: "glink-dot-sep", children: "\xB7" }),
                    /* @__PURE__ */ jsx8(
                      "button",
                      {
                        type: "button",
                        className: "glink-link-btn",
                        onClick: handleDisconnect,
                        disabled: disconnecting,
                        children: disconnecting ? "Disconnecting\u2026" : "Disconnect"
                      }
                    ),
                    desktopMode && hasDesktopSession && /* @__PURE__ */ jsxs7(Fragment3, { children: [
                      /* @__PURE__ */ jsx8("span", { className: "glink-dot-sep", children: "\xB7" }),
                      /* @__PURE__ */ jsx8(
                        "button",
                        {
                          type: "button",
                          className: "glink-link-btn",
                          onClick: handleSignOutDesktop,
                          disabled: signingOutDesktop,
                          children: signingOutDesktop ? "Signing out\u2026" : "Sign out"
                        }
                      )
                    ] })
                  ] })
                ] }) : /* @__PURE__ */ jsxs7(Fragment3, { children: [
                  /* @__PURE__ */ jsx8(
                    "span",
                    {
                      className: "glink-account-label",
                      title: reportingEmail ?? void 0,
                      children: reportingEmail ? /* @__PURE__ */ jsxs7(Fragment3, { children: [
                        "Reporting as ",
                        /* @__PURE__ */ jsx8("strong", { children: reportingEmail })
                      ] }) : "Glink account"
                    }
                  ),
                  /* @__PURE__ */ jsxs7("div", { className: "glink-account-actions", children: [
                    /* @__PURE__ */ jsx8(
                      "button",
                      {
                        type: "button",
                        className: "glink-link-btn",
                        onClick: handleConnect,
                        disabled: connecting,
                        children: connecting ? "Connecting\u2026" : "Sign in with Glink"
                      }
                    ),
                    reportingEmail && /* @__PURE__ */ jsxs7(Fragment3, { children: [
                      /* @__PURE__ */ jsx8("span", { className: "glink-dot-sep", children: "\xB7" }),
                      /* @__PURE__ */ jsx8(
                        "button",
                        {
                          type: "button",
                          className: "glink-link-btn",
                          onClick: () => setClaimOpen(true),
                          children: "Claim on Glink"
                        }
                      )
                    ] }),
                    desktopMode && hasDesktopSession && /* @__PURE__ */ jsxs7(Fragment3, { children: [
                      /* @__PURE__ */ jsx8("span", { className: "glink-dot-sep", children: "\xB7" }),
                      /* @__PURE__ */ jsx8(
                        "button",
                        {
                          type: "button",
                          className: "glink-link-btn",
                          onClick: handleSignOutDesktop,
                          disabled: signingOutDesktop,
                          children: signingOutDesktop ? "Signing out\u2026" : "Sign out"
                        }
                      )
                    ] })
                  ] })
                ] }) }),
                accountError && /* @__PURE__ */ jsx8("div", { className: "glink-footer-error", role: "alert", children: accountError })
              ] })
            ]
          }
        ),
        !onOpenReport && /* @__PURE__ */ jsx8(
          GlinkReportDialog,
          {
            open: internalReportOpen,
            onOpenChange: setInternalReportOpen,
            collectMeta,
            diagnosticsProvider,
            defaultIncludeDiagnostics,
            theme: resolvedTheme
          }
        ),
        /* @__PURE__ */ jsx8(
          GlinkClaimModal,
          {
            open: claimOpen,
            onOpenChange: setClaimOpen,
            theme: resolvedTheme
          }
        )
      ]
    }
  );
}

// src/react/GlinkEmbed.tsx
import {
  useCallback as useCallback2,
  useEffect as useEffect7,
  useMemo as useMemo4,
  useRef as useRef7,
  useState as useState8,
  useSyncExternalStore as useSyncExternalStore2
} from "react";
import { jsx as jsx9, jsxs as jsxs8 } from "react/jsx-runtime";
var DEFAULT_SANDBOX = "allow-scripts allow-forms allow-popups";
var NOOP_SUBSCRIBE = () => () => {
};
var NULL_SNAPSHOT = () => null;
function GlinkEmbed({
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
  authenticated = false,
  title,
  minHeight = 360,
  maxHeight = 4e3,
  autoResize = true,
  sandbox = DEFAULT_SANDBOX,
  className,
  style,
  onResize,
  onLoad,
  onError
}) {
  const safeMinHeight = Number.isFinite(minHeight) && minHeight > 0 ? Math.round(minHeight) : 360;
  const safeMaxHeight = Number.isFinite(maxHeight) && maxHeight >= safeMinHeight ? Math.round(maxHeight) : safeMinHeight;
  const iframeRef = useRef7(null);
  const onResizeRef = useRef7(onResize);
  const onLoadRef = useRef7(onLoad);
  const onErrorRef = useRef7(onError);
  onResizeRef.current = onResize;
  onLoadRef.current = onLoad;
  onErrorRef.current = onError;
  const [resolvedUrl, setResolvedUrl] = useState8(null);
  const [loadingUrl, setLoadingUrl] = useState8(authenticated);
  const [iframeLoaded, setIframeLoaded] = useState8(false);
  const [height, setHeight] = useState8(safeMinHeight);
  const [error, setError] = useState8(null);
  const glinkCtx = useOptionalGlinkContext();
  const store = glinkCtx?.store ?? null;
  const subscribeStore = useCallback2(
    (cb) => store ? store.subscribe(cb) : NOOP_SUBSCRIBE(),
    [store]
  );
  const storeSnapshot = useSyncExternalStore2(
    subscribeStore,
    store ? store.getSnapshot : NULL_SNAPSHOT,
    store ? store.getServerSnapshot : NULL_SNAPSHOT
  );
  const client = authenticated ? store?.client ?? null : null;
  const effectiveChannel = kind === "widget" ? channelProp ?? storeSnapshot?.channel ?? void 0 : void 0;
  const effectiveApp = kind === "widget" ? appProp ?? storeSnapshot?.app ?? void 0 : void 0;
  const effectiveMode = kind === "widget" ? modeProp ?? storeSnapshot?.visibilityMode ?? void 0 : void 0;
  const effectiveSwitcher = kind === "widget" ? switcher : void 0;
  const allowedOrigin = useMemo4(
    () => isAllowedRemoteUrl(baseUrl) ? extractOrigin(baseUrl) : null,
    [baseUrl]
  );
  const directResult = useMemo4(() => {
    if (authenticated) return { url: null, error: null };
    if (!username || !projectSlug) return { url: null, error: null };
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
        switcher: effectiveSwitcher
      });
      return { url, error: null };
    } catch (err) {
      return {
        url: null,
        error: err instanceof Error ? err : new Error("Invalid embed URL.")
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
    effectiveSwitcher
  ]);
  useEffect7(() => {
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
        `Invalid Glink embed baseUrl "${baseUrl}". Only https:// (or localhost http://) URLs are allowed.`
      );
      setResolvedUrl(null);
      setError(e.message);
      setLoadingUrl(false);
      onErrorRef.current?.(e);
      return;
    }
    if (!client) {
      const e = new Error(
        "<GlinkEmbed authenticated /> must be rendered inside a <GlinkProvider>."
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
    void client.getEmbedUrl({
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
      signal: controller.signal
    }).then((res) => {
      if (controller.signal.aborted) return;
      const candidateUrl = res?.url;
      const candidateOrigin = typeof candidateUrl === "string" && isAllowedRemoteUrl(candidateUrl) ? extractOrigin(candidateUrl) : null;
      if (!candidateOrigin || candidateOrigin !== allowedOrigin) {
        const e = new Error(
          "Rejected untrusted embed URL returned by server."
        );
        setResolvedUrl(null);
        setError(e.message);
        setLoadingUrl(false);
        onErrorRef.current?.(e);
        return;
      }
      setResolvedUrl(candidateUrl);
      setLoadingUrl(false);
    }).catch((err) => {
      if (controller.signal.aborted) return;
      const e = err instanceof Error ? err : new Error("Failed to load embed URL.");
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
    effectiveSwitcher
  ]);
  useEffect7(() => {
    setIframeLoaded(false);
  }, [resolvedUrl]);
  useEffect7(() => {
    setHeight(
      (prev) => Math.min(safeMaxHeight, Math.max(safeMinHeight, prev))
    );
  }, [safeMinHeight, safeMaxHeight]);
  const expectedOrigin = useMemo4(
    () => resolvedUrl ? extractOrigin(resolvedUrl) : allowedOrigin,
    [resolvedUrl, allowedOrigin]
  );
  useEffect7(() => {
    if (!autoResize || !expectedOrigin) return;
    const handleMessage = (event) => {
      if (event.origin !== expectedOrigin) return;
      const contentWindow = iframeRef.current?.contentWindow;
      if (!contentWindow || event.source !== contentWindow) {
        return;
      }
      const data = event.data;
      if (!data || typeof data !== "object") return;
      const payload = data;
      if (payload.type === "glink:resize" && typeof payload.height === "number" && Number.isFinite(payload.height)) {
        const clamped = Math.min(
          safeMaxHeight,
          Math.max(safeMinHeight, Math.round(payload.height))
        );
        setHeight(clamped);
        onResizeRef.current?.(clamped);
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [autoResize, expectedOrigin, safeMinHeight, safeMaxHeight]);
  const iframeTitle = title ?? `Glink ${kind}`;
  if (error) {
    return /* @__PURE__ */ jsx9("div", { className: cn("glink-embed-frame glink-alert glink-alert-error", className), children: error });
  }
  return /* @__PURE__ */ jsxs8(
    "div",
    {
      className: cn("glink-embed-frame", className),
      style: { minHeight: safeMinHeight, ...style },
      children: [
        (loadingUrl || !iframeLoaded) && /* @__PURE__ */ jsx9("div", { className: "glink-embed-loading", "aria-live": "polite", children: "Loading\u2026" }),
        resolvedUrl && /* @__PURE__ */ jsx9(
          "iframe",
          {
            ref: iframeRef,
            src: resolvedUrl,
            title: iframeTitle,
            sandbox,
            referrerPolicy: "no-referrer",
            className: cn(
              "glink-embed-iframe",
              !iframeLoaded && "glink-embed-iframe-hidden"
            ),
            style: { height },
            onLoad: () => {
              setIframeLoaded(true);
              onLoadRef.current?.();
            }
          }
        )
      ]
    }
  );
}

// src/react/spotlight.ts
function createGlinkSpotlightCommands(options) {
  const {
    onOpenReport,
    onOpenChangelog,
    onOpenRequests,
    unreadChangelogs = 0,
    unreadRequests = 0
  } = options;
  const commands = [];
  if (onOpenReport) {
    commands.push(
      {
        id: "glink:report-bug",
        label: "Report bug",
        keywords: ["bug", "issue", "problem", "error", "broken", "report", "glink"],
        onSelect: () => onOpenReport("bug"),
        meta: { glinkAction: "report", category: "bug" }
      },
      {
        id: "glink:request-feature",
        label: "Request feature",
        keywords: ["feature", "idea", "request", "feedback", "glink"],
        onSelect: () => onOpenReport("feature"),
        meta: { glinkAction: "report", category: "feature" }
      },
      {
        id: "glink:suggest-improvement",
        label: "Suggest improvement",
        keywords: ["improvement", "improve", "polish", "ux", "suggest", "glink"],
        onSelect: () => onOpenReport("improvement"),
        meta: { glinkAction: "report", category: "improvement" }
      }
    );
  }
  if (onOpenChangelog) {
    commands.push({
      id: "glink:whats-new",
      label: "What's new",
      keywords: ["changelog", "updates", "releases", "whats new", "news", "glink"],
      badge: unreadChangelogs > 0 ? String(unreadChangelogs) : void 0,
      onSelect: () => onOpenChangelog(),
      meta: { glinkAction: "changelog" }
    });
  }
  if (onOpenRequests) {
    commands.push({
      id: "glink:my-requests",
      label: "My requests",
      keywords: ["requests", "tickets", "threads", "status", "my bugs", "glink"],
      badge: unreadRequests > 0 ? String(unreadRequests) : void 0,
      onSelect: () => onOpenRequests(),
      meta: { glinkAction: "requests" }
    });
  }
  return commands;
}

export {
  GlinkApiError,
  validateGlinkScopeToken,
  validateGlinkVisibilityMode,
  isAllowedRemoteUrl,
  isSafeMediaOrLinkUrl,
  buildGlinkEmbedUrl,
  buildEmbedUrl,
  extractOrigin,
  GLINK_ALLOWED_IMAGE_TYPES,
  GLINK_ALLOWED_VIDEO_TYPES,
  GLINK_ALLOWED_UPLOAD_TYPES,
  GLINK_MAX_IMAGE_BYTES,
  GLINK_MAX_VIDEO_BYTES,
  isGlinkImageMime,
  isGlinkVideoMime,
  validateGlinkUploadFile,
  assertNoRedirect,
  parseGlinkErrorResponse,
  createGlinkClient,
  GlinkStore,
  createGlinkStore,
  GlinkProvider,
  useGlink,
  useGlinkStatus,
  useGlinkBell,
  useGlinkChangelogs,
  useGlinkRequests,
  useGlinkThread,
  useGlinkUpload,
  useGlinkAccount,
  GlinkClaimModal,
  GlinkAttachmentPicker,
  GlinkReportDialog,
  GlinkThreadView,
  GlinkNotificationBell,
  GlinkEmbed,
  createGlinkSpotlightCommands
};
//# sourceMappingURL=chunk-U4H3XOGI.js.map