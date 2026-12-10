import * as react from 'react';
import { ReactNode, CSSProperties } from 'react';

interface GlinkCategory {
    id: string;
    name: string;
}
interface GlinkAccountProfile {
    id: string;
    name: string | null;
    username: string | null;
    email: string;
    avatarUrl: string | null;
    linkedAt: string | null;
}
interface GlinkStatus {
    enabled: boolean;
    emailVerified: boolean;
    canReport: boolean;
    reportingEmail: string | null;
    glinkAccount: GlinkAccountProfile | null;
    unreadChangelogs: number;
    unseenChangelogs: number;
    unreadRequests: number;
    totalUnread: number;
    categories: GlinkCategory[];
}
interface GlinkAttachment {
    id: string;
    url: string;
    mimeType: string;
    fileName?: string;
}
interface GlinkUploadInitResponse {
    imageId: string;
    uploadUrl: string;
    publicUrl: string;
}
interface GlinkUploadedFile {
    imageId: string;
    publicUrl: string;
    fileName: string;
    fileType: string;
}
interface GlinkChangelogChange {
    id: string;
    title: string;
    tag?: string | null;
}
interface GlinkChangelogMedia {
    url: string;
    mimeType: string;
}
interface GlinkChangelogEntry {
    id: string;
    emoji?: string | null;
    content: string;
    media?: GlinkChangelogMedia[];
}
interface GlinkChangelog {
    id: string;
    title: string;
    slug: string;
    version: string | null;
    publishedAt: string;
    url: string;
    changes: GlinkChangelogChange[];
    entries: GlinkChangelogEntry[];
    seen: boolean;
    seenAt: string | null;
    read: boolean;
    readAt: string | null;
}
type GlinkVisibilityMode = "cumulative" | "exact";
interface GlinkListChangelogsOptions {
    limit?: number;
    channel?: string;
    app?: string;
    mode?: GlinkVisibilityMode;
    /** Compatibility alias for `mode`. */
    visibilityMode?: GlinkVisibilityMode;
    signal?: AbortSignal;
}
interface GlinkChangelogsResponse {
    changelogs: GlinkChangelog[];
    unseenCount: number;
    unreadCount: number;
}
type GlinkRequestStatusFilter = "open" | "closed" | "all";
type GlinkOwnerActivityKind = "owner_reply" | "status_change" | null;
type GlinkRequestUnreadReason = "owner_reply" | "status_change" | (string & {}) | null;
interface GlinkRequestListItem {
    id: string;
    title: string;
    contentPreview: string;
    createdAt: string;
    updatedAt: string;
    closed: boolean;
    public: boolean;
    statusLabel: string;
    statusColor: string | null;
    category: GlinkCategory | null;
    commentCount: number;
    lastCommentAt: string | null;
    lastCommentByOwner: boolean;
    lastStatusChangeAt: string | null;
    lastOwnerActivityAt: string | null;
    lastOwnerActivityKind: GlinkOwnerActivityKind;
    claimed: boolean;
    seen: boolean;
    seenAt: string | null;
    read: boolean;
    readAt: string | null;
    unread: boolean;
    unreadReason: GlinkRequestUnreadReason;
}
interface GlinkRequestsResponse {
    requests: GlinkRequestListItem[];
    unreadCount: number;
}
interface GlinkCreateRequestInput {
    title: string;
    content: string;
    categoryId?: string;
    imageIds?: string[];
    meta?: Record<string, unknown>;
    emailProof?: string;
}
interface GlinkCreatedRequest {
    id: string;
    title: string;
    content: string;
    createdAt: string;
    updatedAt: string;
    public: boolean;
    approved: boolean;
    closed: boolean;
    locked: boolean;
    deletedAt: string | null;
    projectId: string;
    requestCategoryId: string | null;
    roadmapEntryId: string | null;
    category: GlinkCategory | null;
    statusLabel: string;
    claimed: boolean;
}
interface GlinkCommentAuthor {
    kind: "guest" | "owner" | "user";
    name?: string | null;
    avatarUrl?: string | null;
}
interface GlinkComment {
    id: string;
    text: string;
    createdAt: string;
    author: GlinkCommentAuthor;
    images: GlinkAttachment[];
}
interface GlinkThreadEvent {
    id: string;
    event: string;
    createdAt: string;
    byOwner: boolean;
}
interface GlinkThread {
    id: string;
    title: string;
    content: string;
    createdAt: string;
    updatedAt: string;
    closed: boolean;
    public: boolean;
    statusLabel: string;
    statusColor: string | null;
    claimed: boolean;
    category: GlinkCategory | null;
    images: GlinkAttachment[];
    events: GlinkThreadEvent[];
    comments: GlinkComment[];
    seen: boolean;
    read: boolean;
    unread: boolean;
    unreadReason: GlinkRequestUnreadReason;
}
interface GlinkVerifyStart {
    challengeId: string;
    expiresAt: string;
    resendAfterSeconds: number;
}
interface GlinkVerifyConfirm {
    verified: boolean;
    email: string;
    emailProof: string;
    expiresAt: string;
}
interface GlinkClaimableRequest {
    id: string;
    title: string;
    createdAt: string;
    category: GlinkCategory | null;
    sourceApp?: string | null;
}
interface GlinkClaimHandoff {
    handoffToken: string;
    claimUrl: string;
    expiresAt: string;
    email: string;
    claimableCount: number;
    requests: GlinkClaimableRequest[];
}
interface GlinkClaimPreview {
    email: string;
    sourceApp: string | null;
    projectName: string;
    expiresAt: string;
    requests: GlinkClaimableRequest[];
}
interface GlinkClaimConfirmResult {
    claimedCount: number;
    dismissedCount: number;
    claimedIds: string[];
    dismissedIds: string[];
}
type GlinkEmbedKind = "widget" | "create-request" | "changelog-summary" | "version-summary";
type GlinkEmbedTheme = "light" | "dark" | "system";
interface GlinkEmbedOptions {
    baseUrl?: string;
    username: string;
    projectSlug: string;
    kind: GlinkEmbedKind;
    slug?: string;
    versionFrom?: string;
    versionTo?: string;
    theme?: GlinkEmbedTheme;
    backgroundColor?: string;
    token?: string;
    activationId?: string;
    /** Release channel slug (used on `widget` embeds). */
    channel?: string;
    /** App/product slug scope (used on `widget` embeds). */
    app?: string;
    /** Release channel visibility mode (`cumulative` | `exact`, used on `widget` embeds). */
    mode?: GlinkVisibilityMode;
    /** Whether to show the channel switcher in `widget` embeds. */
    switcher?: boolean;
}
interface GlinkEmbedUrlResponse {
    url: string;
    expiresAt?: string | null;
}
interface GlinkOkResponse {
    ok: true;
}
interface GlinkOkCountResponse {
    ok: true;
    count: number;
}
interface GlinkCloseReopenResponse {
    id: string;
    closed: boolean;
}
interface GlinkOAuthPopupResult {
    ok: boolean;
    error?: string;
    closed?: boolean;
    account?: GlinkAccountProfile;
}
interface GlinkDesktopAuthStartInput {
    email: string;
    deviceName?: string;
}
interface GlinkDesktopAuthConfirmInput {
    challengeId: string;
    email: string;
    code: string;
    deviceName?: string;
}
interface GlinkDesktopAuthSession {
    token: string;
    expiresAt: string;
    email: string;
    ownerId: string;
}
interface GlinkDesktopOAuthStartResponse {
    authorizeUrl: string;
    pollToken: string;
    expiresAt: string;
}
type GlinkDesktopOAuthPollResponse = {
    status: "pending";
} | {
    status: "completed";
    account: GlinkAccountProfile;
} | {
    status: "failed";
    error: string;
};
interface GlinkTokenStorage {
    get(): Promise<string | null> | string | null;
    set(token: string): Promise<void> | void;
    clear(): Promise<void> | void;
}
declare class GlinkApiError extends Error {
    readonly status: number;
    readonly code?: string;
    readonly details?: unknown;
    constructor(message: string, status: number, code?: string, details?: unknown);
}

