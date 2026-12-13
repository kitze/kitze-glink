import {
  assertNoRedirect,
  createGlinkClient,
  parseGlinkErrorResponse,
  type GlinkClient,
} from "./core/client.js";
import { isDesktopClient } from "./core/desktop-guard.js";
import { isAllowedRemoteUrl } from "./core/embed.js";
import {
  GlinkApiError,
  type GlinkAccountProfile,
  type GlinkDesktopAuthConfirmInput,
  type GlinkDesktopAuthSession,
  type GlinkDesktopAuthStartInput,
  type GlinkDesktopOAuthPollResponse,
  type GlinkDesktopOAuthStartResponse,
  type GlinkOAuthPopupResult,
  type GlinkOkResponse,
  type GlinkTokenStorage,
  type GlinkVerifyStart,
} from "./core/types.js";

export type {
  GlinkDesktopAuthStartInput,
  GlinkDesktopAuthConfirmInput,
  GlinkDesktopAuthSession,
  GlinkDesktopOAuthStartResponse,
  GlinkDesktopOAuthPollResponse,
  GlinkTokenStorage,
};

export interface GlinkDesktopClientOptions {
  /** Absolute BFF base URL (e.g. `https://releaseflow.net/api/glink/kitze/mindy`). */
  baseUrl: string;
  /**
   * Optional sync/async resolver for host desktop credentials
   * (e.g. Sizzy `Authorization: Bearer ...` or ReleaseFlow
   * `X-ReleaseFlow-License-Key` + `X-ReleaseFlow-Activation-Id`).
   */
  getAuthHeaders?: () => Promise<Record<string, string>> | Record<string, string>;
  /**
   * Persistent token storage for self-service `glk_desk_` OTP session tokens.
   * Prefer Electron `safeStorage` or OS Keychain in production desktop apps.
   */
  tokenStorage?: GlinkTokenStorage;
  /** Human-readable device label sent during desktop OTP auth (e.g. `"MacBook Pro"`). */
  deviceName?: string;
  /** Optional custom deep-link scheme registered with the BFF allowlist (e.g. `"mindy"`). */
  deepLinkScheme?: string;
  /**
   * Opens a URL in the user's real system browser (e.g. Electron `shell.openExternal`).
   * Used for RFC 8252 desktop OAuth and external links.
   */
  openExternalUrl: (url: string) => Promise<void> | void;
  /** Optional custom fetch implementation (useful for tests). */
  fetchImpl?: typeof fetch;
  /** Optional static extra headers sent to the BFF (never sent to presigned PUT URLs). */
  headers?: Record<string, string>;
}

export interface GlinkDesktopConnectOptions {
  /** Polling interval in ms for `/desktop/oauth/poll`. @default 1500 */
  pollIntervalMs?: number;
  /** Overall timeout in ms before giving up. @default 300000 */
  timeoutMs?: number;
  /** Optional AbortSignal to cancel polling immediately. */
  signal?: AbortSignal;
  /** Optional override for the deep-link scheme sent to `/desktop/oauth/start`. */
  deepLinkScheme?: string;
}

export interface GlinkDesktopConnectResult extends GlinkOAuthPopupResult {
  ok: boolean;
  account?: GlinkAccountProfile;
  error?: string;
  aborted?: boolean;
  timedOut?: boolean;
}

export interface GlinkDesktopClient extends GlinkClient {
  readonly isDesktop: true;
  readonly deviceName?: string;
  readonly deepLinkScheme?: string;
  readonly openExternalUrl: (url: string) => Promise<void> | void;
  startDesktopAuth(email: string, deviceName?: string): Promise<GlinkVerifyStart>;
  confirmDesktopAuth(
    input: GlinkDesktopAuthConfirmInput,
  ): Promise<GlinkDesktopAuthSession>;
  signOutDesktop(): Promise<GlinkOkResponse>;
  startDesktopOAuth(
    deepLinkScheme?: string,
    signal?: AbortSignal,
  ): Promise<GlinkDesktopOAuthStartResponse>;
  pollDesktopOAuth(
    pollToken: string,
    signal?: AbortSignal,
  ): Promise<GlinkDesktopOAuthPollResponse>;
  connectAccountDesktop(
    opts?: GlinkDesktopConnectOptions,
  ): Promise<GlinkDesktopConnectResult>;
  hasDesktopSession(): Promise<boolean>;
}

