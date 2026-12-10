import { G as GlinkEmbedOptions, a as GlinkVisibilityMode, b as GlinkApiError, c as GlinkStatus, d as GlinkChangelog, e as GlinkRequestListItem, f as GlinkThread, g as GlinkClient, h as GlinkClientOptions, i as GlinkListChangelogsOptions, j as GlinkRequestStatusFilter, k as GlinkCreateRequestInput, l as GlinkCreatedRequest, m as GlinkComment, n as GlinkVerifyStart, o as GlinkVerifyConfirm, p as GlinkDesktopAuthConfirmInput, q as GlinkDesktopAuthSession, r as GlinkOAuthPopupResult, s as GlinkClaimHandoff, t as GlinkClaimPreview, u as GlinkClaimConfirmResult } from './client-CBX0pgez.js';
export { v as GLINK_ALLOWED_IMAGE_TYPES, w as GLINK_ALLOWED_UPLOAD_TYPES, x as GLINK_ALLOWED_VIDEO_TYPES, y as GLINK_MAX_IMAGE_BYTES, z as GLINK_MAX_VIDEO_BYTES, A as GlinkAccountProfile, B as GlinkAttachment, C as GlinkCategory, D as GlinkChangelogChange, E as GlinkChangelogEntry, F as GlinkChangelogMedia, H as GlinkChangelogsResponse, I as GlinkClaimableRequest, J as GlinkCloseReopenResponse, K as GlinkCommentAuthor, L as GlinkDesktopAuthStartInput, M as GlinkDesktopOAuthPollResponse, N as GlinkDesktopOAuthStartResponse, O as GlinkEmbedKind, P as GlinkEmbedTheme, Q as GlinkEmbedUrlQuery, R as GlinkEmbedUrlResponse, S as GlinkOkCountResponse, T as GlinkOkResponse, U as GlinkOwnerActivityKind, V as GlinkRequestUnreadReason, W as GlinkRequestsResponse, X as GlinkThreadEvent, Y as GlinkTokenStorage, Z as GlinkUploadFileOptions, _ as GlinkUploadInitResponse, $ as GlinkUploadedFile, a0 as createGlinkClient, a1 as isGlinkImageMime, a2 as isGlinkVideoMime, a3 as validateGlinkUploadFile } from './client-CBX0pgez.js';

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