declare const GLINK_ALLOWED_IMAGE_TYPES: readonly ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"];
declare const GLINK_ALLOWED_VIDEO_TYPES: readonly ["video/mp4", "video/webm", "video/quicktime"];
declare const GLINK_ALLOWED_UPLOAD_TYPES: readonly ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "video/mp4", "video/webm", "video/quicktime"];
declare const GLINK_MAX_IMAGE_BYTES: number;
declare const GLINK_MAX_VIDEO_BYTES: number;
declare function isGlinkImageMime(mimeType: string): boolean;
declare function isGlinkVideoMime(mimeType: string): boolean;
declare function validateGlinkUploadFile(file: {
    name?: string;
    type: string;
    size: number;
}): void;
interface GlinkClientOptions {
    /** Host app BFF base URL. @default "/api/glink" */
    baseUrl?: string;
    /** Custom fetch implementation (useful for SSR or tests). */
    fetchImpl?: typeof fetch;
    /** Fetch credentials mode for BFF calls. @default "include" */
    credentials?: RequestCredentials;
    /** Optional extra headers sent to the host BFF (never sent to presigned PUT URLs). */
    headers?: Record<string, string>;
    /**
     * Optional sync/async header resolver merged into BFF calls
     * (never sent to presigned object-storage PUT URLs).
     */
    getHeaders?: () => Promise<Record<string, string>> | Record<string, string>;
}
interface GlinkUploadFileOptions {
    onProgress?: (progress: number) => void;
    emailProof?: string;
    signal?: AbortSignal;
}
interface GlinkEmbedUrlQuery {
    kind: GlinkEmbedKind;
    slug?: string;
    versionFrom?: string;
    versionTo?: string;
    theme?: GlinkEmbedTheme;
    backgroundColor?: string;
    channel?: string;
    app?: string;
    mode?: GlinkVisibilityMode;
    switcher?: boolean;
    authenticated?: boolean;
    /** Compatibility alias for `authenticated`. */
    mintSession?: boolean;
    activationId?: string;
    signal?: AbortSignal;
}
interface GlinkClient {
    readonly baseUrl: string;
    getStatus(signal?: AbortSignal): Promise<GlinkStatus>;
    getChangelogs(options?: GlinkListChangelogsOptions): Promise<GlinkChangelogsResponse>;
    listChangelogs(options?: GlinkListChangelogsOptions): Promise<GlinkChangelogsResponse>;
    markChangelogsSeen(ids?: string[]): Promise<GlinkOkCountResponse>;
    markChangelogsRead(ids?: string[]): Promise<GlinkOkCountResponse>;
    markChangelogsUnread(ids: string[]): Promise<GlinkOkCountResponse>;
    getRequests(options?: {
        status?: GlinkRequestStatusFilter;
        signal?: AbortSignal;
    }): Promise<GlinkRequestsResponse>;
    createRequest(input: GlinkCreateRequestInput): Promise<GlinkCreatedRequest>;
    getRequest(id: string, options?: {
        signal?: AbortSignal;
    }): Promise<GlinkThread>;
    markRequestRead(id: string): Promise<GlinkOkResponse>;
    markRequestUnread(id: string): Promise<GlinkOkResponse>;
    addComment(requestId: string, input: {
        text: string;
        imageIds?: string[];
    }): Promise<GlinkComment>;
    closeRequest(id: string): Promise<GlinkCloseReopenResponse>;
    reopenRequest(id: string): Promise<GlinkCloseReopenResponse>;
    createUpload(input: {
        fileName: string;
        fileType: string;
        fileSize: number;
        emailProof?: string;
        signal?: AbortSignal;
    }): Promise<GlinkUploadInitResponse>;
    uploadFile(file: File, options?: GlinkUploadFileOptions): Promise<GlinkUploadedFile>;
    startVerify(): Promise<GlinkVerifyStart>;
    confirmVerify(input: {
        challengeId: string;
        code: string;
    }): Promise<GlinkVerifyConfirm>;
    getAccountConnectUrl(options?: {
        popup?: boolean;
        returnTo?: string;
    }): string;
    disconnectAccount(): Promise<GlinkOkResponse>;
    startClaimHandoff(): Promise<GlinkClaimHandoff>;
    previewClaim(handoffToken: string): Promise<GlinkClaimPreview>;
    confirmClaim(input: {
        handoffToken: string;
        requestIds: string[];
        dismissIds?: string[];
    }): Promise<GlinkClaimConfirmResult>;
    getEmbedUrl(query: GlinkEmbedUrlQuery): Promise<GlinkEmbedUrlResponse>;
}
declare function createGlinkClient(options?: GlinkClientOptions): GlinkClient;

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

