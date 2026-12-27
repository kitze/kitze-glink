interface IntakeTokenStore {
    get(): string | null | undefined | Promise<string | null | undefined>;
    set(token: string): void | Promise<void>;
}
interface IntakeAttachment {
    id: string;
    url: string;
    mimeType: string;
    fileSize: number;
    requiresAuth: boolean;
}
interface IntakeComment {
    id: string;
    text: string;
    createdAt: string;
    mine: boolean;
    author: {
        kind: "reporter" | "owner" | "user" | "guest";
        name?: string;
        avatarUrl?: string;
    };
    attachments: IntakeAttachment[];
}
interface IntakeReport {
    id: string;
    title: string;
    content?: string;
    contentPreview?: string;
    public: boolean;
    closed: boolean;
    locked: boolean;
    status: string;
    statusColor: string | null;
    category: {
        id: string;
        name: string;
    } | null;
    mine: boolean;
    claimed?: boolean;
    commentCount: number;
    lastOwnerReplyAt: string | null;
    createdAt: string;
    updatedAt: string;
    attachments?: IntakeAttachment[];
    comments?: IntakeComment[];
}
interface IntakeNewReport {
    title: string;
    content: string;
    public?: boolean;
    categoryId?: string;
    reporterEmail?: string;
    reporterName?: string;
    attachmentIds?: string[];
    meta?: Record<string, string | number | boolean | null>;
}
/** A release channel, public alias or project-defined channel slug. */
type IntakeChannel = string;
interface IntakeChangelog {
    id: string;
    title: string;
    slug: string;
    version: string | null;
    channel: IntakeChannel;
    publishedAt: string;
    url: string;
    changes: {
        id: string;
        title: string;
        tag: string;
    }[];
    entries: {
        id: string;
        emoji: string | null;
        content: string;
        media: {
            url: string;
            mimeType: string;
        }[];
    }[];
}
interface IntakeDigestChange {
    id: string;
    title: string;
    tag: string;
    changelogId: string;
    version: string;
    publishedAt: string;
    url: string;
}
interface IntakeDigest {
    direction: "initial" | "current" | "downgrade" | "upgrade";
    fromVersion: string;
    toVersion: string | null;
    channel: IntakeChannel | null;
    releaseCount: number;
    title: string;
    groups: Record<"features" | "improvements" | "bugFixes" | "other", IntakeDigestChange[]>;
    releases: IntakeChangelog[];
}
interface IntakeStatus {
    channel: IntakeChannel | null;
    since: string | null;
    checkedAt: string;
    unreadCount: number;
    unreadChangelogs: number;
    unreadReplies: number | null;
    latest: Pick<IntakeChangelog, "id" | "title" | "version" | "channel" | "publishedAt" | "url"> | null;
}
interface IntakeClaimLink {
    claimUrl: string;
    claimExpiresAt: string;
}
interface IntakeChallenge {
    challengeId: string;
    nonce: string;
    difficultyBits: number;
    algorithm: "sha256-leading-zero-bits";
    inputFormat: "<nonce>:<solution>";
    expiresAt: string;
}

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
    requiresAuth?: boolean;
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
    digest?: IntakeDigest;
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
    nextCursor?: string | null;
    requests: GlinkRequestListItem[];
    unreadCount: number;
}
interface GlinkCreateRequestInput {
    reporterEmail?: string;
    reporterName?: string;
    title: string;
    content: string;
    categoryId?: string;
    imageIds?: string[];
    meta?: Record<string, unknown>;
    emailProof?: string;
}
interface GlinkCreatedRequest {
    claimUrl?: string;
    claimExpiresAt?: string;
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
    locked?: boolean;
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
interface GlinkPrepareFileContext {
    signal: AbortSignal;
    maxBytes: number;
    allowedMimeTypes: readonly string[];
    intake: boolean;
    onProgress: (progress: number) => void;
}
type GlinkPrepareFile = (file: File, context: GlinkPrepareFileContext) => Promise<File> | File;
interface GlinkRawFileLimits {
    image?: number;
    video?: number;
}

interface GlinkIntakeOptions {
    intakeKey: string;
    baseOrigin?: string;
    channel?: IntakeChannel;
    appSlug?: string;
    currentVersion?: string;
    lastSeenVersion?: string;
    reporterTokenStorage?: IntakeTokenStore;
    fetchImpl?: typeof fetch;
}
declare const GLINK_INTAKE_MAX_IMAGE_BYTES: number;
declare const GLINK_INTAKE_MAX_VIDEO_BYTES: number;
declare const GLINK_INTAKE_MAX_FILES = 5;
/** @deprecated Use the per-type Intake limits instead. */
declare const GLINK_INTAKE_MAX_BYTES: number;
declare function createGlinkIntakeClient(options: GlinkIntakeOptions): {
    baseUrl: string;
    getStatus({ since, channel, app, signal, }?: {
        channel?: IntakeChannel;
        app?: string;
        signal?: AbortSignal;
    } & {
        since?: string;
    }): Promise<IntakeStatus>;
    getChangelogs({ channel, app, limit, signal, }?: {
        channel?: IntakeChannel;
        app?: string;
        signal?: AbortSignal;
    } & {
        limit?: number;
    }): Promise<{
        changelogs: IntakeChangelog[];
    }>;
    getDigest(fromVersion?: string | undefined, toVersion?: string | undefined, selected?: string, app?: string | undefined, signal?: AbortSignal): Promise<IntakeDigest>;
    getCategories(signal?: AbortSignal): Promise<{
        categories: GlinkCategory[];
    }>;
    uploadAttachment(file: Blob, signal?: AbortSignal): Promise<IntakeAttachment>;
    getAttachment(id: string, signal?: AbortSignal): Promise<Blob>;
    createReport(report: Omit<IntakeNewReport, "meta"> & {
        meta?: Record<string, unknown>;
    }, signal?: AbortSignal): Promise<{
        report: IntakeReport;
    } & IntakeClaimLink>;
    getReports({ limit, cursor, signal, }?: {
        limit?: number;
        cursor?: string;
        signal?: AbortSignal;
    }): Promise<{
        reports: IntakeReport[];
        nextCursor: string | null;
    }>;
    getReport(id: string, signal?: AbortSignal): Promise<{
        report: IntakeReport;
    }>;
    addComment(id: string, text: string, attachmentIds?: string[], signal?: AbortSignal): Promise<{
        comment: IntakeComment;
    }>;
    createClaimLink(id: string, signal?: AbortSignal): Promise<IntakeClaimLink>;
};
type GlinkIntakeClient = ReturnType<typeof createGlinkIntakeClient>;

declare const GLINK_ALLOWED_IMAGE_TYPES: readonly ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"];
declare const GLINK_ALLOWED_VIDEO_TYPES: readonly ["video/mp4", "video/webm", "video/quicktime"];
declare const GLINK_ALLOWED_UPLOAD_TYPES: readonly ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "video/mp4", "video/webm", "video/quicktime"];
declare const GLINK_MAX_IMAGE_BYTES: number;
declare const GLINK_MAX_VIDEO_BYTES: number;
declare const GLINK_DEFAULT_MAX_RAW_IMAGE_BYTES: number;
declare const GLINK_DEFAULT_MAX_RAW_VIDEO_BYTES: number;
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
    readonly intake?: GlinkIntakeClient;
    markRepliesRead?(): void;
    /** Intake counts individual owner replies in its badge. */
    getUnreadReplyCount?(id: string): number;
    getStatus(signal?: AbortSignal, scope?: GlinkListChangelogsOptions): Promise<GlinkStatus>;
    getChangelogs(options?: GlinkListChangelogsOptions): Promise<GlinkChangelogsResponse>;
    listChangelogs(options?: GlinkListChangelogsOptions): Promise<GlinkChangelogsResponse>;
    markChangelogsSeen(ids?: string[]): Promise<GlinkOkCountResponse>;
    markChangelogsRead(ids?: string[]): Promise<GlinkOkCountResponse>;
    markChangelogsUnread(ids: string[]): Promise<GlinkOkCountResponse>;
    getRequests(options?: {
        cursor?: string;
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

export { type GlinkRequestStatusFilter as $, type GlinkComment as A, type GlinkCommentAuthor as B, type GlinkCreateRequestInput as C, type GlinkCreatedRequest as D, type GlinkDesktopAuthConfirmInput as E, type GlinkDesktopAuthSession as F, GLINK_ALLOWED_IMAGE_TYPES as G, type GlinkDesktopAuthStartInput as H, type GlinkDesktopOAuthPollResponse as I, type GlinkDesktopOAuthStartResponse as J, type GlinkEmbedKind as K, type GlinkEmbedOptions as L, type GlinkEmbedPrefill as M, type GlinkEmbedTheme as N, type GlinkEmbedUrlQuery as O, type GlinkEmbedUrlResponse as P, type GlinkIntakeClient as Q, type GlinkIntakeOptions as R, type GlinkListChangelogsOptions as S, type GlinkOAuthPopupResult as T, type GlinkOkCountResponse as U, type GlinkOkResponse as V, type GlinkOwnerActivityKind as W, type GlinkPrepareFile as X, type GlinkPrepareFileContext as Y, type GlinkRawFileLimits as Z, type GlinkRequestListItem as _, GLINK_ALLOWED_UPLOAD_TYPES as a, type GlinkRequestUnreadReason as a0, type GlinkRequestsResponse as a1, type GlinkStatus as a2, type GlinkThread as a3, type GlinkThreadEvent as a4, type GlinkTokenStorage as a5, type GlinkUploadFileOptions as a6, type GlinkUploadInitResponse as a7, type GlinkUploadedFile as a8, type GlinkVerifyConfirm as a9, type GlinkVerifyStart as aa, type GlinkVisibilityMode as ab, type IntakeAttachment as ac, type IntakeChallenge as ad, type IntakeChangelog as ae, type IntakeChannel as af, type IntakeClaimLink as ag, type IntakeComment as ah, type IntakeDigest as ai, type IntakeDigestChange as aj, type IntakeNewReport as ak, type IntakeReport as al, type IntakeStatus as am, type IntakeTokenStore as an, createGlinkClient as ao, createGlinkIntakeClient as ap, isGlinkImageMime as aq, isGlinkVideoMime as ar, validateGlinkUploadFile as as, GLINK_ALLOWED_VIDEO_TYPES as b, GLINK_DEFAULT_MAX_RAW_IMAGE_BYTES as c, GLINK_DEFAULT_MAX_RAW_VIDEO_BYTES as d, GLINK_INTAKE_MAX_BYTES as e, GLINK_INTAKE_MAX_FILES as f, GLINK_INTAKE_MAX_IMAGE_BYTES as g, GLINK_INTAKE_MAX_VIDEO_BYTES as h, GLINK_MAX_IMAGE_BYTES as i, GLINK_MAX_VIDEO_BYTES as j, type GlinkAccountProfile as k, GlinkApiError as l, type GlinkAttachment as m, type GlinkCategory as n, type GlinkChangelog as o, type GlinkChangelogChange as p, type GlinkChangelogEntry as q, type GlinkChangelogMedia as r, type GlinkChangelogsResponse as s, type GlinkClaimConfirmResult as t, type GlinkClaimHandoff as u, type GlinkClaimPreview as v, type GlinkClaimableRequest as w, type GlinkClient as x, type GlinkClientOptions as y, type GlinkCloseReopenResponse as z };
