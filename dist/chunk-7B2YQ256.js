import {
  GlinkApiError,
  assertNoRedirect,
  createGlinkClient,
  isAllowedRemoteUrl,
  parseGlinkErrorResponse
} from "./chunk-HL2UO77Q.js";

// src/desktop.ts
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
function createAbortError() {
  const err = new Error("The operation was aborted.");
  err.name = "AbortError";
  return err;
}
function isAbortError(err) {
  if (!err || typeof err !== "object") return false;
  return err.name === "AbortError";
}
function raceWithAbort(promise, signal) {
  if (signal.aborted) {
    promise.catch(() => {
    });
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}
function abortableSleep(ms, signal) {
  if (signal?.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);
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
        const res = await desktopRequestJson(
          "/desktop/auth",
          {
            method: "DELETE",
            headers: explicitHeaders,
            includeAuth,
            allowEmptyResponse: true
          }
        );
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
    startDesktopOAuth(deepLinkScheme, signal) {
      const scheme = deepLinkScheme ?? options.deepLinkScheme;
      return desktopRequestJson(
        "/desktop/oauth/start",
        {
          method: "POST",
          body: scheme ? { deepLinkScheme: scheme } : {},
          signal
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
      const callerSignal = opts.signal;
      if (callerSignal?.aborted) {
        return {
          ok: false,
          aborted: true,
          error: "OAuth connect cancelled."
        };
      }
      const pollIntervalMs = Math.max(10, opts.pollIntervalMs ?? 1500);
      const timeoutMs = opts.timeoutMs ?? 5 * 6e4;
      if (timeoutMs <= 0) {
        return {
          ok: false,
          timedOut: true,
          error: "OAuth connect timed out."
        };
      }
      let deadline = Date.now() + timeoutMs;
      let timedOut = false;
      const combinedController = new AbortController();
      let timeoutTimer = null;
      const scheduleTimeout = (ms) => {
        if (timeoutTimer !== null) {
          clearTimeout(timeoutTimer);
          timeoutTimer = null;
        }
        if (ms <= 0) {
          timedOut = true;
          combinedController.abort();
          return;
        }
        timeoutTimer = setTimeout(() => {
          timeoutTimer = null;
          timedOut = true;
          combinedController.abort();
        }, ms);
      };
      const onCallerAbort = () => {
        combinedController.abort();
      };
      callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
      scheduleTimeout(timeoutMs);
      const cancelledResult = () => ({
        ok: false,
        aborted: true,
        error: "OAuth connect cancelled."
      });
      const timedOutResult = () => ({
        ok: false,
        timedOut: true,
        error: "OAuth connect timed out."
      });
      try {
        let started;
        try {
          started = await raceWithAbort(
            desktopClient.startDesktopOAuth(
              opts.deepLinkScheme ?? options.deepLinkScheme,
              combinedController.signal
            ),
            combinedController.signal
          );
        } catch (err) {
          if (callerSignal?.aborted) return cancelledResult();
          if (timedOut || Date.now() >= deadline) return timedOutResult();
          if (isAbortError(err)) return cancelledResult();
          throw err;
        }
        if (!isAllowedRemoteUrl(started.authorizeUrl)) {
          throw new GlinkApiError(
            `Invalid OAuth authorizeUrl "${started.authorizeUrl}". Only https:// (or localhost http://) URLs are allowed.`,
            0,
            "INVALID_AUTHORIZE_URL"
          );
        }
        if (callerSignal?.aborted) return cancelledResult();
        if (timedOut || Date.now() >= deadline) return timedOutResult();
        const parsedExpiresAt = started.expiresAt ? Date.parse(started.expiresAt) : Number.NaN;
        if (Number.isFinite(parsedExpiresAt) && parsedExpiresAt < deadline) {
          deadline = parsedExpiresAt;
          scheduleTimeout(deadline - Date.now());
          if (timedOut || Date.now() >= deadline) {
            return timedOutResult();
          }
        }
        try {
          await raceWithAbort(
            Promise.resolve().then(
              () => options.openExternalUrl(started.authorizeUrl)
            ),
            combinedController.signal
          );
        } catch (err) {
          if (callerSignal?.aborted) return cancelledResult();
          if (timedOut || Date.now() >= deadline) return timedOutResult();
          if (isAbortError(err)) return cancelledResult();
          throw err;
        }
        while (true) {
          if (callerSignal?.aborted) return cancelledResult();
          const remaining = deadline - Date.now();
          if (timedOut || remaining <= 0) return timedOutResult();
          const continued = await abortableSleep(
            Math.min(pollIntervalMs, remaining),
            combinedController.signal
          );
          if (callerSignal?.aborted) return cancelledResult();
          if (!continued || timedOut || Date.now() >= deadline) {
            return timedOutResult();
          }
          let pollRes;
          try {
            pollRes = await raceWithAbort(
              desktopClient.pollDesktopOAuth(
                started.pollToken,
                combinedController.signal
              ),
              combinedController.signal
            );
          } catch (err) {
            if (callerSignal?.aborted) return cancelledResult();
            if (timedOut || Date.now() >= deadline) return timedOutResult();
            if (isAbortError(err)) return cancelledResult();
            const message = err instanceof Error ? err.message : "OAuth polling failed.";
            return {
              ok: false,
              error: message
            };
          }
          if (callerSignal?.aborted) return cancelledResult();
          if (timedOut || Date.now() >= deadline) return timedOutResult();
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
      } finally {
        if (timeoutTimer !== null) {
          clearTimeout(timeoutTimer);
          timeoutTimer = null;
        }
        callerSignal?.removeEventListener("abort", onCallerAbort);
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
  createMemoryTokenStorage,
  createLocalStorageTokenStorage,
  createDesktopGlinkClient
};
//# sourceMappingURL=chunk-7B2YQ256.js.map