type GlinkThemeMode = "light" | "dark" | "auto";
interface GlinkProviderProps extends GlinkClientOptions {
    /** Optional external store instance (takes precedence over client/baseUrl/fetchImpl). */
    store?: GlinkStore;
    /** Optional pre-configured client instance (e.g. from `createDesktopGlinkClient`). */
    client?: GlinkClient;
    /** Explicitly enable/disable desktop mode. Auto-detected when using `createDesktopGlinkClient`. */
    desktopMode?: boolean;
    /** Optional external URL opener (e.g. Electron `shell.openExternal`). */
    openExternalUrl?: (url: string) => Promise<void> | void;
    /** Polling interval in ms. Set 0 to disable. @default 60000 */
    pollIntervalMs?: number;
    /** Refresh status on window focus / visibility change. @default true */
    refreshOnFocus?: boolean;
    /** Automatically fetch status and start polling on mount. @default true */
    autoFetch?: boolean;
    /** Default visual theme applied to Glink components. @default "auto" */
    theme?: GlinkThemeMode;
    /** Optional release channel slug scoped on changelog queries and widget embeds. */
    channel?: string;
    /** Optional product/app slug scoped on changelog queries and widget embeds. */
    app?: string;
    /** Optional release channel visibility mode (`cumulative` | `exact`). */
    visibilityMode?: GlinkVisibilityMode;
    children: ReactNode;
}
declare function GlinkProvider({ store: externalStore, client, desktopMode, openExternalUrl, baseUrl, fetchImpl, credentials, headers, getHeaders, pollIntervalMs, refreshOnFocus, autoFetch, theme, channel, app, visibilityMode, children, }: GlinkProviderProps): react.JSX.Element;
declare function useGlink(): {
    store: GlinkStore;
    client: GlinkClient;
    snapshot: GlinkSnapshot;
    theme: GlinkThemeMode;
    autoFetch: boolean;
    desktopMode: boolean;
    openExternalUrl?: (url: string) => Promise<void> | void;
};
declare function useGlinkStatus(): {
    status: GlinkStatus | null;
    loading: boolean;
    error: GlinkApiError | null;
    refresh: () => Promise<GlinkStatus>;
};
declare function useGlinkBell(): {
    totalUnread: number;
    unreadChangelogs: number;
    unseenChangelogs: number;
    unreadRequests: number;
    badgeText: string | null;
    refresh: () => Promise<GlinkStatus>;
};
declare function useGlinkChangelogs(): {
    changelogs: GlinkChangelog[];
    loaded: boolean;
    channel: string | null;
    app: string | null;
    visibilityMode: GlinkVisibilityMode | null;
    unseenCount: number;
    unreadCount: number;
    loading: boolean;
    error: GlinkApiError | null;
    refresh: (options?: number | GlinkListChangelogsOptions) => Promise<GlinkChangelog[]>;
    setChannel: (channel: string | null | undefined) => void;
    markSeen: (ids?: string[]) => Promise<void>;
    markRead: (ids?: string[]) => Promise<void>;
    markUnread: (ids: string[]) => Promise<void>;
    markAllRead: () => Promise<void>;
};
declare function useGlinkRequests(): {
    requests: GlinkRequestListItem[];
    loaded: boolean;
    unreadCount: number;
    loading: boolean;
    submitting: boolean;
    error: GlinkApiError | null;
    refresh: (status?: GlinkRequestStatusFilter) => Promise<GlinkRequestListItem[]>;
    createRequest: (input: GlinkCreateRequestInput) => Promise<GlinkCreatedRequest>;
    markRead: (id: string) => Promise<void>;
    markUnread: (id: string) => Promise<void>;
    closeRequest: (id: string) => Promise<void>;
    reopenRequest: (id: string) => Promise<void>;
};
declare function useGlinkThread(id: string | null): {
    thread: GlinkThread | null;
    loading: boolean;
    submitting: boolean;
    error: GlinkApiError | null;
    refresh: () => Promise<GlinkThread> | Promise<null>;
    addComment: (input: {
        text: string;
        imageIds?: string[];
    }) => Promise<GlinkComment>;
    close: () => Promise<void>;
    reopen: () => Promise<void>;
    markRead: () => Promise<void>;
    markUnread: () => Promise<void>;
};
interface GlinkUploadItem {
    localId: string;
    fileName: string;
    fileType: string;
    fileSize: number;
    previewUrl: string | null;
    status: "uploading" | "ready" | "error";
    progress: number;
    imageId?: string;
    publicUrl?: string;
    error?: string;
}
declare function useGlinkUpload(): {
    uploads: GlinkUploadItem[];
    uploading: boolean;
    readyImageIds: string[];
    error: string | null;
    uploadFiles: (files: FileList | File[], emailProof?: string) => Promise<GlinkUploadedFile[]>;
    removeUpload: (localId: string) => void;
    clearUploads: () => void;
};
declare function useGlinkAccount(): {
    glinkAccount: GlinkAccountProfile | null;
    reportingEmail: string | null;
    emailVerified: boolean;
    canReport: boolean;
    emailProof: string | null;
    emailProofExpiresAt: number | null;
    desktopMode: boolean;
    needsDesktopAuth: boolean;
    hasDesktopSession: boolean;
    checkEmailProofExpiry: () => boolean;
    connect: (options?: GlinkConnectPopupOptions) => Promise<GlinkOAuthPopupResult>;
    disconnect: () => Promise<void>;
    startVerify: () => Promise<GlinkVerifyStart>;
    confirmVerify: (challengeId: string, code: string) => Promise<GlinkVerifyConfirm>;
    startDesktopAuth: (email: string, deviceName?: string) => Promise<GlinkVerifyStart>;
    confirmDesktopAuth: (input: GlinkDesktopAuthConfirmInput) => Promise<GlinkDesktopAuthSession>;
    signOutDesktop: () => Promise<void>;
    startClaimHandoff: () => Promise<GlinkClaimHandoff>;
    previewClaim: (token: string) => Promise<GlinkClaimPreview>;
    confirmClaim: (token: string, requestIds: string[], dismissIds?: string[]) => Promise<GlinkClaimConfirmResult>;
};

