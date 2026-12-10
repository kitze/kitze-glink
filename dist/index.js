"use client";
import {
  GLINK_ALLOWED_IMAGE_TYPES,
  GLINK_ALLOWED_UPLOAD_TYPES,
  GLINK_ALLOWED_VIDEO_TYPES,
  GLINK_MAX_IMAGE_BYTES,
  GLINK_MAX_VIDEO_BYTES,
  GlinkApiError,
  GlinkAttachmentPicker,
  GlinkClaimModal,
  GlinkEmbed,
  GlinkNotificationBell,
  GlinkProvider,
  GlinkReportDialog,
  GlinkStore,
  GlinkThreadView,
  assertNoRedirect,
  buildEmbedUrl,
  buildGlinkEmbedUrl,
  createGlinkClient,
  createGlinkSpotlightCommands,
  createGlinkStore,
  extractOrigin,
  isAllowedRemoteUrl,
  isGlinkImageMime,
  isGlinkVideoMime,
  isSafeMediaOrLinkUrl,
  parseGlinkErrorResponse,
  useGlink,
  useGlinkAccount,
  useGlinkBell,
  useGlinkChangelogs,
  useGlinkRequests,
  useGlinkStatus,
  useGlinkThread,
  useGlinkUpload,
  validateGlinkScopeToken,
  validateGlinkUploadFile,
  validateGlinkVisibilityMode
} from "./chunk-ISREWALU.js";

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
  GLINK_ALLOWED_IMAGE_TYPES,
  GLINK_ALLOWED_UPLOAD_TYPES,
  GLINK_ALLOWED_VIDEO_TYPES,
  GLINK_MAX_IMAGE_BYTES,
  GLINK_MAX_VIDEO_BYTES,
  GlinkApiError,
  GlinkAttachmentPicker,
  GlinkClaimModal,
  GlinkEmbed,
  GlinkNotificationBell,
  GlinkProvider,
  GlinkReportDialog,
  GlinkStore,
  GlinkThreadView,
  buildEmbedUrl,
  buildGlinkEmbedUrl,
  buildWidgetScriptTag,
  createDesktopGlinkClient,
  createGlinkClient,
  createGlinkSpotlightCommands,
  createGlinkStore,
  createLocalStorageTokenStorage,
  createMemoryTokenStorage,
  extractOrigin,
  isAllowedRemoteUrl,
  isDesktopClient,
  isGlinkImageMime,
  isGlinkVideoMime,
  isSafeMediaOrLinkUrl,
  mountGlinkWidget,
  useGlink,
  useGlinkAccount,
  useGlinkBell,
  useGlinkChangelogs,
  useGlinkRequests,
  useGlinkStatus,
  useGlinkThread,
  useGlinkUpload,
  validateGlinkScopeToken,
  validateGlinkUploadFile,
  validateGlinkVisibilityMode
};
//# sourceMappingURL=index.js.map