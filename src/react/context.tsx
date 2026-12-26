import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  isGlinkImageMime,
  type GlinkClient,
  type GlinkClientOptions,
} from "../core/client.js";
import {
  GlinkStore,
  type GlinkConnectPopupOptions,
  type GlinkSnapshot,
  type GlinkStoreOptions,
} from "../core/store.js";
import type {
  GlinkCreateRequestInput,
  GlinkDesktopAuthConfirmInput,
  GlinkListChangelogsOptions,
  GlinkRequestStatusFilter,
  GlinkVisibilityMode,
} from "../core/types.js";

import { createIntakeAdapter } from "../core/intake-adapter.js";
import type { GlinkIntakeOptions } from "../core/intake.js";

export type GlinkThemeMode = "light" | "dark" | "auto";

export interface GlinkReporterDefaults {
  /** Editable Intake contact fields. Ignored for BFF and desktop reports. */
  defaultReporterEmail?: string;
  defaultReporterName?: string;
}

interface GlinkContextValue extends GlinkReporterDefaults {
  store: GlinkStore;
  theme: GlinkThemeMode;
  autoFetch: boolean;
}

const GlinkContext = createContext<GlinkContextValue | null>(null);
const pendingDestroyStores = new WeakSet<GlinkStore>();

export interface GlinkProviderProps
  extends GlinkClientOptions, GlinkReporterDefaults {
  intakeKey?: string;
  baseOrigin?: string;
  appSlug?: string;
  currentVersion?: string;
  lastSeenVersion?: string;
  reporterTokenStorage?: GlinkIntakeOptions["reporterTokenStorage"];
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

export function GlinkProvider({
  intakeKey,
  defaultReporterEmail,
  defaultReporterName,
  baseOrigin,
  appSlug,
  currentVersion,
  lastSeenVersion,
  reporterTokenStorage,
  store: externalStore,
  client,
  desktopMode,
  openExternalUrl,
  baseUrl,
  fetchImpl,
  credentials,
  headers,
  getHeaders,
  pollIntervalMs = 60_000,
  refreshOnFocus = true,
  autoFetch = true,
  theme = "auto",
  channel,
  app = appSlug,
  visibilityMode,
  children,
}: GlinkProviderProps) {
  const direct = useMemo(
    () =>
      intakeKey === undefined
        ? undefined
        : createIntakeAdapter({
            intakeKey,
            baseOrigin,
            appSlug: app,
            currentVersion,
            lastSeenVersion,
            reporterTokenStorage,
            fetchImpl,
            channel,
          }),
    [
      intakeKey,
      baseOrigin,
      app,
      currentVersion,
      lastSeenVersion,
      reporterTokenStorage,
      fetchImpl,
      channel,
    ],
  );
  if (direct && (client || externalStore)) {
    throw new Error("Use intakeKey without a BFF client or store.");
  }
  const scopeRef = useRef({ channel, app, visibilityMode });
  scopeRef.current = { channel, app, visibilityMode };

  const { store, isInternal } = useMemo(() => {
    if (externalStore) {
      return { store: externalStore, isInternal: false };
    }
    const opts: GlinkStoreOptions = {
      client: direct ?? client,
      desktopMode: direct ? false : desktopMode,
      openExternalUrl,
      baseUrl,
      fetchImpl,
      credentials,
      headers,
      getHeaders,
      pollIntervalMs,
      refreshOnFocus,
      channel: scopeRef.current.channel,
      app: scopeRef.current.app,
      visibilityMode: scopeRef.current.visibilityMode,
    };
    return { store: new GlinkStore(opts), isInternal: true };
  }, [
    externalStore,
    direct,
    client,
    desktopMode,
    openExternalUrl,
    baseUrl,
    fetchImpl,
    credentials,
    headers,
    getHeaders,
    pollIntervalMs,
    refreshOnFocus,
  ]);

  useEffect(() => {
    if (!externalStore || channel !== undefined) {
      store.setChannel(channel);
    }
  }, [store, externalStore, channel]);

  useEffect(() => {
    if (!externalStore || app !== undefined) {
      store.setApp(app);
    }
  }, [store, externalStore, app]);

  useEffect(() => {
    if (!externalStore || visibilityMode !== undefined) {
      store.setVisibilityMode(visibilityMode);
    }
  }, [store, externalStore, visibilityMode]);

  // Own internal store disposal independently of polling/autoFetch and safely under StrictMode
  useEffect(() => {
    if (!isInternal) return;
    pendingDestroyStores.delete(store);
    return () => {
      pendingDestroyStores.add(store);
      queueMicrotask(() => {
        if (pendingDestroyStores.has(store)) {
          pendingDestroyStores.delete(store);
          store.destroy();
        }
      });
    };
  }, [store, isInternal]);

  // Manage polling strictly via a ref-counted lease when autoFetch is enabled
  useEffect(() => {
    if (!autoFetch) return;
    void store.fetchStatus().catch(() => {});
    const releasePolling = store.acquirePolling(pollIntervalMs);
    return () => {
      releasePolling();
    };
  }, [store, autoFetch, pollIntervalMs]);

  const value = useMemo<GlinkContextValue>(
    () => ({
      store,
      theme,
      autoFetch,
      ...(direct && { defaultReporterEmail, defaultReporterName }),
    }),
    [
      store,
      theme,
      autoFetch,
      direct,
      defaultReporterEmail,
      defaultReporterName,
    ],
  );

  return (
    <GlinkContext.Provider value={value}>{children}</GlinkContext.Provider>
  );
}

export function useOptionalGlinkContext(): GlinkContextValue | null {
  return useContext(GlinkContext);
}

export function useGlinkContext(): GlinkContextValue {
  const ctx = useContext(GlinkContext);
  if (!ctx) {
    throw new Error("useGlink hooks must be used inside a <GlinkProvider>.");
  }
  return ctx;
}

export function useGlink(): {
  store: GlinkStore;
  client: GlinkClient;
  snapshot: GlinkSnapshot;
  theme: GlinkThemeMode;
  autoFetch: boolean;
  desktopMode: boolean;
  openExternalUrl?: (url: string) => Promise<void> | void;
} {
  const { store, theme, autoFetch } = useGlinkContext();
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  return {
    store,
    client: store.client,
    snapshot,
    theme,
    autoFetch,
    desktopMode: store.desktopMode,
    openExternalUrl: store.openExternalUrl,
  };
}

export function useGlinkStatus() {
  const { store, snapshot } = useGlink();
  const refresh = useCallback(() => store.fetchStatus(), [store]);
  return {
    status: snapshot.status,
    loading: snapshot.loading.status,
    error: snapshot.errors.status,
    refresh,
  };
}

export function useGlinkBell() {
  const { store, snapshot } = useGlink();
  const unreadChangelogs =
    snapshot.status?.unreadChangelogs ?? snapshot.unreadChangelogsCount;
  const unseenChangelogs =
    snapshot.status?.unseenChangelogs ?? snapshot.unseenChangelogsCount;
  const unreadRequests =
    snapshot.status?.unreadRequests ?? snapshot.unreadRequestsCount;
  const totalUnread =
    snapshot.status?.totalUnread ?? unreadChangelogs + unreadRequests;
  const badgeText =
    totalUnread > 99 ? "99+" : totalUnread > 0 ? String(totalUnread) : null;

  const refresh = useCallback(() => store.fetchStatus(), [store]);

  return {
    totalUnread,
    unreadChangelogs,
    unseenChangelogs,
    unreadRequests,
    badgeText,
    refresh,
  };
}

export function useGlinkChangelogs() {
  const { store, snapshot } = useGlink();

  const refresh = useCallback(
    (options?: number | GlinkListChangelogsOptions) =>
      store.fetchChangelogs(
        typeof options === "number" ? { limit: options } : options,
      ),
    [store],
  );
  const setChannel = useCallback(
    (channel: string | null | undefined) => store.setChannel(channel),
    [store],
  );
  const markSeen = useCallback(
    (ids?: string[]) => store.markChangelogsSeen(ids),
    [store],
  );
  const markRead = useCallback(
    (ids?: string[]) => store.markChangelogsRead(ids),
    [store],
  );
  const markUnread = useCallback(
    (ids: string[]) => store.markChangelogsUnread(ids),
    [store],
  );
  const markAllRead = useCallback(() => store.markChangelogsRead(), [store]);

  return {
    digest: snapshot.digest,
    changelogs: snapshot.changelogs,
    loaded: snapshot.changelogsLoaded,
    channel: snapshot.channel,
    app: snapshot.app,
    visibilityMode: snapshot.visibilityMode,
    unseenCount: snapshot.unseenChangelogsCount,
    unreadCount: snapshot.unreadChangelogsCount,
    loading: snapshot.loading.changelogs,
    error: snapshot.errors.changelogs,
    refresh,
    setChannel,
    markSeen,
    markRead,
    markUnread,
    markAllRead,
  };
}

export function useGlinkRequests() {
  const { store, snapshot } = useGlink();

  const refresh = useCallback(
    (status?: GlinkRequestStatusFilter) => store.fetchRequests({ status }),
    [store],
  );
  const createRequest = useCallback(
    (input: GlinkCreateRequestInput) => store.createRequest(input),
    [store],
  );
  const markRead = useCallback((id: string) => store.markRequestRead(id), [store]);
  const markUnread = useCallback(
    (id: string) => store.markRequestUnread(id),
    [store],
  );
  const closeRequest = useCallback((id: string) => store.closeRequest(id), [store]);
  const reopenRequest = useCallback(
    (id: string) => store.reopenRequest(id),
    [store],
  );

  return {
    requests: snapshot.requests,
    nextCursor: snapshot.nextRequestsCursor,
    loaded: snapshot.requestsLoaded,
    unreadCount: snapshot.unreadRequestsCount,
    loading: snapshot.loading.requests,
    submitting: snapshot.loading.submitting,
    error: snapshot.errors.requests,
    refresh,
    createRequest,
    markRead,
    markUnread,
    closeRequest,
    reopenRequest,
  };
}

export function useGlinkThread(id: string | null) {
  const { store, snapshot } = useGlink();

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void store.openThread(id, { signal: controller.signal }).catch(() => {});
    return () => {
      controller.abort();
    };
  }, [store, id]);

  const thread = id ? (snapshot.threadsById[id] ?? null) : null;

  const refresh = useCallback(() => {
    if (!id) return Promise.resolve(null);
    return store.openThread(id);
  }, [store, id]);

  const addComment = useCallback(
    (input: { text: string; imageIds?: string[] }) => {
      if (!id) return Promise.reject(new Error("No active thread ID."));
      return store.addComment(id, input);
    },
    [store, id],
  );

  const close = useCallback(() => {
    if (!id) return Promise.resolve();
    return store.closeRequest(id);
  }, [store, id]);

  const reopen = useCallback(() => {
    if (!id) return Promise.resolve();
    return store.reopenRequest(id);
  }, [store, id]);

  const markRead = useCallback(() => {
    if (!id) return Promise.resolve();
    return store.markRequestRead(id);
  }, [store, id]);

  const markUnread = useCallback(() => {
    if (!id) return Promise.resolve();
    return store.markRequestUnread(id);
  }, [store, id]);

  return {
    thread,
    loading: snapshot.loading.thread,
    submitting: snapshot.loading.submitting,
    error: snapshot.errors.thread,
    refresh,
    addComment,
    close,
    reopen,
    markRead,
    markUnread,
  };
}