type GlinkDiagnosticsProvider = () => Promise<string | null> | string | null;
interface GlinkReportDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    defaultCategory?: "bug" | "feature" | "improvement" | (string & {});
    collectMeta?: () => Record<string, unknown>;
    /**
     * Optional async diagnostics collector. Runs strictly asynchronously on submit
     * only when the user opts in via the "Include diagnostics" checkbox. Never touches
     * the system clipboard or blocks dialog open.
     */
    diagnosticsProvider?: GlinkDiagnosticsProvider;
    /** Initial checked state for the "Include diagnostics" checkbox. @default false */
    defaultIncludeDiagnostics?: boolean;
    onSubmitted?: (created: GlinkCreatedRequest) => void;
    theme?: GlinkThemeMode;
    className?: string;
}
declare function GlinkReportDialog({ open, onOpenChange, defaultCategory, collectMeta, diagnosticsProvider, defaultIncludeDiagnostics, onSubmitted, theme: themeProp, className, }: GlinkReportDialogProps): react.JSX.Element | null;

type GlinkBellTab = "changelogs" | "requests";
interface GlinkNotificationBellProps {
    defaultOpen?: boolean;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    defaultTab?: GlinkBellTab;
    activeTab?: GlinkBellTab;
    onTabChange?: (tab: GlinkBellTab) => void;
    onOpenReport?: (category?: string) => void;
    collectMeta?: () => Record<string, unknown>;
    diagnosticsProvider?: GlinkDiagnosticsProvider;
    defaultIncludeDiagnostics?: boolean;
    align?: "left" | "right";
    theme?: GlinkThemeMode;
    className?: string;
    buttonClassName?: string;
    popoverClassName?: string;
}
declare function GlinkNotificationBell({ defaultOpen, open: controlledOpen, onOpenChange, defaultTab, activeTab: controlledTab, onTabChange, onOpenReport, collectMeta, diagnosticsProvider, defaultIncludeDiagnostics, align, theme: themeProp, className, buttonClassName, popoverClassName, }: GlinkNotificationBellProps): react.JSX.Element | null;

