import { x as GlinkClient, aa as GlinkVerifyStart, E as GlinkDesktopAuthConfirmInput, F as GlinkDesktopAuthSession, V as GlinkOkResponse, J as GlinkDesktopOAuthStartResponse, I as GlinkDesktopOAuthPollResponse, T as GlinkOAuthPopupResult, k as GlinkAccountProfile, a5 as GlinkTokenStorage } from './client-Bus1Q6Yy.js';
export { H as GlinkDesktopAuthStartInput } from './client-Bus1Q6Yy.js';

/**
 * Strictly verifies that a client implements the full `GlinkDesktopClient`
 * runtime surface rather than trusting a marker property or partial subset.
 */
declare function isDesktopClient(client: unknown): client is GlinkDesktopClient;

interface GlinkDesktopClientOptions {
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
interface GlinkDesktopConnectOptions {
    /** Polling interval in ms for `/desktop/oauth/poll`. @default 1500 */
    pollIntervalMs?: number;
    /** Overall timeout in ms before giving up. @default 300000 */
    timeoutMs?: number;
    /** Optional AbortSignal to cancel polling immediately. */
    signal?: AbortSignal;
    /** Optional override for the deep-link scheme sent to `/desktop/oauth/start`. */
    deepLinkScheme?: string;
}
interface GlinkDesktopConnectResult extends GlinkOAuthPopupResult {
    ok: boolean;
    account?: GlinkAccountProfile;
    error?: string;
    aborted?: boolean;
    timedOut?: boolean;
}
interface GlinkDesktopClient extends GlinkClient {
    readonly isDesktop: true;
    readonly deviceName?: string;
    readonly deepLinkScheme?: string;
    readonly openExternalUrl: (url: string) => Promise<void> | void;
    startDesktopAuth(email: string, deviceName?: string): Promise<GlinkVerifyStart>;
    confirmDesktopAuth(input: GlinkDesktopAuthConfirmInput): Promise<GlinkDesktopAuthSession>;
    signOutDesktop(): Promise<GlinkOkResponse>;
    startDesktopOAuth(deepLinkScheme?: string, signal?: AbortSignal): Promise<GlinkDesktopOAuthStartResponse>;
    pollDesktopOAuth(pollToken: string, signal?: AbortSignal): Promise<GlinkDesktopOAuthPollResponse>;
    connectAccountDesktop(opts?: GlinkDesktopConnectOptions): Promise<GlinkDesktopConnectResult>;
    hasDesktopSession(): Promise<boolean>;
}

/**
 * In-memory token storage for tests and ephemeral desktop sessions.
 */
declare function createMemoryTokenStorage(initialToken?: string | null): GlinkTokenStorage;
/**
 * `localStorage`-backed token storage helper.
 *
 * @remarks
 * **Security warning:** `localStorage` is readable by any script running in the
 * renderer origin. In production Electron / desktop apps, prefer encrypting the
 * token with Electron `safeStorage` (via IPC to the main process) or storing it
 * in the OS Keychain instead of using `localStorage`.
 */
declare function createLocalStorageTokenStorage(key?: string): GlinkTokenStorage;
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
declare function createDesktopGlinkClient(options: GlinkDesktopClientOptions): GlinkDesktopClient;

export { GlinkDesktopAuthConfirmInput, GlinkDesktopAuthSession, type GlinkDesktopClient, type GlinkDesktopClientOptions, type GlinkDesktopConnectOptions, type GlinkDesktopConnectResult, GlinkDesktopOAuthPollResponse, GlinkDesktopOAuthStartResponse, GlinkTokenStorage, createDesktopGlinkClient, createLocalStorageTokenStorage, createMemoryTokenStorage, isDesktopClient };
