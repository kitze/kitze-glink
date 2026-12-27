import { l as GlinkApiError, a2 as GlinkStatus, ab as GlinkVisibilityMode, o as GlinkChangelog, ai as IntakeDigest, _ as GlinkRequestListItem, a3 as GlinkThread, x as GlinkClient, y as GlinkClientOptions, S as GlinkListChangelogsOptions, $ as GlinkRequestStatusFilter, C as GlinkCreateRequestInput, D as GlinkCreatedRequest, A as GlinkComment, aa as GlinkVerifyStart, a9 as GlinkVerifyConfirm, E as GlinkDesktopAuthConfirmInput, F as GlinkDesktopAuthSession, T as GlinkOAuthPopupResult, u as GlinkClaimHandoff, v as GlinkClaimPreview, t as GlinkClaimConfirmResult } from './client-Bus1Q6Yy.js';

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
    digest?: IntakeDigest;
    changelogsLoaded: boolean;
    unseenChangelogsCount: number;
    unreadChangelogsCount: number;
    requests: GlinkRequestListItem[];
    requestsLoaded: boolean;
    nextRequestsCursor?: string | null;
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
    /** Optional error reporter for exceptions thrown by store subscribers. */
    onListenerError?: (error: unknown) => void;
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
    private readonly onListenerError?;
    private destroyed;
    private pollTimer;
    private pollingActive;
    private activePollIntervalMs;
    private manualPolling;
    private readonly pollingLeases;
    private autoStatusRefreshPromise;
    private focusCleanup;
    private emailProofTimer;
    private readonly activeCleanups;
    private lastFocusRefreshAt;
    private statusSeq;
    private changelogsSeq;
    private requestsSeq;
    private threadSeq;
    private localEventCounter;
    private statusMutationRev;
    private changelogsMutationRev;
    private requestsMutationRev;
    private readonly threadMutationRevs;
    private pendingSubmissions;
    private requestsStatusFilter;
    private readonly seenCommentIdsByRequest;
    private nextOpId;
    private readonly confirmedChangelogItems;
    private readonly lastCommittedChangelogOpId;
    private confirmedUnseenChangelogsCount;
    private confirmedUnreadChangelogsCount;
    private pendingChangelogOps;
    private readonly confirmedRequestReadState;
    private readonly lastCommittedRequestOpId;
    private confirmedUnreadRequestsCount;
    private pendingRequestOps;
    constructor(options?: GlinkStoreOptions);
    private invalidateChangelogsScope;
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
    private bumpThreadMutationRev;
    private matchesRequestsFilter;
    private triggerAutomaticStatusRefresh;
    private scheduleNextPollTick;
    private resolveEffectivePollInterval;
    private ensurePollingRunning;
    private haltPollingTimers;
    startPolling(intervalMs?: number): void;
    /**
     * Acquires a reference-counted polling lease (used by `<GlinkProvider />`).
     * Releasing the lease stops polling only when no other leases or manual
     * `startPolling()` calls remain active.
     */
    acquirePolling(intervalMs?: number): () => void;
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
    private applyPendingChangelogOps;
    private commitChangelogOpToConfirmed;
    private recomputeChangelogsSnapshot;
    private applyPendingRequestOps;
    private commitRequestOpToConfirmed;
    private recomputeRequestsSnapshot;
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
        cursor?: string;
        status?: GlinkRequestStatusFilter;
        signal?: AbortSignal;
    }): Promise<GlinkRequestListItem[]>;
    openThread(id: string, options?: {
        signal?: AbortSignal;
    }): Promise<GlinkThread>;
    closeActiveThread(): void;
    markRequestRead(id: string): Promise<void>;
    markRequestUnread(id: string): Promise<void>;
    private beginSubmission;
    private finishSubmission;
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
    private refreshStatusBounded;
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

export { type GlinkConnectPopupOptions as G, type GlinkErrorState as a, type GlinkLoadingState as b, type GlinkSnapshot as c, GlinkStore as d, type GlinkStoreOptions as e, createGlinkStore as f };