interface GlinkThreadViewProps {
    requestId: string;
    onBack?: () => void;
    className?: string;
}
declare function GlinkThreadView({ requestId, onBack, className, }: GlinkThreadViewProps): react.JSX.Element | null;

interface GlinkAttachmentPickerProps {
    uploads: GlinkUploadItem[];
    onAddFiles: (files: FileList | File[]) => void;
    onRemove: (localId: string) => void;
    disabled?: boolean;
    compact?: boolean;
    className?: string;
}
declare function GlinkAttachmentPicker({ uploads, onAddFiles, onRemove, disabled, compact, className, }: GlinkAttachmentPickerProps): react.JSX.Element;

interface GlinkClaimModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialHandoff?: GlinkClaimHandoff | null;
    theme?: GlinkThemeMode;
    className?: string;
    onCompleted?: (result: GlinkClaimConfirmResult) => void;
}
declare function GlinkClaimModal({ open, onOpenChange, initialHandoff, theme: themeProp, className, onCompleted, }: GlinkClaimModalProps): react.JSX.Element | null;

interface GlinkEmbedProps {
    kind: GlinkEmbedKind;
    /** Glink username (required when `authenticated` is false). */
    username?: string;
    /** Glink project slug (required when `authenticated` is false). */
    projectSlug?: string;
    /** Glink server origin. @default "https://glink.so" */
    baseUrl?: string;
    slug?: string;
    versionFrom?: string;
    versionTo?: string;
    theme?: GlinkEmbedTheme;
    backgroundColor?: string;
    token?: string;
    activationId?: string;
    /** Optional release channel slug (used on `widget` embeds). */
    channel?: string;
    /** Optional product/app slug scope (used on `widget` embeds). */
    app?: string;
    /** Optional release channel visibility mode (`cumulative` | `exact`, used on `widget` embeds). */
    mode?: GlinkVisibilityMode;
    /** Optional channel switcher toggle (`true` | `false`, used on `widget` embeds). */
    switcher?: boolean;
    /**
     * When true, asks the host app BFF (`GET /api/glink/embed-url`) to build
     * the themed embed URL and optionally mint a short-lived reporter session token.
     */
    authenticated?: boolean;
    title?: string;
    minHeight?: number;
    maxHeight?: number;
    autoResize?: boolean;
    sandbox?: string;
    className?: string;
    style?: CSSProperties;
    onResize?: (height: number) => void;
    onLoad?: () => void;
    onError?: (error: Error) => void;
}
declare function GlinkEmbed({ kind, username, projectSlug, baseUrl, slug, versionFrom, versionTo, theme, backgroundColor, token, activationId, channel: channelProp, app: appProp, mode: modeProp, switcher, authenticated, title, minHeight, maxHeight, autoResize, sandbox, className, style, onResize, onLoad, onError, }: GlinkEmbedProps): react.JSX.Element;

