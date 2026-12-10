import { G as GlinkEmbedOptions, a as GlinkVisibilityMode, b as GlinkClient, c as GlinkVerifyStart, d as GlinkDesktopAuthConfirmInput, e as GlinkDesktopAuthSession, f as GlinkOkResponse, g as GlinkDesktopOAuthStartResponse, h as GlinkDesktopOAuthPollResponse, i as GlinkOAuthPopupResult, j as GlinkAccountProfile, k as GlinkTokenStorage } from './react-Dpj7Cid_.js';
export { C as CreateGlinkSpotlightCommandsOptions, l as GLINK_ALLOWED_IMAGE_TYPES, m as GLINK_ALLOWED_UPLOAD_TYPES, n as GLINK_ALLOWED_VIDEO_TYPES, o as GLINK_MAX_IMAGE_BYTES, p as GLINK_MAX_VIDEO_BYTES, q as GlinkApiError, r as GlinkAttachment, s as GlinkAttachmentPicker, t as GlinkAttachmentPickerProps, u as GlinkBellTab, v as GlinkCategory, w as GlinkChangelog, x as GlinkChangelogChange, y as GlinkChangelogEntry, z as GlinkChangelogMedia, A as GlinkChangelogsResponse, B as GlinkClaimConfirmResult, D as GlinkClaimHandoff, E as GlinkClaimModal, F as GlinkClaimModalProps, H as GlinkClaimPreview, I as GlinkClaimableRequest, J as GlinkClientOptions, K as GlinkCloseReopenResponse, L as GlinkComment, M as GlinkCommentAuthor, N as GlinkConnectPopupOptions, O as GlinkCreateRequestInput, P as GlinkCreatedRequest, Q as GlinkDesktopAuthStartInput, R as GlinkDiagnosticsProvider, S as GlinkEmbed, T as GlinkEmbedKind, U as GlinkEmbedProps, V as GlinkEmbedTheme, W as GlinkEmbedUrlQuery, X as GlinkEmbedUrlResponse, Y as GlinkErrorState, Z as GlinkListChangelogsOptions, _ as GlinkLoadingState, $ as GlinkNotificationBell, a0 as GlinkNotificationBellProps, a1 as GlinkOkCountResponse, a2 as GlinkOwnerActivityKind, a3 as GlinkProvider, a4 as GlinkProviderProps, a5 as GlinkReportDialog, a6 as GlinkReportDialogProps, a7 as GlinkRequestListItem, a8 as GlinkRequestStatusFilter, a9 as GlinkRequestUnreadReason, aa as GlinkRequestsResponse, ab as GlinkSnapshot, ac as GlinkSpotlightCommandItem, ad as GlinkStatus, ae as GlinkStore, af as GlinkStoreOptions, ag as GlinkThemeMode, ah as GlinkThread, ai as GlinkThreadEvent, aj as GlinkThreadView, ak as GlinkThreadViewProps, al as GlinkUploadFileOptions, am as GlinkUploadInitResponse, an as GlinkUploadItem, ao as GlinkUploadedFile, ap as GlinkVerifyConfirm, aq as createGlinkClient, ar as createGlinkSpotlightCommands, as as createGlinkStore, at as isGlinkImageMime, au as isGlinkVideoMime, av as useGlink, aw as useGlinkAccount, ax as useGlinkBell, ay as useGlinkChangelogs, az as useGlinkRequests, aA as useGlinkStatus, aB as useGlinkThread, aC as useGlinkUpload, aD as validateGlinkUploadFile } from './react-Dpj7Cid_.js';
import 'react';

/**
 * Strictly validates a release channel, app, username, or project slug token.
 * Must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`.
 */
declare function validateGlinkScopeToken(value: string, label: string): string;
/**
 * Strictly validates a release channel visibility mode (`"cumulative"` | `"exact"`).
 */
declare function validateGlinkVisibilityMode(value: string): GlinkVisibilityMode;
/**
 * Validates that a remote URL uses `https:` (or `http:` strictly for local dev
 * loopback hosts: localhost, 127.0.0.1, [::1]). Rejects `javascript:`, `data:`,
 * arbitrary `http:`, and malformed URLs.
 */
declare function isAllowedRemoteUrl(rawUrl: string | null | undefined): boolean;
/**
 * Validates URLs rendered in links or media (`<img>`, `<video>`, `<a>`).
 * Allows `https:`, loopback `http://localhost` / `http://127.0.0.1` / `http://[::1]`,
 * and safe same-origin relative paths starting with a single `/`.
 * Rejects protocol-relative `//`, `javascript:`, `data:`, and untrusted `http:`.
 */
