import { createGlinkClient, type GlinkClient, type GlinkClientOptions } from "./client.js";
import {
  GlinkApiError,
  type GlinkChangelog,
  type GlinkClaimConfirmResult,
  type GlinkClaimHandoff,
  type GlinkClaimPreview,
  type GlinkComment,
  type GlinkCreatedRequest,
  type GlinkCreateRequestInput,
  type GlinkOAuthPopupResult,
  type GlinkRequestListItem,
  type GlinkRequestStatusFilter,
  type GlinkStatus,
  type GlinkThread,
  type GlinkVerifyConfirm,
  type GlinkVerifyStart,
} from "./types.js";

export interface GlinkLoadingState {
  status: boolean;
  changelogs: boolean;
  requests: boolean;
  thread: boolean;
  submitting: boolean;
}

export interface GlinkErrorState {
  status: GlinkApiError | null;
  changelogs: GlinkApiError | null;
  requests: GlinkApiError | null;
  thread: GlinkApiError | null;
}

export interface GlinkSnapshot {
  status: GlinkStatus | null;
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
  loading: GlinkLoadingState;
  errors: GlinkErrorState;
  lastSyncedAt: number | null;
}

export interface GlinkStoreOptions extends GlinkClientOptions {
  /** Pre-configured client instance. Overrides baseUrl/fetchImpl if provided. */
  client?: GlinkClient;
  /** Polling interval in ms when polling is active. Set to 0 to disable. @default 60000 */
  pollIntervalMs?: number;
  /** Refresh status on window focus / tab visible. @default true */
  refreshOnFocus?: boolean;
  /** Minimum ms between automatic focus refreshes. @default 15000 */
  focusRefreshThrottleMs?: number;
}

export interface GlinkConnectPopupOptions {
  width?: number;
  height?: number;
  timeoutMs?: number;
}

function toApiError(err: unknown): GlinkApiError {
  if (err instanceof GlinkApiError) return err;
  if (err instanceof Error) {
    return new GlinkApiError(err.message, 0, "CLIENT_ERROR");
  }
  return new GlinkApiError(String(err), 0, "CLIENT_ERROR");
}

function createInitialSnapshot(): GlinkSnapshot {
  return {
    status: null,
    changelogs: [],
    changelogsLoaded: false,
    unseenChangelogsCount: 0,
    unreadChangelogsCount: 0,
    requests: [],
    requestsLoaded: false,
    unreadRequestsCount: 0,
    activeThreadId: null,
    activeThread: null,
    threadsById: {},
    emailProof: null,
    loading: {
      status: false,
      changelogs: false,
      requests: false,
      thread: false,
      submitting: false,
    },
    errors: {
      status: null,
      changelogs: null,
      requests: null,
      thread: null,
    },
    lastSyncedAt: null,
  };
}

const SERVER_SNAPSHOT: GlinkSnapshot = Object.freeze(createInitialSnapshot());

export class GlinkStore {
  readonly client: GlinkClient;

  private snapshot: GlinkSnapshot = createInitialSnapshot();
  private readonly listeners = new Set<() => void>();
  private readonly pollIntervalMs: number;
  private readonly refreshOnFocus: boolean;
  private readonly focusRefreshThrottleMs: number;

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private focusCleanup: (() => void) | null = null;
  private lastFocusRefreshAt = 0;

  constructor(options: GlinkStoreOptions = {}) {
    this.client = options.client ?? createGlinkClient(options);
    this.pollIntervalMs = options.pollIntervalMs ?? 60_000;
    this.refreshOnFocus = options.refreshOnFocus ?? true;
    this.focusRefreshThrottleMs = options.focusRefreshThrottleMs ?? 15_000;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): GlinkSnapshot => this.snapshot;

  getServerSnapshot = (): GlinkSnapshot => SERVER_SNAPSHOT;

