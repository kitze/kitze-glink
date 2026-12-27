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
  GlinkPrepareFile,
  GlinkRawFileLimits,
  GlinkUploadedFile,
  GlinkCreateRequestInput,
  GlinkDesktopAuthConfirmInput,
  GlinkListChangelogsOptions,
  GlinkRequestStatusFilter,
  GlinkVisibilityMode,
} from "../core/types.js";

import { createIntakeAdapter } from "../core/intake-adapter.js";
import { cancelled, createVideoQueue, prepareAttachment } from "./composer.js";
import {
  GLINK_INTAKE_MAX_FILES,
  type GlinkIntakeOptions,
} from "../core/intake.js";

export type {
  GlinkPrepareFile,
  GlinkPrepareFileContext,
  GlinkRawFileLimits,
} from "../core/types.js";

export interface GlinkFileOptions {
  prepareFile?: GlinkPrepareFile;
  maxRawFileBytes?: GlinkRawFileLimits;
}

export type GlinkThemeMode = "light" | "dark" | "auto";

export interface GlinkReporterDefaults {
  /** Editable Intake contact fields. Ignored for BFF and desktop reports. */
  defaultReporterEmail?: string;
  defaultReporterName?: string;
}

interface GlinkContextValue extends GlinkReporterDefaults, GlinkFileOptions {
  store: GlinkStore;
  theme: GlinkThemeMode;
  autoFetch: boolean;
}

const GlinkContext = createContext<GlinkContextValue | null>(null);
const pendingDestroyStores = new WeakSet<GlinkStore>();

export interface GlinkProviderProps
  extends GlinkClientOptions, GlinkReporterDefaults, GlinkFileOptions {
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
  prepareFile,
  maxRawFileBytes,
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
      prepareFile,
      maxRawFileBytes,
      ...(direct && { defaultReporterEmail, defaultReporterName }),
    }),
    [
      store,
      theme,
      autoFetch,
      prepareFile,
      maxRawFileBytes,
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
    void store
      .openThread(id, { signal: controller.signal })
      .then((thread) => {
        if (!controller.signal.aborted && thread.unread)
          return store.markRequestRead(id);
      })
      .catch(() => {});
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
  status: "preparing" | "queued" | "uploading" | "uploaded" | "ready" | "error";
  progress: number;
  imageId?: string;
  publicUrl?: string;
  error?: string;
}

export interface UseGlinkUploadOptions extends GlinkFileOptions {
  /** Maximum number of concurrent file uploads. @default 3 */
  maxConcurrent?: number;
}

interface UploadTask {
  controller: AbortController;
  item: GlinkUploadItem;
  staged?: File;
  start?: () => void;
}

export function useGlinkUpload(options?: UseGlinkUploadOptions) {
  return useUploadQueue(options, false);
}

export function useComposerUploads(options: GlinkFileOptions) {
  return useUploadQueue(options, true);
}

export function useGlinkFileOptions(options: GlinkFileOptions) {
  const provider = useOptionalGlinkContext();
  const maxRawFileBytes = useMemo(
    () => ({ ...provider?.maxRawFileBytes, ...options.maxRawFileBytes }),
    [provider?.maxRawFileBytes, options.maxRawFileBytes],
  );
  return {
    prepareFile: options.prepareFile ?? provider?.prepareFile,
    maxRawFileBytes,
    intake: Boolean(provider?.store.client.intake),
  };
}