interface GlinkLoadingState {
    status: boolean;
    changelogs: boolean;
    requests: boolean;
    thread: boolean;
    submitting: boolean;
}
interface GlinkErrorState {
    status: GlinkApiError | null;
    changelogs: GlinkApiError | null;
    requests: GlinkApiError | null;
    thread: GlinkApiError | null;
}
interface GlinkSnapshot {
    status: GlinkStatus | null;
    channel: string | null;
    app: string | null;
    visibilityMode: GlinkVisibilityMode | null;
    changelogs: GlinkChangelog[];
    changelogsLoaded: boolean;
    unseenChangelogsCount: number;
    unreadChangelogsCount: number;
    requests: GlinkRequestListItem[];
    requestsLoaded: boolean;
    unreadRequestsCount: number;
    activeThreadId: string | null;
    activeThread: GlinkThread | null;
    threadsById: Record<string, GlinkThread>;
    emailProof: string | null;
    emailProofExpiresAt: number | null;
    needsDesktopAuth: boolean;
    hasDesktopSession: boolean;
    loading: GlinkLoadingState;
    errors: GlinkErrorState;
    lastSyncedAt: number | null;
}
interface GlinkStoreOptions extends GlinkClientOptions {
    /** Pre-configured client instance. Overrides baseUrl/fetchImpl if provided. */
    client?: GlinkClient;
    /** Polling interval in ms when polling is active. Set to 0 to disable. @default 60000 */
    pollIntervalMs?: number;
    /** Refresh status on window focus / tab visible. @default true */
    refreshOnFocus?: boolean;
    /** Minimum ms between automatic focus refreshes. @default 15000 */
    focusRefreshThrottleMs?: number;
    /**
     * Explicitly enable or disable desktop mode.
     * Automatically `true` when `client` is created via `createDesktopGlinkClient`.
     */
    desktopMode?: boolean;
    /**
     * External URL opener (e.g. Electron `shell.openExternal`).
     * Automatically inherited from `client.openExternalUrl` in desktop mode.
     */
    openExternalUrl?: (url: string) => Promise<void> | void;
    /** Optional release channel slug scoped on changelog queries. */
    channel?: string;
    /** Optional product/app slug scoped on changelog queries. */
    app?: string;
    /** Optional release channel visibility mode (`cumulative` | `exact`). */
    visibilityMode?: GlinkVisibilityMode;
}
interface GlinkConnectPopupOptions {
    width?: number;
    height?: number;
    timeoutMs?: number;
    pollIntervalMs?: number;
    signal?: AbortSignal;
    deepLinkScheme?: string;
}
declare class GlinkStore {
    readonly client: GlinkClient;
    readonly desktopMode: boolean;
    readonly openExternalUrl?: (url: string) => Promise<void> | void;
    private snapshot;
    private readonly listeners;
    private readonly pollIntervalMs;
    private readonly refreshOnFocus;
    private readonly focusRefreshThrottleMs;
    private pollTimer;
    private focusCleanup;
    private emailProofTimer;
    private lastFocusRefreshAt;
    private statusSeq;
    private changelogsSeq;
    private requestsSeq;
    private threadSeq;
    private localEventCounter;
    constructor(options?: GlinkStoreOptions);
    /** Updates the active release channel scope and invalidates loaded changelogs if changed. */
    setChannel(channel: string | null | undefined): void;
    /** Updates the active app scope and invalidates loaded changelogs if changed. */
    setApp(app: string | null | undefined): void;
    /** Updates the active release channel visibility mode and invalidates loaded changelogs if changed. */
    setVisibilityMode(mode: GlinkVisibilityMode | null | undefined): void;
    subscribe: (listener: () => void) => (() => void);
    getSnapshot: () => GlinkSnapshot;
    getServerSnapshot: () => GlinkSnapshot;
    private setSnapshot;
    startPolling(intervalMs?: number): void;
    stopPolling(): void;
    destroy(): void;
    /** Returns true when a stored OTP emailProof exists and has passed its expiresAt timestamp. */
    isEmailProofExpired(now?: number): boolean;
    /**
     * Checks if the stored OTP emailProof has expired. If so, clears it and marks
     * emailVerified=false (unless a Glink account is linked) so UI prompts re-verification.
     * Returns true if an expired proof was cleared.
     */
    checkEmailProofExpiry(now?: number): boolean;
    /** Returns the current OTP emailProof if non-expired, or clears it and returns null. */
    getValidEmailProof(now?: number): string | null;
    fetchStatus(signal?: AbortSignal): Promise<GlinkStatus>;
    fetchChangelogs(options?: GlinkListChangelogsOptions): Promise<GlinkChangelog[]>;
    /**
     * Marks changelogs as SEEN only (`seen_at`).
     * Deliberately preserves `read` state and the red Bell unread badge!
     */
    markChangelogsSeen(ids?: string[]): Promise<void>;
    /**
     * Explicitly marks changelogs as READ (`read_at` and `seen_at`),
     * decrementing the Bell unread badge optimistically and syncing to the BFF.
     */
    markChangelogsRead(ids?: string[]): Promise<void>;
    /**
     * Explicitly marks changelogs as UNREAD (`read_at = null`),
     * restoring them to the Bell unread count optimistically and syncing to the BFF.
     */
    markChangelogsUnread(ids: string[]): Promise<void>;
    fetchRequests(options?: {
        status?: GlinkRequestStatusFilter;
        signal?: AbortSignal;
    }): Promise<GlinkRequestListItem[]>;
    openThread(id: string, options?: {
        signal?: AbortSignal;
    }): Promise<GlinkThread>;
    closeActiveThread(): void;
    markRequestRead(id: string): Promise<void>;
    markRequestUnread(id: string): Promise<void>;
    createRequest(input: GlinkCreateRequestInput): Promise<GlinkCreatedRequest>;
    addComment(requestId: string, input: {
        text: string;
        imageIds?: string[];
    }): Promise<GlinkComment>;
    closeRequest(id: string): Promise<void>;
    reopenRequest(id: string): Promise<void>;
    private applyClosedState;
    startVerify(): Promise<GlinkVerifyStart>;
    confirmVerify(challengeId: string, code: string): Promise<GlinkVerifyConfirm>;
    startDesktopAuth(email: string, deviceName?: string): Promise<GlinkVerifyStart>;
    confirmDesktopAuth(input: GlinkDesktopAuthConfirmInput): Promise<GlinkDesktopAuthSession>;
    signOutDesktop(): Promise<void>;
    private connectAccountViaDesktop;
    /**
     * Opens the Glink OAuth 2.0 + PKCE connect flow.
     * In desktop mode, launches the system browser via `connectAccountDesktop` and polls.
     * In web mode, opens a centered popup window using `BroadcastChannel("glink:oauth")`
     * (with `noopener,noreferrer`) or strict same-origin + source-verified `postMessage`.
     */
    connectAccount(options?: GlinkConnectPopupOptions): Promise<GlinkOAuthPopupResult>;
    disconnectAccount(): Promise<void>;
    startClaimHandoff(): Promise<GlinkClaimHandoff>;
    previewClaim(token: string): Promise<GlinkClaimPreview>;
    confirmClaim(token: string, requestIds: string[], dismissIds?: string[]): Promise<GlinkClaimConfirmResult>;
}
declare function createGlinkStore(options?: GlinkStoreOptions): GlinkStore;

export { GlinkApiError, GlinkChangelog, GlinkClaimConfirmResult, GlinkClaimHandoff, GlinkClaimPreview, GlinkClient, GlinkClientOptions, GlinkComment, type GlinkConnectPopupOptions, GlinkCreateRequestInput, GlinkCreatedRequest, GlinkDesktopAuthConfirmInput, GlinkDesktopAuthSession, GlinkEmbedOptions, type GlinkErrorState, GlinkListChangelogsOptions, type GlinkLoadingState, type GlinkMountWidgetOptions, type GlinkMountedWidget, GlinkOAuthPopupResult, GlinkRequestListItem, GlinkRequestStatusFilter, type GlinkSnapshot, GlinkStatus, GlinkStore, type GlinkStoreOptions, GlinkThread, GlinkVerifyConfirm, GlinkVerifyStart, GlinkVisibilityMode, type GlinkWidgetCrossOrigin, type GlinkWidgetOptions, buildEmbedUrl, buildGlinkEmbedUrl, buildWidgetScriptTag, createGlinkStore, extractOrigin, isAllowedRemoteUrl, isSafeMediaOrLinkUrl, mountGlinkWidget, validateGlinkScopeToken, validateGlinkVisibilityMode };
