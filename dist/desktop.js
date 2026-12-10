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

// src/desktop.ts
function isDesktopClient(client) {
  if (!client || typeof client !== "object") return false;
  const candidate = client;
  return candidate.isDesktop === true || typeof candidate.startDesktopAuth === "function" && typeof candidate.confirmDesktopAuth === "function" && typeof candidate.connectAccountDesktop === "function";
}
function createMemoryTokenStorage(initialToken = null) {
  let token = initialToken;
  return {
    get() {
      return token;
    },
    set(nextToken) {
      token = nextToken;
    },
    clear() {
      token = null;
    }
  };
}
function createLocalStorageTokenStorage(key = "glink_desktop_token") {
  const getStorage = () => {
    try {
      if (typeof window !== "undefined" && window.localStorage && typeof window.localStorage.getItem === "function") {
        return window.localStorage;
      }
    } catch {
    }
    try {
      if (typeof globalThis.localStorage !== "undefined" && typeof globalThis.localStorage.getItem === "function") {
        return globalThis.localStorage;
      }
    } catch {
    }
    return null;
  };
  return {
    get() {
      const storage = getStorage();
      if (!storage) return null;
      try {
        return storage.getItem(key);
      } catch {
        return null;
      }
    },
    set(token) {
      const storage = getStorage();
      if (!storage) return;
      try {
        storage.setItem(key, token);
      } catch {
      }
    },
    clear() {
      const storage = getStorage();
      if (!storage) return;
      try {
        storage.removeItem(key);
      } catch {
      }
    }
  };
}
function stripEmptyAuthorizationHeaders(headers) {
  const cleaned = {};
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === "authorization") {
      if (typeof value === "string" && value.trim().length > 0) {
        cleaned[key] = value;
      }
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}
function hasAuthorizationHeader(headers) {
  return Object.keys(headers).some(
    (key) => key.toLowerCase() === "authorization" && typeof headers[key] === "string" && headers[key].trim().length > 0
  );
}
function isAbortError(err) {
  if (!err || typeof err !== "object") return false;
  return err.name === "AbortError";
}
function abortableSleep(ms, signal) {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
function createDesktopGlinkClient(options) {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  if (!isAllowedRemoteUrl(baseUrl)) {
    throw new GlinkApiError(
      `Invalid Glink desktop baseUrl "${options.baseUrl}". Only https:// (or localhost http://) URLs are allowed.`,
      0,
      "INVALID_BASE_URL"
    );
  }
  const staticHeaders = stripEmptyAuthorizationHeaders(options.headers ?? {});
  const tokenStorage = options.tokenStorage;
  const resolveFetch = () => {
    const fn = options.fetchImpl ?? globalThis.fetch;
    if (typeof fn !== "function") {
      throw new GlinkApiError(
        "fetch implementation is not available.",
        0,
        "NO_FETCH"
      );
    }
    return fn;
  };
  async function resolveAuthHeaders() {
    const merged = stripEmptyAuthorizationHeaders(
      options.getAuthHeaders ? await options.getAuthHeaders() : {}
    );
    const alreadyHasAuth = hasAuthorizationHeader(merged) || hasAuthorizationHeader(staticHeaders);
    if (!alreadyHasAuth && tokenStorage) {
      const storedToken = await tokenStorage.get();
      if (typeof storedToken === "string" && storedToken.trim().length > 0) {
        merged["Authorization"] = `Bearer ${storedToken.trim()}`;
      }
    }
    return merged;
  }
  async function desktopRequestJson(path, init = {}) {
    const fetchFn = resolveFetch();
    const authHeaders = init.includeAuth === false ? {} : await resolveAuthHeaders();
    const headers = {
      Accept: "application/json",
      ...staticHeaders,
      ...authHeaders,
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
      credentials: "omit",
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
  const baseClient = createGlinkClient({
    baseUrl,
    fetchImpl: options.fetchImpl,
    credentials: "omit",
    headers: staticHeaders,
    getHeaders: resolveAuthHeaders
  });
  const desktopClient = {
    ...baseClient,
    isDesktop: true,
    deviceName: options.deviceName,
    deepLinkScheme: options.deepLinkScheme,
    openExternalUrl: options.openExternalUrl,
    startDesktopAuth(email, deviceName) {
      const resolvedDevice = deviceName ?? options.deviceName;
      const body = {
        email: email.trim(),
        ...resolvedDevice ? { deviceName: resolvedDevice } : {}
      };
      return desktopRequestJson("/desktop/auth/start", {
        method: "POST",
        body,
        includeAuth: false
      });
    },
    async confirmDesktopAuth(input) {
      const resolvedDevice = input.deviceName ?? options.deviceName;
      const body = {
        challengeId: input.challengeId,
        email: input.email.trim(),
        code: input.code.trim(),
        ...resolvedDevice ? { deviceName: resolvedDevice } : {}
      };
      const session = await desktopRequestJson(
        "/desktop/auth/confirm",
        {
          method: "POST",
          body,
          includeAuth: false
        }
      );
      if (session.token && tokenStorage) {
        await tokenStorage.set(session.token);
      }
      return session;
    },
    async signOutDesktop() {
      const storedToken = tokenStorage ? await tokenStorage.get() : null;
      const explicitHeaders = {};
      let includeAuth = true;
      if (typeof storedToken === "string" && storedToken.trim().length > 0) {
        explicitHeaders["Authorization"] = `Bearer ${storedToken.trim()}`;
        includeAuth = false;
      }
      try {
        const res = await desktopRequestJson("/desktop/auth", {
          method: "DELETE",
          headers: explicitHeaders,
          includeAuth
        });
        await tokenStorage?.clear();
        return res ?? { ok: true };
      } catch (err) {
        if (err instanceof GlinkApiError && err.status === 401) {
          await tokenStorage?.clear();
          return { ok: true };
        }
        throw err;
      }
    },
    startDesktopOAuth(deepLinkScheme) {
      const scheme = deepLinkScheme ?? options.deepLinkScheme;
      return desktopRequestJson(
        "/desktop/oauth/start",
        {
          method: "POST",
          body: scheme ? { deepLinkScheme: scheme } : {}
        }
      );
    },
    pollDesktopOAuth(pollToken, signal) {
      return desktopRequestJson(
        "/desktop/oauth/poll",
        {
          method: "GET",
          headers: {
            "X-Glink-Poll-Token": pollToken
          },
          signal
        }
      );
    },
    async connectAccountDesktop(opts = {}) {
      const signal = opts.signal;
      if (signal?.aborted) {
        return {
          ok: false,
          aborted: true,
          error: "OAuth connect cancelled."
        };
      }
      const pollIntervalMs = Math.max(10, opts.pollIntervalMs ?? 1500);
      const timeoutMs = opts.timeoutMs ?? 5 * 6e4;
      const started = await desktopClient.startDesktopOAuth(
        opts.deepLinkScheme ?? options.deepLinkScheme
      );
      if (!isAllowedRemoteUrl(started.authorizeUrl)) {
        throw new GlinkApiError(
          `Invalid OAuth authorizeUrl "${started.authorizeUrl}". Only https:// (or localhost http://) URLs are allowed.`,
          0,
          "INVALID_AUTHORIZE_URL"
        );
      }
      if (signal?.aborted) {
        return {
          ok: false,
          aborted: true,
          error: "OAuth connect cancelled."
        };
      }
      await options.openExternalUrl(started.authorizeUrl);
      const now = Date.now();
      const parsedExpiresAt = started.expiresAt ? Date.parse(started.expiresAt) : Number.NaN;
      const effectiveTimeoutMs = Number.isFinite(parsedExpiresAt) ? Math.min(timeoutMs, parsedExpiresAt - now) : timeoutMs;
      const deadline = now + effectiveTimeoutMs;
      while (true) {
        if (signal?.aborted) {
          return {
            ok: false,
            aborted: true,
            error: "OAuth connect cancelled."
          };
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          return {
            ok: false,
            timedOut: true,
            error: "OAuth connect timed out."
          };
        }
        const continued = await abortableSleep(
          Math.min(pollIntervalMs, remaining),
          signal
        );
        if (!continued || signal?.aborted) {
          return {
            ok: false,
            aborted: true,
            error: "OAuth connect cancelled."
          };
        }
        let pollRes;
        try {
          pollRes = await desktopClient.pollDesktopOAuth(
            started.pollToken,
            signal
          );
        } catch (err) {
          if (signal?.aborted || isAbortError(err)) {
            return {
              ok: false,
              aborted: true,
              error: "OAuth connect cancelled."
            };
          }
          const message = err instanceof Error ? err.message : "OAuth polling failed.";
          return {
            ok: false,
            error: message
          };
        }
        if (pollRes.status === "completed") {
          return {
            ok: true,
            account: pollRes.account
          };
        }
        if (pollRes.status === "failed") {
          return {
            ok: false,
            error: pollRes.error || "OAuth connect failed."
          };
        }
      }
    },
    async hasDesktopSession() {
      if (!tokenStorage) return false;
      const token = await tokenStorage.get();
      return typeof token === "string" && token.trim().length > 0;
    }
  };
  return desktopClient;
}
export {
  createDesktopGlinkClient,
  createLocalStorageTokenStorage,
  createMemoryTokenStorage,
  isDesktopClient
};
//# sourceMappingURL=desktop.js.map