function useUploadQueue(
  options: UseGlinkUploadOptions = {},
  composer: boolean,
) {
  const { store } = useGlinkContext();
  const { prepareFile: prepare, maxRawFileBytes: rawLimits } =
    useGlinkFileOptions(options);
  const intake = store.client.intake;
  const stagedIntake = composer ? intake : undefined;
  const maxConcurrent = Math.max(1, Math.floor(options.maxConcurrent ?? 3));
  const tasks = useRef(new Map<string, UploadTask>());
  const sequence = useRef(0);
  const active = useRef(0);
  const [enqueueVideo] = useState(createVideoQueue);
  const [uploads, setUploads] = useState<GlinkUploadItem[]>([]);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [flushing, setFlushing] = useState(false);

  const sync = useCallback(() => {
    setUploads(Array.from(tasks.current.values(), (task) => task.item));
  }, []);
  const update = useCallback(
    (task: UploadTask, patch: Partial<GlinkUploadItem>) => {
      if (task.controller.signal.aborted) return;
      task.item = { ...task.item, ...patch };
      sync();
    },
    [sync],
  );

  const pump = useCallback(() => {
    for (const task of tasks.current.values()) {
      if (active.current >= maxConcurrent) return;
      if (!task.start) continue;
      const start = task.start;
      delete task.start;
      start();
    }
  }, [maxConcurrent]);

  const discard = useCallback((task: UploadTask) => {
    tasks.current.delete(task.item.localId);
    task.controller.abort();
    if (task.item.previewUrl) URL.revokeObjectURL?.(task.item.previewUrl);
  }, []);
  const reset = useCallback(() => {
    for (const task of tasks.current.values()) discard(task);
  }, [discard]);
  useEffect(() => reset, [reset]);

  const removeUpload = useCallback(
    (id: string) => {
      const task = tasks.current.get(id);
      if (task) discard(task);
      setSelectionError(null);
      sync();
      pump();
    },
    [discard, sync, pump],
  );

  const clearUploads = useCallback(() => {
    reset();
    setSelectionError(null);
    setFlushing(false);
    sync();
  }, [reset, sync]);

  const uploadFiles = useCallback(
    async (files: FileList | File[], emailProof?: string) => {
      const list = Array.from(files);
      if (
        stagedIntake &&
        tasks.current.size + list.length > GLINK_INTAKE_MAX_FILES
      ) {
        setSelectionError(`Choose up to ${GLINK_INTAKE_MAX_FILES} files.`);
        return [];
      }
      setSelectionError(null);
      const proof = emailProof ?? store.getValidEmailProof() ?? undefined;
      const batch = list.map((file) => {
        const localId = `up-${++sequence.current}`;
        const task: UploadTask = {
          controller: new AbortController(),
          item: {
            localId,
            fileName: file.name || "attachment",
            fileType: file.type,
            fileSize: file.size,
            previewUrl: null,
            status: "preparing",
            progress: 0,
          },
        };
        tasks.current.set(localId, task);
        return { file, task };
      });
      sync();

      const results = await Promise.all(
        batch.map(async ({ file, task }) => {
          const { signal } = task.controller;
          const fail = (err: unknown, fallback: string) => {
            if (signal.aborted) return;
            if (cancelled(err, signal)) {
              removeUpload(task.item.localId);
              return;
            }
            update(task, {
              status: "error",
              error:
                err instanceof Error && err.message ? err.message : fallback,
            });
          };
          let output: File;
          try {
            const result = prepareAttachment(
              file,
              { prepareFile: prepare, maxRawFileBytes: rawLimits },
              Boolean(intake),
              signal,
              (progress) => {
                if (task.item.status === "preparing")
                  update(task, { progress });
              },
              enqueueVideo,
              (status) => update(task, { status }),
            );
            output = result instanceof File ? result : await result;
            if (signal.aborted) return null;
            const previewUrl = isGlinkImageMime(output.type)
              ? (URL.createObjectURL?.(output) ?? null)
              : null;
            update(task, {
              fileName: output.name,
              fileSize: output.size,
              fileType: output.type,
              previewUrl,
              status: stagedIntake ? "ready" : "queued",
              progress: stagedIntake ? 1 : 0,
            });
          } catch (err) {
            fail(err, "Could not prepare file.");
            return null;
          }

          // Intake keeps files local until send and reuses successful uploads on retry.
          if (stagedIntake) {
            task.staged = output;
            return null;
          }

          return new Promise<GlinkUploadedFile | null>((resolve) => {
            signal.addEventListener("abort", () => resolve(null), {
              once: true,
            });
            task.start = async () => {
              active.current++;
              update(task, { status: "uploading" });
              try {
                const uploaded = await store.client.uploadFile(output, {
                  emailProof: proof,
                  signal,
                  onProgress: (progress) => update(task, { progress }),
                });
                update(task, {
                  status: "uploaded",
                  progress: 1,
                  imageId: uploaded.imageId,
                  publicUrl: uploaded.publicUrl,
                });
                resolve(uploaded);
              } catch (err) {
                fail(err, "Upload failed.");
                resolve(null);
              } finally {
                active.current--;
                pump();
              }
            };
            pump();
          });
        }),
      );
      return results.filter((item): item is GlinkUploadedFile => item !== null);
    },
    [
      stagedIntake,
      enqueueVideo,
      intake,
      prepare,
      rawLimits,
      store,
      sync,
      update,
      removeUpload,
      pump,
    ],
  );

  const readyImageIds = uploads.flatMap((item) =>
    item.imageId ? [item.imageId] : [],
  );
  async function flush() {
    if (!stagedIntake) return readyImageIds;
    const ids: string[] = [];
    setFlushing(true);
    try {
      for (const task of tasks.current.values()) {
        if (!task.staged) continue;
        if (!task.item.imageId) {
          const { signal } = task.controller;
          update(task, { status: "uploading", progress: 0 });
          try {
            const { id } = await stagedIntake.uploadAttachment(task.staged, signal);
            signal.throwIfAborted();
            update(task, { status: "uploaded", progress: 1, imageId: id });
          } catch (error) {
            update(task, { status: "ready", progress: 1 });
            throw error;
          }
        }
        ids.push(task.item.imageId!);
      }
      return ids;
    } finally {
      setFlushing(false);
    }
  }

  const uploading =
    flushing ||
    uploads.some(
      (item) =>
        item.status === "preparing" ||
        item.status === "queued" ||
        item.status === "uploading",
    );
  const error =
    selectionError ??
    (composer
      ? null
      : (uploads
          .slice()
          .reverse()
          .find((item) => item.error)?.error ?? null));

  return {
    uploads,
    uploading,
    flushing,
    readyImageIds,
    error,
    uploadFiles,
    removeUpload,
    clearUploads,
    flush,
    prepareFile: prepare,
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
