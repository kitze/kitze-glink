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
type GlinkEmbedKind = "widget" | "create-request" | "bug" | "feedback" | "changelog-summary" | "version-summary";
/**
 * Values pre-filled into the public request form (`create-request`, `bug`,
 * `feedback` embeds). Sent as query params and sanitized again server-side.
 */
interface GlinkEmbedPrefill {
    title?: string;
    description?: string;
    /** Category id, name, or slug (e.g. `"bug"`). */
    category?: string;
    /** Single-line environment string appended to the report (e.g. `"Chrome 131 / macOS"`). */
    env?: string;
    guestEmail?: string;
}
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
    /** Request form prefill (used on `create-request`, `bug`, `feedback` embeds). */
    prefill?: GlinkEmbedPrefill;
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
    aborted?: boolean;
    timedOut?: boolean;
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
    onProgressError?: (error: unknown) => void;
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

export { type GlinkVerifyStart as $, type GlinkDesktopAuthStartInput as A, type GlinkDesktopOAuthPollResponse as B, type GlinkDesktopOAuthStartResponse as C, type GlinkEmbedKind as D, type GlinkEmbedOptions as E, type GlinkEmbedPrefill as F, GLINK_ALLOWED_IMAGE_TYPES as G, type GlinkEmbedTheme as H, type GlinkEmbedUrlQuery as I, type GlinkEmbedUrlResponse as J, type GlinkListChangelogsOptions as K, type GlinkOAuthPopupResult as L, type GlinkOkCountResponse as M, type GlinkOkResponse as N, type GlinkOwnerActivityKind as O, type GlinkRequestListItem as P, type GlinkRequestStatusFilter as Q, type GlinkRequestUnreadReason as R, type GlinkRequestsResponse as S, type GlinkStatus as T, type GlinkThread as U, type GlinkThreadEvent as V, type GlinkTokenStorage as W, type GlinkUploadFileOptions as X, type GlinkUploadInitResponse as Y, type GlinkUploadedFile as Z, type GlinkVerifyConfirm as _, GLINK_ALLOWED_UPLOAD_TYPES as a, type GlinkVisibilityMode as a0, createGlinkClient as a1, isGlinkImageMime as a2, isGlinkVideoMime as a3, validateGlinkUploadFile as a4, GLINK_ALLOWED_VIDEO_TYPES as b, GLINK_MAX_IMAGE_BYTES as c, GLINK_MAX_VIDEO_BYTES as d, type GlinkAccountProfile as e, GlinkApiError as f, type GlinkAttachment as g, type GlinkCategory as h, type GlinkChangelog as i, type GlinkChangelogChange as j, type GlinkChangelogEntry as k, type GlinkChangelogMedia as l, type GlinkChangelogsResponse as m, type GlinkClaimConfirmResult as n, type GlinkClaimHandoff as o, type GlinkClaimPreview as p, type GlinkClaimableRequest as q, type GlinkClient as r, type GlinkClientOptions as s, type GlinkCloseReopenResponse as t, type GlinkComment as u, type GlinkCommentAuthor as v, type GlinkCreateRequestInput as w, type GlinkCreatedRequest as x, type GlinkDesktopAuthConfirmInput as y, type GlinkDesktopAuthSession as z };