  private setSnapshot(updater: (prev: GlinkSnapshot) => GlinkSnapshot): void {
    const next = updater(this.snapshot);
    if (next === this.snapshot) return;
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener();
    }
  }

  startPolling(intervalMs?: number): void {
    if (typeof window === "undefined") return;
    const ms = intervalMs ?? this.pollIntervalMs;

    if (ms > 0 && this.pollTimer === null) {
      this.pollTimer = setInterval(() => {
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          return;
        }
        void this.fetchStatus().catch(() => {});
      }, ms);
    }

    if (this.refreshOnFocus && this.focusCleanup === null) {
      const handleFocus = () => {
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          return;
        }
        const now = Date.now();
        if (now - this.lastFocusRefreshAt < this.focusRefreshThrottleMs) {
          return;
        }
        this.lastFocusRefreshAt = now;
        void this.fetchStatus().catch(() => {});
      };

      window.addEventListener("focus", handleFocus);
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", handleFocus);
      }

      this.focusCleanup = () => {
        window.removeEventListener("focus", handleFocus);
        if (typeof document !== "undefined") {
          document.removeEventListener("visibilitychange", handleFocus);
        }
      };
    }
  }

  stopPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.focusCleanup !== null) {
      this.focusCleanup();
      this.focusCleanup = null;
    }
  }

  destroy(): void {
    this.stopPolling();
    this.listeners.clear();
  }

  async fetchStatus(signal?: AbortSignal): Promise<GlinkStatus> {
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, status: true },
      errors: { ...prev.errors, status: null },
    }));

    try {
      const status = await this.client.getStatus(signal);
      this.setSnapshot((prev) => ({
        ...prev,
        status,
        unreadChangelogsCount: status.unreadChangelogs,
        unseenChangelogsCount: status.unseenChangelogs,
        unreadRequestsCount: status.unreadRequests,
        loading: { ...prev.loading, status: false },
        errors: { ...prev.errors, status: null },
        lastSyncedAt: Date.now(),
      }));
      return status;
    } catch (err) {
      const apiErr = toApiError(err);
      this.setSnapshot((prev) => ({
        ...prev,
        loading: { ...prev.loading, status: false },
        errors: { ...prev.errors, status: apiErr },
      }));
      throw apiErr;
    }
  }

  async fetchChangelogs(options?: {
    limit?: number;
    signal?: AbortSignal;
  }): Promise<GlinkChangelog[]> {
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, changelogs: true },
      errors: { ...prev.errors, changelogs: null },
    }));

    try {
      const res = await this.client.getChangelogs(options);
      this.setSnapshot((prev) => {
        const nextStatus = prev.status
          ? {
              ...prev.status,
              unseenChangelogs: res.unseenCount,
              unreadChangelogs: res.unreadCount,
              totalUnread: res.unreadCount + prev.status.unreadRequests,
            }
          : null;
        return {
          ...prev,
          status: nextStatus,
          changelogs: res.changelogs,
          changelogsLoaded: true,
          unseenChangelogsCount: res.unseenCount,
          unreadChangelogsCount: res.unreadCount,
          loading: { ...prev.loading, changelogs: false },
          errors: { ...prev.errors, changelogs: null },
          lastSyncedAt: Date.now(),
        };
      });
      return res.changelogs;
    } catch (err) {
      const apiErr = toApiError(err);
      this.setSnapshot((prev) => ({
        ...prev,
        loading: { ...prev.loading, changelogs: false },
        errors: { ...prev.errors, changelogs: apiErr },
      }));
      throw apiErr;
    }
  }

  /**
   * Marks changelogs as SEEN only (`seen_at`).
   * Deliberately preserves `read` state and the red Bell unread badge!
   */
  async markChangelogsSeen(ids?: string[]): Promise<void> {
    const prev = this.snapshot;
    const now = new Date().toISOString();
    const idSet = ids ? new Set(ids) : null;

    const nextChangelogs = prev.changelogs.map((item) => {
      if (idSet && !idSet.has(item.id)) return item;
      if (item.seen) return item;
      return { ...item, seen: true, seenAt: item.seenAt ?? now };
    });

    const unseenCount = prev.changelogsLoaded
      ? nextChangelogs.filter((c) => !c.seen).length
      : idSet
        ? Math.max(0, prev.unseenChangelogsCount - idSet.size)
        : 0;

    this.setSnapshot((curr) => ({
      ...curr,
      changelogs: nextChangelogs,
      unseenChangelogsCount: unseenCount,
      // Explicitly DO NOT change unreadChangelogs or totalUnread!
      status: curr.status
        ? {
            ...curr.status,
            unseenChangelogs: unseenCount,
          }
        : null,
    }));

    try {
      await this.client.markChangelogsSeen(ids);
    } catch (err) {
      this.setSnapshot(() => prev);
      throw toApiError(err);
    }
  }

  /**
   * Explicitly marks changelogs as READ (`read_at` and `seen_at`),
   * decrementing the Bell unread badge optimistically and syncing to the BFF.
   */
  async markChangelogsRead(ids?: string[]): Promise<void> {
    const prev = this.snapshot;
    const now = new Date().toISOString();
    const idSet = ids ? new Set(ids) : null;

    const nextChangelogs = prev.changelogs.map((item) => {
      if (idSet && !idSet.has(item.id)) return item;
      return {
        ...item,
        seen: true,
        seenAt: item.seenAt ?? now,
        read: true,
        readAt: now,
      };
    });

    const unreadCount = prev.changelogsLoaded
      ? nextChangelogs.filter((c) => !c.read).length
      : idSet
        ? Math.max(0, prev.unreadChangelogsCount - idSet.size)
        : 0;

    const unseenCount = prev.changelogsLoaded
      ? nextChangelogs.filter((c) => !c.seen).length
      : idSet
        ? Math.max(0, prev.unseenChangelogsCount - idSet.size)
        : 0;

    this.setSnapshot((curr) => {
      const unreadRequests = curr.status?.unreadRequests ?? curr.unreadRequestsCount;
      return {
        ...curr,
        changelogs: nextChangelogs,
        unseenChangelogsCount: unseenCount,
        unreadChangelogsCount: unreadCount,
        status: curr.status
          ? {
              ...curr.status,
              unseenChangelogs: unseenCount,
              unreadChangelogs: unreadCount,
              totalUnread: unreadCount + unreadRequests,
            }
          : null,
      };
    });

    try {
      await this.client.markChangelogsRead(ids);
    } catch (err) {
      this.setSnapshot(() => prev);
      throw toApiError(err);
    }
  }

  /**
   * Explicitly marks changelogs as UNREAD (`read_at = null`),
   * restoring them to the Bell unread count optimistically and syncing to the BFF.
   */
  async markChangelogsUnread(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const prev = this.snapshot;
    const idSet = new Set(ids);

    const nextChangelogs = prev.changelogs.map((item) => {
      if (!idSet.has(item.id)) return item;
      return {
        ...item,
        read: false,
        readAt: null,
      };
    });

    const unreadCount = prev.changelogsLoaded
      ? nextChangelogs.filter((c) => !c.read).length
      : prev.unreadChangelogsCount + idSet.size;

    this.setSnapshot((curr) => {
      const unreadRequests = curr.status?.unreadRequests ?? curr.unreadRequestsCount;
      return {
        ...curr,
        changelogs: nextChangelogs,
        unreadChangelogsCount: unreadCount,
        status: curr.status
          ? {
              ...curr.status,
              unreadChangelogs: unreadCount,
              totalUnread: unreadCount + unreadRequests,
            }
          : null,
      };
    });

    try {
      await this.client.markChangelogsUnread(ids);
    } catch (err) {
      this.setSnapshot(() => prev);
      throw toApiError(err);
    }
  }

  async fetchRequests(options?: {
    status?: GlinkRequestStatusFilter;
    signal?: AbortSignal;
  }): Promise<GlinkRequestListItem[]> {
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, requests: true },
      errors: { ...prev.errors, requests: null },
    }));

    try {
      const res = await this.client.getRequests(options);
      this.setSnapshot((prev) => {
        const unreadChangelogs =
          prev.status?.unreadChangelogs ?? prev.unreadChangelogsCount;
        return {
          ...prev,
          requests: res.requests,
          requestsLoaded: true,
          unreadRequestsCount: res.unreadCount,
          status: prev.status
            ? {
                ...prev.status,
                unreadRequests: res.unreadCount,
                totalUnread: unreadChangelogs + res.unreadCount,
              }
            : null,
          loading: { ...prev.loading, requests: false },
          errors: { ...prev.errors, requests: null },
          lastSyncedAt: Date.now(),
        };
      });
      return res.requests;
    } catch (err) {
      const apiErr = toApiError(err);
      this.setSnapshot((prev) => ({
        ...prev,
        loading: { ...prev.loading, requests: false },
        errors: { ...prev.errors, requests: apiErr },
      }));
      throw apiErr;
    }
  }

  async openThread(
    id: string,
    options?: { markRead?: boolean; signal?: AbortSignal },
  ): Promise<GlinkThread> {
    this.setSnapshot((prev) => ({
      ...prev,
      activeThreadId: id,
      activeThread: prev.threadsById[id] ?? null,
      loading: { ...prev.loading, thread: true },
      errors: { ...prev.errors, thread: null },
    }));

    try {
      const thread = await this.client.getRequest(id, options);
      this.setSnapshot((prev) => {
        const nextRequests = prev.requests.map((r) =>
          r.id === id
            ? {
                ...r,
                seen: thread.seen,
                read: thread.read,
                unread: thread.unread,
                unreadReason: thread.unreadReason,
                closed: thread.closed,
                statusLabel: thread.statusLabel,
                statusColor: thread.statusColor,
                commentCount: thread.comments.length,
              }
            : r,
        );
        const unreadRequests = prev.requestsLoaded
          ? nextRequests.filter((r) => r.unread).length
          : prev.unreadRequestsCount;
        const unreadChangelogs =
          prev.status?.unreadChangelogs ?? prev.unreadChangelogsCount;

        return {
          ...prev,
          activeThreadId: id,
          activeThread: thread,
          threadsById: { ...prev.threadsById, [id]: thread },
          requests: nextRequests,
          unreadRequestsCount: unreadRequests,
          status: prev.status
            ? {
                ...prev.status,
                unreadRequests,
                totalUnread: unreadChangelogs + unreadRequests,
              }
            : null,
          loading: { ...prev.loading, thread: false },
          errors: { ...prev.errors, thread: null },
        };
      });
      return thread;
    } catch (err) {
      const apiErr = toApiError(err);
      this.setSnapshot((prev) => ({
        ...prev,
        loading: { ...prev.loading, thread: false },
        errors: { ...prev.errors, thread: apiErr },
      }));
      throw apiErr;
    }
  }

  closeActiveThread(): void {
    this.setSnapshot((prev) => ({
      ...prev,
      activeThreadId: null,
      activeThread: null,
    }));
  }

  async markRequestRead(id: string): Promise<void> {
    const prev = this.snapshot;
    const now = new Date().toISOString();

    const nextRequests = prev.requests.map((r) =>
      r.id === id
        ? {
            ...r,
            seen: true,
            seenAt: r.seenAt ?? now,
            read: true,
            readAt: now,
            unread: false,
            unreadReason: null,
          }
        : r,
    );

    const existingThread = prev.threadsById[id];
    const nextThread = existingThread
      ? {
          ...existingThread,
          seen: true,
          read: true,
          unread: false,
          unreadReason: null,
        }
      : undefined;

    const unreadRequests = prev.requestsLoaded
      ? nextRequests.filter((r) => r.unread).length
      : Math.max(0, prev.unreadRequestsCount - 1);

    this.setSnapshot((curr) => {
      const unreadChangelogs =
        curr.status?.unreadChangelogs ?? curr.unreadChangelogsCount;
      return {
        ...curr,
        requests: nextRequests,
        unreadRequestsCount: unreadRequests,
        activeThread:
          curr.activeThreadId === id && nextThread ? nextThread : curr.activeThread,
        threadsById: nextThread
          ? { ...curr.threadsById, [id]: nextThread }
          : curr.threadsById,
        status: curr.status
          ? {
              ...curr.status,
              unreadRequests,
              totalUnread: unreadChangelogs + unreadRequests,
            }
          : null,
      };
    });

    try {
      await this.client.markRequestRead(id);
    } catch (err) {
      this.setSnapshot(() => prev);
      throw toApiError(err);
    }
  }

  async markRequestUnread(id: string): Promise<void> {
    const prev = this.snapshot;

    const nextRequests = prev.requests.map((r) =>
      r.id === id
        ? {
            ...r,
            read: false,
            readAt: null,
            unread: true,
            unreadReason: r.unreadReason ?? r.lastOwnerActivityKind ?? "unread",
          }
        : r,
    );

    const existingThread = prev.threadsById[id];
    const nextThread = existingThread
      ? {
          ...existingThread,
          read: false,
          unread: true,
          unreadReason: existingThread.unreadReason ?? "unread",
        }
      : undefined;

    const unreadRequests = prev.requestsLoaded
      ? nextRequests.filter((r) => r.unread).length
      : prev.unreadRequestsCount + 1;

    this.setSnapshot((curr) => {
      const unreadChangelogs =
        curr.status?.unreadChangelogs ?? curr.unreadChangelogsCount;
      return {
        ...curr,
        requests: nextRequests,
        unreadRequestsCount: unreadRequests,
        activeThread:
          curr.activeThreadId === id && nextThread ? nextThread : curr.activeThread,
        threadsById: nextThread
          ? { ...curr.threadsById, [id]: nextThread }
          : curr.threadsById,
        status: curr.status
          ? {
              ...curr.status,
              unreadRequests,
              totalUnread: unreadChangelogs + unreadRequests,
            }
          : null,
      };
    });

    try {
      await this.client.markRequestUnread(id);
    } catch (err) {
      this.setSnapshot(() => prev);
      throw toApiError(err);
    }
  }

  async createRequest(input: GlinkCreateRequestInput): Promise<GlinkCreatedRequest> {
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, submitting: true },
    }));

    try {
      const payload: GlinkCreateRequestInput = {
        ...input,
        emailProof: input.emailProof ?? this.snapshot.emailProof ?? undefined,
      };
      const created = await this.client.createRequest(payload);

      const listItem: GlinkRequestListItem = {
        id: created.id,
        title: created.title,
        contentPreview: created.content.slice(0, 280),
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
        closed: created.closed,
        public: created.public,
        statusLabel: created.statusLabel,
        statusColor: null,
        category: created.category,
        commentCount: 0,
        lastCommentAt: null,
        lastCommentByOwner: false,
        lastStatusChangeAt: null,
        lastOwnerActivityAt: null,
        lastOwnerActivityKind: null,
        claimed: created.claimed,
        seen: true,
        seenAt: created.createdAt,
        read: true,
        readAt: created.createdAt,
        unread: false,
        unreadReason: null,
      };

      this.setSnapshot((prev) => ({
        ...prev,
        requests: [listItem, ...prev.requests.filter((r) => r.id !== created.id)],
        loading: { ...prev.loading, submitting: false },
      }));

      return created;
    } catch (err) {
      this.setSnapshot((prev) => ({
        ...prev,
        loading: { ...prev.loading, submitting: false },
      }));
      throw toApiError(err);
    }
  }

  async addComment(
    requestId: string,
    input: { text: string; imageIds?: string[] },
  ): Promise<GlinkComment> {
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, submitting: true },
    }));

    try {
      const comment = await this.client.addComment(requestId, input);
      const now = new Date().toISOString();

      this.setSnapshot((prev) => {
        const existingThread = prev.threadsById[requestId];
        const nextThread: GlinkThread | undefined = existingThread
          ? {
              ...existingThread,
              updatedAt: comment.createdAt,
              seen: true,
              read: true,
              unread: false,
              unreadReason: null,
              comments: [...existingThread.comments, comment],
            }
          : undefined;

        const nextRequests = prev.requests.map((r) =>
          r.id === requestId
            ? {
                ...r,
                updatedAt: comment.createdAt,
                commentCount: r.commentCount + 1,
                lastCommentAt: comment.createdAt,
                lastCommentByOwner: comment.author.kind === "owner",
                seen: true,
                seenAt: r.seenAt ?? now,
                read: true,
                readAt: now,
                unread: false,
                unreadReason: null,
              }
            : r,
        );

        const unreadRequests = prev.requestsLoaded
          ? nextRequests.filter((r) => r.unread).length
          : prev.unreadRequestsCount;
        const unreadChangelogs =
          prev.status?.unreadChangelogs ?? prev.unreadChangelogsCount;

        return {
          ...prev,
          requests: nextRequests,
          unreadRequestsCount: unreadRequests,
          activeThread:
            prev.activeThreadId === requestId && nextThread
              ? nextThread
              : prev.activeThread,
          threadsById: nextThread
            ? { ...prev.threadsById, [requestId]: nextThread }
            : prev.threadsById,
          status: prev.status
            ? {
                ...prev.status,
                unreadRequests,
                totalUnread: unreadChangelogs + unreadRequests,
              }
            : null,
          loading: { ...prev.loading, submitting: false },
        };
      });

      return comment;
    } catch (err) {
      this.setSnapshot((prev) => ({
        ...prev,
        loading: { ...prev.loading, submitting: false },
      }));
      throw toApiError(err);
    }
  }

  async closeRequest(id: string): Promise<void> {
    const res = await this.client.closeRequest(id);
    this.applyClosedState(id, res.closed);
  }

  async reopenRequest(id: string): Promise<void> {
    const res = await this.client.reopenRequest(id);
    this.applyClosedState(id, res.closed);
  }

  private applyClosedState(id: string, closed: boolean): void {
    const now = new Date().toISOString();
    const statusLabel = closed ? "Closed" : "Open";

    this.setSnapshot((prev) => {
      const existing = prev.threadsById[id];
      const nextThread: GlinkThread | undefined = existing
        ? {
            ...existing,
            closed,
            statusLabel,
            updatedAt: now,
            events: [
              ...existing.events,
              {
                id: `local-${Date.now()}`,
                event: closed ? "Closed" : "Reopen",
                createdAt: now,
                byOwner: false,
              },
            ],
          }
        : undefined;

      return {
        ...prev,
        requests: prev.requests.map((r) =>
          r.id === id ? { ...r, closed, statusLabel, updatedAt: now } : r,
        ),
        activeThread:
          prev.activeThreadId === id && nextThread ? nextThread : prev.activeThread,
        threadsById: nextThread
          ? { ...prev.threadsById, [id]: nextThread }
          : prev.threadsById,
      };
    });
  }

  async startVerify(): Promise<GlinkVerifyStart> {
    return this.client.startVerify();
  }

  async confirmVerify(
    challengeId: string,
    code: string,
  ): Promise<GlinkVerifyConfirm> {
    const res = await this.client.confirmVerify({ challengeId, code });
    if (res.verified) {
      this.setSnapshot((prev) => ({
        ...prev,
        emailProof: res.emailProof,
        status: prev.status
          ? {
              ...prev.status,
              emailVerified: true,
              canReport: true,
              reportingEmail: res.email || prev.status.reportingEmail,
            }
          : null,
      }));
    }
    return res;
  }

  /**
   * Opens the Glink OAuth 2.0 + PKCE connect flow in a centered popup window
   * and strictly validates `event.origin === window.location.origin` and
   * `event.data?.type === "glink:oauth"` before refreshing status.
   */
  connectAccount(
    options: GlinkConnectPopupOptions = {},
  ): Promise<GlinkOAuthPopupResult> {
    if (typeof window === "undefined") {
      return Promise.resolve({
        ok: false,
        error: "OAuth popup requires a browser environment.",
      });
    }

    const width = options.width ?? 520;
    const height = options.height ?? 640;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    const url = this.client.getAccountConnectUrl({ popup: true });

    const popup = window.open(
      url,
      "glink_oauth_connect",
      `popup=yes,width=${width},height=${height},left=${left},top=${top},noopener=no`,
    );

    if (!popup) {
      return Promise.resolve({
        ok: false,
        error: "Popup was blocked by the browser.",
      });
    }

    const timeoutMs = options.timeoutMs ?? 5 * 60_000;

    return new Promise<GlinkOAuthPopupResult>((resolve) => {
      let settled = false;

      const finish = (result: GlinkOAuthPopupResult, shouldRefresh: boolean) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("message", onMessage);
        clearInterval(closedPoll);
        clearTimeout(timeoutId);
        if (shouldRefresh) {
          void this.fetchStatus()
            .catch(() => {})
            .finally(() => resolve(result));
        } else {
          resolve(result);
        }
      };

      const onMessage = (event: MessageEvent) => {
        // Strict same-origin validation to prevent cross-origin message spoofing
        if (event.origin !== window.location.origin) {
          return;
        }
        const data = event.data;
        if (!data || typeof data !== "object") {
          return;
        }
        const payload = data as { type?: unknown; ok?: unknown; error?: unknown };
        if (payload.type !== "glink:oauth") {
          return;
        }
        try {
          popup.close();
        } catch {
          // Ignore cross-origin close restrictions
        }
        const ok = payload.ok !== false && !payload.error;
        const error =
          typeof payload.error === "string" ? payload.error : undefined;
        finish({ ok, error }, ok);
      };

      window.addEventListener("message", onMessage);

      const closedPoll = setInterval(() => {
        if (popup.closed) {
          finish({ ok: false, closed: true }, false);
        }
      }, 400);

      const timeoutId = setTimeout(() => {
        finish({ ok: false, error: "OAuth connect timed out." }, false);
      }, timeoutMs);
    });
  }

  async disconnectAccount(): Promise<void> {
    await this.client.disconnectAccount();
    this.setSnapshot((prev) => ({
      ...prev,
      status: prev.status
        ? {
            ...prev.status,
            glinkAccount: null,
          }
        : null,
    }));
    await this.fetchStatus().catch(() => {});
  }

  async startClaimHandoff(): Promise<GlinkClaimHandoff> {
    return this.client.startClaimHandoff();
  }

  async previewClaim(token: string): Promise<GlinkClaimPreview> {
    return this.client.previewClaim(token);
  }

  async confirmClaim(
    token: string,
    requestIds: string[],
    dismissIds: string[] = [],
  ): Promise<GlinkClaimConfirmResult> {
    const res = await this.client.confirmClaim({
      handoffToken: token,
      requestIds,
      dismissIds,
    });
    await Promise.allSettled([
      this.fetchStatus(),
      this.snapshot.requestsLoaded ? this.fetchRequests() : Promise.resolve(),
    ]);
    return res;
  }
}

export function createGlinkStore(options?: GlinkStoreOptions): GlinkStore {
  return new GlinkStore(options);
}