export interface GlinkUploadItem {
  localId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  previewUrl: string | null;
  status: "queued" | "uploading" | "ready" | "error";
  progress: number;
  imageId?: string;
  publicUrl?: string;
  error?: string;
}

export interface UseGlinkUploadOptions {
  /** Maximum number of concurrent file uploads. @default 3 */
  maxConcurrent?: number;
}

interface QueuedUploadTask {
  localId: string;
  run: () => void;
  cancel: () => void;
}

const DEFAULT_UPLOAD_CONCURRENCY = 3;

export function useGlinkUpload(options?: UseGlinkUploadOptions) {
  const { store } = useGlink();
  const maxConcurrent = Math.max(
    1,
    Math.floor(options?.maxConcurrent ?? DEFAULT_UPLOAD_CONCURRENCY),
  );
  const [uploads, setUploads] = useState<GlinkUploadItem[]>([]);
  const previewUrlsRef = useRef<Set<string>>(new Set());
  const activeUploadIdsRef = useRef<Set<string>>(new Set());
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const inFlightCountRef = useRef(0);
  const pendingQueueRef = useRef<QueuedUploadTask[]>([]);
  const uploadSeqRef = useRef(0);

  const pumpQueue = useCallback(() => {
    while (
      inFlightCountRef.current < maxConcurrent &&
      pendingQueueRef.current.length > 0
    ) {
      const next = pendingQueueRef.current.shift()!;
      if (!activeUploadIdsRef.current.has(next.localId)) {
        next.cancel();
        continue;
      }
      inFlightCountRef.current++;
      next.run();
    }
  }, [maxConcurrent]);

  useEffect(() => {
    return () => {
      activeUploadIdsRef.current.clear();
      for (const task of pendingQueueRef.current) {
        task.cancel();
      }
      pendingQueueRef.current = [];
      for (const controller of abortControllersRef.current.values()) {
        controller.abort();
      }
      abortControllersRef.current.clear();
      for (const url of previewUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore environments without revokeObjectURL
        }
      }
      previewUrlsRef.current.clear();
    };
  }, []);

  const uploadFiles = useCallback(
    async (files: FileList | File[], emailProof?: string) => {
      const list = Array.from(files);
      if (list.length === 0) return [];

      const proof = emailProof ?? store.getValidEmailProof() ?? undefined;

      const entries = list.map((file) => {
        const localId = `up-${Date.now()}-${++uploadSeqRef.current}-${Math.random().toString(36).slice(2, 6)}`;
        activeUploadIdsRef.current.add(localId);
        return { localId, file };
      });

      setUploads((prev) => [
        ...prev,
        ...entries.map(({ localId, file }) => ({
          localId,
          fileName: file.name || "attachment",
          fileType: file.type,
          fileSize: file.size,
          previewUrl: null,
          status: "queued" as const,
          progress: 0,
        })),
      ]);

      const promises = entries.map(
        ({ localId, file }) =>
          new Promise<
            Awaited<ReturnType<GlinkClient["uploadFile"]>> | null
          >((resolve) => {
            const finishNull = () => resolve(null);

            const run = () => {
              if (!activeUploadIdsRef.current.has(localId)) {
                inFlightCountRef.current = Math.max(
                  0,
                  inFlightCountRef.current - 1,
                );
                resolve(null);
                pumpQueue();
                return;
              }

              let previewUrl: string | null = null;
              if (
                typeof URL !== "undefined" &&
                typeof URL.createObjectURL === "function" &&
                isGlinkImageMime(file.type)
              ) {
                previewUrl = URL.createObjectURL(file);
                previewUrlsRef.current.add(previewUrl);
              }

              const controller = new AbortController();
              abortControllersRef.current.set(localId, controller);

              setUploads((prev) =>
                prev.map((item) =>
                  item.localId === localId
                    ? { ...item, status: "uploading", previewUrl }
                    : item,
                ),
              );

              void store.client
                .uploadFile(file, {
                  emailProof: proof,
                  signal: controller.signal,
                  onProgress: (progress) => {
                    if (!activeUploadIdsRef.current.has(localId)) return;
                    setUploads((prev) =>
                      prev.map((item) =>
                        item.localId === localId
                          ? item.progress === progress
                            ? item
                            : { ...item, progress }
                          : item,
                      ),
                    );
                  },
                })
                .then((uploaded) => {
                  if (!activeUploadIdsRef.current.has(localId)) {
                    resolve(null);
                    return;
                  }
                  setUploads((prev) =>
                    prev.map((item) =>
                      item.localId === localId
                        ? {
                            ...item,
                            status: "ready",
                            progress: 1,
                            imageId: uploaded.imageId,
                            publicUrl: uploaded.publicUrl,
                          }
                        : item,
                    ),
                  );
                  resolve(uploaded);
                })
                .catch((err) => {
                  if (!activeUploadIdsRef.current.has(localId)) {
                    resolve(null);
                    return;
                  }
                  const message =
                    err instanceof Error ? err.message : "Upload failed.";
                  setUploads((prev) =>
                    prev.map((item) =>
                      item.localId === localId
                        ? {
                            ...item,
                            status: "error",
                            error: message,
                          }
                        : item,
                    ),
                  );
                  resolve(null);
                })
                .finally(() => {
                  abortControllersRef.current.delete(localId);
                  inFlightCountRef.current = Math.max(
                    0,
                    inFlightCountRef.current - 1,
                  );
                  pumpQueue();
                });
            };

            pendingQueueRef.current.push({
              localId,
              run,
              cancel: finishNull,
            });
          }),
      );

      pumpQueue();
      const results = await Promise.all(promises);
      return results.filter((r): r is NonNullable<typeof r> => r !== null);
    },
    [store, pumpQueue],
  );

  const removeUpload = useCallback(
    (localId: string) => {
      activeUploadIdsRef.current.delete(localId);
      const controller = abortControllersRef.current.get(localId);
      if (controller) {
        abortControllersRef.current.delete(localId);
        controller.abort();
      }
      const nextQueue: QueuedUploadTask[] = [];
      for (const task of pendingQueueRef.current) {
        if (task.localId === localId) {
          task.cancel();
        } else {
          nextQueue.push(task);
        }
      }
      pendingQueueRef.current = nextQueue;

      setUploads((prev) => {
        const target = prev.find((item) => item.localId === localId);
        if (target?.previewUrl && previewUrlsRef.current.has(target.previewUrl)) {
          try {
            URL.revokeObjectURL(target.previewUrl);
          } catch {
            // ignore
          }
          previewUrlsRef.current.delete(target.previewUrl);
        }
        return prev.filter((item) => item.localId !== localId);
      });
      pumpQueue();
    },
    [pumpQueue],
  );

  const clearUploads = useCallback(() => {
    activeUploadIdsRef.current.clear();
    for (const task of pendingQueueRef.current) {
      task.cancel();
    }
    pendingQueueRef.current = [];
    for (const controller of abortControllersRef.current.values()) {
      controller.abort();
    }
    abortControllersRef.current.clear();
    for (const url of previewUrlsRef.current) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
    previewUrlsRef.current.clear();
    setUploads([]);
  }, []);

  const uploading = uploads.some(
    (u) => u.status === "queued" || u.status === "uploading",
  );
  const error = useMemo(() => {
    for (let i = uploads.length - 1; i >= 0; i--) {
      const item = uploads[i];
      if (item && item.status === "error" && item.error) {
        return item.error;
      }
    }
    return null;
  }, [uploads]);
  const readyImageIds = uploads
    .filter((u) => u.status === "ready" && u.imageId)
    .map((u) => u.imageId as string);

  return {
    uploads,
    uploading,
    readyImageIds,
    error,
    uploadFiles,
    removeUpload,
    clearUploads,
  };
}