interface GlinkSpotlightCommandItem {
    readonly id: string;
    readonly label: string;
    readonly keywords?: readonly string[];
    readonly badge?: string;
    readonly onSelect: () => void;
    readonly meta?: Readonly<Record<string, unknown>>;
}
interface CreateGlinkSpotlightCommandsOptions {
    onOpenReport?: (category?: "bug" | "feature" | "improvement" | string) => void;
    onOpenChangelog?: () => void;
    onOpenRequests?: () => void;
    unreadChangelogs?: number;
    unreadRequests?: number;
}
/**
 * Returns a ready-to-drop command array structurally compatible with
 * `@kitze/command-palette`'s `CommandItem[]`.
 */
declare function createGlinkSpotlightCommands(options: CreateGlinkSpotlightCommandsOptions): GlinkSpotlightCommandItem[];

export { GlinkNotificationBell as $, type GlinkChangelogsResponse as A, type GlinkClaimConfirmResult as B, type CreateGlinkSpotlightCommandsOptions as C, type GlinkClaimHandoff as D, GlinkClaimModal as E, type GlinkClaimModalProps as F, type GlinkEmbedOptions as G, type GlinkClaimPreview as H, type GlinkClaimableRequest as I, type GlinkClientOptions as J, type GlinkCloseReopenResponse as K, type GlinkComment as L, type GlinkCommentAuthor as M, type GlinkConnectPopupOptions as N, type GlinkCreateRequestInput as O, type GlinkCreatedRequest as P, type GlinkDesktopAuthStartInput as Q, type GlinkDiagnosticsProvider as R, GlinkEmbed as S, type GlinkEmbedKind as T, type GlinkEmbedProps as U, type GlinkEmbedTheme as V, type GlinkEmbedUrlQuery as W, type GlinkEmbedUrlResponse as X, type GlinkErrorState as Y, type GlinkListChangelogsOptions as Z, type GlinkLoadingState as _, type GlinkVisibilityMode as a, type GlinkNotificationBellProps as a0, type GlinkOkCountResponse as a1, type GlinkOwnerActivityKind as a2, GlinkProvider as a3, type GlinkProviderProps as a4, GlinkReportDialog as a5, type GlinkReportDialogProps as a6, type GlinkRequestListItem as a7, type GlinkRequestStatusFilter as a8, type GlinkRequestUnreadReason as a9, useGlinkStatus as aA, useGlinkThread as aB, useGlinkUpload as aC, validateGlinkUploadFile as aD, type GlinkRequestsResponse as aa, type GlinkSnapshot as ab, type GlinkSpotlightCommandItem as ac, type GlinkStatus as ad, GlinkStore as ae, type GlinkStoreOptions as af, type GlinkThemeMode as ag, type GlinkThread as ah, type GlinkThreadEvent as ai, GlinkThreadView as aj, type GlinkThreadViewProps as ak, type GlinkUploadFileOptions as al, type GlinkUploadInitResponse as am, type GlinkUploadItem as an, type GlinkUploadedFile as ao, type GlinkVerifyConfirm as ap, createGlinkClient as aq, createGlinkSpotlightCommands as ar, createGlinkStore as as, isGlinkImageMime as at, isGlinkVideoMime as au, useGlink as av, useGlinkAccount as aw, useGlinkBell as ax, useGlinkChangelogs as ay, useGlinkRequests as az, type GlinkClient as b, type GlinkVerifyStart as c, type GlinkDesktopAuthConfirmInput as d, type GlinkDesktopAuthSession as e, type GlinkOkResponse as f, type GlinkDesktopOAuthStartResponse as g, type GlinkDesktopOAuthPollResponse as h, type GlinkOAuthPopupResult as i, type GlinkAccountProfile as j, type GlinkTokenStorage as k, GLINK_ALLOWED_IMAGE_TYPES as l, GLINK_ALLOWED_UPLOAD_TYPES as m, GLINK_ALLOWED_VIDEO_TYPES as n, GLINK_MAX_IMAGE_BYTES as o, GLINK_MAX_VIDEO_BYTES as p, GlinkApiError as q, type GlinkAttachment as r, GlinkAttachmentPicker as s, type GlinkAttachmentPickerProps as t, type GlinkBellTab as u, type GlinkCategory as v, type GlinkChangelog as w, type GlinkChangelogChange as x, type GlinkChangelogEntry as y, type GlinkChangelogMedia as z };