export { isDesktopClient };

/**
 * In-memory token storage for tests and ephemeral desktop sessions.
 */
export function createMemoryTokenStorage(
  initialToken: string | null = null,
): GlinkTokenStorage {
  let token: string | null = initialToken;
  return {
    get() {
      return token;
    },
    set(nextToken: string) {
      token = nextToken;
    },
    clear() {
      token = null;
    },
  };
}

/**
 * `localStorage`-backed token storage helper.
 *
 * @remarks
 * **Security warning:** `localStorage` is readable by any script running in the
 * renderer origin. In production Electron / desktop apps, prefer encrypting the
 * token with Electron `safeStorage` (via IPC to the main process) or storing it
 * in the OS Keychain instead of using `localStorage`.
 */
export function createLocalStorageTokenStorage(
  key = "glink_desktop_token",
): GlinkTokenStorage {
  const getStorage = (): Storage | null => {
    try {
      if (
        typeof window !== "undefined" &&
        window.localStorage &&
        typeof window.localStorage.getItem === "function"
      ) {
        return window.localStorage;
      }
    } catch {
      // Restricted environment
    }
    try {
      if (
        typeof globalThis.localStorage !== "undefined" &&
        typeof globalThis.localStorage.getItem === "function"
      ) {
        return globalThis.localStorage;
      }
    } catch {
      // Restricted environment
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
    set(token: string) {
      const storage = getStorage();
      if (!storage) return;
      try {
        storage.setItem(key, token);
      } catch {
        // Ignore quota / security errors
      }
    },
    clear() {
      const storage = getStorage();
      if (!storage) return;
      try {
        storage.removeItem(key);
      } catch {
        // Ignore storage errors
      }
    },
  };
}

function stripEmptyAuthorizationHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  const cleaned: Record<string, string> = {};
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

function hasAuthorizationHeader(headers: Record<string, string>): boolean {
  return Object.keys(headers).some(
    (key) =>
      key.toLowerCase() === "authorization" &&
      typeof headers[key] === "string" &&
      headers[key].trim().length > 0,
  );
}

function createAbortError(): Error {
  const err = new Error("The operation was aborted.");
  err.name = "AbortError";
  return err;
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  return (err as { name?: unknown }).name === "AbortError";
}

function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    promise.catch(() => {});
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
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
      },
    );
  });
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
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

/**
 * Creates a framework-agnostic desktop Glink client designed for Electron apps
 * (such as Sizzy & Mindy) talking to a Glink host BFF from `file://` / `app://`.
 *
 * - Always sends `credentials: "omit"` and `"X-Requested-With": "glink"`.
 * - Merges host credentials from `getAuthHeaders()` and falls back to the stored
 *   `glk_desk_` Bearer token from `tokenStorage` only if `Authorization` wasn't
 *   already provided.
 * - Supports self-service desktop OTP sessions and RFC 8252 system-browser OAuth.
 */