export function useGlinkAccount() {
  const { store, snapshot } = useGlink();

  const connect = useCallback(
    (options?: GlinkConnectPopupOptions) => store.connectAccount(options),
    [store],
  );
  const disconnect = useCallback(() => store.disconnectAccount(), [store]);
  const startVerify = useCallback(() => store.startVerify(), [store]);
  const confirmVerify = useCallback(
    (challengeId: string, code: string) =>
      store.confirmVerify(challengeId, code),
    [store],
  );
  const startClaimHandoff = useCallback(
    () => store.startClaimHandoff(),
    [store],
  );
  const previewClaim = useCallback(
    (token: string) => store.previewClaim(token),
    [store],
  );
  const confirmClaim = useCallback(
    (token: string, requestIds: string[], dismissIds: string[] = []) =>
      store.confirmClaim(token, requestIds, dismissIds),
    [store],
  );

  const checkEmailProofExpiry = useCallback(
    () => store.checkEmailProofExpiry(),
    [store],
  );
  const startDesktopAuth = useCallback(
    (email: string, deviceName?: string) =>
      store.startDesktopAuth(email, deviceName),
    [store],
  );
  const confirmDesktopAuth = useCallback(
    (input: GlinkDesktopAuthConfirmInput) => store.confirmDesktopAuth(input),
    [store],
  );
  const signOutDesktop = useCallback(() => store.signOutDesktop(), [store]);

  const proofExpired = Boolean(
    snapshot.emailProof &&
      snapshot.emailProofExpiresAt !== null &&
      Date.now() >= snapshot.emailProofExpiresAt,
  );
  const glinkAccount = snapshot.status?.glinkAccount ?? null;
  const emailVerified = proofExpired
    ? Boolean(glinkAccount)
    : (snapshot.status?.emailVerified ?? false);
  const canReport = proofExpired
    ? Boolean(glinkAccount)
    : (snapshot.status?.canReport ?? false);

  return {
    glinkAccount,
    reportingEmail: snapshot.status?.reportingEmail ?? null,
    emailVerified,
    canReport,
    emailProof: proofExpired ? null : snapshot.emailProof,
    emailProofExpiresAt: proofExpired ? null : snapshot.emailProofExpiresAt,
    desktopMode: store.desktopMode,
    needsDesktopAuth: snapshot.needsDesktopAuth,
    hasDesktopSession: snapshot.hasDesktopSession,
    checkEmailProofExpiry,
    connect,
    disconnect,
    startVerify,
    confirmVerify,
    startDesktopAuth,
    confirmDesktopAuth,
    signOutDesktop,
    startClaimHandoff,
    previewClaim,
    confirmClaim,
  };
}
