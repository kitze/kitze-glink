import {
  GLINK_ALLOWED_UPLOAD_TYPES,
  GlinkApiError,
  createGlinkClient,
  isAllowedRemoteUrl,
  isDesktopClient,
  isGlinkVideoMime,
  validateGlinkScopeToken,
  validateGlinkVisibilityMode
} from "./chunk-UQZING2J.js";

// src/core/store.ts
function toApiError(err) {
  if (err instanceof GlinkApiError) return err;
  if (err instanceof Error) {
    return new GlinkApiError(err.message, 0, "CLIENT_ERROR");
  }
  return new GlinkApiError(String(err), 0, "CLIENT_ERROR");
}
function pickNewerIso(current, incoming) {
  if (!current) return incoming;
  const currentMs = Date.parse(current);
  const incomingMs = Date.parse(incoming);
  if (!Number.isFinite(currentMs)) return incoming;
  if (!Number.isFinite(incomingMs)) return current;
  return incomingMs >= currentMs ? incoming : current;
}
function isIsoAtLeastAsNew(incoming, current) {
  if (!current) return true;
  const currentMs = Date.parse(current);
  const incomingMs = Date.parse(incoming);
  if (!Number.isFinite(currentMs) || !Number.isFinite(incomingMs)) return true;
  return incomingMs >= currentMs;
}
var MAX_CACHED_THREADS = 25;
var MAX_TIMEOUT_MS = 2147483647;
function setCachedThread(threadsById, id, thread, activeThreadId) {
  const next = {};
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
function createInitialSnapshot(scope = {}) {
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
      submitting: false
    },
    errors: {
      status: null,
      changelogs: null,
      requests: null,
      thread: null
    },
    lastSyncedAt: null
  };
}
var SERVER_SNAPSHOT = Object.freeze(createInitialSnapshot());
function normalizeOptionalScopeToken(value, label) {
  if (value === null || value === void 0) return null;
  if (value.trim() === "") return null;
  return validateGlinkScopeToken(value, label);
}
function normalizeOptionalVisibilityMode(value) {
  if (value === null || value === void 0) return null;
  return validateGlinkVisibilityMode(value);
}
var GlinkStore = class {
  client;
  desktopMode;
  openExternalUrl;
  snapshot = createInitialSnapshot();
  listeners = /* @__PURE__ */ new Set();
  pollIntervalMs;
  refreshOnFocus;
  focusRefreshThrottleMs;
  onListenerError;
  destroyed = false;
  pollTimer = null;
  pollingActive = false;
  activePollIntervalMs = 0;
  manualPolling = false;
  pollingLeases = /* @__PURE__ */ new Map();
  autoStatusRefreshPromise = null;
  focusCleanup = null;
  emailProofTimer = null;
  activeCleanups = /* @__PURE__ */ new Set();
  lastFocusRefreshAt = 0;
  statusSeq = 0;
  changelogsSeq = 0;
  requestsSeq = 0;
  threadSeq = 0;
  localEventCounter = 0;
  // Mutation revisions to discard stale in-flight fetches after mutations
  statusMutationRev = 0;
  changelogsMutationRev = 0;
  requestsMutationRev = 0;
  threadMutationRevs = /* @__PURE__ */ new Map();
  // Submission concurrency counter
  pendingSubmissions = 0;
  // Active filter remembered from the winning fetchRequests()
  requestsStatusFilter = void 0;
  // Known comment IDs per request for deduplication during concurrent refreshes
  seenCommentIdsByRequest = /* @__PURE__ */ new Map();
  // Confirmed state + pending optimistic ops queues
  nextOpId = 0;
  confirmedChangelogItems = /* @__PURE__ */ new Map();
  lastCommittedChangelogOpId = /* @__PURE__ */ new Map();
  confirmedUnseenChangelogsCount = 0;
  confirmedUnreadChangelogsCount = 0;
  pendingChangelogOps = [];
  confirmedRequestReadState = /* @__PURE__ */ new Map();
  lastCommittedRequestOpId = /* @__PURE__ */ new Map();
  confirmedUnreadRequestsCount = 0;
  pendingRequestOps = [];
  constructor(options = {}) {
    this.client = options.client ?? createGlinkClient(options);
    const desktopClient = isDesktopClient(this.client) ? this.client : null;
    this.desktopMode = options.desktopMode ?? Boolean(desktopClient);
    this.openExternalUrl = options.openExternalUrl ?? desktopClient?.openExternalUrl;
    this.pollIntervalMs = options.pollIntervalMs ?? 6e4;
    this.refreshOnFocus = options.refreshOnFocus ?? true;
    this.focusRefreshThrottleMs = options.focusRefreshThrottleMs ?? 15e3;
    this.onListenerError = options.onListenerError;
    this.snapshot = createInitialSnapshot({
      channel: normalizeOptionalScopeToken(options.channel, "channel"),
      app: normalizeOptionalScopeToken(options.app, "app"),
      visibilityMode: normalizeOptionalVisibilityMode(options.visibilityMode)
    });
  }
  invalidateChangelogsScope(patch) {
    const refreshStatus = Boolean(this.snapshot.status || this.snapshot.loading.status);
    this.changelogsSeq++;
    this.confirmedUnreadChangelogsCount = 0;
    this.confirmedUnseenChangelogsCount = 0;
    this.pendingChangelogOps = [];
    this.confirmedChangelogItems.clear();
    this.lastCommittedChangelogOpId.clear();
    this.setSnapshot((prev) => ({
      ...prev,
      ...patch,
      status: null,
      unreadChangelogsCount: 0,
      unseenChangelogsCount: 0,
      digest: void 0,
      changelogs: [],
      changelogsLoaded: false,
      loading: { ...prev.loading, changelogs: false },
      errors: { ...prev.errors, changelogs: null }
    }));
    if (refreshStatus) void this.fetchStatus().catch(() => {
    });
  }
  /** Updates the active release channel scope and invalidates loaded changelogs if changed. */
  setChannel(channel) {
    const normalized = normalizeOptionalScopeToken(channel, "channel");
    if (normalized === this.snapshot.channel) return;
    this.invalidateChangelogsScope({ channel: normalized });
  }
  /** Updates the active app scope and invalidates loaded changelogs if changed. */
  setApp(app) {
    const normalized = normalizeOptionalScopeToken(app, "app");
    if (normalized === this.snapshot.app) return;
    this.invalidateChangelogsScope({ app: normalized });
  }
  /** Updates the active release channel visibility mode and invalidates loaded changelogs if changed. */
  setVisibilityMode(mode) {
    const normalized = normalizeOptionalVisibilityMode(mode);
    if (normalized === this.snapshot.visibilityMode) return;
    this.invalidateChangelogsScope({ visibilityMode: normalized });
  }
  subscribe = (listener) => {
    if (this.destroyed) {
      return () => {
      };
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.snapshot;
  getServerSnapshot = () => SERVER_SNAPSHOT;
  setSnapshot(updater) {
    if (this.destroyed) return;
    const next = updater(this.snapshot);
    if (next === this.snapshot) return;
    this.snapshot = next;
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        if (this.onListenerError) {
          try {
            this.onListenerError(error);
          } catch {
          }
        } else if (typeof console !== "undefined" && typeof console.error === "function") {
          console.error("[glink] store subscriber threw:", error);
        }
      }
    }
  }
  bumpThreadMutationRev(id) {
    this.threadMutationRevs.set(id, (this.threadMutationRevs.get(id) ?? 0) + 1);
  }
  matchesRequestsFilter(closed) {
    if (this.requestsStatusFilter === "open") return !closed;
    if (this.requestsStatusFilter === "closed") return closed;
    return true;
  }
  triggerAutomaticStatusRefresh() {
    if (this.destroyed) return Promise.resolve();
    if (this.autoStatusRefreshPromise !== null) {
      return this.autoStatusRefreshPromise;
    }
    const p = this.fetchStatus().then(
      () => {
      },
      () => {
      }
    ).finally(() => {
      if (this.autoStatusRefreshPromise === p) {
        this.autoStatusRefreshPromise = null;
      }
    });
    this.autoStatusRefreshPromise = p;
    return p;
  }
  scheduleNextPollTick() {
    if (!this.pollingActive || this.destroyed || this.activePollIntervalMs <= 0 || this.pollTimer !== null) {
      return;
    }
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      if (!this.pollingActive || this.destroyed) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        this.scheduleNextPollTick();
        return;
      }
      void this.triggerAutomaticStatusRefresh().finally(() => {
        this.scheduleNextPollTick();
      });
    }, this.activePollIntervalMs);
  }
  resolveEffectivePollInterval(requestedMs) {
    const candidates = [];
    if (requestedMs !== void 0 && requestedMs > 0) {
      candidates.push(requestedMs);
    }
    for (const ms of this.pollingLeases.values()) {
      if (ms > 0) candidates.push(ms);
    }
    if (this.manualPolling && this.activePollIntervalMs > 0) {
      candidates.push(this.activePollIntervalMs);
    }
    if (candidates.length === 0) return 0;
    return Math.min(...candidates);
  }
  ensurePollingRunning(intervalMs) {
    if (typeof window === "undefined" || this.destroyed) return;
    this.pollingActive = true;
    const prevInterval = this.activePollIntervalMs;
    this.activePollIntervalMs = intervalMs;
    if (intervalMs > 0) {
      if (this.pollTimer !== null && prevInterval !== intervalMs) {
        clearTimeout(this.pollTimer);
        this.pollTimer = null;
      }
      this.scheduleNextPollTick();
    } else if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.refreshOnFocus && this.focusCleanup === null) {
      const handleFocus = () => {
        if (this.destroyed || !this.pollingActive) return;
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          return;
        }
        const now = Date.now();
        if (now - this.lastFocusRefreshAt < this.focusRefreshThrottleMs) {
          return;
        }
        this.lastFocusRefreshAt = now;
        void this.triggerAutomaticStatusRefresh();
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
  haltPollingTimers() {
    this.pollingActive = false;
    this.activePollIntervalMs = 0;
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.focusCleanup !== null) {
      this.focusCleanup();
      this.focusCleanup = null;
    }
  }
  startPolling(intervalMs) {
    if (typeof window === "undefined" || this.destroyed) return;
    this.manualPolling = true;
    const ms = intervalMs ?? this.pollIntervalMs;
    this.ensurePollingRunning(ms);
  }
  /**
   * Acquires a reference-counted polling lease (used by `<GlinkProvider />`).
   * Releasing the lease stops polling only when no other leases or manual
   * `startPolling()` calls remain active.
   */
  acquirePolling(intervalMs) {
    if (typeof window === "undefined" || this.destroyed) {
      return () => {
      };
    }
    const token = /* @__PURE__ */ Symbol("glink-poll-lease");
    const ms = intervalMs ?? this.pollIntervalMs;
    this.pollingLeases.set(token, ms);
    const effective = this.resolveEffectivePollInterval(ms);
    this.ensurePollingRunning(effective);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.pollingLeases.delete(token);
      if (this.destroyed) return;
      if (!this.manualPolling && this.pollingLeases.size === 0) {
        this.haltPollingTimers();
      } else {
        const nextInterval = this.resolveEffectivePollInterval();
        if (nextInterval !== this.activePollIntervalMs) {
          this.ensurePollingRunning(nextInterval);
        }
      }
    };
  }
  stopPolling() {
    this.manualPolling = false;
    this.pollingLeases.clear();
    this.haltPollingTimers();
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.statusSeq++;
    this.changelogsSeq++;
    this.requestsSeq++;
    this.threadSeq++;
    this.stopPolling();
    if (this.emailProofTimer !== null) {
      clearTimeout(this.emailProofTimer);
      this.emailProofTimer = null;
    }
    for (const cleanup of [...this.activeCleanups]) {
      try {
        cleanup();
      } catch {
      }
    }
    this.activeCleanups.clear();
    this.listeners.clear();
  }
  /** Returns true when a stored OTP emailProof exists and has passed its expiresAt timestamp. */
  isEmailProofExpired(now = Date.now()) {
    const { emailProof, emailProofExpiresAt } = this.snapshot;
    return Boolean(
      emailProof && emailProofExpiresAt !== null && now >= emailProofExpiresAt
    );
  }
  /**
   * Checks if the stored OTP emailProof has expired. If so, clears it and marks
   * emailVerified=false (unless a Glink account is linked) so UI prompts re-verification.
   * Returns true if an expired proof was cleared.
   */
  checkEmailProofExpiry(now = Date.now()) {
    if (this.destroyed || !this.isEmailProofExpired(now)) {
      return false;
    }
    if (this.emailProofTimer !== null) {
      clearTimeout(this.emailProofTimer);
      this.emailProofTimer = null;
    }
    this.statusMutationRev++;
    this.setSnapshot((prev) => ({
      ...prev,
      emailProof: null,
      emailProofExpiresAt: null,
      status: prev.status ? {
        ...prev.status,
        emailVerified: Boolean(prev.status.glinkAccount),
        canReport: Boolean(prev.status.glinkAccount)
      } : null
    }));
    return true;
  }
  /** Returns the current OTP emailProof if non-expired, or clears it and returns null. */
  getValidEmailProof(now = Date.now()) {
    if (this.checkEmailProofExpiry(now)) {
      return null;
    }
    return this.snapshot.emailProof;
  }
  applyPendingChangelogOps(baseChangelogs, baseUnseen, baseUnread) {
    let items = baseChangelogs.map((item) => {
      const confirmed = this.confirmedChangelogItems.get(item.id);
      return confirmed ? { ...item, ...confirmed } : { ...item };
    });
    let unseenCount = baseUnseen;
    let unreadCount = baseUnread;
    for (const op of this.pendingChangelogOps) {
      if (op.ids === null) {
        if (op.kind === "seen") {
          items = items.map(
            (item) => item.seen ? item : { ...item, seen: true, seenAt: item.seenAt ?? op.now }
          );
          unseenCount = 0;
        } else if (op.kind === "read") {
          items = items.map(
            (item) => item.seen && item.read ? item : {
              ...item,
              seen: true,
              seenAt: item.seenAt ?? op.now,
              read: true,
              readAt: op.now
            }
          );
          unseenCount = 0;
          unreadCount = 0;
        }
        continue;
      }
      const idSet = op.ids;
      items = items.map((item) => {
        if (!idSet.has(item.id)) return item;
        if (op.kind === "seen") {
          if (item.seen) return item;
          unseenCount = Math.max(0, unseenCount - 1);
          return { ...item, seen: true, seenAt: item.seenAt ?? op.now };
        }
        if (op.kind === "read") {
          if (item.seen && item.read) return item;
          if (!item.seen) unseenCount = Math.max(0, unseenCount - 1);
          if (!item.read) unreadCount = Math.max(0, unreadCount - 1);
          return {
            ...item,
            seen: true,
            seenAt: item.seenAt ?? op.now,
            read: true,
            readAt: op.now
          };
        }
        if (!item.read) return item;
        unreadCount += 1;
        return { ...item, read: false, readAt: null };
      });
    }
    return { changelogs: items, unseenCount, unreadCount };
  }
  commitChangelogOpToConfirmed(op) {
    if (op.ids === null) {
      for (const [id, state] of this.confirmedChangelogItems.entries()) {
        const committed = this.lastCommittedChangelogOpId.get(id) ?? {
          seen: 0,
          read: 0
        };
        if (op.kind === "seen") {
          if (op.opId >= committed.seen && !state.seen) {
            state.seen = true;
            state.seenAt = state.seenAt ?? op.now;
            committed.seen = op.opId;
          }
        } else if (op.kind === "read") {
          if (op.opId >= committed.seen && !state.seen) {
            state.seen = true;
            state.seenAt = state.seenAt ?? op.now;
            committed.seen = op.opId;
          }
          if (op.opId >= committed.read && !state.read) {
            state.read = true;
            state.readAt = op.now;
            committed.read = op.opId;
          }
        }
        this.lastCommittedChangelogOpId.set(id, committed);
      }
      if (op.kind === "seen") {
        this.confirmedUnseenChangelogsCount = 0;
      } else if (op.kind === "read") {
        this.confirmedUnseenChangelogsCount = 0;
        this.confirmedUnreadChangelogsCount = 0;
      }
      return;
    }
    for (const id of op.ids) {
      const state = this.confirmedChangelogItems.get(id);
      if (!state) {
        continue;
      }
      const committed = this.lastCommittedChangelogOpId.get(id) ?? {
        seen: 0,
        read: 0
      };
      if (op.kind === "seen") {
        if (op.opId >= committed.seen) {
          if (!state.seen) {
            this.confirmedUnseenChangelogsCount = Math.max(
              0,
              this.confirmedUnseenChangelogsCount - 1
            );
            state.seen = true;
            state.seenAt = state.seenAt ?? op.now;
          }
          committed.seen = op.opId;
        }
      } else if (op.kind === "read") {
        if (op.opId >= committed.seen) {
          if (!state.seen) {
            this.confirmedUnseenChangelogsCount = Math.max(
              0,
              this.confirmedUnseenChangelogsCount - 1
            );
            state.seen = true;
            state.seenAt = state.seenAt ?? op.now;
          }
          committed.seen = op.opId;
        }
        if (op.opId >= committed.read) {
          if (!state.read) {
            this.confirmedUnreadChangelogsCount = Math.max(
              0,
              this.confirmedUnreadChangelogsCount - 1
            );
            state.read = true;
            state.readAt = op.now;
          }
          committed.read = op.opId;
        }
      } else if (op.kind === "unread") {
        if (op.opId >= committed.read) {
          if (state.read) {
            this.confirmedUnreadChangelogsCount += 1;
            state.read = false;
            state.readAt = null;
          }
          committed.read = op.opId;
        }
      }
      this.lastCommittedChangelogOpId.set(id, committed);
    }
  }
  recomputeChangelogsSnapshot(prev) {
    const { changelogs, unseenCount, unreadCount } = this.applyPendingChangelogOps(
      prev.changelogs,
      this.confirmedUnseenChangelogsCount,
      this.confirmedUnreadChangelogsCount
    );
    const unreadRequests = prev.status?.unreadRequests ?? prev.unreadRequestsCount;
    return {
      ...prev,
      changelogs,
      unseenChangelogsCount: unseenCount,
      unreadChangelogsCount: unreadCount,
      status: prev.status ? {
        ...prev.status,
        unseenChangelogs: unseenCount,
        unreadChangelogs: unreadCount,
        totalUnread: unreadCount + unreadRequests
      } : null
    };
  }
  applyPendingRequestOps(prev) {
    const workingState = /* @__PURE__ */ new Map();
    for (const [id, st] of this.confirmedRequestReadState.entries()) {
      workingState.set(id, { ...st });
    }
    for (const r of prev.requests) {
      if (!workingState.has(r.id)) {
        workingState.set(r.id, {
          seen: r.seen,
          seenAt: r.seenAt,
          read: r.read,
          readAt: r.readAt,
          unread: r.unread,
          unreadReason: r.unreadReason
        });
      }
    }
    for (const [id, t] of Object.entries(prev.threadsById)) {
      if (!workingState.has(id)) {
        workingState.set(id, {
          seen: t.seen,
          seenAt: null,
          read: t.read,
          readAt: null,
          unread: t.unread,
          unreadReason: t.unreadReason
        });
      }
    }
    const requestById = new Map(prev.requests.map((r) => [r.id, r]));
    let unreadRequestsCount = this.confirmedUnreadRequestsCount;
    for (const op of this.pendingRequestOps) {
      const current = workingState.get(op.id);
      if (!current) {
        continue;
      }
      if (op.kind === "read") {
        if (current.unread) {
          unreadRequestsCount = Math.max(
            0,
            unreadRequestsCount - (op.readCount ?? 1)
          );
        }
        workingState.set(op.id, {
          seen: true,
          seenAt: current.seenAt ?? op.now,
          read: true,
          readAt: op.now,
          unread: false,
          unreadReason: null
        });
      } else {
        if (!current.unread) {
          unreadRequestsCount += 1;
        }
        const listItem = requestById.get(op.id);
        workingState.set(op.id, {
          ...current,
          read: false,
          readAt: null,
          unread: true,
          unreadReason: current.unreadReason ?? listItem?.lastOwnerActivityKind ?? "unread"
        });
      }
    }
    const nextRequests = prev.requests.map((r) => {
      const st = workingState.get(r.id);
      if (!st) return r;
      return {
        ...r,
        seen: st.seen,
        seenAt: st.seenAt,
        read: st.read,
        readAt: st.readAt,
        unread: st.unread,
        unreadReason: st.unreadReason
      };
    });
    let nextThreadsById = prev.threadsById;
    for (const [id, thread] of Object.entries(prev.threadsById)) {
      const st = workingState.get(id);
      if (st && (thread.seen !== st.seen || thread.read !== st.read || thread.unread !== st.unread || thread.unreadReason !== st.unreadReason)) {
        if (nextThreadsById === prev.threadsById) {
          nextThreadsById = { ...prev.threadsById };
        }
        nextThreadsById[id] = {
          ...thread,
          seen: st.seen,
          read: st.read,
          unread: st.unread,
          unreadReason: st.unreadReason
        };
      }
    }
    const nextActiveThread = prev.activeThreadId && nextThreadsById[prev.activeThreadId] ? nextThreadsById[prev.activeThreadId] : prev.activeThread;
    return {
      requests: nextRequests,
      threadsById: nextThreadsById,
      activeThread: nextActiveThread,
      unreadRequestsCount
    };
  }
  commitRequestOpToConfirmed(op) {
    const state = this.confirmedRequestReadState.get(op.id);
    if (!state) {
      return;
    }
    const lastOp = this.lastCommittedRequestOpId.get(op.id) ?? 0;
    if (op.opId < lastOp) {
      return;
    }
    this.lastCommittedRequestOpId.set(op.id, op.opId);
    if (op.kind === "read") {
      if (state.unread) {
        this.confirmedUnreadRequestsCount = Math.max(
          0,
          this.confirmedUnreadRequestsCount - (op.readCount ?? 1)
        );
      }
      state.seen = true;
      state.seenAt = state.seenAt ?? op.now;
      state.read = true;
      state.readAt = op.now;
      state.unread = false;
      state.unreadReason = null;
    } else {
      if (!state.unread) {
        this.confirmedUnreadRequestsCount += 1;
      }
      const listItem = this.snapshot.requests.find((r) => r.id === op.id);
      state.read = false;
      state.readAt = null;
      state.unread = true;
      state.unreadReason = state.unreadReason ?? listItem?.lastOwnerActivityKind ?? "unread";
    }
  }
  recomputeRequestsSnapshot(prev) {
    const { requests, threadsById, activeThread, unreadRequestsCount } = this.applyPendingRequestOps(prev);
    const unreadChangelogs = prev.status?.unreadChangelogs ?? prev.unreadChangelogsCount;
    return {
      ...prev,
      requests,
      threadsById,
      activeThread,
      unreadRequestsCount,
      status: prev.status ? {
        ...prev.status,
        unreadRequests: unreadRequestsCount,
        totalUnread: unreadChangelogs + unreadRequestsCount
      } : null
    };
  }
  async fetchStatus(signal) {
    if (this.destroyed) {
      throw new GlinkApiError("GlinkStore has been destroyed.", 0, "STORE_DESTROYED");
    }
    const seq = ++this.statusSeq;
    const startRev = this.statusMutationRev;
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, status: true },
      errors: { ...prev.errors, status: null }
    }));
    try {
      const status = await this.client.getStatus(signal, {
        channel: this.snapshot.channel ?? void 0,
        app: this.snapshot.app ?? void 0,
        mode: this.snapshot.visibilityMode ?? void 0
      });
      if (this.destroyed || seq !== this.statusSeq) {
        return status;
      }
      const hasDesktopSession = isDesktopClient(this.client) ? await this.client.hasDesktopSession().catch(() => false) : false;
      if (this.destroyed || seq !== this.statusSeq) {
        return status;
      }
      const now = Date.now();
      const staleCounts = startRev !== this.statusMutationRev;
      if (!staleCounts) {
        this.confirmedUnreadChangelogsCount = status.unreadChangelogs;
        this.confirmedUnseenChangelogsCount = status.unseenChangelogs;
        this.confirmedUnreadRequestsCount = status.unreadRequests;
      }
      this.setSnapshot((prev) => {
        const hasProof = Boolean(prev.emailProof);
        const proofExpired = Boolean(
          hasProof && prev.emailProofExpiresAt !== null && now >= prev.emailProofExpiresAt
        );
        const keepProof = hasProof && !proofExpired;
        const changelogApplied = staleCounts ? {
          unseenCount: prev.unseenChangelogsCount,
          unreadCount: prev.unreadChangelogsCount
        } : this.applyPendingChangelogOps(
          prev.changelogs,
          this.confirmedUnseenChangelogsCount,
          this.confirmedUnreadChangelogsCount
        );
        const requestApplied = staleCounts ? { unreadRequestsCount: prev.unreadRequestsCount } : this.applyPendingRequestOps(prev);
        const unreadChangelogs = changelogApplied.unreadCount;
        const unseenChangelogs = changelogApplied.unseenCount;
        const unreadRequests = requestApplied.unreadRequestsCount;
        const baseStatus = {
          ...status,
          unreadChangelogs,
          unseenChangelogs,
          unreadRequests,
          totalUnread: unreadChangelogs + unreadRequests
        };
        const effectiveStatus = keepProof && !baseStatus.emailVerified ? {
          ...baseStatus,
          emailVerified: true,
          canReport: true
        } : baseStatus;
        return {
          ...prev,
          status: effectiveStatus,
          // A new Intake count invalidates the corresponding cached pane.
          // Keep the installed version digest until the running build changes.
          changelogsLoaded: prev.changelogsLoaded && (!this.client.intake || Boolean(prev.digest) || prev.unreadChangelogsCount === effectiveStatus.unreadChangelogs),
          requestsLoaded: prev.requestsLoaded && (!this.client.intake || prev.unreadRequestsCount === effectiveStatus.unreadRequests),
          emailProof: keepProof ? prev.emailProof : null,
          emailProofExpiresAt: keepProof ? prev.emailProofExpiresAt : null,
          needsDesktopAuth: false,
          hasDesktopSession,
          unreadChangelogsCount: effectiveStatus.unreadChangelogs,
          unseenChangelogsCount: effectiveStatus.unseenChangelogs,
          unreadRequestsCount: effectiveStatus.unreadRequests,
          loading: { ...prev.loading, status: false },
          errors: { ...prev.errors, status: null },
          lastSyncedAt: now
        };
      });
      return status;
    } catch (err) {
      const apiErr = toApiError(err);
      if (this.destroyed || seq !== this.statusSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        hasDesktopSession: desktopUnauthorized ? false : prev.hasDesktopSession,
        loading: { ...prev.loading, status: false },
        errors: { ...prev.errors, status: apiErr }
      }));
      throw apiErr;
    }
  }
  async fetchChangelogs(options) {
    if (this.destroyed) {
      throw new GlinkApiError("GlinkStore has been destroyed.", 0, "STORE_DESTROYED");
    }
    const seq = ++this.changelogsSeq;
    const startRev = this.changelogsMutationRev;
    const channel = options?.channel !== void 0 ? options.channel : this.snapshot.channel ?? void 0;
    const app = options?.app !== void 0 ? options.app : this.snapshot.app ?? void 0;
    const mode = options?.mode ?? options?.visibilityMode ?? (this.snapshot.visibilityMode ?? void 0);
    const requestOptions = options?.limit !== void 0 || channel !== void 0 || app !== void 0 || mode !== void 0 || options?.signal !== void 0 ? {
      limit: options?.limit,
      channel,
      app,
      mode,
      signal: options?.signal
    } : void 0;
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, changelogs: true },
      errors: { ...prev.errors, changelogs: null }
    }));
    try {
      const res = typeof this.client.listChangelogs === "function" ? await this.client.listChangelogs(requestOptions) : await this.client.getChangelogs(requestOptions);
      if (this.destroyed || seq !== this.changelogsSeq) {
        return res.changelogs;
      }
      if (startRev !== this.changelogsMutationRev) {
        this.setSnapshot((prev) => ({
          ...prev,
          loading: { ...prev.loading, changelogs: false }
        }));
        return res.changelogs;
      }
      this.confirmedChangelogItems.clear();
      for (const item of res.changelogs) {
        this.confirmedChangelogItems.set(item.id, {
          seen: item.seen,
          seenAt: item.seenAt,
          read: item.read,
          readAt: item.readAt
        });
      }
      this.confirmedUnseenChangelogsCount = res.unseenCount;
      this.confirmedUnreadChangelogsCount = res.unreadCount;
      this.setSnapshot((prev) => {
        const applied = this.applyPendingChangelogOps(
          res.changelogs,
          this.confirmedUnseenChangelogsCount,
          this.confirmedUnreadChangelogsCount
        );
        const nextStatus = prev.status ? {
          ...prev.status,
          unseenChangelogs: applied.unseenCount,
          unreadChangelogs: applied.unreadCount,
          totalUnread: applied.unreadCount + prev.status.unreadRequests
        } : null;
        return {
          ...prev,
          status: nextStatus,
          changelogs: applied.changelogs,
          digest: res.digest,
          changelogsLoaded: true,
          unseenChangelogsCount: applied.unseenCount,
          unreadChangelogsCount: applied.unreadCount,
          loading: { ...prev.loading, changelogs: false },
          errors: { ...prev.errors, changelogs: null },
          lastSyncedAt: Date.now()
        };
      });
      return res.changelogs;
    } catch (err) {
      const apiErr = toApiError(err);
      if (this.destroyed || seq !== this.changelogsSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        loading: { ...prev.loading, changelogs: false },
        errors: { ...prev.errors, changelogs: apiErr }
      }));
      throw apiErr;
    }
  }
  /**
   * Marks changelogs as SEEN only (`seen_at`).
   * Deliberately preserves `read` state and the red Bell unread badge!
   */
  async markChangelogsSeen(ids) {
    if (this.destroyed) return;
    const scopeSeq = this.changelogsSeq;
    const op = {
      opId: ++this.nextOpId,
      kind: "seen",
      ids: ids ? new Set(ids) : null,
      now: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.pendingChangelogOps.push(op);
    this.changelogsMutationRev++;
    this.statusMutationRev++;
    this.setSnapshot((curr) => this.recomputeChangelogsSnapshot(curr));
    try {
      await this.client.markChangelogsSeen(ids);
      if (this.destroyed || scopeSeq !== this.changelogsSeq) return;
      this.pendingChangelogOps = this.pendingChangelogOps.filter(
        (pending) => pending.opId !== op.opId
      );
      this.commitChangelogOpToConfirmed(op);
      this.changelogsMutationRev++;
      this.statusMutationRev++;
      this.setSnapshot((curr) => this.recomputeChangelogsSnapshot(curr));
    } catch (err) {
      if (!this.destroyed && scopeSeq === this.changelogsSeq) {
        this.pendingChangelogOps = this.pendingChangelogOps.filter(
          (pending) => pending.opId !== op.opId
        );
        this.setSnapshot((curr) => this.recomputeChangelogsSnapshot(curr));
      }
      throw toApiError(err);
    }
  }
  /**
   * Explicitly marks changelogs as READ (`read_at` and `seen_at`),
   * decrementing the Bell unread badge optimistically and syncing to the BFF.
   */
  async markChangelogsRead(ids) {
    if (this.destroyed) return;
    const scopeSeq = this.changelogsSeq;
    const op = {
      opId: ++this.nextOpId,
      kind: "read",
      ids: ids ? new Set(ids) : null,
      now: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.pendingChangelogOps.push(op);
    this.changelogsMutationRev++;
    this.statusMutationRev++;
    this.setSnapshot((curr) => this.recomputeChangelogsSnapshot(curr));
    try {
      await this.client.markChangelogsRead(ids);
      if (this.destroyed || scopeSeq !== this.changelogsSeq) return;
      this.pendingChangelogOps = this.pendingChangelogOps.filter(
        (pending) => pending.opId !== op.opId
      );
      this.commitChangelogOpToConfirmed(op);
      this.changelogsMutationRev++;
      this.statusMutationRev++;
      this.setSnapshot((curr) => {
        const next = this.recomputeChangelogsSnapshot(curr);
        return this.client.intake && curr.digest && !ids ? { ...next, digest: void 0, changelogsLoaded: false } : next;
      });
    } catch (err) {
      if (!this.destroyed && scopeSeq === this.changelogsSeq) {
        this.pendingChangelogOps = this.pendingChangelogOps.filter(
          (pending) => pending.opId !== op.opId
        );
        this.setSnapshot((curr) => this.recomputeChangelogsSnapshot(curr));
      }
      throw toApiError(err);
    }
  }
  /**
   * Explicitly marks changelogs as UNREAD (`read_at = null`),
   * restoring them to the Bell unread count optimistically and syncing to the BFF.
   */
  async markChangelogsUnread(ids) {
    if (this.destroyed || ids.length === 0) return;
    const scopeSeq = this.changelogsSeq;
    const op = {
      opId: ++this.nextOpId,
      kind: "unread",
      ids: new Set(ids),
      now: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.pendingChangelogOps.push(op);
    this.changelogsMutationRev++;
    this.statusMutationRev++;
    this.setSnapshot((curr) => this.recomputeChangelogsSnapshot(curr));
    try {
      await this.client.markChangelogsUnread(ids);
      if (this.destroyed || scopeSeq !== this.changelogsSeq) return;
      this.pendingChangelogOps = this.pendingChangelogOps.filter(
        (pending) => pending.opId !== op.opId
      );
      this.commitChangelogOpToConfirmed(op);
      this.changelogsMutationRev++;
      this.statusMutationRev++;
      this.setSnapshot((curr) => this.recomputeChangelogsSnapshot(curr));
    } catch (err) {
      if (!this.destroyed && scopeSeq === this.changelogsSeq) {
        this.pendingChangelogOps = this.pendingChangelogOps.filter(
          (pending) => pending.opId !== op.opId
        );
        this.setSnapshot((curr) => this.recomputeChangelogsSnapshot(curr));
      }
      throw toApiError(err);
    }
  }
  async fetchRequests(options) {
    if (this.destroyed) {
      throw new GlinkApiError("GlinkStore has been destroyed.", 0, "STORE_DESTROYED");
    }
    const seq = ++this.requestsSeq;
    const startRev = this.requestsMutationRev;
    this.setSnapshot((prev) => ({
      ...prev,
      loading: { ...prev.loading, requests: true },
      errors: { ...prev.errors, requests: null }
    }));
    try {
      const res = await this.client.getRequests(options);
      if (this.destroyed || seq !== this.requestsSeq) {
        return res.requests;
      }
      if (startRev !== this.requestsMutationRev) {
        this.setSnapshot((prev) => ({
          ...prev,
          loading: { ...prev.loading, requests: false }
        }));
        return res.requests;
      }
      this.requestsStatusFilter = options?.status;
      this.confirmedUnreadRequestsCount = res.unreadCount;
      for (const r of res.requests) {
        this.confirmedRequestReadState.set(r.id, {
          seen: r.seen,
          seenAt: r.seenAt,
          read: r.read,
          readAt: r.readAt,
          unread: r.unread,
          unreadReason: r.unreadReason
        });
      }
      this.setSnapshot((prev) => {
        const baseSnapshot = {
          ...prev,
          requests: options?.cursor ? [...prev.requests, ...res.requests.filter((item) => !prev.requests.some((old) => old.id === item.id))] : res.requests,
          nextRequestsCursor: res.nextCursor,
          requestsLoaded: true,
          unreadRequestsCount: res.unreadCount,
          loading: { ...prev.loading, requests: false },
          errors: { ...prev.errors, requests: null },
          lastSyncedAt: Date.now()
        };
        return this.recomputeRequestsSnapshot(baseSnapshot);
      });
      return res.requests;
    } catch (err) {
      const apiErr = toApiError(err);
      if (this.destroyed || seq !== this.requestsSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        loading: { ...prev.loading, requests: false },
        errors: { ...prev.errors, requests: apiErr }
      }));
      throw apiErr;
    }
  }
  async openThread(id, options) {
    if (this.destroyed) {
      throw new GlinkApiError("GlinkStore has been destroyed.", 0, "STORE_DESTROYED");
    }
    const seq = ++this.threadSeq;
    const startThreadRev = this.threadMutationRevs.get(id) ?? 0;
    this.setSnapshot((prev) => ({
      ...prev,
      activeThreadId: id,
      activeThread: prev.threadsById[id] ?? null,
      loading: { ...prev.loading, thread: true },
      errors: { ...prev.errors, thread: null }
    }));
    try {
      const thread = await this.client.getRequest(id, options);
      if (this.destroyed || seq !== this.threadSeq) {
        return thread;
      }
      if (startThreadRev !== (this.threadMutationRevs.get(id) ?? 0)) {
        this.setSnapshot((prev) => ({
          ...prev,
          loading: { ...prev.loading, thread: false }
        }));
        return thread;
      }
      let seenComments = this.seenCommentIdsByRequest.get(id);
      if (!seenComments) {
        seenComments = /* @__PURE__ */ new Set();
        this.seenCommentIdsByRequest.set(id, seenComments);
      }
      for (const c of thread.comments) {
        seenComments.add(c.id);
      }
      const prevKnown = this.confirmedRequestReadState.get(id) ?? this.snapshot.requests.find((r) => r.id === id) ?? this.snapshot.threadsById[id];
      if (prevKnown && prevKnown.unread !== thread.unread) {
        this.confirmedUnreadRequestsCount = thread.unread ? this.confirmedUnreadRequestsCount + 1 : Math.max(0, this.confirmedUnreadRequestsCount - 1);
      }
      this.confirmedRequestReadState.set(id, {
        seen: thread.seen,
        seenAt: prevKnown && "seenAt" in prevKnown ? prevKnown.seenAt : null,
        read: thread.read,
        readAt: prevKnown && "readAt" in prevKnown ? prevKnown.readAt : null,
        unread: thread.unread,
        unreadReason: thread.unreadReason
      });
      this.setSnapshot((prev) => {
        const nextRequests = prev.requests.map(
          (r) => r.id === id ? {
            ...r,
            seen: thread.seen,
            read: thread.read,
            unread: thread.unread,
            unreadReason: thread.unreadReason,
            closed: thread.closed,
            statusLabel: thread.statusLabel,
            statusColor: thread.statusColor,
            commentCount: thread.comments.length
          } : r
        );
        const baseSnapshot = {
          ...prev,
          activeThreadId: id,
          activeThread: thread,
          threadsById: setCachedThread(prev.threadsById, id, thread, id),
          requests: nextRequests,
          loading: { ...prev.loading, thread: false },
          errors: { ...prev.errors, thread: null }
        };
        return this.recomputeRequestsSnapshot(baseSnapshot);
      });
      return thread;
    } catch (err) {
      const apiErr = toApiError(err);
      if (this.destroyed || seq !== this.threadSeq) {
        throw apiErr;
      }
      const desktopUnauthorized = this.desktopMode && apiErr.status === 401;
      this.setSnapshot((prev) => ({
        ...prev,
        needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
        loading: { ...prev.loading, thread: false },
        errors: { ...prev.errors, thread: apiErr }
      }));
      throw apiErr;
    }
  }
  closeActiveThread() {
    ++this.threadSeq;
    this.setSnapshot((prev) => ({
      ...prev,
      activeThreadId: null,
      activeThread: null,
      loading: { ...prev.loading, thread: false },
      errors: { ...prev.errors, thread: null }
    }));
  }
  async markRequestRead(id) {
    if (this.destroyed) return;
    const op = {
      opId: ++this.nextOpId,
      id,
      kind: "read",
      readCount: this.client.getUnreadReplyCount?.(id),
      now: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.pendingRequestOps.push(op);
    this.requestsMutationRev++;
    this.statusMutationRev++;
    this.bumpThreadMutationRev(id);
    this.setSnapshot((curr) => this.recomputeRequestsSnapshot(curr));
    try {
      await this.client.markRequestRead(id);
      if (this.destroyed) return;
      this.pendingRequestOps = this.pendingRequestOps.filter(
        (pending) => pending.opId !== op.opId
      );
      this.commitRequestOpToConfirmed(op);
      this.requestsMutationRev++;
      this.statusMutationRev++;
      this.bumpThreadMutationRev(id);
      this.setSnapshot((curr) => this.recomputeRequestsSnapshot(curr));
    } catch (err) {
      if (!this.destroyed) {
        this.pendingRequestOps = this.pendingRequestOps.filter(
          (pending) => pending.opId !== op.opId
        );
        this.setSnapshot((curr) => this.recomputeRequestsSnapshot(curr));
      }
      throw toApiError(err);
    }
  }
  async markRequestUnread(id) {
    if (this.destroyed) return;
    const op = {
      opId: ++this.nextOpId,
      id,
      kind: "unread",
      now: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.pendingRequestOps.push(op);
    this.requestsMutationRev++;
    this.statusMutationRev++;
    this.bumpThreadMutationRev(id);
    this.setSnapshot((curr) => this.recomputeRequestsSnapshot(curr));
    try {
      await this.client.markRequestUnread(id);
      if (this.destroyed) return;
      this.pendingRequestOps = this.pendingRequestOps.filter(
        (pending) => pending.opId !== op.opId
      );
      this.commitRequestOpToConfirmed(op);
      this.requestsMutationRev++;
      this.statusMutationRev++;
      this.bumpThreadMutationRev(id);
      this.setSnapshot((curr) => this.recomputeRequestsSnapshot(curr));
    } catch (err) {
      if (!this.destroyed) {
        this.pendingRequestOps = this.pendingRequestOps.filter(
          (pending) => pending.opId !== op.opId
        );
        this.setSnapshot((curr) => this.recomputeRequestsSnapshot(curr));
      }
      throw toApiError(err);
    }
  }
  beginSubmission() {
    this.pendingSubmissions++;
    this.setSnapshot(
      (prev) => prev.loading.submitting ? prev : {
        ...prev,
        loading: { ...prev.loading, submitting: true }
      }
    );
  }
  finishSubmission() {
    this.pendingSubmissions = Math.max(0, this.pendingSubmissions - 1);
    return this.pendingSubmissions > 0;
  }
  async createRequest(input) {
    if (this.destroyed) {
      throw new GlinkApiError("GlinkStore has been destroyed.", 0, "STORE_DESTROYED");
    }
    const expired = this.checkEmailProofExpiry();
    if (expired && !input.emailProof && !this.snapshot.status?.glinkAccount) {
      throw new GlinkApiError(
        "Email verification has expired. Please verify your email again.",
        401,
        "EMAIL_PROOF_EXPIRED"
      );
    }
    this.beginSubmission();
    try {
      const payload = {
        ...input,
        emailProof: input.emailProof ?? this.getValidEmailProof() ?? void 0
      };
      const created = await this.client.createRequest(payload);
      const stillSubmitting = this.finishSubmission();
      if (this.destroyed) {
        return created;
      }
      this.requestsMutationRev++;
      this.confirmedRequestReadState.set(created.id, {
        seen: true,
        seenAt: created.createdAt,
        read: true,
        readAt: created.createdAt,
        unread: false,
        unreadReason: null
      });
      const listItem = {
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
        unreadReason: null
      };
      const shouldInclude = this.matchesRequestsFilter(created.closed);
      this.setSnapshot((prev) => ({
        ...prev,
        requests: shouldInclude ? [listItem, ...prev.requests.filter((r) => r.id !== created.id)] : prev.requests,
        loading: { ...prev.loading, submitting: stillSubmitting }
      }));
      return created;
    } catch (err) {
      const stillSubmitting = this.finishSubmission();
      const apiErr = toApiError(err);
      if (!this.destroyed) {
        const desktopUnauthorized = this.desktopMode && apiErr.status === 401 && apiErr.code !== "EMAIL_PROOF_EXPIRED";
        this.setSnapshot((prev) => ({
          ...prev,
          needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
          loading: { ...prev.loading, submitting: stillSubmitting }
        }));
      }
      throw apiErr;
    }
  }
  async addComment(requestId, input) {
    if (this.destroyed) {
      throw new GlinkApiError("GlinkStore has been destroyed.", 0, "STORE_DESTROYED");
    }
    this.beginSubmission();
    try {
      const comment = await this.client.addComment(requestId, input);
      const stillSubmitting = this.finishSubmission();
      if (this.destroyed) {
        return comment;
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      this.requestsMutationRev++;
      this.statusMutationRev++;
      this.bumpThreadMutationRev(requestId);
      let seenSet = this.seenCommentIdsByRequest.get(requestId);
      if (!seenSet) {
        seenSet = /* @__PURE__ */ new Set();
        this.seenCommentIdsByRequest.set(requestId, seenSet);
      }
      const alreadySeenComment = seenSet.has(comment.id);
      seenSet.add(comment.id);
      const prevKnown = this.confirmedRequestReadState.get(requestId) ?? this.snapshot.requests.find((r) => r.id === requestId) ?? this.snapshot.threadsById[requestId];
      if (prevKnown && prevKnown.unread) {
        this.confirmedUnreadRequestsCount = Math.max(
          0,
          this.confirmedUnreadRequestsCount - 1
        );
      }
      if (prevKnown) {
        this.confirmedRequestReadState.set(requestId, {
          seen: true,
          seenAt: prevKnown && "seenAt" in prevKnown && prevKnown.seenAt ? prevKnown.seenAt : now,
          read: true,
          readAt: now,
          unread: false,
          unreadReason: null
        });
      }
      this.setSnapshot((prev) => {
        const existingThread = prev.threadsById[requestId];
        let threadAlreadyHadComment = alreadySeenComment;
        let nextThread;
        if (existingThread) {
          const existingIdx = existingThread.comments.findIndex(
            (c) => c.id === comment.id
          );
          if (existingIdx >= 0) {
            threadAlreadyHadComment = true;
            const nextComments = existingThread.comments.map(
              (c, idx) => idx === existingIdx ? comment : c
            );
            nextThread = {
              ...existingThread,
              updatedAt: pickNewerIso(
                existingThread.updatedAt,
                comment.createdAt
              ),
              seen: true,
              read: true,
              unread: false,
              unreadReason: null,
              comments: nextComments
            };
          } else {
            nextThread = {
              ...existingThread,
              updatedAt: pickNewerIso(
                existingThread.updatedAt,
                comment.createdAt
              ),
              seen: true,
              read: true,
              unread: false,
              unreadReason: null,
              comments: [...existingThread.comments, comment]
            };
          }
        }
        const nextRequests = prev.requests.map((r) => {
          if (r.id !== requestId) return r;
          const nextCommentCount = nextThread ? Math.max(
            threadAlreadyHadComment ? r.commentCount : r.commentCount + 1,
            nextThread.comments.length
          ) : threadAlreadyHadComment ? r.commentCount : r.commentCount + 1;
          const incomingIsNewest = isIsoAtLeastAsNew(
            comment.createdAt,
            r.lastCommentAt
          );
          return {
            ...r,
            updatedAt: pickNewerIso(r.updatedAt, comment.createdAt),
            commentCount: nextCommentCount,
            lastCommentAt: pickNewerIso(r.lastCommentAt, comment.createdAt),
            lastCommentByOwner: incomingIsNewest ? comment.author.kind === "owner" : r.lastCommentByOwner,
            seen: true,
            seenAt: r.seenAt ?? now,
            read: true,
            readAt: now,
            unread: false,
            unreadReason: null
          };
        });
        const baseSnapshot = {
          ...prev,
          requests: nextRequests,
          activeThread: prev.activeThreadId === requestId && nextThread ? nextThread : prev.activeThread,
          threadsById: nextThread ? setCachedThread(
            prev.threadsById,
            requestId,
            nextThread,
            prev.activeThreadId
          ) : prev.threadsById,
          loading: { ...prev.loading, submitting: stillSubmitting }
        };
        return this.recomputeRequestsSnapshot(baseSnapshot);
      });
      return comment;
    } catch (err) {
      const stillSubmitting = this.finishSubmission();
      const apiErr = toApiError(err);
      if (!this.destroyed) {
        const desktopUnauthorized = this.desktopMode && apiErr.status === 401 && apiErr.code !== "EMAIL_PROOF_EXPIRED";
        this.setSnapshot((prev) => ({
          ...prev,
          needsDesktopAuth: desktopUnauthorized ? true : prev.needsDesktopAuth,
          loading: { ...prev.loading, submitting: stillSubmitting }
        }));
      }
      throw apiErr;
    }
  }
  async closeRequest(id) {
    if (this.destroyed) return;
    const res = await this.client.closeRequest(id);
    if (this.destroyed) return;
    this.applyClosedState(id, res.closed);
  }
  async reopenRequest(id) {
    if (this.destroyed) return;
    const res = await this.client.reopenRequest(id);
    if (this.destroyed) return;
    this.applyClosedState(id, res.closed);
  }
  applyClosedState(id, closed) {
    if (this.destroyed) return;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const statusLabel = closed ? "Closed" : "Open";
    this.requestsMutationRev++;
    this.bumpThreadMutationRev(id);
    const matchesFilter = this.matchesRequestsFilter(closed);
    this.setSnapshot((prev) => {
      const existing = prev.threadsById[id];
      const nextThread = existing ? {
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
            byOwner: false
          }
        ]
      } : void 0;
      const nextRequests = matchesFilter ? prev.requests.map(
        (r) => r.id === id ? { ...r, closed, statusLabel, updatedAt: now } : r
      ) : prev.requests.filter((r) => r.id !== id);
      return {
        ...prev,
        requests: nextRequests,
        activeThread: prev.activeThreadId === id && nextThread ? nextThread : prev.activeThread,
        threadsById: nextThread ? setCachedThread(prev.threadsById, id, nextThread, prev.activeThreadId) : prev.threadsById
      };
    });
  }
  async startVerify() {
    return this.client.startVerify();
  }
  async confirmVerify(challengeId, code) {
    const res = await this.client.confirmVerify({ challengeId, code });
    if (this.destroyed) {
      return res;
    }
    if (res.verified) {
      this.statusMutationRev++;
      const parsedExpiry = res.expiresAt ? Date.parse(res.expiresAt) : NaN;
      const emailProofExpiresAt = Number.isFinite(parsedExpiry) ? parsedExpiry : null;
      if (this.emailProofTimer !== null) {
        clearTimeout(this.emailProofTimer);
        this.emailProofTimer = null;
      }
      const now = Date.now();
      const alreadyExpired = emailProofExpiresAt !== null && now >= emailProofExpiresAt;
      if (alreadyExpired) {
        this.setSnapshot((prev) => ({
          ...prev,
          emailProof: null,
          emailProofExpiresAt: null,
          status: prev.status ? {
            ...prev.status,
            emailVerified: Boolean(prev.status.glinkAccount),
            canReport: Boolean(prev.status.glinkAccount)
          } : null
        }));
      } else {
        this.setSnapshot((prev) => ({
          ...prev,
          emailProof: res.emailProof,
          emailProofExpiresAt,
          status: prev.status ? {
            ...prev.status,
            emailVerified: true,
            canReport: true,
            reportingEmail: res.email || prev.status.reportingEmail
          } : null
        }));
        if (emailProofExpiresAt !== null && !this.destroyed) {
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
  async startDesktopAuth(email, deviceName) {
    if (!isDesktopClient(this.client)) {
      throw new GlinkApiError(
        "Desktop authentication requires a desktop client.",
        0,
        "NOT_DESKTOP_CLIENT"
      );
    }
    return this.client.startDesktopAuth(email, deviceName);
  }
  async confirmDesktopAuth(input) {
    if (!isDesktopClient(this.client)) {
      throw new GlinkApiError(
        "Desktop authentication requires a desktop client.",
        0,
        "NOT_DESKTOP_CLIENT"
      );
    }
    const session = await this.client.confirmDesktopAuth(input);
    if (this.destroyed) return session;
    const shouldRefreshChangelogs = Boolean(
      this.snapshot.changelogsLoaded || this.snapshot.errors.changelogs
    );
    const shouldRefreshRequests = Boolean(
      this.snapshot.requestsLoaded || this.snapshot.errors.requests
    );
    const activeFilter = this.requestsStatusFilter;
    this.setSnapshot((prev) => ({
      ...prev,
      needsDesktopAuth: false,
      hasDesktopSession: true,
      errors: {
        status: null,
        changelogs: null,
        requests: null,
        thread: null
      }
    }));
    await Promise.allSettled([
      this.fetchStatus(),
      shouldRefreshChangelogs ? this.fetchChangelogs() : Promise.resolve(),
      shouldRefreshRequests ? this.fetchRequests(activeFilter ? { status: activeFilter } : void 0) : Promise.resolve()
    ]);
    return session;
  }
  async signOutDesktop() {
    if (!isDesktopClient(this.client)) {
      throw new GlinkApiError(
        "Desktop sign-out requires a desktop client.",
        0,
        "NOT_DESKTOP_CLIENT"
      );
    }
    await this.client.signOutDesktop();
    if (this.destroyed) return;
    if (this.emailProofTimer !== null) {
      clearTimeout(this.emailProofTimer);
      this.emailProofTimer = null;
    }
    this.statusSeq++;
    this.changelogsSeq++;
    this.requestsSeq++;
    this.threadSeq++;
    this.requestsStatusFilter = void 0;
    this.pendingChangelogOps = [];
    this.confirmedChangelogItems.clear();
    this.lastCommittedChangelogOpId.clear();
    this.confirmedUnseenChangelogsCount = 0;
    this.confirmedUnreadChangelogsCount = 0;
    this.pendingRequestOps = [];
    this.confirmedRequestReadState.clear();
    this.lastCommittedRequestOpId.clear();
    this.confirmedUnreadRequestsCount = 0;
    this.seenCommentIdsByRequest.clear();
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
      loading: {
        ...prev.loading,
        status: false,
        changelogs: false,
        requests: false,
        thread: false
      },
      errors: {
        status: null,
        changelogs: null,
        requests: null,
        thread: null
      }
    }));
    await this.fetchStatus().catch(() => {
    });
  }
  async refreshStatusBounded(deadline, signal) {
    if (this.destroyed || signal?.aborted) return;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return;
    const refreshController = new AbortController();
    const onSignalAbort = () => {
      refreshController.abort();
    };
    signal?.addEventListener("abort", onSignalAbort, { once: true });
    let timer = null;
    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      signal?.removeEventListener("abort", onSignalAbort);
      this.activeCleanups.delete(cleanup);
    };
    this.activeCleanups.add(cleanup);
    try {
      await Promise.race([
        this.fetchStatus(refreshController.signal).catch(() => {
        }),
        new Promise((resolve) => {
          timer = setTimeout(() => {
            timer = null;
            refreshController.abort();
            resolve();
          }, remaining);
        }),
        ...signal ? [
          new Promise((resolve) => {
            if (signal.aborted) {
              resolve();
              return;
            }
            signal.addEventListener("abort", () => resolve(), {
              once: true
            });
          })
        ] : []
      ]);
    } finally {
      cleanup();
    }
  }
  async connectAccountViaDesktop(desktopClient, options) {
    const timeoutMs = options.timeoutMs ?? 5 * 6e4;
    const deadline = Date.now() + Math.max(0, timeoutMs);
    const result = await desktopClient.connectAccountDesktop({
      pollIntervalMs: options.pollIntervalMs,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
      deepLinkScheme: options.deepLinkScheme
    });
    if (result.ok && !this.destroyed) {
      await this.refreshStatusBounded(deadline, options.signal);
    }
    return result;
  }
  /**
   * Opens the Glink OAuth 2.0 + PKCE connect flow.
   * In desktop mode, launches the system browser via `connectAccountDesktop` and polls.
   * In web mode, opens a centered popup window using `BroadcastChannel("glink:oauth")`
   * (with `noopener,noreferrer`) or strict same-origin + source-verified `postMessage`.
   */
  connectAccount(options = {}) {
    if (this.desktopMode && isDesktopClient(this.client)) {
      return this.connectAccountViaDesktop(this.client, options);
    }
    if (options.signal?.aborted) {
      return Promise.resolve({
        ok: false,
        aborted: true,
        error: "OAuth connect cancelled."
      });
    }
    if (typeof window === "undefined") {
      return Promise.resolve({
        ok: false,
        error: "OAuth popup requires a browser environment."
      });
    }
    const timeoutMs = options.timeoutMs ?? 5 * 6e4;
    if (timeoutMs <= 0) {
      return Promise.resolve({
        ok: false,
        timedOut: true,
        error: "OAuth connect timed out."
      });
    }
    const deadline = Date.now() + timeoutMs;
    const width = options.width ?? 520;
    const height = options.height ?? 640;
    const left = Math.max(
      0,
      Math.round(window.screenX + (window.outerWidth - width) / 2)
    );
    const top = Math.max(
      0,
      Math.round(window.screenY + (window.outerHeight - height) / 2)
    );
    const url = this.client.getAccountConnectUrl({ popup: true });
    const hasBroadcastChannel = typeof BroadcastChannel === "function";
    let channel = null;
    if (hasBroadcastChannel) {
      try {
        channel = new BroadcastChannel("glink:oauth");
      } catch {
        channel = null;
      }
    }
    const features = channel ? `popup=yes,width=${width},height=${height},left=${left},top=${top},noopener,noreferrer` : `popup=yes,width=${width},height=${height},left=${left},top=${top}`;
    let popup = null;
    try {
      popup = window.open(url, "glink_oauth_connect", features);
    } catch (err) {
      channel?.close();
      return Promise.resolve({
        ok: false,
        error: err instanceof Error ? err.message : "Failed to open OAuth popup."
      });
    }
    if (!channel && !popup) {
      return Promise.resolve({
        ok: false,
        error: "Popup was blocked by the browser."
      });
    }
    return new Promise((resolve) => {
      let settled = false;
      let closedPoll = null;
      let timeoutId = null;
      const teardown = () => {
        window.removeEventListener("message", onMessage);
        options.signal?.removeEventListener("abort", onAbort);
        if (channel) {
          channel.onmessage = null;
          try {
            channel.close();
          } catch {
          }
        }
        if (closedPoll !== null) {
          clearInterval(closedPoll);
          closedPoll = null;
        }
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        this.activeCleanups.delete(onDestroy);
      };
      const finish = (result, shouldRefresh) => {
        if (settled) return;
        settled = true;
        teardown();
        if (shouldRefresh && !this.destroyed) {
          void this.refreshStatusBounded(deadline, options.signal).finally(
            () => resolve(result)
          );
        } else {
          resolve(result);
        }
      };
      const onAbort = () => {
        if (popup) {
          try {
            popup.close();
          } catch {
          }
        }
        finish(
          { ok: false, aborted: true, error: "OAuth connect cancelled." },
          false
        );
      };
      const onDestroy = () => {
        finish(
          { ok: false, aborted: true, error: "OAuth connect cancelled." },
          false
        );
      };
      const handlePayload = (data) => {
        if (!data || typeof data !== "object") {
          return;
        }
        const payload = data;
        if (payload.type !== "glink:oauth") {
          return;
        }
        if (popup) {
          try {
            popup.close();
          } catch {
          }
        }
        const ok = payload.ok !== false && !payload.error;
        const error = typeof payload.error === "string" ? payload.error : void 0;
        finish({ ok, error }, ok);
      };
      const onMessage = (event) => {
        if (event.origin !== window.location.origin) {
          return;
        }
        if (!popup || event.source !== popup) {
          return;
        }
        handlePayload(event.data);
      };
      this.activeCleanups.add(onDestroy);
      options.signal?.addEventListener("abort", onAbort, { once: true });
      if (channel) {
        channel.onmessage = (event) => {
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
      timeoutId = setTimeout(() => {
        finish(
          { ok: false, timedOut: true, error: "OAuth connect timed out." },
          false
        );
      }, timeoutMs);
    });
  }
  async disconnectAccount() {
    if (this.destroyed) return;
    await this.client.disconnectAccount();
    if (this.destroyed) return;
    this.statusMutationRev++;
    this.setSnapshot((prev) => ({
      ...prev,
      status: prev.status ? {
        ...prev.status,
        glinkAccount: null
      } : null
    }));
    await this.fetchStatus().catch(() => {
    });
  }
  async startClaimHandoff() {
    return this.client.startClaimHandoff();
  }
  async previewClaim(token) {
    return this.client.previewClaim(token);
  }
  async confirmClaim(token, requestIds, dismissIds = []) {
    const res = await this.client.confirmClaim({
      handoffToken: token,
      requestIds,
      dismissIds
    });
    if (this.destroyed) return res;
    this.requestsMutationRev++;
    this.statusMutationRev++;
    const activeFilter = this.requestsStatusFilter;
    await Promise.allSettled([
      this.fetchStatus(),
      this.snapshot.requestsLoaded ? this.fetchRequests(activeFilter ? { status: activeFilter } : void 0) : Promise.resolve()
    ]);
    return res;
  }
};
function createGlinkStore(options) {
  return new GlinkStore(options);
}

// src/core/pow.ts
async function solveGlinkPow(challenge, signal) {
  const { nonce, difficultyBits, algorithm, inputFormat } = challenge;
  if (!nonce || !Number.isInteger(difficultyBits) || difficultyBits < 0 || difficultyBits > 18 || algorithm && algorithm !== "sha256-leading-zero-bits" || inputFormat && inputFormat !== "<nonce>:<solution>") {
    throw new Error("Unsupported Intake challenge.");
  }
  const deadline = performance.now() + 3e5;
  const encoder = new TextEncoder();
  const batch = 256;
  const whole = Math.floor(difficultyBits / 8);
  const remaining = difficultyBits % 8;
  for (let start = 0; performance.now() < deadline; start += batch) {
    signal?.throwIfAborted();
    const hashes = await Promise.all(
      Array.from(
        { length: batch },
        (_, i) => crypto.subtle.digest(
          "SHA-256",
          encoder.encode(`${nonce}:${start + i}`)
        )
      )
    );
    signal?.throwIfAborted();
    if (performance.now() >= deadline) break;
    const index = hashes.findIndex((hash) => {
      const bytes = new Uint8Array(hash);
      for (let i = 0; i < whole; i++) if (bytes[i] !== 0) return false;
      return !remaining || bytes[whole] >> 8 - remaining === 0;
    });
    if (index >= 0) return String(start + index);
  }
  throw new Error("Intake challenge expired. Try again.");
}

// src/core/intake.ts
var INTAKE_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
function intakeChannel(value = "stable") {
  if (typeof value !== "string" || !INTAKE_NAME.test(value)) {
    throw new Error("Invalid Intake channel.");
  }
  return value;
}
function sanitizeIntakeMeta(input, currentVersion) {
  const meta = {};
  const encoder = new TextEncoder();
  let bytes = 2;
  let count = 0;
  function add(key, value) {
    if (!INTAKE_NAME.test(key) || Object.hasOwn(meta, key)) return;
    if (typeof value !== "string" && typeof value !== "boolean" && !(typeof value === "number" && Number.isFinite(value)) && value !== null)
      return;
    const scalar = typeof value === "string" ? Array.from(value.slice(0, 1e3)).slice(0, 500).join("") : value;
    const encoded = JSON.stringify(scalar).replace(
      /[<>&\u2028\u2029]/g,
      "\\u0000"
    );
    const size = key.length + 3 + encoder.encode(encoded).length + (count ? 1 : 0);
    if (bytes + size > 4096) return;
    bytes += size;
    meta[key] = scalar;
    count++;
  }
  if (currentVersion) add("appVersion", currentVersion);
  if (input) {
    for (const key of Object.keys(input)) {
      if (count === 32) break;
      add(key, input[key]);
    }
  }
  return meta;
}
var GLINK_INTAKE_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
var GLINK_INTAKE_MAX_VIDEO_BYTES = 25 * 1024 * 1024;
var GLINK_INTAKE_MAX_FILES = 5;
var GLINK_INTAKE_MAX_BYTES = GLINK_INTAKE_MAX_IMAGE_BYTES;
var GLINK_INTAKE_UPLOAD_TYPES = GLINK_ALLOWED_UPLOAD_TYPES.filter((type) => type !== "video/quicktime");
var INTAKE_MIME_BY_EXTENSION = /* @__PURE__ */ new Map([
  ["mp4", "video/mp4"],
  ["webm", "video/webm"],
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["avif", "image/avif"]
]);
function intakeFileMime(file) {
  if (file.type) return file.type.toLowerCase();
  const extension = file.name?.match(/\.([^.]+)$/)?.[1]?.toLowerCase();
  return INTAKE_MIME_BY_EXTENSION.get(extension ?? "") ?? "";
}
function validateIntakeFile(file) {
  const mime = intakeFileMime(file);
  const video = isGlinkVideoMime(mime);
  const max = video ? GLINK_INTAKE_MAX_VIDEO_BYTES : GLINK_INTAKE_MAX_IMAGE_BYTES;
  if (!file.size) throw new Error("File is empty.");
  if (file.size > max) {
    throw new Error(
      `${video ? "Video" : "Image"} exceeds ${max / 1024 ** 2} MiB limit.`
    );
  }
  if (!GLINK_INTAKE_UPLOAD_TYPES.includes(mime)) {
    throw new Error("Choose PNG, JPEG, GIF, WebP, AVIF, MP4 or WebM.");
  }
}
function reporterToken(storage) {
  let pending;
  async function load() {
    const value = storage.get();
    const saved = typeof value === "string" || value == null ? value : await value;
    if (saved != null) {
      if (!/^[!-~]{32,256}$/.test(saved)) throw new Error();
      return saved;
    }
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = Array.from(
      bytes,
      (b) => b.toString(16).padStart(2, "0")
    ).join("");
    await storage.set(token);
    return token;
  }
  async function initialize() {
    let entered = false;
    try {
      if (globalThis.navigator?.locks) {
        return await navigator.locks.request("glink-reporter", () => {
          entered = true;
          return load();
        });
      }
    } catch (error) {
      if (entered || error?.name !== "SecurityError") {
        throw error;
      }
    }
    return load();
  }
  return () => pending ??= initialize().catch(() => {
    pending = void 0;
    throw new Error(
      "Reporter storage unavailable. Check storage access and retry."
    );
  });
}
function query(values) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) {
    if (v !== void 0 && v !== "") params.set(k, String(v));
  }
  return params.size ? "?" + params.toString() : "";
}
function pathId(id) {
  if (!id || id === "." || id === "..") throw new Error("Invalid Intake ID.");
  return encodeURIComponent(id);
}
function createGlinkIntakeClient(options) {
  const {
    intakeKey,
    channel = "stable",
    appSlug,
    currentVersion,
    lastSeenVersion
  } = options;
  if (!/^gl_intake_[a-f0-9]{64}$/i.test(intakeKey))
    throw new Error("Invalid Intake key.");
  intakeChannel(channel);
  const url = new URL(options.baseOrigin ?? "https://glink.so");
  if (!isAllowedRemoteUrl(url.href) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Expected an HTTPS Intake origin.");
  }
  const baseUrl = url.origin + "/api/intake/v1";
  const slot = "glink:reporter:" + url.origin;
  const token = reporterToken(
    options.reporterTokenStorage ?? {
      get: () => localStorage.getItem(slot),
      set: (value) => localStorage.setItem(slot, value)
    }
  );
  async function send(path, {
    method = "GET",
    body,
    signal,
    publicRead = false,
    headers = {}
  } = {}) {
    headers["X-Glink-Intake-Key"] = intakeKey;
    if (!publicRead) headers["X-Glink-Reporter-Token"] = await token();
    if (body !== void 0)
      headers["Content-Type"] = typeof body === "string" ? "application/json" : "application/octet-stream";
    const res = await (options.fetchImpl ?? fetch)(baseUrl + path, {
      method,
      signal,
      headers,
      body,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store"
    });
    if (!res.ok) {
      const problem = await res.json().catch(() => null);
      const safe = (value) => typeof value === "string" && ![intakeKey, headers["X-Glink-Reporter-Token"]].some(
        (sent) => sent && value.includes(sent)
      ) ? value : void 0;
      throw new GlinkApiError(
        safe(problem?.error) ?? "Intake request failed.",
        res.status,
        safe(problem?.code),
        {
          retryAfter: Number(res.headers.get("Retry-After")) || null
        }
      );
    }
    return res;
  }
  async function json(path, init) {
    return (await send(path, init)).json();
  }
  async function proof(signal) {
    const challenge = await json("/challenge", {
      method: "POST",
      publicRead: true,
      signal
    });
    return {
      challengeId: challenge.challengeId,
      solution: await solveGlinkPow(challenge, signal)
    };
  }
  function scope(selected = channel, app = appSlug) {
    return {
      channel: intakeChannel(selected),
      app: app ? validateGlinkScopeToken(app, "app") : void 0
    };
  }
  return {
    baseUrl,
    getStatus({
      since,
      channel: channel2,
      app,
      signal
    } = {}) {
      return json(
        "/status" + query({ ...scope(channel2, app), since }),
        { signal }
      );
    },
    getChangelogs({
      channel: channel2,
      app,
      limit,
      signal
    } = {}) {
      return json(
        "/changelogs" + query({ ...scope(channel2, app), limit }),
        { signal, publicRead: true }
      );
    },
    getDigest(fromVersion = lastSeenVersion, toVersion = currentVersion, selected = channel, app = appSlug, signal) {
      return json(
        "/changelogs/digest" + query({ fromVersion, toVersion, ...scope(selected, app) }),
        { signal, publicRead: true }
      );
    },
    getCategories(signal) {
      return json("/categories", {
        signal,
        publicRead: true
      });
    },
    async uploadAttachment(file, signal) {
      validateIntakeFile(file);
      const { challengeId, solution } = await proof(signal);
      const { attachment } = await json(
        "/attachments",
        {
          method: "POST",
          signal,
          body: file,
          headers: {
            "X-Glink-Pow-Challenge": challengeId,
            "X-Glink-Pow-Nonce": solution
          }
        }
      );
      return attachment;
    },
    async getAttachment(id, signal) {
      return (await send("/attachments/" + pathId(id), { signal })).blob();
    },
    async createReport(report, signal) {
      if (report.title.length > 200 || report.content.length > 1e4 || (report.attachmentIds?.length ?? 0) > GLINK_INTAKE_MAX_FILES) {
        throw new Error("Report exceeds Intake limits.");
      }
      const meta = report.meta || currentVersion ? sanitizeIntakeMeta(report.meta, currentVersion) : void 0;
      const body = JSON.stringify({
        ...report,
        meta,
        ...await proof(signal)
      });
      return json("/reports", {
        method: "POST",
        body,
        signal
      });
    },
    getReports({
      limit,
      cursor,
      signal
    } = {}) {
      return json(
        "/reports" + query({ limit, cursor }),
        { signal }
      );
    },
    getReport(id, signal) {
      return json("/reports/" + pathId(id), {
        signal
      });
    },
    async addComment(id, text, attachmentIds = [], signal) {
      if (text.length > 4e3 || attachmentIds.length > GLINK_INTAKE_MAX_FILES)
        throw new Error("Reply exceeds Intake limits.");
      return json(
        `/reports/${pathId(id)}/comments`,
        {
          method: "POST",
          body: JSON.stringify({ text, attachmentIds }),
          signal
        }
      );
    },
    createClaimLink(id, signal) {
      return json(`/reports/${pathId(id)}/claim-link`, {
        method: "POST",
        signal
      });
    }
  };
}

export {
  GlinkStore,
  createGlinkStore,
  solveGlinkPow,
  intakeChannel,
  sanitizeIntakeMeta,
  GLINK_INTAKE_MAX_IMAGE_BYTES,
  GLINK_INTAKE_MAX_VIDEO_BYTES,
  GLINK_INTAKE_MAX_FILES,
  GLINK_INTAKE_MAX_BYTES,
  GLINK_INTAKE_UPLOAD_TYPES,
  intakeFileMime,
  validateIntakeFile,
  createGlinkIntakeClient
};
//# sourceMappingURL=chunk-EM3SC36E.js.map