declare function isSafeMediaOrLinkUrl(rawUrl: string | null | undefined): boolean;
/**
 * Builds a properly encoded Glink embed URL for widgets, request forms,
 * changelog summaries, and version-range summaries.
 */
declare function buildGlinkEmbedUrl(options: GlinkEmbedOptions): string;
/** Alias for `buildGlinkEmbedUrl`. */
declare const buildEmbedUrl: typeof buildGlinkEmbedUrl;
declare function extractOrigin(url: string): string | null;

type GlinkWidgetCrossOrigin = "" | "anonymous" | "use-credentials";
interface GlinkWidgetOptions {
    username: string;
    /** Glink project slug (`data-project`). */
    project?: string;
    /** Alias for `project`. */
    projectSlug?: string;
    /** Glink origin hosting `/widget.js`. @default "https://glink.so" */
    baseUrl?: string;
    /**
     * Allow loading `widget.js` from an arbitrary `https://` origin outside the
     * default allowlist (`glink.so`, `*.glink.so`, and loopback dev hosts
     * `127.0.0.1` / `localhost` / `[::1]`).
     * @default false
     */
    allowCustomOrigin?: boolean;
    /** Optional Subresource Integrity (SRI) hash passed to `<script integrity="...">`. */
    integrity?: string;
    /** Optional CORS setting passed to `<script crossorigin="...">`. */
    crossOrigin?: GlinkWidgetCrossOrigin;
    /** Optional release channel slug (`data-channel`). */
    channel?: string;
    /** Optional product/app slug scope (`data-app`). */
    app?: string;
    /** Optional release channel visibility mode (`data-mode`). */
    mode?: GlinkVisibilityMode;
    /** Optional channel switcher toggle (`data-switcher`). */
    switcher?: boolean;
    /** Optional explicit widget theme (`data-theme`). */
    theme?: "light" | "dark";
    /** Optional CSS selector to mount inline (`data-mount`). */
    mountSelector?: string;
    /** Sets the `async` attribute on the `<script>` tag. @default true */
    async?: boolean;
    /** Sets the `defer` attribute on the `<script>` tag. @default false */
    defer?: boolean;
}
interface GlinkMountWidgetOptions extends GlinkWidgetOptions {
    /** Target container where the `<script>` tag will be appended (defaults to `document.body ?? document.head`). */
    target?: HTMLElement | null;
    /** Optional custom Document instance (for tests or iframes). */
    document?: Document;
}
interface GlinkMountedWidget {
    readonly script: HTMLScriptElement;
    readonly src: string;
    unmount(): void;
}
/**
 * Builds an HTML `<script>` tag targeting `https://glink.so/widget.js`
 * with strictly validated `data-username`, `data-project`, `data-channel`,
 * `data-app`, `data-mode`, `data-switcher`, `data-theme`, and `data-mount` attributes.
 */
declare function buildWidgetScriptTag(options: GlinkWidgetOptions): string;
/**
 * Dynamically mounts Glink's `/widget.js` script tag into the DOM with
 * validated `data-*` attributes and returns a handle to cleanly unmount it.
 */
declare function mountGlinkWidget(options: GlinkMountWidgetOptions): GlinkMountedWidget;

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
    startDesktopOAuth(deepLinkScheme?: string): Promise<GlinkDesktopOAuthStartResponse>;
    pollDesktopOAuth(pollToken: string, signal?: AbortSignal): Promise<GlinkDesktopOAuthPollResponse>;
    connectAccountDesktop(opts?: GlinkDesktopConnectOptions): Promise<GlinkDesktopConnectResult>;
    hasDesktopSession(): Promise<boolean>;
}
declare function isDesktopClient(client: unknown): client is GlinkDesktopClient;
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

export { GlinkAccountProfile, GlinkClient, GlinkDesktopAuthConfirmInput, GlinkDesktopAuthSession, type GlinkDesktopClient, type GlinkDesktopClientOptions, type GlinkDesktopConnectOptions, type GlinkDesktopConnectResult, GlinkDesktopOAuthPollResponse, GlinkDesktopOAuthStartResponse, GlinkEmbedOptions, type GlinkMountWidgetOptions, type GlinkMountedWidget, GlinkOAuthPopupResult, GlinkOkResponse, GlinkTokenStorage, GlinkVerifyStart, GlinkVisibilityMode, type GlinkWidgetCrossOrigin, type GlinkWidgetOptions, buildEmbedUrl, buildGlinkEmbedUrl, buildWidgetScriptTag, createDesktopGlinkClient, createLocalStorageTokenStorage, createMemoryTokenStorage, extractOrigin, isAllowedRemoteUrl, isDesktopClient, isSafeMediaOrLinkUrl, mountGlinkWidget, validateGlinkScopeToken, validateGlinkVisibilityMode };
