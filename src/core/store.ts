import type { GlinkDesktopClient } from "../desktop.js";
import { createGlinkClient, type GlinkClient, type GlinkClientOptions } from "./client.js";
import {
  validateGlinkScopeToken,
  validateGlinkVisibilityMode,
} from "./embed.js";
import {
  GlinkApiError,
  type GlinkChangelog,
  type GlinkClaimConfirmResult,
  type GlinkClaimHandoff,
  type GlinkClaimPreview,
  type GlinkComment,
  type GlinkCreatedRequest,
  type GlinkCreateRequestInput,
  type GlinkDesktopAuthConfirmInput,
  type GlinkDesktopAuthSession,
  type GlinkListChangelogsOptions,
  type GlinkOAuthPopupResult,
  type GlinkRequestListItem,
  type GlinkRequestStatusFilter,
  type GlinkStatus,
  type GlinkThread,
  type GlinkVerifyConfirm,
  type GlinkVerifyStart,
  type GlinkVisibilityMode,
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

export interface GlinkStoreOptions extends GlinkClientOptions {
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

export interface GlinkConnectPopupOptions {
  width?: number;
  height?: number;
  timeoutMs?: number;
  pollIntervalMs?: number;
  signal?: AbortSignal;
  deepLinkScheme?: string;
}

function isDesktopCapableClient(client: unknown): client is GlinkDesktopClient {
  if (!client || typeof client !== "object") return false;
  const candidate = client as Partial<GlinkDesktopClient>;
  return (
    candidate.isDesktop === true ||
    (typeof candidate.startDesktopAuth === "function" &&
      typeof candidate.confirmDesktopAuth === "function" &&
      typeof candidate.connectAccountDesktop === "function")
  );
}

function toApiError(err: unknown): GlinkApiError {
  if (err instanceof GlinkApiError) return err;
  if (err instanceof Error) {
    return new GlinkApiError(err.message, 0, "CLIENT_ERROR");
  }
  return new GlinkApiError(String(err), 0, "CLIENT_ERROR");
}

const MAX_CACHED_THREADS = 25;
const MAX_TIMEOUT_MS = 2_147_483_647;

function setCachedThread(
  threadsById: Record<string, GlinkThread>,
  id: string,
  thread: GlinkThread,
  activeThreadId: string | null,
): Record<string, GlinkThread> {
  const next: Record<string, GlinkThread> = {};
  for (const [key, value] of Object.entries(threadsById)) {
    if (key !== id) {
      next[key] = value;
    }
  }
  next[id] = thread;

  const keys = Object.keys(next);
  if (keys.length > MAX_CACHED_THREADS) {
    let overflow = keys.length - MAX_CACHED_THREADS;
    for (const key of keys) {
      if (overflow <= 0) break;
      if (key === id || key === activeThreadId) continue;
      delete next[key];
      overflow--;
    }
  }
  return next;
}

function createInitialSnapshot(
  scope: {
    channel?: string | null;
    app?: string | null;
    visibilityMode?: GlinkVisibilityMode | null;
  } = {},
): GlinkSnapshot {
  return {
    status: null,
    channel: scope.channel ?? null,
    app: scope.app ?? null,
    visibilityMode: scope.visibilityMode ?? null,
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
    emailProofExpiresAt: null,
    needsDesktopAuth: false,
    hasDesktopSession: false,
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

function normalizeOptionalScopeToken(
  value: string | null | undefined,
  label: string,
): string | null {
  if (value === null || value === undefined) return null;
  if (value.trim() === "") return null;
  return validateGlinkScopeToken(value, label);
}

function normalizeOptionalVisibilityMode(
  value: GlinkVisibilityMode | null | undefined,
): GlinkVisibilityMode | null {
  if (value === null || value === undefined) return null;
  return validateGlinkVisibilityMode(value);
}

export class GlinkStore {
  readonly client: GlinkClient;
  readonly desktopMode: boolean;
  readonly openExternalUrl?: (url: string) => Promise<void> | void;

  private snapshot: GlinkSnapshot = createInitialSnapshot();
  private readonly listeners = new Set<() => void>();
  private readonly pollIntervalMs: number;
  private readonly refreshOnFocus: boolean;
  private readonly focusRefreshThrottleMs: number;

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private focusCleanup: (() => void) | null = null;
  private emailProofTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFocusRefreshAt = 0;

  private statusSeq = 0;
  private changelogsSeq = 0;
  private requestsSeq = 0;
  private threadSeq = 0;
  private localEventCounter = 0;

  constructor(options: GlinkStoreOptions = {}) {
    this.client = options.client ?? createGlinkClient(options);
    const desktopClient = isDesktopCapableClient(this.client)
      ? this.client
      : null;
    this.desktopMode = options.desktopMode ?? Boolean(desktopClient);
    this.openExternalUrl =
      options.openExternalUrl ?? desktopClient?.openExternalUrl;
    this.pollIntervalMs = options.pollIntervalMs ?? 60_000;
    this.refreshOnFocus = options.refreshOnFocus ?? true;
    this.focusRefreshThrottleMs = options.focusRefreshThrottleMs ?? 15_000;
    this.snapshot = createInitialSnapshot({
      channel: normalizeOptionalScopeToken(options.channel, "channel"),
      app: normalizeOptionalScopeToken(options.app, "app"),
      visibilityMode: normalizeOptionalVisibilityMode(options.visibilityMode),
    });
  }

  /** Updates the active release channel scope and invalidates loaded changelogs if changed. */
  setChannel(channel: string | null | undefined): void {
    const normalized = normalizeOptionalScopeToken(channel, "channel");
    if (normalized === this.snapshot.channel) return;
    this.changelogsSeq++;
    this.setSnapshot((prev) => ({
      ...prev,
      channel: normalized,
      changelogsLoaded: false,
      errors: { ...prev.errors, changelogs: null },
    }));
  }

  /** Updates the active app scope and invalidates loaded changelogs if changed. */
  setApp(app: string | null | undefined): void {
    const normalized = normalizeOptionalScopeToken(app, "app");
    if (normalized === this.snapshot.app) return;
    this.changelogsSeq++;
    this.setSnapshot((prev) => ({
      ...prev,
      app: normalized,
      changelogsLoaded: false,
      errors: { ...prev.errors, changelogs: null },
    }));
  }

  /** Updates the active release channel visibility mode and invalidates loaded changelogs if changed. */
  setVisibilityMode(mode: GlinkVisibilityMode | null | undefined): void {
    const normalized = normalizeOptionalVisibilityMode(mode);
    if (normalized === this.snapshot.visibilityMode) return;
    this.changelogsSeq++;
    this.setSnapshot((prev) => ({
      ...prev,
      visibilityMode: normalized,
      changelogsLoaded: false,
      errors: { ...prev.errors, changelogs: null },
    }));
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
    if (this.emailProofTimer !== null) {
      clearTimeout(this.emailProofTimer);
      this.emailProofTimer = null;
    }
    this.listeners.clear();
  }

  /** Returns true when a stored OTP emailProof exists and has passed its expiresAt timestamp. */
  isEmailProofExpired(now = Date.now()): boolean {
    const { emailProof, emailProofExpiresAt } = this.snapshot;
    return Boolean(
      emailProof && emailProofExpiresAt !== null && now >= emailProofExpiresAt,
    );
  }

  /**
   * Checks if the stored OTP emailProof has expired. If so, clears it and marks
   * emailVerified=false (unless a Glink account is linked) so UI prompts re-verification.
   * Returns true if an expired proof was cleared.
   */
  checkEmailProofExpiry(now = Date.now()): boolean {
    if (!this.isEmailProofExpired(now)) {
      return false;
    }
    if (this.emailProofTimer !== null) {
      clearTimeout(this.emailProofTimer);
      this.emailProofTimer = null;
    }
    this.setSnapshot((prev) => ({
      ...prev,
      emailProof: null,
      emailProofExpiresAt: null,
      status: prev.status
        ? {
            ...prev.status,
            emailVerified: Boolean(prev.status.glinkAccount),
            canReport: Boolean(prev.status.glinkAccount),
          }
        : null,
    }));
    return true;
  }

  /** Returns the current OTP emailProof if non-expired, or clears it and returns null. */
  getValidEmailProof(now = Date.now()): string | null {
    if (this.checkEmailProofExpiry(now)) {
      return null;
    }
    return this.snapshot.emailProof;
  }

  async fetchStatus(signal?: AbortSignal): Promise<GlinkStatus> {
    const seq = ++this.statusSeq;
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, status: true },
      errors: { ...prev.errors, status: null },
    }));

    try {
      const status = await this.client.getStatus(signal);
      const hasDesktopSession = isDesktopCapableClient(this.client)
        ? await this.client.hasDesktopSession().catch(() => false)
        : false;
      if (seq !== this.statusSeq) {
        return status;
      }
      const now = Date.now();
      this.setSnapshot((prev) => {
        const hasProof = Boolean(prev.emailProof);
        const proofExpired = Boolean(
          hasProof &&
            prev.emailProofExpiresAt !== null &&
            now >= prev.emailProofExpiresAt,
        );
        const keepProof = hasProof && !proofExpired;
        const effectiveStatus: GlinkStatus =
          keepProof && !status.emailVerified
            ? {
                ...status,
                emailVerified: true,
                canReport: true,
              }
            : status;

        return {
          ...prev,
          status: effectiveStatus,
          emailProof: keepProof ? prev.emailProof : null,
          emailProofExpiresAt: keepProof ? prev.emailProofExpiresAt : null,
          needsDesktopAuth: false,
          hasDesktopSession,
          unreadChangelogsCount: effectiveStatus.unreadChangelogs,
          unseenChangelogsCount: effectiveStatus.unseenChangelogs,
          unreadRequestsCount: effectiveStatus.unreadRequests,
          loading: { ...prev.loading, status: false },
          errors: { ...prev.errors, status: null },
          lastSyncedAt: now,
        };
      });
      return status;
    } catch (err) {
      const apiErr = toApiError(err);
      if (seq !== this.statusSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        hasDesktopSession: desktopUnauthorized ? false : prev.hasDesktopSession,
        loading: { ...prev.loading, status: false },
        errors: { ...prev.errors, status: apiErr },
      }));
      throw apiErr;
    }
  }

  async fetchChangelogs(
    options?: GlinkListChangelogsOptions,
  ): Promise<GlinkChangelog[]> {
    const seq = ++this.changelogsSeq;
    const channel =
      options?.channel !== undefined
        ? options.channel
        : (this.snapshot.channel ?? undefined);
    const app =
      options?.app !== undefined
        ? options.app
        : (this.snapshot.app ?? undefined);
    const mode =
      options?.mode ??
      options?.visibilityMode ??
      (this.snapshot.visibilityMode ?? undefined);

    const requestOptions: GlinkListChangelogsOptions | undefined =
      options?.limit !== undefined ||
      channel !== undefined ||
      app !== undefined ||
      mode !== undefined ||
      options?.signal !== undefined
        ? {
            limit: options?.limit,
            channel,
            app,
            mode,
            signal: options?.signal,
          }
        : undefined;

    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, changelogs: true },
      errors: { ...prev.errors, changelogs: null },
    }));

    try {
      const fetchFn =
        typeof this.client.listChangelogs === "function"
          ? this.client.listChangelogs
          : this.client.getChangelogs;
      const res = await fetchFn(requestOptions);
      if (seq !== this.changelogsSeq) {
        return res.changelogs;
      }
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
      if (seq !== this.changelogsSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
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
    const now = new Date().toISOString();
    const idSet = ids ? new Set(ids) : null;
    const previousById = new Map<string, { seen: boolean; seenAt: string | null }>();
    let changedUnseen = 0;

    this.setSnapshot((curr) => {
      const nextChangelogs = curr.changelogs.map((item) => {
        if (idSet && !idSet.has(item.id)) return item;
        if (item.seen) return item;
        previousById.set(item.id, { seen: item.seen, seenAt: item.seenAt });
        changedUnseen++;
        return { ...item, seen: true, seenAt: item.seenAt ?? now };
      });

      if (!curr.changelogsLoaded) {
        changedUnseen = idSet
          ? Math.min(curr.unseenChangelogsCount, idSet.size)
          : curr.unseenChangelogsCount;
      }

      const unseenCount = curr.changelogsLoaded
        ? nextChangelogs.filter((c) => !c.seen).length
        : Math.max(0, curr.unseenChangelogsCount - changedUnseen);

      return {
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
      };
    });

    try {
      await this.client.markChangelogsSeen(ids);
    } catch (err) {
      this.setSnapshot((curr) => {
        const revertedChangelogs =
          previousById.size > 0
            ? curr.changelogs.map((item) => {
                const prevItem = previousById.get(item.id);
                if (!prevItem) return item;
                return {
                  ...item,
                  seen: prevItem.seen,
                  seenAt: prevItem.seenAt,
                };
              })
            : curr.changelogs;

        const unseenCount = curr.changelogsLoaded
          ? revertedChangelogs.filter((c) => !c.seen).length
          : curr.unseenChangelogsCount + changedUnseen;

        return {
          ...curr,
          changelogs: revertedChangelogs,
          unseenChangelogsCount: unseenCount,
          status: curr.status
            ? {
                ...curr.status,
                unseenChangelogs: unseenCount,
              }
            : null,
        };
      });
      throw toApiError(err);
    }
  }

  /**
   * Explicitly marks changelogs as READ (`read_at` and `seen_at`),
   * decrementing the Bell unread badge optimistically and syncing to the BFF.
   */
  async markChangelogsRead(ids?: string[]): Promise<void> {
    const now = new Date().toISOString();
    const idSet = ids ? new Set(ids) : null;
    const previousById = new Map<
      string,
      { seen: boolean; seenAt: string | null; read: boolean; readAt: string | null }
    >();
    let changedUnseen = 0;
    let changedUnread = 0;

    this.setSnapshot((curr) => {
      const nextChangelogs = curr.changelogs.map((item) => {
        if (idSet && !idSet.has(item.id)) return item;
        if (item.seen && item.read) return item;
        previousById.set(item.id, {
          seen: item.seen,
          seenAt: item.seenAt,
          read: item.read,
          readAt: item.readAt,
        });
        if (!item.seen) changedUnseen++;
        if (!item.read) changedUnread++;
        return {
          ...item,
          seen: true,
          seenAt: item.seenAt ?? now,
          read: true,
          readAt: now,
        };
      });

      if (!curr.changelogsLoaded) {
        changedUnread = idSet
          ? Math.min(curr.unreadChangelogsCount, idSet.size)
          : curr.unreadChangelogsCount;
        changedUnseen = idSet
          ? Math.min(curr.unseenChangelogsCount, idSet.size)
          : curr.unseenChangelogsCount;
      }

      const unreadCount = curr.changelogsLoaded
        ? nextChangelogs.filter((c) => !c.read).length
        : Math.max(0, curr.unreadChangelogsCount - changedUnread);

      const unseenCount = curr.changelogsLoaded
        ? nextChangelogs.filter((c) => !c.seen).length
        : Math.max(0, curr.unseenChangelogsCount - changedUnseen);

      const unreadRequests =
        curr.status?.unreadRequests ?? curr.unreadRequestsCount;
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
      this.setSnapshot((curr) => {
        const revertedChangelogs =
          previousById.size > 0
            ? curr.changelogs.map((item) => {
                const prevItem = previousById.get(item.id);
                if (!prevItem) return item;
                return {
                  ...item,
                  seen: prevItem.seen,
                  seenAt: prevItem.seenAt,
                  read: prevItem.read,
                  readAt: prevItem.readAt,
                };
              })
            : curr.changelogs;

        const unreadCount = curr.changelogsLoaded
          ? revertedChangelogs.filter((c) => !c.read).length
          : curr.unreadChangelogsCount + changedUnread;
        const unseenCount = curr.changelogsLoaded
          ? revertedChangelogs.filter((c) => !c.seen).length
          : curr.unseenChangelogsCount + changedUnseen;
        const unreadRequests =
          curr.status?.unreadRequests ?? curr.unreadRequestsCount;

        return {
          ...curr,
          changelogs: revertedChangelogs,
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
      throw toApiError(err);
    }
  }

  /**
   * Explicitly marks changelogs as UNREAD (`read_at = null`),
   * restoring them to the Bell unread count optimistically and syncing to the BFF.
   */
  async markChangelogsUnread(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const previousById = new Map<string, { read: boolean; readAt: string | null }>();
    let changedUnread = 0;

    this.setSnapshot((curr) => {
      const nextChangelogs = curr.changelogs.map((item) => {
        if (!idSet.has(item.id)) return item;
        if (!item.read) return item;
        previousById.set(item.id, { read: item.read, readAt: item.readAt });
        changedUnread++;
        return {
          ...item,
          read: false,
          readAt: null,
        };
      });

      if (!curr.changelogsLoaded) {
        changedUnread = idSet.size;
      }

      const unreadCount = curr.changelogsLoaded
        ? nextChangelogs.filter((c) => !c.read).length
        : curr.unreadChangelogsCount + changedUnread;

      const unreadRequests =
        curr.status?.unreadRequests ?? curr.unreadRequestsCount;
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
      this.setSnapshot((curr) => {
        const revertedChangelogs =
          previousById.size > 0
            ? curr.changelogs.map((item) => {
                const prevItem = previousById.get(item.id);
                if (!prevItem) return item;
                return {
                  ...item,
                  read: prevItem.read,
                  readAt: prevItem.readAt,
                };
              })
            : curr.changelogs;

        const unreadCount = curr.changelogsLoaded
          ? revertedChangelogs.filter((c) => !c.read).length
          : Math.max(0, curr.unreadChangelogsCount - changedUnread);
        const unreadRequests =
          curr.status?.unreadRequests ?? curr.unreadRequestsCount;

        return {
          ...curr,
          changelogs: revertedChangelogs,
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
      throw toApiError(err);
    }
  }

  async fetchRequests(options?: {
    status?: GlinkRequestStatusFilter;
    signal?: AbortSignal;
  }): Promise<GlinkRequestListItem[]> {
    const seq = ++this.requestsSeq;
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, requests: true },
      errors: { ...prev.errors, requests: null },
    }));

    try {
      const res = await this.client.getRequests(options);
      if (seq !== this.requestsSeq) {
        return res.requests;
      }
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
      if (seq !== this.requestsSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        loading: { ...prev.loading, requests: false },
        errors: { ...prev.errors, requests: apiErr },
      }));
      throw apiErr;
    }
  }

  async openThread(
    id: string,
    options?: { signal?: AbortSignal },
  ): Promise<GlinkThread> {
    const seq = ++this.threadSeq;
    this.setSnapshot((prev) => ({
      ...prev,
      activeThreadId: id,
      activeThread: prev.threadsById[id] ?? null,
      loading: { ...prev.loading, thread: true },
      errors: { ...prev.errors, thread: null },
    }));

    try {
      const thread = await this.client.getRequest(id, options);
      if (seq !== this.threadSeq) {
        return thread;
      }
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
          threadsById: setCachedThread(prev.threadsById, id, thread, id),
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
      if (seq !== this.threadSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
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
    const now = new Date().toISOString();
    let prevReqState: {
      seen: boolean;
      seenAt: string | null;
      read: boolean;
      readAt: string | null;
      unread: boolean;
      unreadReason: GlinkRequestListItem["unreadReason"];
    } | null = null;
    let prevThreadState: {
      seen: boolean;
      read: boolean;
      unread: boolean;
      unreadReason: GlinkThread["unreadReason"];
    } | null = null;
    let decrementedUnloaded = 0;

    this.setSnapshot((curr) => {
      const nextRequests = curr.requests.map((r) => {
        if (r.id !== id) return r;
        prevReqState = {
          seen: r.seen,
          seenAt: r.seenAt,
          read: r.read,
          readAt: r.readAt,
          unread: r.unread,
          unreadReason: r.unreadReason,
        };
        return {
          ...r,
          seen: true,
          seenAt: r.seenAt ?? now,
          read: true,
          readAt: now,
          unread: false,
          unreadReason: null,
        };
      });

      const existingThread = curr.threadsById[id];
      let nextThread: GlinkThread | undefined;
      if (existingThread) {
        prevThreadState = {
          seen: existingThread.seen,
          read: existingThread.read,
          unread: existingThread.unread,
          unreadReason: existingThread.unreadReason,
        };
        nextThread = {
          ...existingThread,
          seen: true,
          read: true,
          unread: false,
          unreadReason: null,
        };
      }

      if (!curr.requestsLoaded && curr.unreadRequestsCount > 0) {
        decrementedUnloaded = 1;
      }

      const unreadRequests = curr.requestsLoaded
        ? nextRequests.filter((r) => r.unread).length
        : Math.max(0, curr.unreadRequestsCount - decrementedUnloaded);
      const unreadChangelogs =
        curr.status?.unreadChangelogs ?? curr.unreadChangelogsCount;

      return {
        ...curr,
        requests: nextRequests,
        unreadRequestsCount: unreadRequests,
        activeThread:
          curr.activeThreadId === id && nextThread ? nextThread : curr.activeThread,
        threadsById: nextThread
          ? setCachedThread(curr.threadsById, id, nextThread, curr.activeThreadId)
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
      this.setSnapshot((curr) => {
        const revertedRequests = prevReqState
          ? curr.requests.map((r) =>
              r.id === id ? { ...r, ...prevReqState } : r,
            )
          : curr.requests;

        const existingThread = curr.threadsById[id];
        const revertedThread =
          existingThread && prevThreadState
            ? { ...existingThread, ...prevThreadState }
            : undefined;

        const unreadRequests = curr.requestsLoaded
          ? revertedRequests.filter((r) => r.unread).length
          : curr.unreadRequestsCount + decrementedUnloaded;
        const unreadChangelogs =
          curr.status?.unreadChangelogs ?? curr.unreadChangelogsCount;

        return {
          ...curr,
          requests: revertedRequests,
          unreadRequestsCount: unreadRequests,
          activeThread:
            curr.activeThreadId === id && revertedThread
              ? revertedThread
              : curr.activeThread,
          threadsById: revertedThread
            ? setCachedThread(curr.threadsById, id, revertedThread, curr.activeThreadId)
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
      throw toApiError(err);
    }
  }

  async markRequestUnread(id: string): Promise<void> {
    let prevReqState: {
      read: boolean;
      readAt: string | null;
      unread: boolean;
      unreadReason: GlinkRequestListItem["unreadReason"];
    } | null = null;
    let prevThreadState: {
      read: boolean;
      unread: boolean;
      unreadReason: GlinkThread["unreadReason"];
    } | null = null;
    let incrementedUnloaded = 0;

    this.setSnapshot((curr) => {
      const nextRequests = curr.requests.map((r) => {
        if (r.id !== id) return r;
        prevReqState = {
          read: r.read,
          readAt: r.readAt,
          unread: r.unread,
          unreadReason: r.unreadReason,
        };
        return {
          ...r,
          read: false,
          readAt: null,
          unread: true,
          unreadReason: r.unreadReason ?? r.lastOwnerActivityKind ?? "unread",
        };
      });

      const existingThread = curr.threadsById[id];
      let nextThread: GlinkThread | undefined;
      if (existingThread) {
        prevThreadState = {
          read: existingThread.read,
          unread: existingThread.unread,
          unreadReason: existingThread.unreadReason,
        };
        nextThread = {
          ...existingThread,
          read: false,
          unread: true,
          unreadReason: existingThread.unreadReason ?? "unread",
        };
      }

      if (!curr.requestsLoaded) {
        incrementedUnloaded = 1;
      }

      const unreadRequests = curr.requestsLoaded
        ? nextRequests.filter((r) => r.unread).length
        : curr.unreadRequestsCount + incrementedUnloaded;
      const unreadChangelogs =
        curr.status?.unreadChangelogs ?? curr.unreadChangelogsCount;

      return {
        ...curr,
        requests: nextRequests,
        unreadRequestsCount: unreadRequests,
        activeThread:
          curr.activeThreadId === id && nextThread ? nextThread : curr.activeThread,
        threadsById: nextThread
          ? setCachedThread(curr.threadsById, id, nextThread, curr.activeThreadId)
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
      this.setSnapshot((curr) => {
        const revertedRequests = prevReqState
          ? curr.requests.map((r) =>
              r.id === id ? { ...r, ...prevReqState } : r,
            )
          : curr.requests;

        const existingThread = curr.threadsById[id];
        const revertedThread =
          existingThread && prevThreadState
            ? { ...existingThread, ...prevThreadState }
            : undefined;

        const unreadRequests = curr.requestsLoaded
          ? revertedRequests.filter((r) => r.unread).length
          : Math.max(0, curr.unreadRequestsCount - incrementedUnloaded);
        const unreadChangelogs =
          curr.status?.unreadChangelogs ?? curr.unreadChangelogsCount;

        return {
          ...curr,
          requests: revertedRequests,
          unreadRequestsCount: unreadRequests,
          activeThread:
            curr.activeThreadId === id && revertedThread
              ? revertedThread
              : curr.activeThread,
          threadsById: revertedThread
            ? setCachedThread(curr.threadsById, id, revertedThread, curr.activeThreadId)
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
      throw toApiError(err);
    }
  }

  async createRequest(input: GlinkCreateRequestInput): Promise<GlinkCreatedRequest> {
    const expired = this.checkEmailProofExpiry();
    if (expired && !input.emailProof && !this.snapshot.status?.glinkAccount) {
      throw new GlinkApiError(
        "Email verification has expired. Please verify your email again.",
        401,
        "EMAIL_PROOF_EXPIRED",
      );
    }

    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, submitting: true },
    }));

    try {
      const payload: GlinkCreateRequestInput = {
        ...input,
        emailProof: input.emailProof ?? this.getValidEmailProof() ?? undefined,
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
      const apiErr = toApiError(err);
      const desktopUnauthorized =
        this.desktopMode &&
        apiErr.status === 401 &&
        apiErr.code !== "EMAIL_PROOF_EXPIRED";
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        loading: { ...prev.loading, submitting: false },
      }));
      throw apiErr;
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
            ? setCachedThread(prev.threadsById, requestId, nextThread, prev.activeThreadId)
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
      const apiErr = toApiError(err);
      const desktopUnauthorized =
        this.desktopMode &&
        apiErr.status === 401 &&
        apiErr.code !== "EMAIL_PROOF_EXPIRED";
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        loading: { ...prev.loading, submitting: false },
      }));
      throw apiErr;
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
                id: `local-${Date.now()}-${++this.localEventCounter}`,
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
          ? setCachedThread(prev.threadsById, id, nextThread, prev.activeThreadId)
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
      const parsedExpiry = res.expiresAt ? Date.parse(res.expiresAt) : NaN;
      const emailProofExpiresAt = Number.isFinite(parsedExpiry)
        ? parsedExpiry
        : null;

      if (this.emailProofTimer !== null) {
        clearTimeout(this.emailProofTimer);
        this.emailProofTimer = null;
      }

      const now = Date.now();
      const alreadyExpired =
        emailProofExpiresAt !== null && now >= emailProofExpiresAt;

      if (alreadyExpired) {
        this.setSnapshot((prev) => ({
          ...prev,
          emailProof: null,
          emailProofExpiresAt: null,
          status: prev.status
            ? {
                ...prev.status,
                emailVerified: Boolean(prev.status.glinkAccount),
                canReport: Boolean(prev.status.glinkAccount),
              }
            : null,
        }));
      } else {
        this.setSnapshot((prev) => ({
          ...prev,
          emailProof: res.emailProof,
          emailProofExpiresAt,
          status: prev.status
            ? {
                ...prev.status,
                emailVerified: true,
                canReport: true,
                reportingEmail: res.email || prev.status.reportingEmail,
              }
            : null,
        }));

        if (emailProofExpiresAt !== null) {
          const delay = emailProofExpiresAt - now;
          if (delay > 0 && delay <= MAX_TIMEOUT_MS) {
            this.emailProofTimer = setTimeout(() => {
              this.emailProofTimer = null;
              this.checkEmailProofExpiry();
            }, delay);
          }
        }
      }
    }
    return res;
  }

  async startDesktopAuth(
    email: string,
    deviceName?: string,
  ): Promise<GlinkVerifyStart> {
    if (!isDesktopCapableClient(this.client)) {
      throw new GlinkApiError(
        "Desktop authentication requires a desktop client.",
        0,
        "NOT_DESKTOP_CLIENT",
      );
    }
    return this.client.startDesktopAuth(email, deviceName);
  }

  async confirmDesktopAuth(
    input: GlinkDesktopAuthConfirmInput,
  ): Promise<GlinkDesktopAuthSession> {
    if (!isDesktopCapableClient(this.client)) {
      throw new GlinkApiError(
        "Desktop authentication requires a desktop client.",
        0,
        "NOT_DESKTOP_CLIENT",
      );
    }
    const session = await this.client.confirmDesktopAuth(input);
    const shouldRefreshChangelogs = Boolean(
      this.snapshot.changelogsLoaded || this.snapshot.errors.changelogs,
    );
    const shouldRefreshRequests = Boolean(
      this.snapshot.requestsLoaded || this.snapshot.errors.requests,
    );

    this.setSnapshot((prev) => ({
      ...prev,
      needsDesktopAuth: false,
      hasDesktopSession: true,
      errors: {
        status: null,
        changelogs: null,
        requests: null,
        thread: null,
      },
    }));

    await Promise.allSettled([
      this.fetchStatus(),
      shouldRefreshChangelogs ? this.fetchChangelogs() : Promise.resolve(),
      shouldRefreshRequests ? this.fetchRequests() : Promise.resolve(),
    ]);

    return session;
  }

  async signOutDesktop(): Promise<void> {
    if (!isDesktopCapableClient(this.client)) {
      throw new GlinkApiError(
        "Desktop sign-out requires a desktop client.",
        0,
        "NOT_DESKTOP_CLIENT",
      );
    }
    await this.client.signOutDesktop();
    if (this.emailProofTimer !== null) {
      clearTimeout(this.emailProofTimer);
      this.emailProofTimer = null;
    }
    this.setSnapshot((prev) => ({
      ...prev,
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
      emailProofExpiresAt: null,
      hasDesktopSession: false,
      errors: {
        status: null,
        changelogs: null,
        requests: null,
        thread: null,
      },
    }));
    await this.fetchStatus().catch(() => {});
  }

  private async connectAccountViaDesktop(
    desktopClient: GlinkDesktopClient,
    options: GlinkConnectPopupOptions,
  ): Promise<GlinkOAuthPopupResult> {
    const result = await desktopClient.connectAccountDesktop({
      pollIntervalMs: options.pollIntervalMs,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
      deepLinkScheme: options.deepLinkScheme,
    });
    if (result.ok) {
      await this.fetchStatus().catch(() => {});
    }
    return result;
  }

  /**
   * Opens the Glink OAuth 2.0 + PKCE connect flow.
   * In desktop mode, launches the system browser via `connectAccountDesktop` and polls.
   * In web mode, opens a centered popup window using `BroadcastChannel("glink:oauth")`
   * (with `noopener,noreferrer`) or strict same-origin + source-verified `postMessage`.
   */
  connectAccount(
    options: GlinkConnectPopupOptions = {},
  ): Promise<GlinkOAuthPopupResult> {
    if (this.desktopMode && isDesktopCapableClient(this.client)) {
      return this.connectAccountViaDesktop(this.client, options);
    }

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

    const hasBroadcastChannel = typeof BroadcastChannel === "function";
    let channel: BroadcastChannel | null = null;
    if (hasBroadcastChannel) {
      try {
        channel = new BroadcastChannel("glink:oauth");
      } catch {
        channel = null;
      }
    }

    const features = channel
      ? `popup=yes,width=${width},height=${height},left=${left},top=${top},noopener,noreferrer`
      : `popup=yes,width=${width},height=${height},left=${left},top=${top}`;

    let popup: Window | null = null;
    try {
      popup = window.open(url, "glink_oauth_connect", features);
    } catch (err) {
      channel?.close();
      return Promise.resolve({
        ok: false,
        error: err instanceof Error ? err.message : "Failed to open OAuth popup.",
      });
    }

    // Without BroadcastChannel we cannot use `noopener`, so a null return
    // definitively indicates a blocked popup. With `noopener,noreferrer`,
    // browsers intentionally return null even when the popup opens cleanly.
    if (!channel && !popup) {
      return Promise.resolve({
        ok: false,
        error: "Popup was blocked by the browser.",
      });
    }

    const timeoutMs = options.timeoutMs ?? 5 * 60_000;

    return new Promise<GlinkOAuthPopupResult>((resolve) => {
      let settled = false;
      let closedPoll: ReturnType<typeof setInterval> | null = null;

      const finish = (result: GlinkOAuthPopupResult, shouldRefresh: boolean) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("message", onMessage);
        if (channel) {
          channel.onmessage = null;
          try {
            channel.close();
          } catch {
            // Ignore close errors
          }
        }
        if (closedPoll !== null) {
          clearInterval(closedPoll);
          closedPoll = null;
        }
        clearTimeout(timeoutId);
        if (shouldRefresh) {
          void this.fetchStatus()
            .catch(() => {})
            .finally(() => resolve(result));
        } else {
          resolve(result);
        }
      };

      const handlePayload = (data: unknown) => {
        if (!data || typeof data !== "object") {
          return;
        }
        const payload = data as { type?: unknown; ok?: unknown; error?: unknown };
        if (payload.type !== "glink:oauth") {
          return;
        }
        if (popup) {
          try {
            popup.close();
          } catch {
            // Ignore cross-origin close restrictions
          }
        }
        const ok = payload.ok !== false && !payload.error;
        const error =
          typeof payload.error === "string" ? payload.error : undefined;
        finish({ ok, error }, ok);
      };

      const onMessage = (event: MessageEvent) => {
        // Strict same-origin AND popup source validation to prevent message spoofing
        if (event.origin !== window.location.origin) {
          return;
        }
        if (!popup || event.source !== popup) {
          return;
        }
        handlePayload(event.data);
      };

      if (channel) {
        channel.onmessage = (event: MessageEvent) => {
          handlePayload(event.data);
        };
      }

      if (popup) {
        window.addEventListener("message", onMessage);
        closedPoll = setInterval(() => {
          if (popup?.closed) {
            finish({ ok: false, closed: true }, false);
          }
        }, 400);
      }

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