export function createDesktopGlinkClient(
  options: GlinkDesktopClientOptions,
): GlinkDesktopClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  if (!isAllowedRemoteUrl(baseUrl)) {
    throw new GlinkApiError(
      `Invalid Glink desktop baseUrl "${options.baseUrl}". Only https:// (or localhost http://) URLs are allowed.`,
      0,
      "INVALID_BASE_URL",
    );
  }
  const staticHeaders = stripEmptyAuthorizationHeaders(options.headers ?? {});
  const tokenStorage = options.tokenStorage;

  const resolveFetch = (): typeof fetch => {
    const fn = options.fetchImpl ?? globalThis.fetch;
    if (typeof fn !== "function") {
      throw new GlinkApiError(
        "fetch implementation is not available.",
        0,
        "NO_FETCH",
      );
    }
    return fn;
  };

  async function resolveAuthHeaders(): Promise<Record<string, string>> {
    const merged: Record<string, string> = stripEmptyAuthorizationHeaders(
      options.getAuthHeaders ? await options.getAuthHeaders() : {},
    );

    const alreadyHasAuth =
      hasAuthorizationHeader(merged) || hasAuthorizationHeader(staticHeaders);

    if (!alreadyHasAuth && tokenStorage) {
      const storedToken = await tokenStorage.get();
      if (typeof storedToken === "string" && storedToken.trim().length > 0) {
        merged["Authorization"] = `Bearer ${storedToken.trim()}`;
      }
    }

    return merged;
  }

  async function desktopRequestJson<T>(
    path: string,
    init: {
      method?: string;
      body?: unknown;
      signal?: AbortSignal;
      headers?: Record<string, string>;
      includeAuth?: boolean;
      allowEmptyResponse?: boolean;
    } = {},
  ): Promise<T> {
    const fetchFn = resolveFetch();
    const authHeaders =
      init.includeAuth === false ? {} : await resolveAuthHeaders();

    const headers: Record<string, string> = {
      Accept: "application/json",
      ...staticHeaders,
      ...authHeaders,
      ...init.headers,
      "X-Requested-With": "glink",
    };

    let serializedBody: string | undefined;
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(init.body);
    }

    const res = await fetchFn(`${baseUrl}${path}`, {
      method: init.method ?? "GET",
      credentials: "omit",
      redirect: "manual",
      headers,
      body: serializedBody,
      signal: init.signal,
    });

    assertNoRedirect(res);

    if (!res.ok) {
      throw await parseGlinkErrorResponse(res);
    }

    if (res.status === 204) {
      if (init.allowEmptyResponse) {
        return undefined as T;
      }
      throw new GlinkApiError(
        "Unexpected empty response (204 No Content).",
        204,
        "EMPTY_RESPONSE",
      );
    }

    return (await res.json()) as T;
  }

  const baseClient = createGlinkClient({
    baseUrl,
    fetchImpl: options.fetchImpl,
    credentials: "omit",
    headers: staticHeaders,
    getHeaders: resolveAuthHeaders,
  });

  const desktopClient: GlinkDesktopClient = {
    ...baseClient,
    isDesktop: true,
    deviceName: options.deviceName,
    deepLinkScheme: options.deepLinkScheme,
    openExternalUrl: options.openExternalUrl,

    startDesktopAuth(email: string, deviceName?: string) {
      const resolvedDevice = deviceName ?? options.deviceName;
      const body: GlinkDesktopAuthStartInput = {
        email: email.trim(),
        ...(resolvedDevice ? { deviceName: resolvedDevice } : {}),
      };
      return desktopRequestJson<GlinkVerifyStart>("/desktop/auth/start", {
        method: "POST",
        body,
        includeAuth: false,
      });
    },

    async confirmDesktopAuth(input: GlinkDesktopAuthConfirmInput) {
      const resolvedDevice = input.deviceName ?? options.deviceName;
      const body: GlinkDesktopAuthConfirmInput = {
        challengeId: input.challengeId,
        email: input.email.trim(),
        code: input.code.trim(),
        ...(resolvedDevice ? { deviceName: resolvedDevice } : {}),
      };
      const session = await desktopRequestJson<GlinkDesktopAuthSession>(
        "/desktop/auth/confirm",
        {
          method: "POST",
          body,
          includeAuth: false,
        },
      );
      if (session.token && tokenStorage) {
        await tokenStorage.set(session.token);
      }
      return session;
    },

    async signOutDesktop() {
      const storedToken = tokenStorage ? await tokenStorage.get() : null;
      const explicitHeaders: Record<string, string> = {};
      let includeAuth = true;
      if (typeof storedToken === "string" && storedToken.trim().length > 0) {
        explicitHeaders["Authorization"] = `Bearer ${storedToken.trim()}`;
        includeAuth = false;
      }

      try {
        const res = await desktopRequestJson<GlinkOkResponse | undefined>(
          "/desktop/auth",
          {
            method: "DELETE",
            headers: explicitHeaders,
            includeAuth,
            allowEmptyResponse: true,
          },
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

    startDesktopOAuth(deepLinkScheme?: string, signal?: AbortSignal) {
      const scheme = deepLinkScheme ?? options.deepLinkScheme;
      return desktopRequestJson<GlinkDesktopOAuthStartResponse>(
        "/desktop/oauth/start",
        {
          method: "POST",
          body: scheme ? { deepLinkScheme: scheme } : {},
          signal,
        },
      );
    },

    pollDesktopOAuth(pollToken: string, signal?: AbortSignal) {
      return desktopRequestJson<GlinkDesktopOAuthPollResponse>(
        "/desktop/oauth/poll",
        {
          method: "GET",
          headers: {
            "X-Glink-Poll-Token": pollToken,
          },
          signal,
        },
      );
    },

    async connectAccountDesktop(opts: GlinkDesktopConnectOptions = {}) {
      const callerSignal = opts.signal;
      if (callerSignal?.aborted) {
        return {
          ok: false,
          aborted: true,
          error: "OAuth connect cancelled.",
        };
      }

      const pollIntervalMs = Math.max(10, opts.pollIntervalMs ?? 1_500);
      const timeoutMs = opts.timeoutMs ?? 5 * 60_000;
      if (timeoutMs <= 0) {
        return {
          ok: false,
          timedOut: true,
          error: "OAuth connect timed out.",
        };
      }

      let deadline = Date.now() + timeoutMs;
      let timedOut = false;
      const combinedController = new AbortController();
      let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

      const scheduleTimeout = (ms: number) => {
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

      const cancelledResult = (): GlinkDesktopConnectResult => ({
        ok: false,
        aborted: true,
        error: "OAuth connect cancelled.",
      });
      const timedOutResult = (): GlinkDesktopConnectResult => ({
        ok: false,
        timedOut: true,
        error: "OAuth connect timed out.",
      });

      try {
        let started: GlinkDesktopOAuthStartResponse;
        try {
          started = await raceWithAbort(
            desktopClient.startDesktopOAuth(
              opts.deepLinkScheme ?? options.deepLinkScheme,
              combinedController.signal,
            ),
            combinedController.signal,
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
            "INVALID_AUTHORIZE_URL",
          );
        }

        if (callerSignal?.aborted) return cancelledResult();
        if (timedOut || Date.now() >= deadline) return timedOutResult();

        const parsedExpiresAt = started.expiresAt
          ? Date.parse(started.expiresAt)
          : Number.NaN;
        if (Number.isFinite(parsedExpiresAt) && parsedExpiresAt < deadline) {
          deadline = parsedExpiresAt;
          scheduleTimeout(deadline - Date.now());
          if (timedOut || Date.now() >= deadline) {
            return timedOutResult();
          }
        }

        try {
          await raceWithAbort(
            Promise.resolve().then(() =>
              options.openExternalUrl(started.authorizeUrl),
            ),
            combinedController.signal,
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
            combinedController.signal,
          );
          if (callerSignal?.aborted) return cancelledResult();
          if (!continued || timedOut || Date.now() >= deadline) {
            return timedOutResult();
          }

          let pollRes: GlinkDesktopOAuthPollResponse;
          try {
            pollRes = await raceWithAbort(
              desktopClient.pollDesktopOAuth(
                started.pollToken,
                combinedController.signal,
              ),
              combinedController.signal,
            );
          } catch (err) {
            if (callerSignal?.aborted) return cancelledResult();
            if (timedOut || Date.now() >= deadline) return timedOutResult();
            if (isAbortError(err)) return cancelledResult();
            const message =
              err instanceof Error ? err.message : "OAuth polling failed.";
            return {
              ok: false,
              error: message,
            };
          }

          if (callerSignal?.aborted) return cancelledResult();
          if (timedOut || Date.now() >= deadline) return timedOutResult();

          if (pollRes.status === "completed") {
            return {
              ok: true,
              account: pollRes.account,
            };
          }

          if (pollRes.status === "failed") {
            return {
              ok: false,
              error: pollRes.error || "OAuth connect failed.",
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
    },
  };

  return desktopClient;
}
