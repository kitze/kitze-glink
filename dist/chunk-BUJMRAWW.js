import {
  GLINK_INTAKE_MAX_FILES,
  GLINK_INTAKE_MAX_IMAGE_BYTES,
  GLINK_INTAKE_MAX_VIDEO_BYTES,
  GLINK_INTAKE_UPLOAD_TYPES,
  GlinkStore,
  createGlinkIntakeClient,
  intakeChannel,
  intakeFileMime,
  sanitizeIntakeMeta,
  validateIntakeFile
} from "./chunk-EM3SC36E.js";
import {
  GLINK_ALLOWED_UPLOAD_TYPES,
  GLINK_DEFAULT_MAX_RAW_IMAGE_BYTES,
  GLINK_DEFAULT_MAX_RAW_VIDEO_BYTES,
  GLINK_MAX_IMAGE_BYTES,
  GLINK_MAX_VIDEO_BYTES,
  GlinkApiError,
  applyGlinkEmbedPrefill,
  buildGlinkEmbedUrl,
  extractOrigin,
  isAllowedRemoteUrl,
  isGlinkImageMime,
  isGlinkRequestFormKind,
  isGlinkVideoMime,
  isSafeMediaOrLinkUrl,
  validateGlinkUploadFile
} from "./chunk-UQZING2J.js";

// src/react/context.tsx
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from "react";

// src/core/intake-adapter.ts
function comment(item) {
  return {
    id: item.id,
    text: item.text,
    createdAt: item.createdAt,
    author: {
      ...item.author,
      kind: item.author.kind === "reporter" ? "guest" : item.author.kind
    },
    images: item.attachments
  };
}
function request(item, since) {
  const unread = Boolean(
    since && item.lastOwnerReplyAt && Date.parse(item.lastOwnerReplyAt) > Date.parse(since)
  );
  return {
    id: item.id,
    title: item.title,
    contentPreview: item.contentPreview ?? item.content?.slice(0, 280) ?? "",
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    closed: item.closed,
    public: item.public,
    statusLabel: item.status,
    statusColor: item.statusColor,
    category: item.category,
    commentCount: item.commentCount,
    lastCommentAt: item.comments?.at(-1)?.createdAt ?? null,
    lastCommentByOwner: item.comments?.at(-1)?.author.kind === "owner",
    lastStatusChangeAt: null,
    lastOwnerActivityAt: item.lastOwnerReplyAt,
    lastOwnerActivityKind: item.lastOwnerReplyAt ? "owner_reply" : null,
    claimed: Boolean(item.claimed),
    seen: !unread,
    seenAt: null,
    read: !unread,
    readAt: null,
    unread,
    unreadReason: unread ? "owner_reply" : null
  };
}
function unsupported() {
  throw new Error("This operation requires a Glink BFF.");
}
function createIntakeAdapter(options) {
  const intake = createGlinkIntakeClient(options);
  const memory = /* @__PURE__ */ new Map();
  const prefix = `glink:news:${intake.baseUrl}:${options.intakeKey.slice(-16)}:`;
  let active = scope().key;
  const dismissed = /* @__PURE__ */ new Set();
  let statusSequence = 0;
  let checkedAt;
  let repliesCheckedAt;
  let unreadCount = 0;
  let replies = 0;
  const openedReplies = /* @__PURE__ */ new Map();
  const readReplies = /* @__PURE__ */ new Map();
  function replyCursor(id) {
    return readReplies.get(id)?.timestamp ?? read("replies");
  }
  function advanceReplyCursor() {
    if (replies || !repliesCheckedAt || !readReplies.size) return;
    const cursor = Date.parse(repliesCheckedAt);
    for (const batch of readReplies.values()) {
      if (Date.parse(batch.timestamp) > cursor) return;
    }
    save("replies", repliesCheckedAt);
    readReplies.clear();
    statusSequence++;
  }
  function read(key) {
    try {
      return localStorage.getItem(prefix + key) ?? memory.get(key);
    } catch {
      return memory.get(key);
    }
  }
  function save(key, value) {
    memory.set(key, value);
    try {
      localStorage.setItem(prefix + key, value);
    } catch {
    }
  }
  function scope(opts) {
    const channel = intakeChannel(opts?.channel ?? options.channel);
    const app = opts?.app ?? options.appSlug;
    return { channel, app, key: channel + ":" + (app ?? "") };
  }
  function seedVersion(key) {
    const { currentVersion, lastSeenVersion } = options;
    if (currentVersion && lastSeenVersion === void 0 && !read(key + ":version")) {
      save(key + ":version", currentVersion);
    }
  }
  seedVersion(active);
  async function list(opts) {
    const { channel, app, key } = scope(opts);
    const counts = () => ({
      unseenCount: 0,
      unreadCount: key === active ? unreadCount : 0
    });
    if (!dismissed.has(key) && (options.currentVersion || options.lastSeenVersion)) {
      const from = options.lastSeenVersion ?? read(key + ":version");
      const digest = await intake.getDigest(
        from,
        options.currentVersion,
        channel,
        app,
        opts?.signal
      );
      if (digest.direction === "upgrade" && digest.releaseCount > 0 && (Object.values(digest.groups).some((items) => items.length > 0) || digest.releases.some((release) => release.entries.length > 0))) {
        return { ...counts(), changelogs: [], digest };
      }
    }
    const { changelogs } = await intake.getChangelogs({
      channel,
      app,
      limit: opts?.limit,
      signal: opts?.signal
    });
    const since = read(key);
    return {
      ...counts(),
      changelogs: changelogs.map((entry) => ({
        ...entry,
        seen: true,
        seenAt: null,
        readAt: null,
        read: !since || Date.parse(entry.publishedAt) <= Date.parse(since)
      }))
    };
  }
  return {
    intake,
    baseUrl: intake.baseUrl,
    async getStatus(signal, opts) {
      const { channel, app, key } = scope(opts);
      const sequence = ++statusSequence;
      if (key !== active) {
        checkedAt = void 0;
        unreadCount = 0;
        active = key;
        seedVersion(active);
      }
      const since = read(key);
      const replySince = read("replies");
      const [news, inbox] = await Promise.all([
        intake.getStatus({ channel, app, since, signal }),
        replySince && replySince !== since ? intake.getStatus({ channel, app, since: replySince, signal }) : void 0
      ]);
      const cutoff = replySince ? Date.parse(replySince) : -Infinity;
      let acknowledged = 0;
      for (const [id, batch] of readReplies) {
        if (Date.parse(batch.timestamp) <= cutoff) readReplies.delete(id);
        else acknowledged += batch.count;
      }
      const unreadReplies = Math.max(
        0,
        ((inbox ?? news).unreadReplies ?? 0) - acknowledged
      );
      if (sequence === statusSequence && !signal?.aborted) {
        repliesCheckedAt = (inbox ?? news).checkedAt;
        checkedAt = news.checkedAt;
        unreadCount = news.unreadChangelogs;
        replies = unreadReplies;
        if (!since) save(key, news.checkedAt);
        if (!replySince) save("replies", news.checkedAt);
        advanceReplyCursor();
      }
      return {
        enabled: true,
        canReport: true,
        emailVerified: false,
        reportingEmail: null,
        glinkAccount: null,
        categories: [],
        unreadChangelogs: news.unreadChangelogs,
        unseenChangelogs: 0,
        unreadRequests: unreadReplies,
        totalUnread: news.unreadChangelogs + unreadReplies
      };
    },
    getChangelogs: list,
    listChangelogs: list,
    async markChangelogsRead(ids) {
      if (ids) return unsupported();
      if (checkedAt) save(active, checkedAt);
      if (options.currentVersion && options.lastSeenVersion === void 0) {
        save(active + ":version", options.currentVersion);
      }
      dismissed.add(active);
      const count = unreadCount;
      unreadCount = 0;
      return { ok: true, count };
    },
    markRepliesRead() {
      if (repliesCheckedAt) save("replies", repliesCheckedAt);
      openedReplies.clear();
      readReplies.clear();
      replies = 0;
    },
    async getRequests({ signal, status, cursor } = {}) {
      const { reports, nextCursor } = await intake.getReports({
        signal,
        cursor
      });
      const requests = reports.filter(
        (r) => !status || status === "all" || r.closed === (status === "closed")
      ).map((report) => request(report, replyCursor(report.id)));
      return { requests, nextCursor, unreadCount: replies };
    },
    async getRequest(id, opts) {
      const { report } = await intake.getReport(id, opts?.signal);
      const since = replyCursor(id);
      const item = request(report, since);
      if (!opts?.signal?.aborted && item.unread && report.lastOwnerReplyAt && since) {
        const cutoff = Date.parse(since);
        const count = report.comments?.filter(
          (entry) => entry.author.kind === "owner" && Date.parse(entry.createdAt) > cutoff
        ).length;
        openedReplies.set(id, {
          timestamp: report.lastOwnerReplyAt,
          count: count || 1
        });
      }
      return {
        ...item,
        locked: report.locked,
        content: report.content ?? "",
        images: report.attachments ?? [],
        comments: (report.comments ?? []).map(comment),
        events: []
      };
    },
    async createRequest(input) {
      const { report, claimUrl, claimExpiresAt } = await intake.createReport({
        title: input.title,
        content: input.content,
        categoryId: input.categoryId,
        reporterEmail: input.reporterEmail,
        reporterName: input.reporterName,
        attachmentIds: input.imageIds,
        meta: input.meta
      });
      return {
        ...report,
        content: report.content ?? input.content,
        statusLabel: report.status,
        claimed: Boolean(report.claimed),
        approved: false,
        deletedAt: null,
        projectId: "",
        requestCategoryId: report.category?.id ?? null,
        roadmapEntryId: null,
        claimUrl,
        claimExpiresAt
      };
    },
    async addComment(id, input) {
      return comment(
        (await intake.addComment(id, input.text, input.imageIds)).comment
      );
    },
    async uploadFile(file, opts) {
      const item = await intake.uploadAttachment(file, opts?.signal);
      return {
        imageId: item.id,
        publicUrl: item.requiresAuth ? "" : item.url,
        fileName: file.name,
        fileType: item.mimeType
      };
    },
    markChangelogsSeen: async () => ({ ok: true, count: 0 }),
    markChangelogsUnread: unsupported,
    getUnreadReplyCount(id) {
      return openedReplies.get(id)?.count ?? 1;
    },
    async markRequestRead(id) {
      const batch = openedReplies.get(id);
      if (batch) {
        openedReplies.delete(id);
        const previous = readReplies.get(id)?.count ?? 0;
        readReplies.set(id, { ...batch, count: previous + batch.count });
        replies = Math.max(0, replies - batch.count);
        advanceReplyCursor();
      }
      return { ok: true };
    },
    markRequestUnread: unsupported,
    closeRequest: unsupported,
    reopenRequest: unsupported,
    createUpload: unsupported,
    startVerify: unsupported,
    confirmVerify: unsupported,
    getAccountConnectUrl: unsupported,
    disconnectAccount: unsupported,
    startClaimHandoff: unsupported,
    previewClaim: unsupported,
    confirmClaim: unsupported,
    getEmbedUrl: unsupported
  };
}

// src/react/image-compress.ts
var EDGES = [3072, 2048, 1600, 1280];
var QUALITIES = [0.85, 0.72, 0.55];
function compressImage(file, context) {
  if (file.type === "image/gif" && file.size <= context.maxBytes || typeof document === "undefined" || typeof createImageBitmap !== "function")
    return file;
  return encodeImage(file, context);
}
async function encodeImage(file, { signal, maxBytes, onProgress }) {
  const canvas = document.createElement("canvas");
  let bitmap;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx || !canvas.toBlob) return file;
    bitmap = await createImageBitmap(file);
    const longest = Math.max(bitmap.width, bitmap.height);
    const png = file.type === "image/png";
    const encode = (type, quality) => new Promise(
      (resolve) => canvas.toBlob(resolve, type, quality)
    );
    let previous = 0;
    for (const [index, edge] of EDGES.entries()) {
      signal.throwIfAborted();
      const scale = Math.min(1, edge / longest);
      if (scale === previous) continue;
      previous = scale;
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      onProgress((index + 0.5) / EDGES.length);
      if (png) {
        const blob = await encode("image/png");
        if (blob?.size && blob.size <= maxBytes)
          return new File([blob], file.name, { type: blob.type });
      }
      for (const quality of QUALITIES) {
        for (const type of ["image/webp", "image/jpeg"]) {
          signal.throwIfAborted();
          const blob = await encode(type, quality);
          if (!blob?.size || blob.type !== type || blob.size > maxBytes)
            continue;
          const name = file.name.replace(/\.[^.]*$/, "") + (type === "image/webp" ? ".webp" : ".jpg");
          return new File([blob], name, { type });
        }
      }
    }
  } catch {
    signal.throwIfAborted();
  } finally {
    bitmap?.close?.();
    canvas.width = canvas.height = 0;
  }
  return file;
}

// src/react/composer.ts
var GLINK_PREPARE_FILE_EXTRA_ACCEPT = [
  "video/quicktime",
  ".mov",
  ".m4v",
  ".mkv",
  "image/tiff",
  ".tif",
  ".tiff",
  "image/bmp",
  ".bmp"
];
function mediaLimits(intake) {
  return intake ? {
    image: GLINK_INTAKE_MAX_IMAGE_BYTES,
    video: GLINK_INTAKE_MAX_VIDEO_BYTES,
    allowedMimeTypes: GLINK_INTAKE_UPLOAD_TYPES
  } : {
    image: GLINK_MAX_IMAGE_BYTES,
    video: GLINK_MAX_VIDEO_BYTES,
    allowedMimeTypes: GLINK_ALLOWED_UPLOAD_TYPES
  };
}
function inputMediaLimits(limits, { prepareFile, maxRawFileBytes }) {
  return {
    image: maxRawFileBytes?.image ?? GLINK_DEFAULT_MAX_RAW_IMAGE_BYTES,
    video: prepareFile ? maxRawFileBytes?.video ?? GLINK_DEFAULT_MAX_RAW_VIDEO_BYTES : Math.min(maxRawFileBytes?.video ?? limits.video, limits.video)
  };
}
function formatMediaSize(bytes) {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  const mib = bytes >= 1024 ** 2;
  const size = bytes / (mib ? 1024 ** 2 : 1024);
  return `${Number(size.toFixed(2))} ${mib ? "MiB" : "KiB"}`;
}
function mediaKind(file) {
  if (file.type.startsWith("video/") || /\.(mov|m4v|mkv|mp4|webm|avi|mpg|mpeg|3gp)$/i.test(file.name))
    return "video";
  if (file.type.startsWith("image/") || /\.(heic|heif|tiff?|bmp|png|jpe?g|gif|webp|avif)$/i.test(file.name))
    return "image";
  return null;
}
function pasteMedia(event, uploadFiles) {
  const { target, clipboardData } = event;
  if (target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) && clipboardData?.getData?.("text/plain"))
    return;
  const files = [];
  for (const item of Array.from(clipboardData?.items ?? [])) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  if (!files.length) files.push(...Array.from(clipboardData?.files ?? []));
  const media = files.filter(mediaKind);
  if (!media.length) return;
  event.preventDefault();
  uploadFiles(media);
}
function createVideoQueue() {
  let tail;
  return (signal, run, onStatus) => {
    const previous = tail;
    if (previous) onStatus?.("queued");
    const start = () => {
      signal.throwIfAborted();
      if (previous) onStatus?.("preparing");
      const result = run();
      if (result instanceof File) return result;
      return new Promise((resolve, reject) => {
        const abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
        result.then(resolve, reject).finally(() => {
          signal.removeEventListener("abort", abort);
        });
      });
    };
    const job = previous ? previous.then(start) : start();
    if (job instanceof File) return job;
    const release = () => {
      if (tail === pending) tail = void 0;
    };
    const pending = job.then(release, release);
    tail = pending;
    return job;
  };
}
function prepareAttachment(file, options, intake, signal, progress, enqueueVideo, onVideoStatus) {
  const { prepareFile } = options;
  const kind = mediaKind(file);
  const video = kind === "video";
  const limits = mediaLimits(intake);
  const rawMax = inputMediaLimits(limits, options)[video ? "video" : "image"];
  if (file.size > rawMax) {
    if (video && !prepareFile)
      throw new Error(`Video exceeds ${formatMediaSize(rawMax)} limit.`);
    throw new Error(
      `Choose a file up to ${formatMediaSize(rawMax)} before compression.`
    );
  }
  const context = {
    signal,
    maxBytes: video ? limits.video : limits.image,
    allowedMimeTypes: limits.allowedMimeTypes,
    intake,
    onProgress: (value) => {
      if (!signal.aborted) progress(Math.min(1, Math.max(0, value || 0)));
    }
  };
  let result = file;
  if (prepareFile) {
    const run = () => prepareFile(file, context);
    result = video ? enqueueVideo(signal, run, onVideoStatus) : run();
  } else if (kind === "image") {
    const mime = intake && !file.type && intakeFileMime(file);
    const input = mime ? new File([file], file.name, { type: mime }) : file;
    result = compressImage(input, context);
  }
  function validate(output) {
    signal.throwIfAborted();
    if (intake) validateIntakeFile(output);
    else validateGlinkUploadFile(output);
    if (output.size > context.maxBytes)
      throw new Error(
        `File exceeds ${formatMediaSize(context.maxBytes)} limit.`
      );
    return output;
  }
  return result instanceof File ? validate(result) : Promise.resolve(result).then(validate);
}
function cancelled(error, signal) {
  return signal.aborted || typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

// src/react/context.tsx
import { jsx } from "react/jsx-runtime";
var GlinkContext = createContext(null);
var pendingDestroyStores = /* @__PURE__ */ new WeakSet();
function GlinkProvider({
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
  pollIntervalMs = 6e4,
  refreshOnFocus = true,
  autoFetch = true,
  theme = "auto",
  channel,
  app = appSlug,
  visibilityMode,
  children
}) {
  const direct = useMemo(
    () => intakeKey === void 0 ? void 0 : createIntakeAdapter({
      intakeKey,
      baseOrigin,
      appSlug: app,
      currentVersion,
      lastSeenVersion,
      reporterTokenStorage,
      fetchImpl,
      channel
    }),
    [
      intakeKey,
      baseOrigin,
      app,
      currentVersion,
      lastSeenVersion,
      reporterTokenStorage,
      fetchImpl,
      channel
    ]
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
    const opts = {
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
      visibilityMode: scopeRef.current.visibilityMode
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
    refreshOnFocus
  ]);
  useEffect(() => {
    if (!externalStore || channel !== void 0) {
      store.setChannel(channel);
    }
  }, [store, externalStore, channel]);
  useEffect(() => {
    if (!externalStore || app !== void 0) {
      store.setApp(app);
    }
  }, [store, externalStore, app]);
  useEffect(() => {
    if (!externalStore || visibilityMode !== void 0) {
      store.setVisibilityMode(visibilityMode);
    }
  }, [store, externalStore, visibilityMode]);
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
  useEffect(() => {
    if (!autoFetch) return;
    void store.fetchStatus().catch(() => {
    });
    const releasePolling = store.acquirePolling(pollIntervalMs);
    return () => {
      releasePolling();
    };
  }, [store, autoFetch, pollIntervalMs]);
  const value = useMemo(
    () => ({
      store,
      theme,
      autoFetch,
      prepareFile,
      maxRawFileBytes,
      ...direct && { defaultReporterEmail, defaultReporterName }
    }),
    [
      store,
      theme,
      autoFetch,
      prepareFile,
      maxRawFileBytes,
      direct,
      defaultReporterEmail,
      defaultReporterName
    ]
  );
  return /* @__PURE__ */ jsx(GlinkContext.Provider, { value, children });
}
function useOptionalGlinkContext() {
  return useContext(GlinkContext);
}
function useGlinkContext() {
  const ctx = useContext(GlinkContext);
  if (!ctx) {
    throw new Error("useGlink hooks must be used inside a <GlinkProvider>.");
  }
  return ctx;
}
function useGlink() {
  const { store, theme, autoFetch } = useGlinkContext();
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot
  );
  return {
    store,
    client: store.client,
    snapshot,
    theme,
    autoFetch,
    desktopMode: store.desktopMode,
    openExternalUrl: store.openExternalUrl
  };
}
function useGlinkStatus() {
  const { store, snapshot } = useGlink();
  const refresh = useCallback(() => store.fetchStatus(), [store]);
  return {
    status: snapshot.status,
    loading: snapshot.loading.status,
    error: snapshot.errors.status,
    refresh
  };
}
function useGlinkBell() {
  const { store, snapshot } = useGlink();
  const unreadChangelogs = snapshot.status?.unreadChangelogs ?? snapshot.unreadChangelogsCount;
  const unseenChangelogs = snapshot.status?.unseenChangelogs ?? snapshot.unseenChangelogsCount;
  const unreadRequests = snapshot.status?.unreadRequests ?? snapshot.unreadRequestsCount;
  const totalUnread = snapshot.status?.totalUnread ?? unreadChangelogs + unreadRequests;
  const badgeText = totalUnread > 99 ? "99+" : totalUnread > 0 ? String(totalUnread) : null;
  const refresh = useCallback(() => store.fetchStatus(), [store]);
  return {
    totalUnread,
    unreadChangelogs,
    unseenChangelogs,
    unreadRequests,
    badgeText,
    refresh
  };
}
function useGlinkChangelogs() {
  const { store, snapshot } = useGlink();
  const refresh = useCallback(
    (options) => store.fetchChangelogs(
      typeof options === "number" ? { limit: options } : options
    ),
    [store]
  );
  const setChannel = useCallback(
    (channel) => store.setChannel(channel),
    [store]
  );
  const markSeen = useCallback(
    (ids) => store.markChangelogsSeen(ids),
    [store]
  );
  const markRead = useCallback(
    (ids) => store.markChangelogsRead(ids),
    [store]
  );
  const markUnread = useCallback(
    (ids) => store.markChangelogsUnread(ids),
    [store]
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
    markAllRead
  };
}
function useGlinkRequests() {
  const { store, snapshot } = useGlink();
  const refresh = useCallback(
    (status) => store.fetchRequests({ status }),
    [store]
  );
  const createRequest = useCallback(
    (input) => store.createRequest(input),
    [store]
  );
  const markRead = useCallback((id) => store.markRequestRead(id), [store]);
  const markUnread = useCallback(
    (id) => store.markRequestUnread(id),
    [store]
  );
  const closeRequest = useCallback((id) => store.closeRequest(id), [store]);
  const reopenRequest = useCallback(
    (id) => store.reopenRequest(id),
    [store]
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
    reopenRequest
  };
}
function useGlinkThread(id) {
  const { store, snapshot } = useGlink();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void store.openThread(id, { signal: controller.signal }).then((thread2) => {
      if (!controller.signal.aborted && thread2.unread)
        return store.markRequestRead(id);
    }).catch(() => {
    });
    return () => {
      controller.abort();
    };
  }, [store, id]);
  const thread = id ? snapshot.threadsById[id] ?? null : null;
  const refresh = useCallback(() => {
    if (!id) return Promise.resolve(null);
    return store.openThread(id);
  }, [store, id]);
  const addComment = useCallback(
    (input) => {
      if (!id) return Promise.reject(new Error("No active thread ID."));
      return store.addComment(id, input);
    },
    [store, id]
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
    markUnread
  };
}
function useGlinkUpload(options) {
  return useUploadQueue(options, false);
}
function useComposerUploads(options) {
  return useUploadQueue(options, true);
}
function useGlinkFileOptions(options) {
  const provider = useOptionalGlinkContext();
  const maxRawFileBytes = useMemo(
    () => ({ ...provider?.maxRawFileBytes, ...options.maxRawFileBytes }),
    [provider?.maxRawFileBytes, options.maxRawFileBytes]
  );
  return {
    prepareFile: options.prepareFile ?? provider?.prepareFile,
    maxRawFileBytes,
    intake: Boolean(provider?.store.client.intake)
  };
}
function useUploadQueue(options = {}, composer) {
  const { store } = useGlinkContext();
  const { prepareFile: prepare, maxRawFileBytes: rawLimits } = useGlinkFileOptions(options);
  const intake = store.client.intake;
  const stagedIntake = composer ? intake : void 0;
  const maxConcurrent = Math.max(1, Math.floor(options.maxConcurrent ?? 3));
  const tasks = useRef(/* @__PURE__ */ new Map());
  const sequence = useRef(0);
  const active = useRef(0);
  const [enqueueVideo] = useState(createVideoQueue);
  const [uploads, setUploads] = useState([]);
  const [selectionError, setSelectionError] = useState(null);
  const [flushing, setFlushing] = useState(false);
  const sync = useCallback(() => {
    setUploads(Array.from(tasks.current.values(), (task) => task.item));
  }, []);
  const update = useCallback(
    (task, patch) => {
      if (task.controller.signal.aborted) return;
      task.item = { ...task.item, ...patch };
      sync();
    },
    [sync]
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
  const discard = useCallback((task) => {
    tasks.current.delete(task.item.localId);
    task.controller.abort();
    if (task.item.previewUrl) URL.revokeObjectURL?.(task.item.previewUrl);
  }, []);
  const reset = useCallback(() => {
    for (const task of tasks.current.values()) discard(task);
  }, [discard]);
  useEffect(() => reset, [reset]);
  const removeUpload = useCallback(
    (id) => {
      const task = tasks.current.get(id);
      if (task) discard(task);
      setSelectionError(null);
      sync();
      pump();
    },
    [discard, sync, pump]
  );
  const clearUploads = useCallback(() => {
    reset();
    setSelectionError(null);
    setFlushing(false);
    sync();
  }, [reset, sync]);
  const uploadFiles = useCallback(
    async (files, emailProof) => {
      const list = Array.from(files);
      if (stagedIntake && tasks.current.size + list.length > GLINK_INTAKE_MAX_FILES) {
        setSelectionError(`Choose up to ${GLINK_INTAKE_MAX_FILES} files.`);
        return [];
      }
      setSelectionError(null);
      const proof = emailProof ?? store.getValidEmailProof() ?? void 0;
      const batch = list.map((file) => {
        const localId = `up-${++sequence.current}`;
        const task = {
          controller: new AbortController(),
          item: {
            localId,
            fileName: file.name || "attachment",
            fileType: file.type,
            fileSize: file.size,
            previewUrl: null,
            status: "preparing",
            progress: 0
          }
        };
        tasks.current.set(localId, task);
        return { file, task };
      });
      sync();
      const results = await Promise.all(
        batch.map(async ({ file, task }) => {
          const { signal } = task.controller;
          const fail = (err, fallback) => {
            if (signal.aborted) return;
            if (cancelled(err, signal)) {
              removeUpload(task.item.localId);
              return;
            }
            update(task, {
              status: "error",
              error: err instanceof Error && err.message ? err.message : fallback
            });
          };
          let output;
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
              (status) => update(task, { status })
            );
            output = result instanceof File ? result : await result;
            if (signal.aborted) return null;
            const previewUrl = isGlinkImageMime(output.type) ? URL.createObjectURL?.(output) ?? null : null;
            update(task, {
              fileName: output.name,
              fileSize: output.size,
              fileType: output.type,
              previewUrl,
              status: stagedIntake ? "ready" : "queued",
              progress: stagedIntake ? 1 : 0
            });
          } catch (err) {
            fail(err, "Could not prepare file.");
            return null;
          }
          if (stagedIntake) {
            task.staged = output;
            return null;
          }
          return new Promise((resolve) => {
            signal.addEventListener("abort", () => resolve(null), {
              once: true
            });
            task.start = async () => {
              active.current++;
              update(task, { status: "uploading" });
              try {
                const uploaded = await store.client.uploadFile(output, {
                  emailProof: proof,
                  signal,
                  onProgress: (progress) => update(task, { progress })
                });
                update(task, {
                  status: "uploaded",
                  progress: 1,
                  imageId: uploaded.imageId,
                  publicUrl: uploaded.publicUrl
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
        })
      );
      return results.filter((item) => item !== null);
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
      pump
    ]
  );
  const readyImageIds = uploads.flatMap(
    (item) => item.imageId ? [item.imageId] : []
  );
  async function flush() {
    if (!stagedIntake) return readyImageIds;
    const ids = [];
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
          } catch (error2) {
            update(task, { status: "ready", progress: 1 });
            throw error2;
          }
        }
        ids.push(task.item.imageId);
      }
      return ids;
    } finally {
      setFlushing(false);
    }
  }
  const uploading = flushing || uploads.some(
    (item) => item.status === "preparing" || item.status === "queued" || item.status === "uploading"
  );
  const error = selectionError ?? (composer ? null : uploads.slice().reverse().find((item) => item.error)?.error ?? null);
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
    prepareFile: prepare
  };
}
function useGlinkAccount() {
  const { store, snapshot } = useGlink();
  const connect = useCallback(
    (options) => store.connectAccount(options),
    [store]
  );
  const disconnect = useCallback(() => store.disconnectAccount(), [store]);
  const startVerify = useCallback(() => store.startVerify(), [store]);
  const confirmVerify = useCallback(
    (challengeId, code) => store.confirmVerify(challengeId, code),
    [store]
  );
  const startClaimHandoff = useCallback(
    () => store.startClaimHandoff(),
    [store]
  );
  const previewClaim = useCallback(
    (token) => store.previewClaim(token),
    [store]
  );
  const confirmClaim = useCallback(
    (token, requestIds, dismissIds = []) => store.confirmClaim(token, requestIds, dismissIds),
    [store]
  );
  const checkEmailProofExpiry = useCallback(
    () => store.checkEmailProofExpiry(),
    [store]
  );
  const startDesktopAuth = useCallback(
    (email, deviceName) => store.startDesktopAuth(email, deviceName),
    [store]
  );
  const confirmDesktopAuth = useCallback(
    (input) => store.confirmDesktopAuth(input),
    [store]
  );
  const signOutDesktop = useCallback(() => store.signOutDesktop(), [store]);
  const proofExpired = Boolean(
    snapshot.emailProof && snapshot.emailProofExpiresAt !== null && Date.now() >= snapshot.emailProofExpiresAt
  );
  const glinkAccount = snapshot.status?.glinkAccount ?? null;
  const emailVerified = proofExpired ? Boolean(glinkAccount) : snapshot.status?.emailVerified ?? false;
  const canReport = proofExpired ? Boolean(glinkAccount) : snapshot.status?.canReport ?? false;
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
    confirmClaim
  };
}

// src/react/GlinkNotificationBell.tsx
import {
  useCallback as useCallback2,
  useEffect as useEffect8,
  useLayoutEffect,
  useRef as useRef7,
  useState as useState8
} from "react";
import { createPortal } from "react-dom";

// src/react/focus.ts
import { useEffect as useEffect2, useRef as useRef2 } from "react";
var FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])'
].join(", ");
function isElementEffectivelyDisabled(el) {
  if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") {
    return true;
  }
  try {
    if (el.matches(":disabled")) {
      return true;
    }
  } catch {
  }
  return false;
}
function isElementVisibleAndActive(el, container) {
  if (el.closest("[inert], [hidden]")) {
    return false;
  }
  let current = el;
  while (current) {
    if (current.hasAttribute("hidden") || current.hasAttribute("inert") || current.inert === true) {
      return false;
    }
    if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
      const style = window.getComputedStyle(current);
      if (style.display === "none") {
        return false;
      }
      if (current === el && (style.visibility === "hidden" || style.visibility === "collapse")) {
        return false;
      }
    }
    if (current === container) break;
    current = current.parentElement;
  }
  return true;
}
function getFocusableElements(container) {
  const nodes = Array.from(
    container.querySelectorAll(FOCUSABLE_SELECTOR)
  );
  return nodes.filter((el) => {
    if (isElementEffectivelyDisabled(el)) {
      return false;
    }
    return isElementVisibleAndActive(el, container);
  });
}
function useDialogFocus(open, containerRef, options = {}) {
  const {
    trapFocus = true,
    initialFocusRef,
    returnFocusRef,
    paused = false
  } = options;
  const previousFocusRef = useRef2(null);
  const wasOpenRef = useRef2(false);
  const didInitialFocusRef = useRef2(false);
  useEffect2(() => {
    if (open) {
      if (!wasOpenRef.current) {
        wasOpenRef.current = true;
        if (typeof document !== "undefined") {
          const active = document.activeElement;
          previousFocusRef.current = active instanceof HTMLElement ? active : null;
        }
      }
      if (!didInitialFocusRef.current) {
        const focusInitial = () => {
          const container = containerRef.current;
          if (!container) return;
          didInitialFocusRef.current = true;
          const initialTarget = initialFocusRef?.current;
          if (initialTarget && typeof initialTarget.focus === "function" && !isElementEffectivelyDisabled(initialTarget) && isElementVisibleAndActive(initialTarget, container)) {
            initialTarget.focus();
            return;
          }
          if (typeof document !== "undefined" && container.contains(document.activeElement)) {
            return;
          }
          const focusables = getFocusableElements(container);
          if (focusables.length > 0) {
            focusables[0].focus();
          } else {
            container.focus();
          }
        };
        if (initialFocusRef?.current) {
          focusInitial();
          return;
        }
        const timer = setTimeout(focusInitial, 0);
        return () => clearTimeout(timer);
      }
      return;
    }
    didInitialFocusRef.current = false;
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const target = returnFocusRef?.current ?? previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && target.isConnected && typeof target.focus === "function") {
        target.focus();
      }
    }
  }, [open, containerRef, initialFocusRef, returnFocusRef]);
  useEffect2(() => {
    if (!open || !trapFocus || paused) return;
    const handleKeyDown = (e) => {
      if (e.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;
      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (!active || active === first || !container.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (!active || active === last || !container.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, trapFocus, paused, containerRef]);
}

// src/react/Intake.tsx
import { useEffect as useEffect3, useState as useState2 } from "react";
import { Fragment, jsx as jsx2, jsxs } from "react/jsx-runtime";
function PrivateMedia({ attachment }) {
  const {
    client: { intake }
  } = useGlink();
  const [src, setSrc] = useState2();
  const [failed, setFailed] = useState2(false);
  useEffect3(() => {
    if (!intake) return;
    const controller = new AbortController();
    let url;
    setSrc(void 0);
    setFailed(false);
    void intake.getAttachment(attachment.id, controller.signal).then((blob) => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [intake, attachment.id]);
  if (!intake || failed) return /* @__PURE__ */ jsx2("span", { children: "Attachment unavailable" });
  if (!src) return /* @__PURE__ */ jsx2("span", { children: "Loading\u2026" });
  return isGlinkVideoMime(attachment.mimeType) ? /* @__PURE__ */ jsx2("video", { src, controls: true, playsInline: true, className: "glink-media-video" }) : /* @__PURE__ */ jsx2(
    "a",
    {
      href: src,
      download: attachment.fileName ?? "attachment",
      className: "glink-media-link",
      children: /* @__PURE__ */ jsx2(
        "img",
        {
          src,
          alt: attachment.fileName ?? "Attachment",
          className: "glink-media-img"
        }
      )
    }
  );
}
function ClaimLink({
  id,
  initial
}) {
  const {
    client: { intake },
    openExternalUrl
  } = useGlink();
  const [link, setLink] = useState2(initial);
  const [busy, setBusy] = useState2(false);
  const [error, setError] = useState2("");
  const [now, setNow] = useState2(Date.now);
  const remaining = link ? Date.parse(link.claimExpiresAt) - now : 0;
  useEffect3(() => {
    if (!link) return;
    const delay = Date.parse(link.claimExpiresAt) - Date.now();
    if (!(delay > 0)) return;
    const update = () => setNow(Date.now());
    const clock = setInterval(update, 6e4);
    const expiry = setTimeout(() => {
      clearInterval(clock);
      update();
    }, delay);
    return () => {
      clearTimeout(expiry);
      clearInterval(clock);
    };
  }, [link]);
  if (!intake) return null;
  const valid = link && remaining > 0 && isAllowedRemoteUrl(link.claimUrl) && new URL(link.claimUrl).origin === new URL(intake.baseUrl).origin;
  async function renew() {
    if (!intake) return;
    setBusy(true);
    setError("");
    try {
      setLink(await intake.createClaimLink(id));
      setNow(Date.now());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create claim link."
      );
    } finally {
      setBusy(false);
    }
  }
  return /* @__PURE__ */ jsxs("div", { className: "glink-claim-link", children: [
    valid ? /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx2(
        "a",
        {
          href: link.claimUrl,
          target: "_blank",
          rel: "noopener noreferrer",
          referrerPolicy: "no-referrer",
          className: "glink-link-btn",
          onClick: openExternalUrl ? async (event) => {
            event.preventDefault();
            try {
              await openExternalUrl(link.claimUrl);
            } catch {
              setError("Could not open claim link.");
            }
          } : void 0,
          children: "Claim on Glink"
        }
      ),
      /* @__PURE__ */ jsx2("span", { children: remaining > 59 * 6e4 ? "Valid for 1 hour" : `Expires in ${Math.ceil(remaining / 6e4)} min` })
    ] }) : /* @__PURE__ */ jsx2(
      "button",
      {
        type: "button",
        className: "glink-link-btn",
        disabled: busy,
        onClick: renew,
        children: busy ? "Creating\u2026" : link ? "Get new claim link" : "Get claim link"
      }
    ),
    error && /* @__PURE__ */ jsx2("span", { role: "alert", children: error })
  ] });
}
var groupNames = {
  features: "Features",
  improvements: "Improvements",
  bugFixes: "Bug fixes",
  other: "Other"
};
function GlinkDigestView({ digest }) {
  if (digest.direction !== "upgrade" || !digest.releaseCount) {
    return /* @__PURE__ */ jsx2("div", { className: "glink-empty", children: digest.direction === "current" ? "You\u2019re up to date." : "No new updates." });
  }
  return /* @__PURE__ */ jsxs("article", { className: "glink-digest", children: [
    /* @__PURE__ */ jsx2("h3", { children: digest.title }),
    Object.keys(groupNames).map((key) => {
      const items = digest.groups[key];
      return items.length > 0 && /* @__PURE__ */ jsxs("section", { children: [
        /* @__PURE__ */ jsx2("h4", { children: groupNames[key] }),
        /* @__PURE__ */ jsx2("ul", { children: items.map((item) => /* @__PURE__ */ jsx2("li", { children: item.title }, item.id)) })
      ] }, key);
    }),
    digest.releases.flatMap(
      (release) => release.entries.map((entry) => /* @__PURE__ */ jsxs("p", { className: "glink-entry-text", children: [
        entry.emoji && `${entry.emoji} `,
        entry.content
      ] }, entry.id))
    )
  ] });
}

// src/react/GlinkClaimModal.tsx
import { useEffect as useEffect4, useRef as useRef3, useState as useState3 } from "react";

// src/react/icons.tsx
import { jsx as jsx3, jsxs as jsxs2 } from "react/jsx-runtime";
function Svg({
  size = 16,
  children,
  ...props
}) {
  return /* @__PURE__ */ jsx3(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 2,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      ...props,
      children
    }
  );
}
function BellIcon(props) {
  return /* @__PURE__ */ jsxs2(Svg, { ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" }),
    /* @__PURE__ */ jsx3("path", { d: "M10.3 21a1.94 1.94 0 0 0 3.4 0" })
  ] });
}
function MegaphoneIcon({ strokeWidth = 1.75, ...props }) {
  return /* @__PURE__ */ jsxs2(Svg, { strokeWidth, ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "m3 11 18-5v12L3 14v-3z" }),
    /* @__PURE__ */ jsx3("path", { d: "M11.6 16.8a3 3 0 1 1-5.8-1.6" })
  ] });
}
function PlusIcon(props) {
  return /* @__PURE__ */ jsxs2(Svg, { ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "M5 12h14" }),
    /* @__PURE__ */ jsx3("path", { d: "M12 5v14" })
  ] });
}
function CheckIcon(props) {
  return /* @__PURE__ */ jsx3(Svg, { ...props, children: /* @__PURE__ */ jsx3("path", { d: "M20 6 9 17l-5-5" }) });
}
function CheckCheckIcon(props) {
  return /* @__PURE__ */ jsxs2(Svg, { ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "M18 6 7 17l-5-5" }),
    /* @__PURE__ */ jsx3("path", { d: "m22 10-7.5 7.5L13 16" })
  ] });
}
function XIcon(props) {
  return /* @__PURE__ */ jsxs2(Svg, { ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "M18 6 6 18" }),
    /* @__PURE__ */ jsx3("path", { d: "m6 6 12 12" })
  ] });
}
function ArrowLeftIcon(props) {
  return /* @__PURE__ */ jsxs2(Svg, { ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "m12 19-7-7 7-7" }),
    /* @__PURE__ */ jsx3("path", { d: "M19 12H5" })
  ] });
}
function PaperclipIcon(props) {
  return /* @__PURE__ */ jsx3(Svg, { ...props, children: /* @__PURE__ */ jsx3("path", { d: "m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" }) });
}
function SendIcon(props) {
  return /* @__PURE__ */ jsxs2(Svg, { ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "m22 2-7 20-4-9-9-4Z" }),
    /* @__PURE__ */ jsx3("path", { d: "M22 2 11 13" })
  ] });
}
function ExternalLinkIcon(props) {
  return /* @__PURE__ */ jsxs2(Svg, { ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "M15 3h6v6" }),
    /* @__PURE__ */ jsx3("path", { d: "M10 14 21 3" }),
    /* @__PURE__ */ jsx3("path", { d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" })
  ] });
}
function VideoIcon(props) {
  return /* @__PURE__ */ jsxs2(Svg, { ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" }),
    /* @__PURE__ */ jsx3("rect", { x: "2", y: "6", width: "14", height: "12", rx: "2" })
  ] });
}
function MessageSquareIcon(props) {
  return /* @__PURE__ */ jsx3(Svg, { ...props, children: /* @__PURE__ */ jsx3("path", { d: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" }) });
}
function LinkIcon(props) {
  return /* @__PURE__ */ jsxs2(Svg, { ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" }),
    /* @__PURE__ */ jsx3("path", { d: "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" })
  ] });
}
function RotateCcwIcon(props) {
  return /* @__PURE__ */ jsxs2(Svg, { ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" }),
    /* @__PURE__ */ jsx3("path", { d: "M3 3v5h5" })
  ] });
}
function BugIcon(props) {
  return /* @__PURE__ */ jsxs2(Svg, { ...props, children: [
    /* @__PURE__ */ jsx3("path", { d: "m8 2 1.88 1.88" }),
    /* @__PURE__ */ jsx3("path", { d: "M14.12 3.88 16 2" }),
    /* @__PURE__ */ jsx3("path", { d: "M9 7.13v-1a3 3 0 1 1 6 0v1" }),
    /* @__PURE__ */ jsx3("path", { d: "M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6" }),
    /* @__PURE__ */ jsx3("path", { d: "M12 20v-9" }),
    /* @__PURE__ */ jsx3("path", { d: "M6.53 9C4.6 8.8 3 7.1 3 5" }),
    /* @__PURE__ */ jsx3("path", { d: "M6 13H2" }),
    /* @__PURE__ */ jsx3("path", { d: "M3 21c0-2.1 1.7-3.9 3.8-4" }),
    /* @__PURE__ */ jsx3("path", { d: "M20.97 5c0 2.1-1.6 3.8-3.5 4" }),
    /* @__PURE__ */ jsx3("path", { d: "M22 13h-4" }),
    /* @__PURE__ */ jsx3("path", { d: "M17.2 17c2.1.1 3.8 1.9 3.8 4" })
  ] });
}

// src/react/utils.ts
function cn(...values) {
  return values.filter(Boolean).join(" ");
}
var monthName = new Intl.DateTimeFormat("en-US", { month: "long" });
function ordinalDay(day) {
  if (day >= 11 && day <= 13) return `${day}th`;
  const suffix = ["th", "st", "nd", "rd"][day % 10] ?? "th";
  return `${day}${suffix}`;
}
function formatRelativeDate(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const now = Date.now();
  const elapsed = now - date.getTime();
  if (elapsed < -6e4 || elapsed >= 7 * 864e5) {
    const year = date.getFullYear();
    const label = `${monthName.format(date)} ${ordinalDay(date.getDate())}`;
    return year === new Date(now).getFullYear() ? label : `${label}, ${year}`;
  }
  const minutes = Math.floor(elapsed / 6e4);
  if (minutes < 1) return "Just now";
  if (minutes < 60) {
    return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "Yesterday" : `${days} days ago`;
}
function resolveCategoryId(categories, target) {
  if (!target || categories.length === 0) {
    return categories[0]?.id;
  }
  const normalized = target.trim().toLowerCase();
  const byId = categories.find((c) => c.id === target);
  if (byId) return byId.id;
  const exact = categories.find((c) => c.name.trim().toLowerCase() === normalized);
  if (exact) return exact.id;
  const partial = categories.find(
    (c) => c.name.trim().toLowerCase().includes(normalized)
  );
  if (partial) return partial.id;
  return categories[0]?.id;
}
function formatChangeTag(tag) {
  const label = tag.trim();
  return /^bug[ _-]?fix$/i.test(label) ? "Bug fix" : label;
}
function formatUnreadReason(reason) {
  if (reason === "owner_reply") return "New reply";
  if (reason === "status_change") return "Status updated";
  return "Unread";
}

// src/react/RelativeDate.tsx
import { jsx as jsx4 } from "react/jsx-runtime";
var timestamp = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeStyle: "long"
});
function RelativeDate({
  iso,
  className
}) {
  if (!iso) return null;
  const date = new Date(iso);
  const label = formatRelativeDate(date);
  if (!label) return null;
  const exactTimestamp = timestamp.format(date);
  return /* @__PURE__ */ jsx4("time", { className, dateTime: iso, title: exactTimestamp, children: label });
}

// src/react/GlinkClaimModal.tsx
import { Fragment as Fragment2, jsx as jsx5, jsxs as jsxs3 } from "react/jsx-runtime";
function GlinkClaimModal(props) {
  const { open } = props;
  const dialogRef = useRef3(null);
  useDialogFocus(open, dialogRef, { trapFocus: true });
  if (!open) return null;
  return /* @__PURE__ */ jsx5(GlinkClaimModalContent, { ...props, dialogRef });
}
function GlinkClaimModalContent({
  onOpenChange,
  initialHandoff = null,
  theme: themeProp,
  className,
  onCompleted,
  dialogRef
}) {
  const { store, theme: providerTheme, openExternalUrl } = useGlink();
  const {
    glinkAccount,
    connect,
    startClaimHandoff,
    previewClaim,
    confirmClaim
  } = useGlinkAccount();
  const resolvedTheme = themeProp ?? providerTheme;
  const [handoffLoading, setHandoffLoading] = useState3(!initialHandoff);
  const [previewLoading, setPreviewLoading] = useState3(false);
  const [submitting, setSubmitting] = useState3(false);
  const [connecting, setConnecting] = useState3(false);
  const [error, setError] = useState3(null);
  const [handoff, setHandoff] = useState3(
    initialHandoff
  );
  const [preview, setPreview] = useState3(null);
  const [previewKey, setPreviewKey] = useState3(null);
  const [selectedIds, setSelectedIds] = useState3(
    () => initialHandoff ? new Set(initialHandoff.requests.map((r) => r.id)) : /* @__PURE__ */ new Set()
  );
  const [dismissedIds, setDismissedIds] = useState3(/* @__PURE__ */ new Set());
  const [result, setResult] = useState3(null);
  const mountedRef = useRef3(true);
  const startClaimHandoffRef = useRef3(startClaimHandoff);
  const previewClaimRef = useRef3(previewClaim);
  const connectingRef = useRef3(false);
  const previewedKeyRef = useRef3(null);
  startClaimHandoffRef.current = startClaimHandoff;
  previewClaimRef.current = previewClaim;
  useEffect4(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect4(() => {
    let cancelled2 = false;
    setError(null);
    setResult(null);
    setPreview(null);
    setPreviewKey(null);
    previewedKeyRef.current = null;
    if (initialHandoff) {
      setHandoff(initialHandoff);
      setSelectedIds(new Set(initialHandoff.requests.map((r) => r.id)));
      setDismissedIds(/* @__PURE__ */ new Set());
      setHandoffLoading(false);
      return;
    }
    setHandoff(null);
    setSelectedIds(/* @__PURE__ */ new Set());
    setDismissedIds(/* @__PURE__ */ new Set());
    setHandoffLoading(true);
    void startClaimHandoffRef.current().then((activeHandoff) => {
      if (cancelled2) return;
      setHandoff(activeHandoff);
      setSelectedIds(new Set(activeHandoff.requests.map((r) => r.id)));
      setDismissedIds(/* @__PURE__ */ new Set());
    }).catch((err) => {
      if (cancelled2) return;
      if (err instanceof GlinkApiError && err.code === "EMAIL_MISMATCH") {
        setError(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : "Failed to load claimable requests."
        );
      }
    }).finally(() => {
      if (!cancelled2) setHandoffLoading(false);
    });
    return () => {
      cancelled2 = true;
    };
  }, [initialHandoff]);
  useEffect4(() => {
    if (!glinkAccount || !handoff || handoff.claimableCount <= 0) {
      setPreviewLoading(false);
      if (!glinkAccount) {
        setPreview(null);
        setPreviewKey(null);
        previewedKeyRef.current = null;
      }
      return;
    }
    if (connectingRef.current) return;
    const key = `${handoff.handoffToken}:${glinkAccount.id}`;
    if (previewedKeyRef.current === key) {
      setPreviewLoading(false);
      return;
    }
    previewedKeyRef.current = key;
    let cancelled2 = false;
    setPreviewLoading(true);
    setPreview(null);
    setPreviewKey(null);
    setError(null);
    void previewClaimRef.current(handoff.handoffToken).then((prev) => {
      if (cancelled2) return;
      setPreview(prev);
      setPreviewKey(key);
      setSelectedIds(new Set(prev.requests.map((r) => r.id)));
      setDismissedIds(/* @__PURE__ */ new Set());
    }).catch((err) => {
      if (cancelled2) return;
      setPreview(null);
      setPreviewKey(null);
      if (err instanceof GlinkApiError && err.code === "EMAIL_MISMATCH") {
        setError(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : "Failed to load claimable requests."
        );
      }
    }).finally(() => {
      if (!cancelled2) setPreviewLoading(false);
    });
    return () => {
      cancelled2 = true;
    };
  }, [glinkAccount?.id, handoff]);
  useEffect4(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onOpenChange]);
  const expectedPreviewKey = glinkAccount && handoff && handoff.claimableCount > 0 ? `${handoff.handoffToken}:${glinkAccount.id}` : null;
  const previewReady = Boolean(
    expectedPreviewKey && preview && previewKey === expectedPreviewKey
  );
  const loading = handoffLoading || previewLoading;
  const requests = preview?.requests ?? handoff?.requests ?? [];
  const toggleClaim = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    setDismissedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };
  const toggleDismiss = (id) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };
  const handleConnectAndPreview = async () => {
    connectingRef.current = true;
    setConnecting(true);
    setError(null);
    try {
      const res = await connect();
      if (!mountedRef.current) return;
      if (!res.ok) {
        if (res.error) setError(res.error);
        return;
      }
      if (handoff && handoff.claimableCount > 0) {
        const connectedAccountId = store.getSnapshot().status?.glinkAccount?.id ?? "connected";
        const key = `${handoff.handoffToken}:${connectedAccountId}`;
        previewedKeyRef.current = key;
        setPreviewLoading(true);
        try {
          const prev = await previewClaim(handoff.handoffToken);
          if (!mountedRef.current) return;
          setPreview(prev);
          setPreviewKey(key);
          setSelectedIds(new Set(prev.requests.map((r) => r.id)));
          setDismissedIds(/* @__PURE__ */ new Set());
        } finally {
          if (mountedRef.current) {
            setPreviewLoading(false);
          }
        }
      }
    } catch (err) {
      if (!mountedRef.current) return;
      if (err instanceof GlinkApiError && err.code === "EMAIL_MISMATCH") {
        setError(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : "Failed to connect Glink account."
        );
      }
    } finally {
      connectingRef.current = false;
      if (mountedRef.current) {
        setConnecting(false);
      }
    }
  };
  const claimCount = selectedIds.size;
  const dismissCount = dismissedIds.size;
  const canConfirm = Boolean(
    glinkAccount && handoff && previewReady && !loading && !connecting && !submitting && !error && (claimCount > 0 || dismissCount > 0)
  );
  const handleConfirm = async () => {
    if (!canConfirm || !handoff) return;
    setSubmitting(true);
    setError(null);
    let confirmed;
    try {
      const claimList = Array.from(selectedIds);
      const dismissList = Array.from(dismissedIds);
      confirmed = await confirmClaim(
        handoff.handoffToken,
        claimList,
        dismissList
      );
    } catch (err) {
      if (mountedRef.current) {
        setError(
          err instanceof Error ? err.message : "Failed to confirm claim."
        );
      }
      return;
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
    if (mountedRef.current) {
      setResult(confirmed);
    }
    if (onCompleted) {
      try {
        onCompleted(confirmed);
      } catch (cbErr) {
        if (typeof console !== "undefined" && typeof console.error === "function") {
          console.error("[glink] onCompleted callback threw:", cbErr);
        }
      }
    }
  };
  return /* @__PURE__ */ jsx5(
    "div",
    {
      className: "glink-overlay",
      "data-glink-theme": resolvedTheme,
      onClick: (e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      },
      children: /* @__PURE__ */ jsxs3(
        "div",
        {
          ref: dialogRef,
          tabIndex: -1,
          className: cn("glink-dialog glink-claim-dialog", className),
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "Claim requests",
          children: [
            /* @__PURE__ */ jsxs3("div", { className: "glink-dialog-header", children: [
              /* @__PURE__ */ jsxs3("div", { className: "glink-dialog-title-row", children: [
                /* @__PURE__ */ jsx5(LinkIcon, { size: 15 }),
                /* @__PURE__ */ jsx5("h2", { className: "glink-dialog-title", children: "Claim requests" }),
                handoff?.email && /* @__PURE__ */ jsx5("span", { className: "glink-pill glink-pill-muted", children: handoff.email })
              ] }),
              /* @__PURE__ */ jsx5(
                "button",
                {
                  type: "button",
                  className: "glink-icon-btn",
                  onClick: () => onOpenChange(false),
                  "aria-label": "Close",
                  children: /* @__PURE__ */ jsx5(XIcon, { size: 15 })
                }
              )
            ] }),
            /* @__PURE__ */ jsx5("div", { className: "glink-dialog-body", children: loading ? /* @__PURE__ */ jsx5("div", { className: "glink-empty", children: "Loading verified requests\u2026" }) : result ? /* @__PURE__ */ jsxs3("div", { className: "glink-claim-done", children: [
              /* @__PURE__ */ jsx5("div", { className: "glink-claim-done-icon", children: /* @__PURE__ */ jsx5(CheckIcon, { size: 16 }) }),
              /* @__PURE__ */ jsxs3("div", { className: "glink-claim-done-text", children: [
                result.claimedCount > 0 && /* @__PURE__ */ jsxs3("span", { children: [
                  result.claimedCount,
                  " ",
                  result.claimedCount === 1 ? "request" : "requests",
                  " claimed"
                ] }),
                result.claimedCount > 0 && result.dismissedCount > 0 && " \xB7 ",
                result.dismissedCount > 0 && /* @__PURE__ */ jsxs3("span", { children: [
                  result.dismissedCount,
                  " dismissed"
                ] })
              ] })
            ] }) : error ? /* @__PURE__ */ jsx5("div", { className: "glink-alert glink-alert-error", role: "alert", children: error }) : requests.length === 0 ? /* @__PURE__ */ jsx5("div", { className: "glink-empty", children: "No unclaimed requests found." }) : /* @__PURE__ */ jsx5("ul", { className: "glink-claim-list", children: requests.map((req) => {
              const isSelected = selectedIds.has(req.id);
              const isDismissed = dismissedIds.has(req.id);
              return /* @__PURE__ */ jsxs3(
                "li",
                {
                  className: cn(
                    "glink-claim-row",
                    isDismissed && "glink-claim-row-dismissed"
                  ),
                  children: [
                    /* @__PURE__ */ jsxs3("label", { className: "glink-claim-check", children: [
                      /* @__PURE__ */ jsx5(
                        "input",
                        {
                          type: "checkbox",
                          checked: isSelected,
                          disabled: !glinkAccount || submitting,
                          onChange: () => toggleClaim(req.id)
                        }
                      ),
                      /* @__PURE__ */ jsxs3("span", { className: "glink-claim-item-body", children: [
                        /* @__PURE__ */ jsx5("span", { className: "glink-claim-item-title", children: req.title }),
                        /* @__PURE__ */ jsxs3("span", { className: "glink-claim-item-meta", children: [
                          req.category && /* @__PURE__ */ jsx5("span", { className: "glink-pill glink-pill-muted", children: req.category.name }),
                          req.sourceApp && /* @__PURE__ */ jsx5("span", { children: req.sourceApp }),
                          /* @__PURE__ */ jsx5(RelativeDate, { iso: req.createdAt })
                        ] })
                      ] })
                    ] }),
                    glinkAccount && /* @__PURE__ */ jsx5(
                      "button",
                      {
                        type: "button",
                        className: cn(
                          "glink-btn glink-btn-ghost glink-btn-xs",
                          isDismissed && "glink-btn-danger-ghost"
                        ),
                        onClick: () => toggleDismiss(req.id),
                        disabled: submitting,
                        children: isDismissed ? "Undo" : "Not mine"
                      }
                    )
                  ]
                },
                req.id
              );
            }) }) }),
            /* @__PURE__ */ jsxs3("div", { className: "glink-dialog-footer", children: [
              /* @__PURE__ */ jsx5("div", { className: "glink-footer-meta", children: glinkAccount ? `Connected as ${glinkAccount.username ? `@${glinkAccount.username}` : glinkAccount.email}` : "Not connected" }),
              /* @__PURE__ */ jsx5("div", { className: "glink-footer-actions", children: result ? /* @__PURE__ */ jsx5(
                "button",
                {
                  type: "button",
                  className: "glink-btn glink-btn-primary",
                  onClick: () => onOpenChange(false),
                  children: "Done"
                }
              ) : !glinkAccount ? /* @__PURE__ */ jsxs3(Fragment2, { children: [
                handoff?.claimUrl && isAllowedRemoteUrl(handoff.claimUrl) && /* @__PURE__ */ jsxs3(
                  "a",
                  {
                    href: handoff.claimUrl,
                    target: "_blank",
                    rel: "noopener noreferrer",
                    referrerPolicy: "no-referrer",
                    className: "glink-btn glink-btn-secondary",
                    onClick: openExternalUrl ? (e) => {
                      e.preventDefault();
                      void Promise.resolve(
                        openExternalUrl(handoff.claimUrl)
                      ).catch(() => {
                      });
                    } : void 0,
                    children: [
                      "Claim on Glink",
                      /* @__PURE__ */ jsx5(ExternalLinkIcon, { size: 13 })
                    ]
                  }
                ),
                /* @__PURE__ */ jsx5(
                  "button",
                  {
                    type: "button",
                    className: "glink-btn glink-btn-primary",
                    onClick: handleConnectAndPreview,
                    disabled: connecting || loading,
                    children: connecting ? "Connecting\u2026" : "Sign in with Glink"
                  }
                )
              ] }) : /* @__PURE__ */ jsxs3(Fragment2, { children: [
                /* @__PURE__ */ jsx5(
                  "button",
                  {
                    type: "button",
                    className: "glink-btn glink-btn-secondary",
                    onClick: () => onOpenChange(false),
                    children: "Cancel"
                  }
                ),
                /* @__PURE__ */ jsx5(
                  "button",
                  {
                    type: "button",
                    className: "glink-btn glink-btn-primary",
                    onClick: handleConfirm,
                    disabled: !canConfirm || submitting,
                    children: submitting ? "Confirming\u2026" : claimCount > 0 && dismissCount > 0 ? `Claim ${claimCount}, dismiss ${dismissCount}` : claimCount > 0 ? `Claim ${claimCount}` : dismissCount > 0 ? `Dismiss ${dismissCount}` : "Confirm"
                  }
                )
              ] }) })
            ] })
          ]
        }
      )
    }
  );
}

// src/react/GlinkDesktopAuthPanel.tsx
import { useEffect as useEffect5, useState as useState4 } from "react";
import { jsx as jsx6, jsxs as jsxs4 } from "react/jsx-runtime";
function GlinkDesktopAuthPanel({
  initialEmail = "",
  onAuthenticated
}) {
  const { startDesktopAuth, confirmDesktopAuth } = useGlinkAccount();
  const [email, setEmail] = useState4(initialEmail);
  const [sentEmail, setSentEmail] = useState4(null);
  const [challengeId, setChallengeId] = useState4(null);
  const [otpCode, setOtpCode] = useState4("");
  const [sending, setSending] = useState4(false);
  const [verifying, setVerifying] = useState4(false);
  const [resendCooldown, setResendCooldown] = useState4(0);
  const [error, setError] = useState4(null);
  useEffect5(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => prev <= 1 ? 0 : prev - 1);
    }, 1e3);
    return () => clearInterval(timer);
  }, [resendCooldown]);
  const trimmedEmail = email.trim();
  const canSend = trimmedEmail.length > 3 && trimmedEmail.includes("@");
  const handleSendCode = async () => {
    if (!canSend || sending || resendCooldown > 0) return;
    setSending(true);
    setError(null);
    try {
      const res = await startDesktopAuth(trimmedEmail);
      setChallengeId(res.challengeId);
      setSentEmail(trimmedEmail);
      setResendCooldown(res.resendAfterSeconds || 60);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to send verification code."
      );
    } finally {
      setSending(false);
    }
  };
  const handleVerifyCode = async () => {
    if (!challengeId || !sentEmail || otpCode.length !== 6 || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      await confirmDesktopAuth({
        challengeId,
        email: sentEmail,
        code: otpCode
      });
      setChallengeId(null);
      setSentEmail(null);
      setOtpCode("");
      setResendCooldown(0);
      onAuthenticated?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Invalid verification code."
      );
    } finally {
      setVerifying(false);
    }
  };
  const handleEmailKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void handleSendCode();
    }
  };
  const handleOtpKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void handleVerifyCode();
    }
  };
  return /* @__PURE__ */ jsxs4(
    "div",
    {
      className: "glink-verify-box glink-desktop-auth",
      "data-testid": "glink-desktop-auth",
      children: [
        /* @__PURE__ */ jsx6("div", { className: "glink-verify-row", children: /* @__PURE__ */ jsx6("span", { className: "glink-verify-label", children: challengeId ? "Enter the 6-digit code from your email" : initialEmail ? "Email address" : "Verify email" }) }),
        /* @__PURE__ */ jsxs4("div", { className: "glink-verify-input-row", children: [
          /* @__PURE__ */ jsx6(
            "input",
            {
              type: "email",
              autoComplete: "email",
              placeholder: "Email",
              "aria-label": "Email",
              className: "glink-input glink-desktop-email-input",
              value: email,
              disabled: sending || verifying,
              onChange: (e) => {
                const next = e.target.value;
                setEmail(next);
                if (sentEmail && next.trim() !== sentEmail) {
                  setChallengeId(null);
                  setSentEmail(null);
                  setOtpCode("");
                }
              },
              onKeyDown: handleEmailKeyDown
            }
          ),
          /* @__PURE__ */ jsx6(
            "button",
            {
              type: "button",
              className: "glink-btn glink-btn-secondary glink-btn-xs",
              onClick: handleSendCode,
              disabled: !canSend || sending || verifying || resendCooldown > 0,
              children: sending ? "Sending\u2026" : resendCooldown > 0 ? `Resend (${resendCooldown}s)` : challengeId ? "Resend code" : "Send code"
            }
          )
        ] }),
        challengeId && /* @__PURE__ */ jsxs4("div", { className: "glink-verify-input-row", children: [
          /* @__PURE__ */ jsx6(
            "input",
            {
              type: "text",
              inputMode: "numeric",
              autoComplete: "one-time-code",
              autoFocus: true,
              maxLength: 6,
              placeholder: "6-digit code",
              "aria-label": "Verification code",
              className: "glink-input glink-otp-input",
              value: otpCode,
              disabled: verifying,
              onChange: (e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6)),
              onKeyDown: handleOtpKeyDown
            }
          ),
          /* @__PURE__ */ jsx6(
            "button",
            {
              type: "button",
              className: "glink-btn glink-btn-primary glink-btn-xs",
              onClick: handleVerifyCode,
              disabled: otpCode.length !== 6 || verifying,
              children: verifying ? "Verifying\u2026" : "Verify"
            }
          )
        ] }),
        error && /* @__PURE__ */ jsx6("div", { className: "glink-field-error", role: "alert", children: error })
      ]
    }
  );
}

// src/react/GlinkReportDialog.tsx
import {
  useEffect as useEffect6,
  useMemo as useMemo2,
  useRef as useRef5,
  useState as useState6
} from "react";

// src/react/GlinkAttachmentPicker.tsx
import { useRef as useRef4, useState as useState5 } from "react";
import { jsx as jsx7, jsxs as jsxs5 } from "react/jsx-runtime";
function GlinkAttachmentPicker({
  uploads,
  onAddFiles,
  onRemove,
  disabled = false,
  compact = false,
  intake: intakeProp,
  className,
  ...options
}) {
  const fileOptions = useGlinkFileOptions(options);
  const intake = intakeProp ?? fileOptions.intake;
  const limits = mediaLimits(intake);
  const input = inputMediaLimits(limits, fileOptions);
  const accept = new Set(limits.allowedMimeTypes);
  if (fileOptions.prepareFile)
    GLINK_PREPARE_FILE_EXTRA_ACCEPT.forEach((type) => accept.add(type));
  const inputRef = useRef4(null);
  const [dragging, setDragging] = useState5(false);
  const handleInputChange = (e) => {
    if (disabled) {
      e.target.value = "";
      return;
    }
    if (e.target.files && e.target.files.length > 0) {
      onAddFiles(e.target.files);
      e.target.value = "";
    }
  };
  const handleDragOver = (e) => {
    e.preventDefault();
    if (!disabled) setDragging(true);
  };
  const handleDragLeave = (e) => {
    e.preventDefault();
    setDragging(false);
  };
  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };
  return /* @__PURE__ */ jsxs5("div", { className: cn("glink-attachments", className), children: [
    /* @__PURE__ */ jsx7(
      "input",
      {
        ref: inputRef,
        type: "file",
        multiple: true,
        accept: [...accept].join(","),
        onChange: handleInputChange,
        disabled,
        className: "glink-sr-only",
        "aria-label": "Attach files"
      }
    ),
    compact ? /* @__PURE__ */ jsx7(
      "button",
      {
        type: "button",
        className: "glink-icon-btn",
        onClick: () => inputRef.current?.click(),
        disabled,
        "aria-label": "Attach image or video",
        title: "Attach image or video",
        children: /* @__PURE__ */ jsx7(PaperclipIcon, { size: 15 })
      }
    ) : /* @__PURE__ */ jsxs5(
      "div",
      {
        className: cn(
          "glink-dropzone",
          dragging && "glink-dropzone-active",
          disabled && "glink-disabled"
        ),
        onDragOver: handleDragOver,
        onDragLeave: handleDragLeave,
        onDrop: handleDrop,
        onClick: () => !disabled && inputRef.current?.click(),
        role: "button",
        tabIndex: disabled ? -1 : 0,
        onKeyDown: (e) => {
          if (!disabled && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            inputRef.current?.click();
          }
        },
        children: [
          /* @__PURE__ */ jsx7(PaperclipIcon, { size: 14 }),
          /* @__PURE__ */ jsx7("span", { children: "Drop or paste image / video" }),
          /* @__PURE__ */ jsxs5("span", { className: "glink-dropzone-meta", children: [
            intake && `${GLINK_INTAKE_MAX_FILES} files \xB7 `,
            `${formatMediaSize(input.image)} img / ${formatMediaSize(input.video)} vid`
          ] })
        ]
      }
    ),
    uploads.length > 0 && /* @__PURE__ */ jsx7("div", { className: "glink-upload-list", children: uploads.map((item) => {
      const isImage = isGlinkImageMime(item.fileType);
      const isVideo = isGlinkVideoMime(item.fileType);
      const src = item.publicUrl || item.previewUrl;
      return /* @__PURE__ */ jsxs5(
        "div",
        {
          className: cn(
            "glink-upload-chip",
            item.status === "error" && "glink-upload-chip-error"
          ),
          children: [
            /* @__PURE__ */ jsx7("div", { className: "glink-upload-thumb", children: isImage && src ? /* @__PURE__ */ jsx7("img", { src, alt: item.fileName }) : isVideo ? /* @__PURE__ */ jsx7(VideoIcon, { size: 14 }) : /* @__PURE__ */ jsx7(PaperclipIcon, { size: 14 }) }),
            /* @__PURE__ */ jsxs5("div", { className: "glink-upload-info", children: [
              /* @__PURE__ */ jsx7("span", { className: "glink-upload-name", title: item.fileName, children: item.fileName }),
              item.status === "queued" && /* @__PURE__ */ jsx7("span", { children: "Waiting..." }),
              item.status === "preparing" && /* @__PURE__ */ jsx7("span", { children: "Compressing..." }),
              (item.status === "preparing" || item.status === "uploading" || item.status === "queued") && /* @__PURE__ */ jsx7(
                "div",
                {
                  className: "glink-progress-track",
                  role: "progressbar",
                  "aria-valuenow": item.status === "queued" ? void 0 : Math.round(item.progress * 100),
                  "aria-label": item.status === "preparing" ? "Compressing" : item.status === "queued" ? "Waiting" : "Uploading",
                  children: /* @__PURE__ */ jsx7(
                    "div",
                    {
                      className: "glink-progress-fill",
                      style: {
                        width: `${Math.round(item.progress * 100)}%`
                      }
                    }
                  )
                }
              ),
              item.status === "error" && item.error && /* @__PURE__ */ jsx7("span", { role: "alert", className: "glink-upload-error", children: item.error })
            ] }),
            /* @__PURE__ */ jsx7(
              "button",
              {
                type: "button",
                className: "glink-upload-remove",
                disabled,
                onClick: (e) => {
                  e.stopPropagation();
                  if (disabled) return;
                  onRemove(item.localId);
                },
                "aria-label": `Remove ${item.fileName}`,
                children: /* @__PURE__ */ jsx7(XIcon, { size: 12 })
              }
            )
          ]
        },
        item.localId
      );
    }) })
  ] });
}

// src/react/GlinkReportDialog.tsx
import { Fragment as Fragment3, jsx as jsx8, jsxs as jsxs6 } from "react/jsx-runtime";
var MAX_CONTENT_LENGTH = 5e4;
var MAX_DIAGNOSTICS_LENGTH = 16e3;
var DEFAULT_DIAGNOSTICS_TIMEOUT_MS = 5e3;
var DIAGNOSTICS_SECTION_PREFIX = "\n\n---\nDiagnostics:\n```text\n";
var DIAGNOSTICS_SECTION_SUFFIX = "\n```";
var UNSAFE_CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
function sanitizeDiagnosticsText(raw, maxLength) {
  if (maxLength <= 0) return "";
  const normalized = raw.replace(/\r\n?/g, "\n").replace(UNSAFE_CONTROL_CHAR_RE, "").replace(/```/g, "` ` `").trim();
  if (!normalized) return "";
  if (normalized.length <= maxLength) {
    return normalized;
  }
  const suffix = "\n\u2026[truncated]";
  if (maxLength <= suffix.length) {
    return normalized.slice(0, maxLength);
  }
  return `${normalized.slice(0, maxLength - suffix.length).trimEnd()}${suffix}`;
}
function appendDiagnosticsToContent(content, rawDiagnostics, maxTotalLength) {
  const overhead = DIAGNOSTICS_SECTION_PREFIX.length + DIAGNOSTICS_SECTION_SUFFIX.length;
  const available = Math.min(
    MAX_DIAGNOSTICS_LENGTH,
    maxTotalLength - content.length - overhead
  );
  if (available <= 0) {
    return content;
  }
  const clean = sanitizeDiagnosticsText(rawDiagnostics, available);
  if (!clean) {
    return content;
  }
  return `${content}${DIAGNOSTICS_SECTION_PREFIX}${clean}${DIAGNOSTICS_SECTION_SUFFIX}`;
}
async function collectDiagnosticsWithTimeout(provider, timeoutMs) {
  if (timeoutMs <= 0) return null;
  let timer = null;
  try {
    const work = Promise.resolve().then(() => provider()).catch(() => null);
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => {
        timer = null;
        resolve(null);
      }, timeoutMs);
    });
    return await Promise.race([work, timeout]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }
}
var FALLBACK_CATEGORIES = [
  { id: "bug", name: "Bug" },
  { id: "feature", name: "Feature" },
  { id: "improvement", name: "Improvement" }
];
function validReporterEmail(email) {
  if (!email || new TextEncoder().encode(email.toLowerCase()).length > 320)
    return false;
  const [local, domain, extra] = email.split("@");
  if (!local || !domain?.includes(".") || extra !== void 0) return false;
  const isAtom = (part) => part.length > 0 && !/[\u0000-\u0020\u007f-\u009f()<>\[\]:;\\,"]/u.test(part);
  if (!local.split(".").every(isAtom)) return false;
  if (domain.startsWith("[") && domain.endsWith("]")) {
    const octets = domain.slice(1, -1).split(".");
    return octets.length === 4 && octets.every(
      (part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255
    );
  }
  return domain.split(".").every(isAtom);
}
function normalizeReporterName(name) {
  return name.replace(/\r\n?|\n/g, " ").replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
}
function redactReporterContacts(diagnostics, email, name, defaults) {
  const defaultName = defaults.defaultReporterName?.trim() ?? "";
  const names = [name, defaultName, normalizeReporterName(defaultName)].filter(
    (value) => Array.from(value).length >= 3
  );
  const candidates = [
    email,
    defaults.defaultReporterEmail?.trim(),
    ...names
  ].filter((value) => !!value);
  if (!candidates.length) return diagnostics;
  const alternatives = [...new Set(candidates)].sort((a, b) => b.length - a.length).map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const contacts = new RegExp(
    "\\[redacted\\]|(?<![\\p{L}\\p{N}_])(?:" + alternatives + ")(?![\\p{L}\\p{N}_])",
    "giu"
  );
  return diagnostics.replace(contacts, "[redacted]");
}
function IntakeContactFields({
  defaultReporterEmail,
  defaultReporterName,
  disabled
}) {
  const [editedEmail, setEditedEmail] = useState6();
  const [editedName, setEditedName] = useState6();
  const email = editedEmail ?? defaultReporterEmail?.replace(/[\r\n]/g, " ") ?? "";
  const name = normalizeReporterName(editedName ?? defaultReporterName ?? "");
  return /* @__PURE__ */ jsxs6(Fragment3, { children: [
    /* @__PURE__ */ jsx8("div", { className: "glink-field", children: /* @__PURE__ */ jsx8(
      "input",
      {
        className: "glink-input",
        name: "reporterName",
        autoComplete: "name",
        "aria-label": "Name (optional)",
        placeholder: "Name (optional)",
        disabled,
        value: Array.from(name).slice(0, 100).join(""),
        onChange: (e) => setEditedName(e.target.value)
      }
    ) }),
    /* @__PURE__ */ jsxs6("div", { className: "glink-field", children: [
      /* @__PURE__ */ jsx8(
        "input",
        {
          className: "glink-input",
          name: "reporterEmail",
          inputMode: "email",
          autoComplete: "email",
          "aria-label": "Email (optional)",
          placeholder: "Email for replies (optional)",
          disabled,
          value: email,
          onChange: (e) => setEditedEmail(e.target.value)
        }
      ),
      email.trim() && /* @__PURE__ */ jsx8("small", { children: validReporterEmail(email.trim()) ? "Check the address. Anyone with access to this inbox can claim the report." : "Invalid email. The report will be sent without it." })
    ] })
  ] });
}
function GlinkReportDialog({
  open,
  onOpenChange,
  defaultCategory = "bug",
  collectMeta,
  diagnosticsProvider,
  diagnosticsTimeoutMs = DEFAULT_DIAGNOSTICS_TIMEOUT_MS,
  defaultIncludeDiagnostics = false,
  defaultReporterEmail,
  defaultReporterName,
  prepareFile,
  maxRawFileBytes,
  onSubmitted,
  theme: themeProp,
  className
}) {
  const {
    theme: providerTheme,
    desktopMode,
    client: { intake }
  } = useGlink();
  const defaults = useGlinkContext();
  const contactDefaults = {
    defaultReporterEmail: defaultReporterEmail ?? defaults.defaultReporterEmail,
    defaultReporterName: defaultReporterName ?? defaults.defaultReporterName
  };
  const [submitted, setSubmitted] = useState6(null);
  const [directCategories, setDirectCategories] = useState6([]);
  const maxContent = intake ? 1e4 : MAX_CONTENT_LENGTH;
  useEffect6(() => {
    if (!open || !intake) return;
    const controller = new AbortController();
    void intake.getCategories(controller.signal).then(({ categories: categories2 }) => {
      if (!controller.signal.aborted && categories2)
        setDirectCategories(categories2);
    }).catch(() => {
    });
    return () => controller.abort();
  }, [intake, open]);
  const {
    status,
    loading: statusLoading,
    error: statusError,
    refresh: refreshStatus
  } = useGlinkStatus();
  const { createRequest, submitting } = useGlinkRequests();
  const {
    glinkAccount,
    reportingEmail,
    emailVerified,
    emailProof,
    needsDesktopAuth,
    checkEmailProofExpiry,
    startVerify,
    confirmVerify
  } = useGlinkAccount();
  const {
    uploads,
    uploading,
    flush,
    error: uploadError,
    uploadFiles,
    removeUpload,
    clearUploads,
    flushing
  } = useComposerUploads({ prepareFile, maxRawFileBytes });
  const resolvedTheme = themeProp ?? providerTheme;
  const categories = useMemo2(
    () => intake ? directCategories : status?.categories && status.categories.length > 0 ? status.categories : FALLBACK_CATEGORIES,
    [intake, status?.categories, directCategories]
  );
  const usingRealCategories = categories !== FALLBACK_CATEGORIES;
  const [categoryId, setCategoryId] = useState6(
    () => resolveCategoryId(categories, defaultCategory)
  );
  const [title, setTitle] = useState6("");
  const [content, setContent] = useState6("");
  const [includeDiagnostics, setIncludeDiagnostics] = useState6(
    defaultIncludeDiagnostics
  );
  const [collectingDiagnostics, setCollectingDiagnostics] = useState6(false);
  const [error, setError] = useState6(null);
  const [challengeId, setChallengeId] = useState6(null);
  const [otpCode, setOtpCode] = useState6("");
  const [sendingCode, setSendingCode] = useState6(false);
  const [verifyingCode, setVerifyingCode] = useState6(false);
  const [resendCooldown, setResendCooldown] = useState6(0);
  const [verifyError, setVerifyError] = useState6(null);
  const dragDepth = useRef5(0);
  const [dragging, setDragging] = useState6(false);
  const dialogRef = useRef5(null);
  const titleInputRef = useRef5(null);
  const mountedRef = useRef5(true);
  const wasOpenRef = useRef5(false);
  const dialogGenRef = useRef5(0);
  const prevCategoriesRef = useRef5(categories);
  const categoriesRef = useRef5(categories);
  const defaultCategoryRef = useRef5(defaultCategory);
  const defaultIncludeDiagnosticsRef = useRef5(defaultIncludeDiagnostics);
  const clearUploadsRef = useRef5(clearUploads);
  const checkEmailProofExpiryRef = useRef5(checkEmailProofExpiry);
  categoriesRef.current = categories;
  defaultCategoryRef.current = defaultCategory;
  defaultIncludeDiagnosticsRef.current = defaultIncludeDiagnostics;
  clearUploadsRef.current = clearUploads;
  checkEmailProofExpiryRef.current = checkEmailProofExpiry;
  useEffect6(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      dialogGenRef.current++;
    };
  }, []);
  const showDesktopAuth = desktopMode && needsDesktopAuth;
  const needsVerification = !intake && !showDesktopAuth && Boolean(status && !emailVerified && !glinkAccount);
  const authBlocked = showDesktopAuth || needsVerification;
  const busy = submitting || collectingDiagnostics || flushing;
  useDialogFocus(open, dialogRef, {
    trapFocus: true,
    initialFocusRef: titleInputRef
  });
  useEffect6(() => {
    if (!open) {
      if (wasOpenRef.current) {
        dragDepth.current = 0;
        setDragging(false);
        wasOpenRef.current = false;
        dialogGenRef.current++;
        clearUploadsRef.current();
        setSubmitted(null);
        setChallengeId(null);
        setOtpCode("");
        setResendCooldown(0);
        setVerifyError(null);
        setError(null);
        setIncludeDiagnostics(defaultIncludeDiagnosticsRef.current);
        setCollectingDiagnostics(false);
      }
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      dialogGenRef.current++;
      checkEmailProofExpiryRef.current();
      setCategoryId(
        resolveCategoryId(categoriesRef.current, defaultCategoryRef.current)
      );
      setIncludeDiagnostics(defaultIncludeDiagnosticsRef.current);
      setError(null);
      setVerifyError(null);
    }
  }, [open]);
  useEffect6(() => {
    const prevCats = prevCategoriesRef.current;
    prevCategoriesRef.current = categories;
    if (!open) return;
    setCategoryId((currentId) => {
      if (currentId && categories.some((c) => c.id === currentId)) {
        return currentId;
      }
      const prevSelected = prevCats.find((c) => c.id === currentId);
      return resolveCategoryId(
        categories,
        prevSelected?.name ?? defaultCategory
      );
    });
  }, [open, categories, defaultCategory]);
  useEffect6(() => {
    if (open && desktopMode && !status && !statusLoading && !statusError) {
      void refreshStatus().catch(() => {
      });
    }
  }, [open, desktopMode, status, statusLoading, statusError, refreshStatus]);
  useEffect6(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => prev <= 1 ? 0 : prev - 1);
    }, 1e3);
    return () => clearInterval(timer);
  }, [resendCooldown]);
  useEffect6(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);
  if (!open) return null;
  const handleSendCode = async () => {
    const gen = dialogGenRef.current;
    setSendingCode(true);
    setVerifyError(null);
    try {
      const res = await startVerify();
      if (dialogGenRef.current !== gen || !mountedRef.current) return;
      setChallengeId(res.challengeId);
      setResendCooldown(res.resendAfterSeconds || 60);
    } catch (err) {
      if (dialogGenRef.current !== gen || !mountedRef.current) return;
      setVerifyError(
        err instanceof Error ? err.message : "Failed to send verification code."
      );
    } finally {
      if (dialogGenRef.current === gen && mountedRef.current) {
        setSendingCode(false);
      }
    }
  };
  const handleVerifyCode = async () => {
    if (!challengeId || otpCode.length !== 6) return;
    const gen = dialogGenRef.current;
    setVerifyingCode(true);
    setVerifyError(null);
    try {
      await confirmVerify(challengeId, otpCode);
      if (dialogGenRef.current !== gen || !mountedRef.current) return;
      setChallengeId(null);
      setOtpCode("");
    } catch (err) {
      if (dialogGenRef.current !== gen || !mountedRef.current) return;
      setVerifyError(
        err instanceof Error ? err.message : "Invalid verification code."
      );
    } finally {
      if (dialogGenRef.current === gen && mountedRef.current) {
        setVerifyingCode(false);
      }
    }
  };
  const canAttach = !authBlocked && !busy && !submitted;
  const hasFiles = (e) => e.dataTransfer.types?.includes("Files") || e.dataTransfer.files?.length || Array.from(e.dataTransfer.items ?? []).some((item) => item.kind === "file");
  const handlePaste = (e) => {
    if (canAttach) pasteMedia(e, uploadFiles);
  };
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (checkEmailProofExpiry()) return;
    if (authBlocked || busy || uploading) return;
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle) {
      setError("Title is required.");
      return;
    }
    if (!trimmedContent) {
      setError("Details are required.");
      return;
    }
    if (trimmedContent.length > maxContent) {
      setError(
        `Details must be ${maxContent.toLocaleString()} characters or fewer.`
      );
      return;
    }
    const submitGen = dialogGenRef.current;
    const capturedCategoryId = usingRealCategories ? categoryId : void 0;
    const capturedEmailProof = emailProof ?? void 0;
    const fields = intake ? new FormData(e.currentTarget) : null;
    const email = fields?.get("reporterEmail")?.toString().trim() ?? "";
    const name = normalizeReporterName(
      fields?.get("reporterName")?.toString() ?? ""
    ).trim();
    setError(null);
    let finalContent = trimmedContent;
    if (diagnosticsProvider && includeDiagnostics) {
      setCollectingDiagnostics(true);
      try {
        const rawDiagnostics = await collectDiagnosticsWithTimeout(
          diagnosticsProvider,
          diagnosticsTimeoutMs
        );
        if (dialogGenRef.current !== submitGen || !mountedRef.current) {
          return;
        }
        if (typeof rawDiagnostics === "string" && rawDiagnostics.trim()) {
          finalContent = appendDiagnosticsToContent(
            trimmedContent,
            intake ? redactReporterContacts(
              rawDiagnostics,
              email,
              name,
              contactDefaults
            ) : rawDiagnostics,
            maxContent
          );
        }
      } finally {
        if (dialogGenRef.current === submitGen && mountedRef.current) {
          setCollectingDiagnostics(false);
        }
      }
    }
    if (dialogGenRef.current !== submitGen || !mountedRef.current) {
      return;
    }
    let created;
    try {
      const collected = collectMeta?.();
      const meta = intake ? sanitizeIntakeMeta(collected) : collected;
      const ids = await flush();
      if (dialogGenRef.current !== submitGen || !mountedRef.current) return;
      created = await createRequest({
        title: trimmedTitle,
        content: finalContent,
        categoryId: capturedCategoryId,
        imageIds: ids.length ? ids : void 0,
        ...validReporterEmail(email) ? { reporterEmail: email } : {},
        ...name ? { reporterName: name } : {},
        meta,
        emailProof: capturedEmailProof
      });
    } catch (err) {
      if (dialogGenRef.current === submitGen && mountedRef.current) {
        setError(
          err instanceof Error ? err.message : "Failed to submit request."
        );
      }
      return;
    }
    const sameDialogOpening = dialogGenRef.current === submitGen && mountedRef.current;
    if (sameDialogOpening) {
      setTitle("");
      setContent("");
      clearUploads();
      if (intake && created.claimUrl && created.claimExpiresAt) {
        setSubmitted({
          id: created.id,
          claimUrl: created.claimUrl,
          claimExpiresAt: created.claimExpiresAt
        });
      }
    }
    if (onSubmitted) {
      try {
        onSubmitted(created);
      } catch (cbErr) {
        if (typeof console !== "undefined" && typeof console.error === "function") {
          console.error("[glink] onSubmitted callback threw:", cbErr);
        }
      }
    }
    if (sameDialogOpening && !intake) {
      try {
        onOpenChange(false);
      } catch (cbErr) {
        if (typeof console !== "undefined" && typeof console.error === "function") {
          console.error("[glink] onOpenChange callback threw:", cbErr);
        }
      }
    }
  };
  return /* @__PURE__ */ jsx8(
    "div",
    {
      className: "glink-overlay",
      "data-glink-theme": resolvedTheme,
      onClick: (e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      },
      children: /* @__PURE__ */ jsxs6(
        "div",
        {
          ref: dialogRef,
          tabIndex: -1,
          className: cn("glink-dialog glink-report-dialog", className),
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "New report",
          onPaste: handlePaste,
          onDragEnter: (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            if (canAttach && ++dragDepth.current === 1) setDragging(true);
          },
          onDragOver: (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = canAttach ? "copy" : "none";
          },
          onDragLeave: () => {
            if (dragDepth.current && --dragDepth.current === 0)
              setDragging(false);
          },
          onDrop: (e) => {
            dragDepth.current = 0;
            setDragging(false);
            if (e.defaultPrevented || !hasFiles(e)) return;
            e.preventDefault();
            if (canAttach) void uploadFiles(e.dataTransfer.files);
          },
          children: [
            dragging && canAttach && /* @__PURE__ */ jsx8("div", { className: "glink-drop-overlay", children: "Drop images or videos to attach" }),
            submitted ? /* @__PURE__ */ jsxs6("div", { className: "glink-dialog-body", role: "status", children: [
              /* @__PURE__ */ jsx8("strong", { children: "Report sent" }),
              /* @__PURE__ */ jsx8(ClaimLink, { id: submitted.id, initial: submitted }),
              /* @__PURE__ */ jsx8(
                "button",
                {
                  type: "button",
                  autoFocus: true,
                  className: "glink-btn glink-btn-primary",
                  onClick: () => onOpenChange(false),
                  children: "Done"
                }
              )
            ] }) : /* @__PURE__ */ jsxs6(Fragment3, { children: [
              /* @__PURE__ */ jsxs6("div", { className: "glink-dialog-header", children: [
                categories.length > 0 ? /* @__PURE__ */ jsx8(
                  "div",
                  {
                    className: "glink-segmented",
                    role: "radiogroup",
                    "aria-label": "Category",
                    children: categories.map((cat) => {
                      const active = categoryId === cat.id;
                      return /* @__PURE__ */ jsx8(
                        "button",
                        {
                          type: "button",
                          role: "radio",
                          "aria-checked": active,
                          disabled: busy,
                          className: cn(
                            "glink-segmented-btn",
                            active && "glink-segmented-btn-active"
                          ),
                          onClick: () => {
                            if (!busy) setCategoryId(cat.id);
                          },
                          children: cat.name
                        },
                        cat.id
                      );
                    })
                  }
                ) : /* @__PURE__ */ jsx8("strong", { children: "New report" }),
                /* @__PURE__ */ jsx8(
                  "button",
                  {
                    type: "button",
                    className: "glink-icon-btn",
                    onClick: () => onOpenChange(false),
                    "aria-label": "Close",
                    children: /* @__PURE__ */ jsx8(XIcon, { size: 15 })
                  }
                )
              ] }),
              /* @__PURE__ */ jsxs6("form", { onSubmit: handleSubmit, children: [
                /* @__PURE__ */ jsxs6("div", { className: "glink-dialog-body", children: [
                  showDesktopAuth && /* @__PURE__ */ jsx8(
                    GlinkDesktopAuthPanel,
                    {
                      initialEmail: reportingEmail ?? "",
                      onAuthenticated: () => {
                        setError(null);
                      }
                    }
                  ),
                  needsVerification && /* @__PURE__ */ jsxs6(
                    "div",
                    {
                      className: "glink-verify-box",
                      "data-testid": "glink-verify-step",
                      children: [
                        /* @__PURE__ */ jsxs6("div", { className: "glink-verify-row", children: [
                          /* @__PURE__ */ jsxs6("span", { className: "glink-verify-label", children: [
                            "Verify ",
                            reportingEmail ?? "email"
                          ] }),
                          /* @__PURE__ */ jsx8(
                            "button",
                            {
                              type: "button",
                              className: "glink-btn glink-btn-secondary glink-btn-xs",
                              onClick: handleSendCode,
                              disabled: sendingCode || resendCooldown > 0,
                              children: sendingCode ? "Sending\u2026" : resendCooldown > 0 ? `Resend (${resendCooldown}s)` : challengeId ? "Resend code" : "Send code"
                            }
                          )
                        ] }),
                        challengeId && /* @__PURE__ */ jsxs6("div", { className: "glink-verify-input-row", children: [
                          /* @__PURE__ */ jsx8(
                            "input",
                            {
                              type: "text",
                              inputMode: "numeric",
                              autoComplete: "one-time-code",
                              autoFocus: true,
                              maxLength: 6,
                              placeholder: "6-digit code",
                              "aria-label": "Verification code",
                              className: "glink-input glink-otp-input",
                              value: otpCode,
                              onChange: (e) => setOtpCode(
                                e.target.value.replace(/\D/g, "").slice(0, 6)
                              )
                            }
                          ),
                          /* @__PURE__ */ jsx8(
                            "button",
                            {
                              type: "button",
                              className: "glink-btn glink-btn-primary glink-btn-xs",
                              onClick: handleVerifyCode,
                              disabled: otpCode.length !== 6 || verifyingCode,
                              children: verifyingCode ? "Verifying\u2026" : "Verify"
                            }
                          )
                        ] }),
                        verifyError && /* @__PURE__ */ jsx8("div", { className: "glink-field-error", role: "alert", children: verifyError })
                      ]
                    }
                  ),
                  /* @__PURE__ */ jsxs6("div", { className: "glink-field", children: [
                    /* @__PURE__ */ jsx8("label", { className: "glink-sr-only", htmlFor: "glink-report-title", children: "Title" }),
                    /* @__PURE__ */ jsx8(
                      "input",
                      {
                        ref: titleInputRef,
                        id: "glink-report-title",
                        type: "text",
                        className: "glink-input glink-title-input",
                        maxLength: intake ? 200 : void 0,
                        placeholder: "Summary",
                        value: title,
                        onChange: (e) => setTitle(e.target.value),
                        disabled: busy,
                        required: true
                      }
                    )
                  ] }),
                  /* @__PURE__ */ jsxs6("div", { className: "glink-field", children: [
                    /* @__PURE__ */ jsx8(
                      "label",
                      {
                        className: "glink-sr-only",
                        htmlFor: "glink-report-content",
                        children: "Description"
                      }
                    ),
                    /* @__PURE__ */ jsx8(
                      "textarea",
                      {
                        id: "glink-report-content",
                        className: "glink-textarea",
                        maxLength: intake ? maxContent : void 0,
                        rows: 4,
                        placeholder: "Details (paste screenshot anytime)",
                        value: content,
                        onChange: (e) => setContent(e.target.value),
                        disabled: busy,
                        required: true
                      }
                    )
                  ] }),
                  intake && /* @__PURE__ */ jsx8(IntakeContactFields, { ...contactDefaults, disabled: busy }),
                  /* @__PURE__ */ jsx8(
                    GlinkAttachmentPicker,
                    {
                      intake: Boolean(intake),
                      prepareFile,
                      maxRawFileBytes,
                      uploads,
                      onAddFiles: (files) => void uploadFiles(files),
                      onRemove: removeUpload,
                      disabled: busy || authBlocked
                    }
                  ),
                  diagnosticsProvider && /* @__PURE__ */ jsxs6("label", { className: "glink-diagnostics-toggle", children: [
                    /* @__PURE__ */ jsx8(
                      "input",
                      {
                        type: "checkbox",
                        checked: includeDiagnostics,
                        onChange: (e) => setIncludeDiagnostics(e.target.checked),
                        disabled: busy || authBlocked
                      }
                    ),
                    /* @__PURE__ */ jsx8("span", { children: "Include diagnostics" })
                  ] }),
                  (error || uploadError) && /* @__PURE__ */ jsx8("div", { className: "glink-alert glink-alert-error", role: "alert", children: error ?? uploadError })
                ] }),
                /* @__PURE__ */ jsxs6("div", { className: "glink-dialog-footer", children: [
                  /* @__PURE__ */ jsx8("div", { className: "glink-footer-meta", children: glinkAccount ? `@${glinkAccount.username ?? glinkAccount.email}` : reportingEmail ?? "" }),
                  /* @__PURE__ */ jsxs6("div", { className: "glink-footer-actions", children: [
                    /* @__PURE__ */ jsx8(
                      "button",
                      {
                        type: "button",
                        className: "glink-btn glink-btn-secondary",
                        onClick: () => onOpenChange(false),
                        children: "Cancel"
                      }
                    ),
                    /* @__PURE__ */ jsx8(
                      "button",
                      {
                        type: "submit",
                        className: "glink-btn glink-btn-primary",
                        disabled: authBlocked || busy || uploading || !title.trim() || !content.trim(),
                        children: collectingDiagnostics ? "Collecting diagnostics\u2026" : submitting ? "Submitting\u2026" : uploading && !uploads.some((item) => item.status === "preparing") ? "Uploading\u2026" : "Submit"
                      }
                    )
                  ] })
                ] })
              ] })
            ] })
          ]
        }
      )
    }
  );
}

// src/react/GlinkThreadView.tsx
import {
  useEffect as useEffect7,
  useMemo as useMemo3,
  useRef as useRef6,
  useState as useState7
} from "react";
import { Fragment as Fragment4, jsx as jsx9, jsxs as jsxs7 } from "react/jsx-runtime";
function AttachmentGrid({
  images,
  openExternalUrl
}) {
  const safeImages = (images ?? []).filter(
    (att) => att.requiresAuth || isSafeMediaOrLinkUrl(att.url)
  );
  if (safeImages.length === 0) return null;
  return /* @__PURE__ */ jsx9("div", { className: "glink-media-grid", children: safeImages.map(
    (att) => att.requiresAuth ? /* @__PURE__ */ jsx9(PrivateMedia, { attachment: att }, att.id) : isGlinkVideoMime(att.mimeType) ? /* @__PURE__ */ jsx9(
      "video",
      {
        src: att.url,
        controls: true,
        playsInline: true,
        preload: "metadata",
        className: "glink-media-video"
      },
      att.id
    ) : /* @__PURE__ */ jsx9(
      "a",
      {
        href: att.url,
        target: "_blank",
        rel: "noopener noreferrer",
        referrerPolicy: "no-referrer",
        className: "glink-media-link",
        onClick: openExternalUrl && isAllowedRemoteUrl(att.url) ? (e) => {
          e.preventDefault();
          void Promise.resolve(openExternalUrl(att.url)).catch(
            () => {
            }
          );
        } : void 0,
        children: /* @__PURE__ */ jsx9(
          "img",
          {
            src: att.url,
            alt: att.fileName ?? "Attachment",
            referrerPolicy: "no-referrer",
            className: "glink-media-img",
            loading: "lazy"
          }
        )
      },
      att.id
    )
  ) });
}
function GlinkThreadView(props) {
  return /* @__PURE__ */ jsx9(GlinkThreadViewInner, { ...props }, props.requestId);
}
function GlinkThreadViewInner({
  requestId,
  prepareFile,
  maxRawFileBytes,
  onBack,
  className
}) {
  const {
    openExternalUrl,
    client: { intake }
  } = useGlink();
  const {
    thread,
    loading,
    submitting,
    error,
    addComment,
    close,
    reopen,
    markRead,
    markUnread
  } = useGlinkThread(requestId);
  const {
    uploads,
    uploading,
    flush,
    error: uploadError,
    uploadFiles,
    removeUpload,
    clearUploads,
    flushing
  } = useComposerUploads({ prepareFile, maxRawFileBytes });
  const [replyText, setReplyText] = useState7("");
  const [actionError, setActionError] = useState7(null);
  const [togglingState, setTogglingState] = useState7(false);
  const mountedRef = useRef6(true);
  useEffect7(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const timeline = useMemo3(() => {
    if (!thread) return [];
    const items = [
      ...thread.events.map((ev) => ({
        kind: "event",
        id: ev.id,
        createdAt: ev.createdAt,
        event: ev.event,
        byOwner: ev.byOwner
      })),
      ...thread.comments.map((cmt) => ({
        kind: "comment",
        id: cmt.id,
        createdAt: cmt.createdAt,
        text: cmt.text,
        authorKind: cmt.author.kind,
        authorName: cmt.author.kind === "owner" ? cmt.author.name || "Team" : cmt.author.name || "You",
        images: cmt.images
      }))
    ];
    items.sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    return items;
  }, [thread]);
  const handlePaste = (e) => {
    if (!submitting && !flushing) pasteMedia(e, uploadFiles);
  };
  const submitReply = async () => {
    const trimmed = replyText.trim();
    if (!trimmed || submitting || uploading) return;
    setActionError(null);
    try {
      const ids = await flush();
      await addComment({
        text: trimmed,
        imageIds: ids.length > 0 ? ids : void 0
      });
      if (!mountedRef.current) return;
      setReplyText("");
      clearUploads();
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(
        err instanceof Error ? err.message : "Failed to send reply."
      );
    }
  };
  const handleSubmit = (e) => {
    e.preventDefault();
    void submitReply();
  };
  const handleKeyDown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void submitReply();
    }
  };
  const handleToggleClosed = async () => {
    if (!thread || togglingState) return;
    setTogglingState(true);
    setActionError(null);
    try {
      if (thread.closed) {
        await reopen();
      } else {
        await close();
      }
    } catch (err) {
      if (mountedRef.current) {
        setActionError(
          err instanceof Error ? err.message : "Failed to update request."
        );
      }
    } finally {
      if (mountedRef.current) {
        setTogglingState(false);
      }
    }
  };
  const handleToggleRead = async () => {
    if (!thread) return;
    setActionError(null);
    try {
      if (thread.unread) {
        await markRead();
      } else {
        await markUnread();
      }
    } catch (err) {
      if (mountedRef.current) {
        setActionError(
          err instanceof Error ? err.message : "Failed to update read state."
        );
      }
    }
  };
  if (loading && !thread) {
    return /* @__PURE__ */ jsxs7("div", { className: cn("glink-thread", className), children: [
      /* @__PURE__ */ jsx9("div", { className: "glink-thread-toolbar", children: onBack && /* @__PURE__ */ jsxs7(
        "button",
        {
          type: "button",
          className: "glink-btn glink-btn-ghost glink-btn-xs",
          onClick: onBack,
          children: [
            /* @__PURE__ */ jsx9(ArrowLeftIcon, { size: 14 }),
            "Back"
          ]
        }
      ) }),
      /* @__PURE__ */ jsx9("div", { className: "glink-empty", children: "Loading thread\u2026" })
    ] });
  }
  if (error && !thread) {
    return /* @__PURE__ */ jsxs7("div", { className: cn("glink-thread", className), children: [
      /* @__PURE__ */ jsx9("div", { className: "glink-thread-toolbar", children: onBack && /* @__PURE__ */ jsxs7(
        "button",
        {
          type: "button",
          className: "glink-btn glink-btn-ghost glink-btn-xs",
          onClick: onBack,
          children: [
            /* @__PURE__ */ jsx9(ArrowLeftIcon, { size: 14 }),
            "Back"
          ]
        }
      ) }),
      /* @__PURE__ */ jsx9("div", { className: "glink-alert glink-alert-error", children: error.message })
    ] });
  }
  if (!thread) return null;
  return /* @__PURE__ */ jsxs7("div", { className: cn("glink-thread", className), children: [
    /* @__PURE__ */ jsxs7("div", { className: "glink-thread-toolbar", children: [
      /* @__PURE__ */ jsxs7("div", { className: "glink-thread-toolbar-left", children: [
        onBack && /* @__PURE__ */ jsxs7(
          "button",
          {
            type: "button",
            className: "glink-btn glink-btn-ghost glink-btn-xs",
            onClick: onBack,
            children: [
              /* @__PURE__ */ jsx9(ArrowLeftIcon, { size: 14 }),
              "Back"
            ]
          }
        ),
        /* @__PURE__ */ jsxs7("span", { className: "glink-status-badge", children: [
          /* @__PURE__ */ jsx9(
            "span",
            {
              className: "glink-status-dot",
              style: thread.statusColor ? { backgroundColor: thread.statusColor } : void 0
            }
          ),
          thread.statusLabel
        ] })
      ] }),
      !intake && /* @__PURE__ */ jsxs7("div", { className: "glink-thread-toolbar-right", children: [
        /* @__PURE__ */ jsxs7(
          "button",
          {
            type: "button",
            className: "glink-btn glink-btn-ghost glink-btn-xs",
            onClick: handleToggleRead,
            children: [
              /* @__PURE__ */ jsx9(CheckIcon, { size: 13 }),
              thread.unread ? "Mark read" : "Mark unread"
            ]
          }
        ),
        /* @__PURE__ */ jsx9(
          "button",
          {
            type: "button",
            className: "glink-btn glink-btn-secondary glink-btn-xs",
            onClick: handleToggleClosed,
            disabled: togglingState,
            children: thread.closed ? /* @__PURE__ */ jsxs7(Fragment4, { children: [
              /* @__PURE__ */ jsx9(RotateCcwIcon, { size: 12 }),
              "Reopen"
            ] }) : "Close"
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs7("div", { className: "glink-thread-scroll", children: [
      intake && !thread.claimed && /* @__PURE__ */ jsx9(ClaimLink, { id: thread.id }),
      /* @__PURE__ */ jsxs7("div", { className: "glink-thread-op", children: [
        /* @__PURE__ */ jsx9("h3", { className: "glink-thread-title", children: thread.title }),
        /* @__PURE__ */ jsxs7("div", { className: "glink-thread-meta", children: [
          thread.category && /* @__PURE__ */ jsx9("span", { className: "glink-pill glink-pill-muted", children: thread.category.name }),
          /* @__PURE__ */ jsx9(RelativeDate, { iso: thread.createdAt })
        ] }),
        thread.content && /* @__PURE__ */ jsx9("p", { className: "glink-thread-content", children: thread.content }),
        /* @__PURE__ */ jsx9(
          AttachmentGrid,
          {
            images: thread.images,
            openExternalUrl
          }
        )
      ] }),
      timeline.length > 0 && /* @__PURE__ */ jsx9("div", { className: "glink-thread-timeline", children: timeline.map(
        (item) => item.kind === "event" ? /* @__PURE__ */ jsxs7("div", { className: "glink-thread-event", children: [
          /* @__PURE__ */ jsx9("span", { className: "glink-thread-event-label", children: item.event }),
          /* @__PURE__ */ jsx9(
            RelativeDate,
            {
              className: "glink-thread-event-time",
              iso: item.createdAt
            }
          )
        ] }, item.id) : /* @__PURE__ */ jsxs7(
          "div",
          {
            className: cn(
              "glink-comment",
              item.authorKind === "owner" && "glink-comment-owner"
            ),
            children: [
              /* @__PURE__ */ jsxs7("div", { className: "glink-comment-header", children: [
                /* @__PURE__ */ jsx9("span", { className: "glink-comment-author", children: item.authorName }),
                item.authorKind === "owner" && /* @__PURE__ */ jsx9("span", { className: "glink-pill glink-pill-accent", children: "Owner" }),
                /* @__PURE__ */ jsx9(
                  RelativeDate,
                  {
                    className: "glink-comment-time",
                    iso: item.createdAt
                  }
                )
              ] }),
              /* @__PURE__ */ jsx9("p", { className: "glink-comment-text", children: item.text }),
              /* @__PURE__ */ jsx9(
                AttachmentGrid,
                {
                  images: item.images,
                  openExternalUrl
                }
              )
            ]
          },
          item.id
        )
      ) })
    ] }),
    (actionError || uploadError) && /* @__PURE__ */ jsx9("div", { className: "glink-alert glink-alert-error", role: "alert", children: actionError ?? uploadError }),
    thread.locked ? /* @__PURE__ */ jsx9("div", { className: "glink-empty", children: "Replies are locked." }) : /* @__PURE__ */ jsxs7("form", { className: "glink-reply-form", onSubmit: handleSubmit, children: [
      /* @__PURE__ */ jsx9(
        "textarea",
        {
          className: "glink-textarea glink-reply-input",
          maxLength: intake ? 4e3 : void 0,
          rows: 2,
          placeholder: "Write a reply\u2026",
          value: replyText,
          onChange: (e) => setReplyText(e.target.value),
          onPaste: handlePaste,
          onKeyDown: handleKeyDown,
          disabled: submitting || flushing
        }
      ),
      /* @__PURE__ */ jsxs7("div", { className: "glink-reply-actions", children: [
        /* @__PURE__ */ jsx9(
          GlinkAttachmentPicker,
          {
            intake: Boolean(intake),
            prepareFile,
            maxRawFileBytes,
            uploads,
            onAddFiles: (files) => void uploadFiles(files),
            onRemove: removeUpload,
            disabled: submitting || flushing,
            compact: true
          }
        ),
        /* @__PURE__ */ jsxs7(
          "button",
          {
            type: "submit",
            className: "glink-btn glink-btn-primary glink-btn-xs",
            disabled: !replyText.trim() || submitting || uploading,
            children: [
              /* @__PURE__ */ jsx9(SendIcon, { size: 12 }),
              submitting ? "Sending\u2026" : "Reply"
            ]
          }
        )
      ] })
    ] })
  ] });
}

// src/react/RequestList.tsx
import { jsx as jsx10, jsxs as jsxs8 } from "react/jsx-runtime";
function RequestList({
  requests,
  onSelect,
  showReadButton = false,
  showZeroComments = false
}) {
  const { markRead: markRequestRead, markUnread: markRequestUnread } = useGlinkRequests();
  return /* @__PURE__ */ jsx10("ul", { className: "glink-request-list", children: requests.map((req) => /* @__PURE__ */ jsxs8(
    "li",
    {
      className: cn(
        "glink-request-row",
        req.unread && "glink-request-row-unread"
      ),
      children: [
        /* @__PURE__ */ jsxs8(
          "div",
          {
            role: "button",
            tabIndex: 0,
            className: "glink-request-main",
            onClick: () => onSelect(req.id),
            onKeyDown: (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(req.id);
              }
            },
            children: [
              /* @__PURE__ */ jsxs8("div", { className: "glink-request-top", children: [
                /* @__PURE__ */ jsx10("span", { className: "glink-request-title", children: req.title }),
                req.unread && /* @__PURE__ */ jsx10(
                  "span",
                  {
                    className: "glink-unread-dot",
                    "aria-label": formatUnreadReason(req.unreadReason)
                  }
                )
              ] }),
              /* @__PURE__ */ jsxs8("div", { className: "glink-request-meta", children: [
                /* @__PURE__ */ jsxs8("span", { className: "glink-status-badge", children: [
                  /* @__PURE__ */ jsx10(
                    "span",
                    {
                      className: "glink-status-dot",
                      style: req.statusColor ? { backgroundColor: req.statusColor } : void 0
                    }
                  ),
                  req.statusLabel
                ] }),
                req.category && /* @__PURE__ */ jsx10("span", { className: "glink-pill glink-pill-muted", children: req.category.name }),
                (req.commentCount > 0 || showZeroComments) && /* @__PURE__ */ jsxs8("span", { className: "glink-meta-inline", children: [
                  /* @__PURE__ */ jsx10(MessageSquareIcon, { size: 11 }),
                  req.commentCount
                ] }),
                /* @__PURE__ */ jsx10(RelativeDate, { className: "glink-date", iso: req.updatedAt })
              ] })
            ]
          }
        ),
        showReadButton && /* @__PURE__ */ jsx10(
          "button",
          {
            type: "button",
            className: "glink-icon-btn glink-request-read-btn",
            title: req.unread ? "Mark read" : "Mark unread",
            "aria-label": req.unread ? `Mark ${req.title} read` : `Mark ${req.title} unread`,
            onClick: (e) => {
              e.stopPropagation();
              if (req.unread) {
                void markRequestRead(req.id).catch(() => {
                });
              } else {
                void markRequestUnread(req.id).catch(() => {
                });
              }
            },
            children: /* @__PURE__ */ jsx10(CheckIcon, { size: 13 })
          }
        )
      ]
    },
    req.id
  )) });
}

// src/react/GlinkNotificationBell.tsx
import { Fragment as Fragment5, jsx as jsx11, jsxs as jsxs9 } from "react/jsx-runtime";
var MOBILE_SHEET_BREAKPOINT = 640;
var DEFAULT_SIDE_OFFSET = 12;
var DEFAULT_COLLISION_PADDING = 16;
var useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect8;
function getIsNarrowViewport() {
  return typeof window !== "undefined" && window.innerWidth < MOBILE_SHEET_BREAKPOINT;
}
function buildUnreadAriaLabel(base, totalUnread, unreadChangelogs, unreadRequests) {
  if (totalUnread <= 0) return base;
  const parts = [];
  if (unreadChangelogs > 0) {
    parts.push(
      `${unreadChangelogs} unread ${unreadChangelogs === 1 ? "update" : "updates"}`
    );
  }
  if (unreadRequests > 0) {
    parts.push(
      `${unreadRequests} unread ${unreadRequests === 1 ? "request" : "requests"}`
    );
  }
  if (parts.length === 0) {
    return `${base}, ${totalUnread} unread`;
  }
  return `${base}, ${parts.join(", ")}`;
}
function computePortaledPopoverPosition(triggerRect, popoverRect, placement, sideOffset, collisionPadding) {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  const popWidth = popoverRect.width > 0 ? popoverRect.width : Math.min(380, Math.max(200, vw - collisionPadding * 2));
  const popHeight = popoverRect.height > 0 ? popoverRect.height : Math.min(560, Math.max(200, vh - collisionPadding * 2));
  const [rawSide, alignment] = placement.split("-");
  let side = rawSide;
  if (side === "right" && triggerRect.right + sideOffset + popWidth > vw - collisionPadding && triggerRect.left - sideOffset - popWidth >= collisionPadding) {
    side = "left";
  } else if (side === "left" && triggerRect.left - sideOffset - popWidth < collisionPadding && triggerRect.right + sideOffset + popWidth <= vw - collisionPadding) {
    side = "right";
  } else if (side === "bottom" && triggerRect.bottom + sideOffset + popHeight > vh - collisionPadding && triggerRect.top - sideOffset - popHeight >= collisionPadding) {
    side = "top";
  } else if (side === "top" && triggerRect.top - sideOffset - popHeight < collisionPadding && triggerRect.bottom + sideOffset + popHeight <= vh - collisionPadding) {
    side = "bottom";
  }
  let top = collisionPadding;
  let left = collisionPadding;
  if (side === "bottom") {
    top = triggerRect.bottom + sideOffset;
    left = alignment === "start" ? triggerRect.left : triggerRect.right - popWidth;
  } else if (side === "top") {
    top = triggerRect.top - sideOffset - popHeight;
    left = alignment === "start" ? triggerRect.left : triggerRect.right - popWidth;
  } else if (side === "right") {
    left = triggerRect.right + sideOffset;
    top = alignment === "start" ? triggerRect.top : triggerRect.bottom - popHeight;
  } else {
    left = triggerRect.left - sideOffset - popWidth;
    top = alignment === "start" ? triggerRect.top : triggerRect.bottom - popHeight;
  }
  const maxLeft = Math.max(collisionPadding, vw - collisionPadding - popWidth);
  const maxTop = Math.max(collisionPadding, vh - collisionPadding - popHeight);
  return {
    left: Math.round(Math.min(Math.max(left, collisionPadding), maxLeft)),
    top: Math.round(Math.min(Math.max(top, collisionPadding), maxTop))
  };
}
function GlinkUpdatesSurface({
  variant,
  requestsHelpText,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  defaultTab,
  activeTab: controlledTab,
  onTabChange,
  onOpenReport,
  collectMeta,
  diagnosticsProvider,
  defaultIncludeDiagnostics,
  defaultReporterEmail,
  prepareFile,
  maxRawFileBytes,
  defaultReporterName,
  align = "right",
  theme: themeProp,
  className,
  buttonClassName,
  popoverClassName,
  icon,
  label,
  ariaLabel,
  badge,
  placement,
  presentation,
  sideOffset = DEFAULT_SIDE_OFFSET,
  collisionPadding = DEFAULT_COLLISION_PADDING,
  portalContainer,
  renderTrigger
}) {
  const isUpdates = variant === "updates";
  const hasLabel = label !== void 0 && label !== null && label !== false;
  const {
    store,
    client: { intake },
    theme: providerTheme,
    autoFetch,
    desktopMode,
    openExternalUrl
  } = useGlink();
  const {
    status,
    loading: statusLoading,
    error: statusError,
    refresh: refreshStatus
  } = useGlinkStatus();
  const { totalUnread, unreadChangelogs, unreadRequests, badgeText } = useGlinkBell();
  const {
    changelogs,
    digest,
    loaded: changelogsLoaded,
    channel,
    app,
    visibilityMode,
    loading: changelogsLoading,
    error: changelogsError,
    refresh: refreshChangelogs,
    markSeen: markChangelogsSeen,
    markRead: markChangelogsRead,
    markUnread: markChangelogsUnread,
    markAllRead: markAllChangelogsRead
  } = useGlinkChangelogs();
  const {
    requests,
    nextCursor,
    loaded: requestsLoaded,
    loading: requestsLoading,
    error: requestsError,
    refresh: refreshRequests
  } = useGlinkRequests();
  const {
    glinkAccount,
    reportingEmail,
    needsDesktopAuth,
    hasDesktopSession,
    connect,
    disconnect,
    signOutDesktop
  } = useGlinkAccount();
  const resolvedTheme = themeProp ?? providerTheme;
  const effectiveBadge = badge ?? (isUpdates ? "dot" : "count");
  const effectivePresentationMode = presentation ?? (isUpdates ? "auto" : "popover");
  const [isNarrowViewport, setIsNarrowViewport] = useState8(getIsNarrowViewport);
  useEffect8(() => {
    if (effectivePresentationMode !== "auto" || typeof window === "undefined") {
      return;
    }
    const updateViewport = () => {
      setIsNarrowViewport(getIsNarrowViewport());
    };
    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => {
      window.removeEventListener("resize", updateViewport);
    };
  }, [effectivePresentationMode]);
  const resolvedPresentation = effectivePresentationMode === "sheet" ? "sheet" : effectivePresentationMode === "popover" ? "popover" : isNarrowViewport ? "sheet" : "popover";
  const effectivePlacement = placement ?? (hasLabel ? "right-end" : isUpdates ? align === "left" ? "bottom-start" : "bottom-end" : void 0);
  const shouldPortal = Boolean(
    isUpdates || effectivePlacement !== void 0 || resolvedPresentation === "sheet" || portalContainer !== void 0
  );
  const portalTarget = shouldPortal ? portalContainer ?? (typeof document !== "undefined" ? document.body : null) : null;
  const [uncontrolledOpen, setUncontrolledOpen] = useState8(defaultOpen);
  const isOpen = controlledOpen ?? uncontrolledOpen;
  const setOpen = useCallback2(
    (next) => {
      if (controlledOpen === void 0) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange]
  );
  const [uncontrolledTab, setUncontrolledTab] = useState8(
    defaultTab ?? "changelogs"
  );
  const tab = controlledTab ?? uncontrolledTab;
  const userSelectedTabRef = useRef7(false);
  const wasOpenRef = useRef7(false);
  const smartTabResolvedForOpenRef = useRef7(false);
  const setTab = useCallback2(
    (next, fromUser = false) => {
      if (fromUser) {
        userSelectedTabRef.current = true;
      }
      if (controlledTab === void 0) setUncontrolledTab(next);
      onTabChange?.(next);
    },
    [controlledTab, onTabChange]
  );
  const [selectedRequestId, setSelectedRequestId] = useState8(
    null
  );
  const [internalReportOpen, setInternalReportOpen] = useState8(false);
  const [claimOpen, setClaimOpen] = useState8(false);
  const [connecting, setConnecting] = useState8(false);
  const [disconnecting, setDisconnecting] = useState8(false);
  const [signingOutDesktop, setSigningOutDesktop] = useState8(false);
  const [accountError, setAccountError] = useState8(null);
  const [popoverCoords, setPopoverCoords] = useState8({ top: collisionPadding, left: collisionPadding });
  const rootRef = useRef7(null);
  const triggerRef = useRef7(null);
  const popoverRef = useRef7(null);
  const seenSentOnOpenRef = useRef7(false);
  const statusAttemptedOnOpenRef = useRef7(false);
  const isDisabled = Boolean(status && !status.enabled);
  const inRequests = tab === "requests";
  const verifyRequests = inRequests && (status && !status.emailVerified && !glinkAccount || requestsError?.code === "EMAIL_NOT_VERIFIED" || requestsError?.code === "EMAIL_PROOF_EXPIRED");
  const showDesktopAuth = desktopMode && Boolean(needsDesktopAuth || verifyRequests);
  const showReportButton = !showDesktopAuth && Boolean(intake || status?.canReport);
  useDialogFocus(isOpen && !isDisabled, popoverRef, {
    trapFocus: true,
    returnFocusRef: triggerRef,
    paused: internalReportOpen || claimOpen
  });
  useEffect8(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!isOpen) {
      userSelectedTabRef.current = false;
      smartTabResolvedForOpenRef.current = false;
      return;
    }
    if (!isUpdates || controlledTab !== void 0 || defaultTab !== void 0) {
      return;
    }
    if (justOpened && !userSelectedTabRef.current) {
      if (status) {
        smartTabResolvedForOpenRef.current = true;
        setUncontrolledTab(unreadRequests > 0 ? "requests" : "changelogs");
      } else {
        smartTabResolvedForOpenRef.current = false;
      }
      return;
    }
    if (status && !smartTabResolvedForOpenRef.current && !userSelectedTabRef.current) {
      smartTabResolvedForOpenRef.current = true;
      setUncontrolledTab(unreadRequests > 0 ? "requests" : "changelogs");
    }
  }, [isOpen, isUpdates, controlledTab, defaultTab, status, unreadRequests]);
  const updatePopoverPosition = useCallback2(() => {
    const popover = popoverRef.current;
    if (!isOpen || resolvedPresentation !== "popover" || !popover) return;
    if (!shouldPortal && rootRef.current) {
      const root = rootRef.current.getBoundingClientRect();
      const viewport = document.documentElement.clientWidth || window.innerWidth;
      const padding = viewport <= 480 ? 12 : 8;
      popover.style.setProperty(
        "--glink-popover-max-width",
        `${viewport - 2 * padding}px`
      );
      const edge = align === "left" ? root.left : viewport - root.right;
      const maxEdge = viewport - popover.getBoundingClientRect().width - padding;
      const clamped = Math.max(padding, Math.min(edge, maxEdge));
      popover.style.setProperty("--glink-popover-inset", `${clamped - edge}px`);
      return;
    }
    if (!triggerRef.current || !effectivePlacement) return;
    const next = computePortaledPopoverPosition(
      triggerRef.current.getBoundingClientRect(),
      popover.getBoundingClientRect(),
      effectivePlacement,
      sideOffset,
      collisionPadding
    );
    setPopoverCoords(
      (prev) => prev.top === next.top && prev.left === next.left ? prev : next
    );
  }, [
    isOpen,
    align,
    shouldPortal,
    resolvedPresentation,
    effectivePlacement,
    sideOffset,
    collisionPadding
  ]);
  useIsomorphicLayoutEffect(() => {
    if (!isOpen || resolvedPresentation !== "popover") {
      return;
    }
    updatePopoverPosition();
    const handleReposition = () => {
      updatePopoverPosition();
    };
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, {
      capture: true,
      passive: true
    });
    let resizeObserver = null;
    if (typeof ResizeObserver !== "undefined" && popoverRef.current) {
      resizeObserver = new ResizeObserver(handleReposition);
      resizeObserver.observe(popoverRef.current);
      if (rootRef.current) resizeObserver.observe(rootRef.current);
    }
    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, { capture: true });
      resizeObserver?.disconnect();
    };
  }, [
    isOpen,
    resolvedPresentation,
    updatePopoverPosition,
    tab,
    selectedRequestId,
    changelogs.length,
    requests.length
  ]);
  useEffect8(() => {
    if (!isOpen || isDisabled) return;
    const handlePointerDown = (e) => {
      if (internalReportOpen || claimOpen) return;
      const target = e.target;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-glink-portal-dialog="true"]')) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (e) => {
      if (internalReportOpen || claimOpen) return;
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, isDisabled, internalReportOpen, claimOpen, setOpen]);
  useEffect8(() => {
    if (!isOpen) {
      seenSentOnOpenRef.current = false;
      statusAttemptedOnOpenRef.current = false;
      setSelectedRequestId(null);
      setAccountError(null);
    }
  }, [isOpen]);
  useEffect8(() => {
    seenSentOnOpenRef.current = false;
    statusAttemptedOnOpenRef.current = false;
  }, [store, channel, app, visibilityMode]);
  useEffect8(() => {
    if (!isOpen || isDisabled) return;
    if (!status) {
      if (!statusLoading && !statusAttemptedOnOpenRef.current && (!autoFetch || statusError)) {
        statusAttemptedOnOpenRef.current = true;
        void refreshStatus().catch(() => {
        });
      }
      return;
    }
    if (tab === "changelogs" && !changelogsLoaded && !changelogsLoading && !changelogsError) {
      void refreshChangelogs().catch(() => {
      });
    } else if (inRequests && !showDesktopAuth && !requestsLoaded && !requestsLoading && !requestsError) {
      void refreshRequests().catch(() => {
      });
    }
  }, [
    isOpen,
    isDisabled,
    status,
    autoFetch,
    statusLoading,
    statusError,
    refreshStatus,
    tab,
    inRequests,
    showDesktopAuth,
    changelogsLoaded,
    changelogsLoading,
    changelogsError,
    requestsLoaded,
    requestsLoading,
    requestsError,
    refreshChangelogs,
    refreshRequests
  ]);
  useEffect8(() => {
    if (!isOpen || isDisabled || showDesktopAuth || !status || tab !== "changelogs" || !changelogsLoaded || seenSentOnOpenRef.current) {
      return;
    }
    seenSentOnOpenRef.current = true;
    const unseenIds = changelogs.filter((c) => !c.seen).map((c) => c.id);
    if (unseenIds.length > 0) {
      void markChangelogsSeen(unseenIds).catch(() => {
      });
    }
  }, [
    isOpen,
    isDisabled,
    showDesktopAuth,
    status,
    tab,
    changelogsLoaded,
    changelogs,
    markChangelogsSeen
  ]);
  const handleToggleOpen = useCallback2(() => {
    const next = !isOpen;
    if (next && isUpdates && controlledTab === void 0 && defaultTab === void 0 && status) {
      userSelectedTabRef.current = false;
      smartTabResolvedForOpenRef.current = true;
      setUncontrolledTab(unreadRequests > 0 ? "requests" : "changelogs");
    }
    setOpen(next);
  }, [
    isOpen,
    isUpdates,
    controlledTab,
    defaultTab,
    status,
    unreadRequests,
    setOpen
  ]);
  const handleOpenReport = () => {
    if (onOpenReport) {
      onOpenReport();
    } else {
      setInternalReportOpen(true);
    }
  };
  const handleConnect = async () => {
    setConnecting(true);
    setAccountError(null);
    try {
      const res = await connect();
      if (!res.ok && res.error) {
        setAccountError(res.error);
      }
    } catch (err) {
      setAccountError(
        err instanceof Error ? err.message : "Failed to connect Glink account."
      );
    } finally {
      setConnecting(false);
    }
  };
  const handleDisconnect = async () => {
    setDisconnecting(true);
    setAccountError(null);
    try {
      await disconnect();
    } catch (err) {
      setAccountError(
        err instanceof Error ? err.message : "Failed to disconnect Glink account."
      );
    } finally {
      setDisconnecting(false);
    }
  };
  const handleSignOutDesktop = async () => {
    setSigningOutDesktop(true);
    setAccountError(null);
    try {
      await signOutDesktop();
      setSelectedRequestId(null);
    } catch (err) {
      setAccountError(
        err instanceof Error ? err.message : "Failed to sign out."
      );
    } finally {
      setSigningOutDesktop(false);
    }
  };
  if (isDisabled) {
    return null;
  }
  const baseAriaLabel = ariaLabel ?? (isUpdates ? "Updates & feedback" : "Updates and feedback");
  const triggerAriaLabel = isUpdates || ariaLabel !== void 0 ? buildUnreadAriaLabel(
    baseAriaLabel,
    totalUnread,
    unreadChangelogs,
    unreadRequests
  ) : totalUnread > 0 ? `Updates and feedback (${totalUnread} unread)` : "Updates and feedback";
  const dialogAriaLabel = baseAriaLabel;
  const requestsTabLabel = "My requests";
  const reportButtonLabel = isUpdates ? "Send feedback" : "Report";
  const resolvedIcon = icon !== void 0 ? icon : isUpdates ? /* @__PURE__ */ jsx11(MegaphoneIcon, { size: 17 }) : /* @__PURE__ */ jsx11(BellIcon, { size: 17 });
  const triggerState = {
    open: isOpen,
    totalUnread,
    unreadChangelogs,
    unreadRequests,
    hasUnread: totalUnread > 0
  };
  const triggerProps = {
    ref: triggerRef,
    type: "button",
    onClick: handleToggleOpen,
    title: triggerAriaLabel,
    "aria-label": triggerAriaLabel,
    "aria-expanded": isOpen,
    "aria-haspopup": "dialog"
  };
  const panelInner = /* @__PURE__ */ jsxs9(Fragment5, { children: [
    /* @__PURE__ */ jsxs9("div", { className: "glink-popover-header", children: [
      /* @__PURE__ */ jsxs9("div", { className: "glink-tabs", role: "tablist", children: [
        /* @__PURE__ */ jsxs9(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": tab === "changelogs",
            className: cn(
              "glink-tab",
              tab === "changelogs" && "glink-tab-active"
            ),
            onClick: () => {
              setTab("changelogs", true);
              setSelectedRequestId(null);
            },
            children: [
              /* @__PURE__ */ jsx11("span", { children: "What's new" }),
              unreadChangelogs > 0 && /* @__PURE__ */ jsx11("span", { className: "glink-tab-count", children: unreadChangelogs })
            ]
          }
        ),
        /* @__PURE__ */ jsxs9(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": tab === "requests",
            className: cn(
              "glink-tab",
              tab === "requests" && "glink-tab-active"
            ),
            onClick: () => setTab("requests", true),
            children: [
              /* @__PURE__ */ jsx11("span", { children: requestsTabLabel }),
              unreadRequests > 0 && /* @__PURE__ */ jsx11("span", { className: "glink-tab-count", children: unreadRequests })
            ]
          }
        )
      ] }),
      /* @__PURE__ */ jsxs9("div", { className: "glink-popover-header-actions", children: [
        showReportButton && /* @__PURE__ */ jsxs9(
          "button",
          {
            type: "button",
            className: "glink-btn glink-btn-secondary glink-btn-xs",
            onClick: handleOpenReport,
            children: [
              /* @__PURE__ */ jsx11(PlusIcon, { size: 13 }),
              reportButtonLabel
            ]
          }
        ),
        resolvedPresentation === "sheet" && /* @__PURE__ */ jsx11(
          "button",
          {
            type: "button",
            className: "glink-icon-btn",
            "aria-label": "Close",
            onClick: () => setOpen(false),
            children: /* @__PURE__ */ jsx11(XIcon, { size: 15 })
          }
        )
      ] })
    ] }),
    inRequests && (showDesktopAuth || !selectedRequestId) && requestsHelpText && /* @__PURE__ */ jsx11("p", { className: "glink-requests-help", children: requestsHelpText }),
    /* @__PURE__ */ jsx11("div", { className: "glink-popover-body", children: showDesktopAuth ? /* @__PURE__ */ jsx11("div", { className: "glink-desktop-auth-pane", children: /* @__PURE__ */ jsx11(
      GlinkDesktopAuthPanel,
      {
        initialEmail: reportingEmail ?? "",
        onAuthenticated: () => {
          seenSentOnOpenRef.current = false;
        }
      }
    ) }) : !status && statusError ? /* @__PURE__ */ jsxs9("div", { className: "glink-empty", children: [
      /* @__PURE__ */ jsx11("div", { className: "glink-alert glink-alert-error", role: "alert", children: statusError.message }),
      /* @__PURE__ */ jsx11(
        "button",
        {
          type: "button",
          className: "glink-btn glink-btn-secondary glink-btn-xs",
          onClick: () => void refreshStatus().catch(() => {
          }),
          children: "Retry"
        }
      )
    ] }) : !status ? /* @__PURE__ */ jsx11("div", { className: "glink-empty", children: "Loading\u2026" }) : tab === "changelogs" ? /* @__PURE__ */ jsxs9("div", { className: "glink-changelog-pane", children: [
      (unreadChangelogs > 0 || digest) && /* @__PURE__ */ jsxs9("div", { className: "glink-pane-bar", children: [
        /* @__PURE__ */ jsx11("span", { className: "glink-pane-count", children: unreadChangelogs > 0 ? `${unreadChangelogs} unread` : `${digest?.releaseCount} ${digest?.releaseCount === 1 ? "release" : "releases"}` }),
        /* @__PURE__ */ jsxs9(
          "button",
          {
            type: "button",
            className: "glink-btn glink-btn-ghost glink-btn-xs",
            onClick: () => void markAllChangelogsRead().catch(() => {
            }),
            children: [
              /* @__PURE__ */ jsx11(CheckCheckIcon, { size: 13 }),
              unreadChangelogs > 0 ? "Mark all read" : "Dismiss"
            ]
          }
        )
      ] }),
      changelogsLoading && changelogs.length === 0 ? /* @__PURE__ */ jsx11("div", { className: "glink-empty", children: "Loading updates\u2026" }) : changelogsError && changelogs.length === 0 ? /* @__PURE__ */ jsx11("div", { className: "glink-alert glink-alert-error", children: changelogsError.message }) : digest ? /* @__PURE__ */ jsx11(GlinkDigestView, { digest }) : changelogs.length === 0 ? /* @__PURE__ */ jsx11("div", { className: "glink-empty", children: "No updates yet." }) : /* @__PURE__ */ jsx11("ul", { className: "glink-changelog-list", children: changelogs.map((item) => /* @__PURE__ */ jsxs9(
        "li",
        {
          className: cn(
            "glink-changelog-card",
            !item.read && "glink-changelog-card-unread"
          ),
          children: [
            /* @__PURE__ */ jsxs9("div", { className: "glink-changelog-top", children: [
              /* @__PURE__ */ jsxs9("div", { className: "glink-changelog-meta", children: [
                !item.read && /* @__PURE__ */ jsx11(
                  "span",
                  {
                    className: "glink-unread-dot",
                    "aria-label": "Unread"
                  }
                ),
                item.version && /* @__PURE__ */ jsxs9("span", { className: "glink-pill glink-pill-version", children: [
                  "v",
                  item.version.replace(/^v/i, "")
                ] }),
                /* @__PURE__ */ jsx11(
                  RelativeDate,
                  {
                    className: "glink-date",
                    iso: item.publishedAt
                  }
                )
              ] }),
              !intake && /* @__PURE__ */ jsxs9(
                "button",
                {
                  type: "button",
                  className: "glink-btn glink-btn-ghost glink-btn-xs",
                  onClick: () => {
                    if (item.read) {
                      void markChangelogsUnread([item.id]).catch(
                        () => {
                        }
                      );
                    } else {
                      void markChangelogsRead([item.id]).catch(
                        () => {
                        }
                      );
                    }
                  },
                  children: [
                    /* @__PURE__ */ jsx11(CheckIcon, { size: 12 }),
                    item.read ? "Mark unread" : "Mark read"
                  ]
                }
              )
            ] }),
            isSafeMediaOrLinkUrl(item.url) ? /* @__PURE__ */ jsxs9(
              "a",
              {
                href: item.url,
                target: "_blank",
                rel: "noopener noreferrer",
                referrerPolicy: "no-referrer",
                className: "glink-changelog-title",
                onClick: openExternalUrl && isAllowedRemoteUrl(item.url) ? (e) => {
                  e.preventDefault();
                  void Promise.resolve(
                    openExternalUrl(item.url)
                  ).catch(() => {
                  });
                } : void 0,
                children: [
                  /* @__PURE__ */ jsx11("span", { children: item.title }),
                  /* @__PURE__ */ jsx11(ExternalLinkIcon, { size: 12 })
                ]
              }
            ) : /* @__PURE__ */ jsx11("span", { className: "glink-changelog-title", children: /* @__PURE__ */ jsx11("span", { children: item.title }) }),
            item.changes.length > 0 && /* @__PURE__ */ jsx11("ul", { className: "glink-change-items", children: item.changes.map((chg) => {
              const tag = formatChangeTag(chg.tag ?? "");
              return /* @__PURE__ */ jsxs9("li", { className: "glink-change-row", children: [
                tag && /* @__PURE__ */ jsx11("span", { className: "glink-pill glink-pill-muted", children: tag }),
                /* @__PURE__ */ jsx11("span", { children: chg.title })
              ] }, chg.id);
            }) }),
            item.entries.length > 0 && /* @__PURE__ */ jsx11("div", { className: "glink-entry-list", children: item.entries.map((entry) => /* @__PURE__ */ jsxs9("div", { className: "glink-entry", children: [
              /* @__PURE__ */ jsxs9("p", { className: "glink-entry-text", children: [
                entry.emoji && /* @__PURE__ */ jsx11("span", { className: "glink-entry-emoji", children: entry.emoji }),
                entry.content
              ] }),
              entry.media && entry.media.length > 0 && (() => {
                const safeMedia = entry.media.filter(
                  (m) => isSafeMediaOrLinkUrl(m.url)
                );
                if (safeMedia.length === 0) return null;
                return /* @__PURE__ */ jsx11("div", { className: "glink-media-grid", children: safeMedia.map(
                  (m, idx) => isGlinkVideoMime(m.mimeType) ? /* @__PURE__ */ jsx11(
                    "video",
                    {
                      src: m.url,
                      controls: true,
                      playsInline: true,
                      preload: "metadata",
                      className: "glink-media-video"
                    },
                    `${entry.id}-${idx}`
                  ) : /* @__PURE__ */ jsx11(
                    "img",
                    {
                      src: m.url,
                      alt: "",
                      referrerPolicy: "no-referrer",
                      className: "glink-media-img",
                      loading: "lazy"
                    },
                    `${entry.id}-${idx}`
                  )
                ) });
              })()
            ] }, entry.id)) })
          ]
        },
        item.id
      )) })
    ] }) : selectedRequestId ? /* @__PURE__ */ jsx11(
      GlinkThreadView,
      {
        prepareFile,
        maxRawFileBytes,
        requestId: selectedRequestId,
        onBack: () => setSelectedRequestId(null)
      }
    ) : /* @__PURE__ */ jsxs9("div", { className: "glink-requests-pane", children: [
      intake && unreadRequests > 0 && /* @__PURE__ */ jsxs9("div", { className: "glink-pane-bar", children: [
        /* @__PURE__ */ jsxs9("span", { className: "glink-pane-count", children: [
          unreadRequests,
          " unread"
        ] }),
        /* @__PURE__ */ jsx11(
          "button",
          {
            type: "button",
            className: "glink-btn glink-btn-ghost glink-btn-xs",
            onClick: () => {
              store.client.markRepliesRead?.();
              void refreshStatus().catch(() => {
              });
              void refreshRequests().catch(() => {
              });
            },
            children: "Mark replies read"
          }
        )
      ] }),
      (!requestsLoaded && !requestsError || requestsLoading) && requests.length === 0 ? /* @__PURE__ */ jsx11("div", { className: "glink-empty", children: "Loading requests\u2026" }) : requestsError && requests.length === 0 ? /* @__PURE__ */ jsx11("div", { className: "glink-alert glink-alert-error", children: requestsError.message }) : requests.length === 0 ? /* @__PURE__ */ jsxs9("div", { className: "glink-empty", children: [
        "No requests yet.",
        showReportButton && ` Use ${reportButtonLabel} to send your first one.`
      ] }) : /* @__PURE__ */ jsx11(
        RequestList,
        {
          requests,
          onSelect: setSelectedRequestId,
          showReadButton: !intake
        }
      ),
      intake && nextCursor && /* @__PURE__ */ jsx11(
        "button",
        {
          type: "button",
          className: "glink-btn glink-btn-ghost",
          disabled: requestsLoading,
          onClick: () => void store.fetchRequests({ cursor: nextCursor }).catch(() => {
          }),
          children: requestsLoading ? "Loading\u2026" : "Load more"
        }
      ),
      requestsError && requests.length > 0 && /* @__PURE__ */ jsx11("div", { role: "alert", className: "glink-alert glink-alert-error", children: requestsError.message })
    ] }) }),
    !intake && !showDesktopAuth && (inRequests || hasDesktopSession || glinkAccount) && /* @__PURE__ */ jsxs9("div", { className: "glink-popover-footer-wrap", children: [
      /* @__PURE__ */ jsx11("div", { className: "glink-popover-footer", children: glinkAccount ? /* @__PURE__ */ jsxs9(Fragment5, { children: [
        /* @__PURE__ */ jsxs9(
          "span",
          {
            className: "glink-account-label",
            title: glinkAccount.email,
            children: [
              "Connected as",
              " ",
              /* @__PURE__ */ jsx11("strong", { children: glinkAccount.username ? `@${glinkAccount.username}` : glinkAccount.email })
            ]
          }
        ),
        /* @__PURE__ */ jsxs9("div", { className: "glink-account-actions", children: [
          /* @__PURE__ */ jsx11(
            "button",
            {
              type: "button",
              className: "glink-link-btn",
              onClick: () => setClaimOpen(true),
              children: "Link past reports"
            }
          ),
          /* @__PURE__ */ jsx11("span", { className: "glink-dot-sep", children: "\xB7" }),
          /* @__PURE__ */ jsx11(
            "button",
            {
              type: "button",
              className: "glink-link-btn",
              onClick: handleDisconnect,
              disabled: disconnecting,
              children: disconnecting ? "Disconnecting\u2026" : "Disconnect"
            }
          ),
          desktopMode && hasDesktopSession && /* @__PURE__ */ jsxs9(Fragment5, { children: [
            /* @__PURE__ */ jsx11("span", { className: "glink-dot-sep", children: "\xB7" }),
            /* @__PURE__ */ jsx11(
              "button",
              {
                type: "button",
                className: "glink-link-btn",
                onClick: handleSignOutDesktop,
                disabled: signingOutDesktop,
                children: signingOutDesktop ? "Signing out\u2026" : "Sign out"
              }
            )
          ] })
        ] })
      ] }) : /* @__PURE__ */ jsxs9(Fragment5, { children: [
        /* @__PURE__ */ jsx11(
          "span",
          {
            className: "glink-account-label",
            title: reportingEmail ?? void 0,
            children: reportingEmail ? /* @__PURE__ */ jsxs9(Fragment5, { children: [
              "Reporting as ",
              /* @__PURE__ */ jsx11("strong", { children: reportingEmail })
            ] }) : "Glink account"
          }
        ),
        /* @__PURE__ */ jsxs9("div", { className: "glink-account-actions", children: [
          /* @__PURE__ */ jsx11(
            "button",
            {
              type: "button",
              className: "glink-link-btn",
              title: "Linking a Glink account is optional.",
              onClick: handleConnect,
              disabled: connecting,
              children: connecting ? "Connecting\u2026" : "Link Glink account"
            }
          ),
          reportingEmail && /* @__PURE__ */ jsxs9(Fragment5, { children: [
            /* @__PURE__ */ jsx11("span", { className: "glink-dot-sep", children: "\xB7" }),
            /* @__PURE__ */ jsx11(
              "button",
              {
                type: "button",
                className: "glink-link-btn",
                onClick: () => setClaimOpen(true),
                children: "Link past reports"
              }
            )
          ] }),
          desktopMode && hasDesktopSession && /* @__PURE__ */ jsxs9(Fragment5, { children: [
            /* @__PURE__ */ jsx11("span", { className: "glink-dot-sep", children: "\xB7" }),
            /* @__PURE__ */ jsx11(
              "button",
              {
                type: "button",
                className: "glink-link-btn",
                onClick: handleSignOutDesktop,
                disabled: signingOutDesktop,
                children: signingOutDesktop ? "Signing out\u2026" : "Sign out"
              }
            )
          ] })
        ] })
      ] }) }),
      accountError && /* @__PURE__ */ jsx11("div", { className: "glink-footer-error", role: "alert", children: accountError })
    ] })
  ] });
  const renderPanel = () => {
    if (!isOpen) return null;
    if (resolvedPresentation === "sheet") {
      const sheetNode = /* @__PURE__ */ jsx11(
        "div",
        {
          className: "glink-portal-root glink-sheet-backdrop",
          "data-glink-theme": resolvedTheme,
          "data-testid": "glink-sheet-backdrop",
          onMouseDown: (e) => {
            if (e.target === e.currentTarget && !internalReportOpen && !claimOpen) {
              setOpen(false);
            }
          },
          children: /* @__PURE__ */ jsxs9(
            "div",
            {
              ref: popoverRef,
              tabIndex: -1,
              className: cn("glink-sheet", popoverClassName),
              role: "dialog",
              "aria-modal": "true",
              "aria-label": dialogAriaLabel,
              "data-glink-presentation": "sheet",
              children: [
                /* @__PURE__ */ jsx11("div", { className: "glink-sheet-handle", "aria-hidden": "true" }),
                panelInner
              ]
            }
          )
        }
      );
      return portalTarget ? createPortal(sheetNode, portalTarget) : sheetNode;
    }
    if (shouldPortal && portalTarget) {
      return createPortal(
        /* @__PURE__ */ jsx11(
          "div",
          {
            ref: popoverRef,
            tabIndex: -1,
            className: cn(
              "glink-portal-root glink-popover glink-popover-portaled",
              popoverClassName
            ),
            style: { top: popoverCoords.top, left: popoverCoords.left },
            role: "dialog",
            "aria-label": dialogAriaLabel,
            "data-glink-theme": resolvedTheme,
            "data-glink-presentation": "popover",
            "data-glink-placement": effectivePlacement,
            children: panelInner
          }
        ),
        portalTarget
      );
    }
    return /* @__PURE__ */ jsx11(
      "div",
      {
        ref: popoverRef,
        tabIndex: -1,
        className: cn(
          "glink-popover",
          align === "left" ? "glink-popover-left" : "glink-popover-right",
          popoverClassName
        ),
        role: "dialog",
        "aria-label": dialogAriaLabel,
        children: panelInner
      }
    );
  };
  const childDialogs = /* @__PURE__ */ jsxs9(Fragment5, { children: [
    !onOpenReport && /* @__PURE__ */ jsx11(
      GlinkReportDialog,
      {
        open: internalReportOpen,
        onOpenChange: setInternalReportOpen,
        prepareFile,
        maxRawFileBytes,
        collectMeta,
        diagnosticsProvider,
        defaultIncludeDiagnostics,
        defaultReporterEmail,
        defaultReporterName,
        theme: resolvedTheme
      }
    ),
    /* @__PURE__ */ jsx11(
      GlinkClaimModal,
      {
        open: claimOpen,
        onOpenChange: setClaimOpen,
        theme: resolvedTheme
      }
    )
  ] });
  return /* @__PURE__ */ jsxs9(
    "div",
    {
      ref: rootRef,
      className: cn(
        "glink-bell-root",
        hasLabel && "glink-updates-root-labeled",
        className
      ),
      "data-glink-theme": resolvedTheme,
      children: [
        renderTrigger ? renderTrigger(triggerState, triggerProps) : /* @__PURE__ */ jsxs9(
          "button",
          {
            ...triggerProps,
            className: cn(
              isUpdates ? "glink-updates-trigger" : "glink-bell-trigger",
              hasLabel && "glink-updates-trigger-labeled",
              buttonClassName
            ),
            children: [
              resolvedIcon,
              hasLabel && /* @__PURE__ */ jsx11("span", { className: "glink-updates-label", children: label }),
              effectiveBadge === "dot" && totalUnread > 0 && /* @__PURE__ */ jsx11(
                "span",
                {
                  className: cn(
                    "glink-updates-dot",
                    !hasLabel && "glink-updates-dot-corner"
                  ),
                  "data-testid": "glink-updates-dot",
                  "aria-hidden": "true"
                }
              ),
              effectiveBadge === "count" && badgeText && /* @__PURE__ */ jsx11(
                "span",
                {
                  className: hasLabel ? "glink-updates-count" : "glink-bell-badge",
                  "data-testid": "glink-bell-badge",
                  children: badgeText
                }
              )
            ]
          }
        ),
        renderPanel(),
        shouldPortal && portalTarget && (internalReportOpen || claimOpen) ? createPortal(
          /* @__PURE__ */ jsx11(
            "div",
            {
              className: "glink-portal-root",
              "data-glink-theme": resolvedTheme,
              "data-glink-portal-dialog": "true",
              children: childDialogs
            }
          ),
          portalTarget
        ) : childDialogs
      ]
    }
  );
}
function GlinkNotificationBell(props) {
  return /* @__PURE__ */ jsx11(GlinkUpdatesSurface, { ...props, variant: "bell" });
}
function GlinkUpdates(props) {
  return /* @__PURE__ */ jsx11(GlinkUpdatesSurface, { ...props, variant: "updates" });
}

// src/react/GlinkEmbed.tsx
import {
  useCallback as useCallback3,
  useEffect as useEffect9,
  useMemo as useMemo4,
  useRef as useRef8,
  useState as useState9,
  useSyncExternalStore as useSyncExternalStore2
} from "react";
import { jsx as jsx12, jsxs as jsxs10 } from "react/jsx-runtime";
var DEFAULT_SANDBOX = "allow-scripts allow-forms allow-popups";
var CROSS_ORIGIN_FORM_SANDBOX = `${DEFAULT_SANDBOX} allow-same-origin`;
var NOOP_SUBSCRIBE = () => () => {
};
var NULL_SNAPSHOT = () => null;
function GlinkEmbed({
  kind,
  username,
  projectSlug,
  baseUrl = "https://glink.so",
  slug,
  versionFrom,
  versionTo,
  theme,
  backgroundColor,
  token,
  activationId,
  channel: channelProp,
  app: appProp,
  mode: modeProp,
  switcher,
  prefill,
  prepareFile,
  maxRawFileBytes,
  authenticated = false,
  title,
  minHeight = 360,
  maxHeight = 4e3,
  autoResize = true,
  sandbox: sandboxProp,
  className,
  style,
  onResize,
  onLoad,
  onError,
  onCreated
}) {
  const isRequestForm = isGlinkRequestFormKind(kind);
  const prefillTitle = prefill?.title;
  const prefillDescription = prefill?.description;
  const prefillCategory = prefill?.category;
  const prefillEnv = prefill?.env;
  const prefillGuestEmail = prefill?.guestEmail;
  const safeMinHeight = Number.isFinite(minHeight) && minHeight > 0 ? Math.round(minHeight) : 360;
  const safeMaxHeight = Number.isFinite(maxHeight) && maxHeight >= safeMinHeight ? Math.round(maxHeight) : safeMinHeight;
  const iframeRef = useRef8(null);
  const fileOptionsRef = useRef8({ prepareFile, maxRawFileBytes });
  fileOptionsRef.current = { prepareFile, maxRawFileBytes };
  const handlesFiles = Boolean(prepareFile || maxRawFileBytes);
  const onResizeRef = useRef8(onResize);
  const onLoadRef = useRef8(onLoad);
  const onErrorRef = useRef8(onError);
  onResizeRef.current = onResize;
  onLoadRef.current = onLoad;
  onErrorRef.current = onError;
  const onCreatedRef = useRef8(onCreated);
  onCreatedRef.current = onCreated;
  const [resolvedUrl, setResolvedUrl] = useState9(null);
  const [loadingUrl, setLoadingUrl] = useState9(authenticated);
  const [iframeLoaded, setIframeLoaded] = useState9(false);
  const [height, setHeight] = useState9(safeMinHeight);
  const [error, setError] = useState9(null);
  const glinkCtx = useOptionalGlinkContext();
  const store = glinkCtx?.store ?? null;
  const subscribeStore = useCallback3(
    (cb) => store ? store.subscribe(cb) : NOOP_SUBSCRIBE(),
    [store]
  );
  const storeSnapshot = useSyncExternalStore2(
    subscribeStore,
    store ? store.getSnapshot : NULL_SNAPSHOT,
    store ? store.getServerSnapshot : NULL_SNAPSHOT
  );
  const client = authenticated ? store?.client ?? null : null;
  const effectiveChannel = kind === "widget" ? channelProp ?? storeSnapshot?.channel ?? void 0 : void 0;
  const effectiveApp = kind === "widget" ? appProp ?? storeSnapshot?.app ?? void 0 : void 0;
  const effectiveMode = kind === "widget" ? modeProp ?? storeSnapshot?.visibilityMode ?? void 0 : void 0;
  const effectiveSwitcher = kind === "widget" ? switcher : void 0;
  const allowedOrigin = useMemo4(
    () => isAllowedRemoteUrl(baseUrl) ? extractOrigin(baseUrl) : null,
    [baseUrl]
  );
  const directResult = useMemo4(() => {
    if (authenticated) return { url: null, error: null };
    if (!username?.trim() || !projectSlug?.trim()) {
      return {
        url: null,
        error: new Error(
          "<GlinkEmbed /> requires both `username` and `projectSlug` when `authenticated` is false."
        )
      };
    }
    try {
      const url = buildGlinkEmbedUrl({
        baseUrl,
        username,
        projectSlug,
        kind,
        slug,
        versionFrom,
        versionTo,
        theme,
        backgroundColor,
        token,
        activationId,
        channel: effectiveChannel,
        app: effectiveApp,
        mode: effectiveMode,
        switcher: effectiveSwitcher,
        prefill: {
          title: prefillTitle,
          description: prefillDescription,
          category: prefillCategory,
          env: prefillEnv,
          guestEmail: prefillGuestEmail
        }
      });
      return { url, error: null };
    } catch (err) {
      return {
        url: null,
        error: err instanceof Error ? err : new Error("Invalid embed URL.")
      };
    }
  }, [
    authenticated,
    baseUrl,
    username,
    projectSlug,
    kind,
    slug,
    versionFrom,
    versionTo,
    theme,
    backgroundColor,
    token,
    activationId,
    effectiveChannel,
    effectiveApp,
    effectiveMode,
    effectiveSwitcher,
    prefillTitle,
    prefillDescription,
    prefillCategory,
    prefillEnv,
    prefillGuestEmail
  ]);
  useEffect9(() => {
    if (!authenticated) {
      if (directResult.error) {
        setResolvedUrl(null);
        setError(directResult.error.message);
        setLoadingUrl(false);
        onErrorRef.current?.(directResult.error);
        return;
      }
      setResolvedUrl(directResult.url);
      setLoadingUrl(false);
      setError(null);
      return;
    }
    if (!allowedOrigin) {
      const e = new Error(
        `Invalid Glink embed baseUrl "${baseUrl}". Only https:// (or localhost http://) URLs are allowed.`
      );
      setResolvedUrl(null);
      setError(e.message);
      setLoadingUrl(false);
      onErrorRef.current?.(e);
      return;
    }
    if (!client) {
      const e = new Error(
        "<GlinkEmbed authenticated /> must be rendered inside a <GlinkProvider>."
      );
      setResolvedUrl(null);
      setError(e.message);
      setLoadingUrl(false);
      onErrorRef.current?.(e);
      return;
    }
    const controller = new AbortController();
    setLoadingUrl(true);
    setError(null);
    void client.getEmbedUrl({
      kind,
      slug,
      versionFrom,
      versionTo,
      theme,
      backgroundColor,
      channel: effectiveChannel,
      app: effectiveApp,
      mode: effectiveMode,
      switcher: effectiveSwitcher,
      authenticated: true,
      activationId,
      signal: controller.signal
    }).then((res) => {
      if (controller.signal.aborted) return;
      const candidateUrl = res?.url;
      const candidateOrigin = typeof candidateUrl === "string" && isAllowedRemoteUrl(candidateUrl) ? extractOrigin(candidateUrl) : null;
      if (!candidateOrigin || candidateOrigin !== allowedOrigin) {
        const e = new Error(
          "Rejected untrusted embed URL returned by server."
        );
        setResolvedUrl(null);
        setError(e.message);
        setLoadingUrl(false);
        onErrorRef.current?.(e);
        return;
      }
      let finalUrl = candidateUrl;
      if (isRequestForm) {
        const parsed = new URL(finalUrl);
        applyGlinkEmbedPrefill(parsed.searchParams, kind, {
          title: prefillTitle,
          description: prefillDescription,
          category: prefillCategory,
          env: prefillEnv,
          guestEmail: prefillGuestEmail
        });
        finalUrl = parsed.toString();
      }
      setResolvedUrl(finalUrl);
      setLoadingUrl(false);
    }).catch((err) => {
      if (controller.signal.aborted) return;
      const e = err instanceof Error ? err : new Error("Failed to load embed URL.");
      setResolvedUrl(null);
      setError(e.message);
      setLoadingUrl(false);
      onErrorRef.current?.(e);
    });
    return () => controller.abort();
  }, [
    authenticated,
    baseUrl,
    allowedOrigin,
    directResult.url,
    directResult.error,
    client,
    kind,
    slug,
    versionFrom,
    versionTo,
    theme,
    backgroundColor,
    activationId,
    effectiveChannel,
    effectiveApp,
    effectiveMode,
    effectiveSwitcher,
    isRequestForm,
    prefillTitle,
    prefillDescription,
    prefillCategory,
    prefillEnv,
    prefillGuestEmail
  ]);
  useEffect9(() => {
    setIframeLoaded(false);
  }, [resolvedUrl]);
  useEffect9(() => {
    setHeight((prev) => Math.min(safeMaxHeight, Math.max(safeMinHeight, prev)));
  }, [safeMinHeight, safeMaxHeight]);
  const expectedOrigin = useMemo4(
    () => resolvedUrl ? extractOrigin(resolvedUrl) : allowedOrigin,
    [resolvedUrl, allowedOrigin]
  );
  const sandbox = useMemo4(() => {
    if (sandboxProp !== void 0) return sandboxProp;
    if ((kind === "bug" || kind === "feedback") && expectedOrigin && typeof window !== "undefined" && window.location.origin !== expectedOrigin) {
      return CROSS_ORIGIN_FORM_SANDBOX;
    }
    return DEFAULT_SANDBOX;
  }, [sandboxProp, kind, expectedOrigin]);
  useEffect9(() => {
    if (!isRequestForm || !expectedOrigin || !handlesFiles) return;
    const enqueueVideo = createVideoQueue();
    const pending = /* @__PURE__ */ new Map();
    const handleFile = async (event) => {
      const frame = iframeRef.current?.contentWindow;
      if (!frame || event.source !== frame || event.origin !== expectedOrigin)
        return;
      const { type, id, file } = event.data ?? {};
      if (typeof id !== "string" || !id) return;
      if (type === "glink:cancel-file") {
        pending.get(id)?.abort();
        return;
      }
      if (type !== "glink:prepare-file" || !(file instanceof File) || pending.has(id))
        return;
      const controller = new AbortController();
      pending.set(id, controller);
      const { signal } = controller;
      const sendCancelled = () => {
        if (pending.get(id) !== controller) return;
        pending.delete(id);
        frame.postMessage(
          { type: "glink:file-error", id, error: "Cancelled." },
          expectedOrigin
        );
      };
      signal.addEventListener("abort", sendCancelled, { once: true });
      try {
        const output = await prepareAttachment(
          file,
          fileOptionsRef.current,
          false,
          signal,
          (progress) => {
            if (pending.get(id) === controller)
              frame.postMessage(
                { type: "glink:file-progress", id, progress },
                expectedOrigin
              );
          },
          enqueueVideo
        );
        if (!signal.aborted)
          frame.postMessage(
            { type: "glink:file-prepared", id, file: output },
            expectedOrigin
          );
      } catch (error2) {
        if (cancelled(error2, signal)) sendCancelled();
        else
          frame.postMessage(
            { type: "glink:file-error", id, error: "Could not prepare file." },
            expectedOrigin
          );
      } finally {
        signal.removeEventListener("abort", sendCancelled);
        if (pending.get(id) === controller) pending.delete(id);
      }
    };
    window.addEventListener("message", handleFile);
    return () => {
      window.removeEventListener("message", handleFile);
      for (const controller of pending.values()) controller.abort();
    };
  }, [isRequestForm, expectedOrigin, resolvedUrl, handlesFiles]);
  useEffect9(() => {
    if (!autoResize && !isRequestForm || !expectedOrigin) return;
    const handleMessage = (event) => {
      if (event.origin !== expectedOrigin) return;
      const contentWindow = iframeRef.current?.contentWindow;
      if (!contentWindow || event.source !== contentWindow) {
        return;
      }
      const data = event.data;
      if (!data || typeof data !== "object") return;
      const payload = data;
      if (payload.type === "glink:request-created") {
        if (isRequestForm && typeof payload.requestId === "string" && payload.requestId.trim() !== "") {
          onCreatedRef.current?.(payload.requestId);
        }
        return;
      }
      if (autoResize && payload.type === "glink:resize" && typeof payload.height === "number" && Number.isFinite(payload.height)) {
        const clamped = Math.min(
          safeMaxHeight,
          Math.max(safeMinHeight, Math.round(payload.height))
        );
        setHeight(clamped);
        onResizeRef.current?.(clamped);
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [autoResize, isRequestForm, expectedOrigin, safeMinHeight, safeMaxHeight]);
  const iframeTitle = title ?? `Glink ${kind}`;
  if (error) {
    return /* @__PURE__ */ jsx12(
      "div",
      {
        className: cn(
          "glink-embed-frame glink-alert glink-alert-error",
          className
        ),
        children: error
      }
    );
  }
  return /* @__PURE__ */ jsxs10(
    "div",
    {
      className: cn("glink-embed-frame", className),
      style: { minHeight: safeMinHeight, ...style },
      children: [
        (loadingUrl || !iframeLoaded) && /* @__PURE__ */ jsx12("div", { className: "glink-embed-loading", "aria-live": "polite", children: "Loading\u2026" }),
        resolvedUrl && /* @__PURE__ */ jsx12(
          "iframe",
          {
            ref: iframeRef,
            src: resolvedUrl,
            title: iframeTitle,
            sandbox,
            referrerPolicy: "no-referrer",
            className: cn(
              "glink-embed-iframe",
              !iframeLoaded && "glink-embed-iframe-hidden"
            ),
            style: { height },
            onLoad: () => {
              setIframeLoaded(true);
              onLoadRef.current?.();
            }
          }
        )
      ]
    }
  );
}

// src/react/GlinkBugReporter.tsx
import {
  useCallback as useCallback4,
  useEffect as useEffect10,
  useId,
  useRef as useRef9,
  useState as useState10
} from "react";
import { createPortal as createPortal2 } from "react-dom";
import { Fragment as Fragment6, jsx as jsx13, jsxs as jsxs11 } from "react/jsx-runtime";
function GlinkBugReporter({
  username,
  projectSlug,
  baseUrl = "https://glink.so",
  kind = "bug",
  prefill,
  prepareFile,
  maxRawFileBytes,
  theme: themeProp,
  defaultOpen = false,
  open: openProp,
  onOpenChange,
  onCreated,
  closeOnCreated = false,
  label,
  trigger,
  height = 640,
  className,
  dialogClassName,
  onError
}) {
  const provider = useOptionalGlinkContext();
  const theme = themeProp ?? provider?.theme ?? "auto";
  const [internalOpen, setInternalOpen] = useState10(defaultOpen);
  const open = openProp ?? internalOpen;
  const [mounted, setMounted] = useState10(false);
  useEffect10(() => setMounted(true), []);
  const triggerRef = useRef9(null);
  const dialogRef = useRef9(null);
  const closeRef = useRef9(null);
  const titleId = useId();
  const onOpenChangeRef = useRef9(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const onCreatedRef = useRef9(onCreated);
  onCreatedRef.current = onCreated;
  const setOpen = useCallback4((next) => {
    setInternalOpen(next);
    onOpenChangeRef.current?.(next);
  }, []);
  useDialogFocus(open && mounted, dialogRef, {
    trapFocus: true,
    initialFocusRef: closeRef,
    returnFocusRef: triggerRef
  });
  useEffect10(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);
  const handleCreated = useCallback4(
    (requestId) => {
      onCreatedRef.current?.(requestId);
      if (closeOnCreated) setOpen(false);
    },
    [closeOnCreated, setOpen]
  );
  const heading = label ?? (kind === "bug" ? "Report bug" : "Send feedback");
  const safeHeight = Number.isFinite(height) && height > 0 ? Math.round(height) : 640;
  const triggerProps = {
    ref: triggerRef,
    type: "button",
    "aria-haspopup": "dialog",
    "aria-expanded": open,
    onClick: () => setOpen(!open)
  };
  const triggerNode = trigger ? trigger({ open }, triggerProps) : /* @__PURE__ */ jsxs11(
    "button",
    {
      ...triggerProps,
      className: cn(
        "glink-btn glink-btn-secondary glink-bug-reporter-trigger",
        className
      ),
      "data-glink-theme": theme,
      children: [
        /* @__PURE__ */ jsx13(BugIcon, { size: 14 }),
        /* @__PURE__ */ jsx13("span", { children: heading })
      ]
    }
  );
  const dialogNode = open && mounted && typeof document !== "undefined" ? createPortal2(
    /* @__PURE__ */ jsx13(
      "div",
      {
        className: "glink-overlay glink-bug-reporter-overlay",
        "data-glink-theme": theme,
        onClick: (e) => {
          if (e.target === e.currentTarget) setOpen(false);
        },
        children: /* @__PURE__ */ jsxs11(
          "div",
          {
            ref: dialogRef,
            tabIndex: -1,
            className: cn("glink-dialog glink-bug-reporter", dialogClassName),
            role: "dialog",
            "aria-modal": "true",
            "aria-labelledby": titleId,
            children: [
              /* @__PURE__ */ jsxs11("div", { className: "glink-dialog-header", children: [
                /* @__PURE__ */ jsx13("h2", { id: titleId, className: "glink-dialog-title", children: heading }),
                /* @__PURE__ */ jsx13(
                  "button",
                  {
                    ref: closeRef,
                    type: "button",
                    className: "glink-icon-btn",
                    "aria-label": "Close",
                    onClick: () => setOpen(false),
                    children: /* @__PURE__ */ jsx13(XIcon, { size: 15 })
                  }
                )
              ] }),
              /* @__PURE__ */ jsx13(
                GlinkEmbed,
                {
                  kind,
                  username,
                  projectSlug,
                  baseUrl,
                  theme: theme === "auto" ? void 0 : theme,
                  prefill,
                  prepareFile: prepareFile ?? provider?.prepareFile,
                  maxRawFileBytes: maxRawFileBytes ?? provider?.maxRawFileBytes,
                  title: typeof heading === "string" ? heading : void 0,
                  minHeight: safeHeight,
                  maxHeight: safeHeight,
                  autoResize: false,
                  className: "glink-bug-reporter-embed",
                  onCreated: handleCreated,
                  onError
                }
              )
            ]
          }
        )
      }
    ),
    document.body
  ) : null;
  return /* @__PURE__ */ jsxs11(Fragment6, { children: [
    triggerNode,
    dialogNode
  ] });
}

// src/react/spotlight.ts
function createGlinkSpotlightCommands(options) {
  const {
    onOpenReport,
    onOpenChangelog,
    onOpenRequests,
    unreadChangelogs = 0,
    unreadRequests = 0
  } = options;
  const commands = [];
  if (onOpenReport) {
    commands.push(
      {
        id: "glink:report-bug",
        label: "Report bug",
        keywords: ["bug", "issue", "problem", "error", "broken", "report", "glink"],
        onSelect: () => onOpenReport("bug"),
        meta: { glinkAction: "report", category: "bug" }
      },
      {
        id: "glink:request-feature",
        label: "Request feature",
        keywords: ["feature", "idea", "request", "feedback", "glink"],
        onSelect: () => onOpenReport("feature"),
        meta: { glinkAction: "report", category: "feature" }
      },
      {
        id: "glink:suggest-improvement",
        label: "Suggest improvement",
        keywords: ["improvement", "improve", "polish", "ux", "suggest", "glink"],
        onSelect: () => onOpenReport("improvement"),
        meta: { glinkAction: "report", category: "improvement" }
      }
    );
  }
  if (onOpenChangelog) {
    commands.push({
      id: "glink:whats-new",
      label: "What's new",
      keywords: ["changelog", "updates", "releases", "whats new", "news", "glink"],
      badge: unreadChangelogs > 0 ? String(unreadChangelogs) : void 0,
      onSelect: () => onOpenChangelog(),
      meta: { glinkAction: "changelog" }
    });
  }
  if (onOpenRequests) {
    commands.push({
      id: "glink:my-requests",
      label: "My requests",
      keywords: ["requests", "tickets", "threads", "status", "my bugs", "glink"],
      badge: unreadRequests > 0 ? String(unreadRequests) : void 0,
      onSelect: () => onOpenRequests(),
      meta: { glinkAction: "requests" }
    });
  }
  return commands;
}

// src/react/GlinkMyReports.tsx
import { useEffect as useEffect11, useState as useState11 } from "react";
import { Fragment as Fragment7, jsx as jsx14, jsxs as jsxs12 } from "react/jsx-runtime";
function GlinkMyReports({
  className,
  theme,
  showHeader = true,
  showReportButton = true,
  requestsHelpText,
  onOpenReport,
  extraContent,
  footer,
  ...dialog
}) {
  const { store, theme: providerTheme, autoFetch, desktopMode } = useGlink();
  const {
    status,
    refresh: refreshStatus,
    loading: checking,
    error: statusError
  } = useGlinkStatus();
  const { needsDesktopAuth, glinkAccount, reportingEmail } = useGlinkAccount();
  const { requests, loaded, loading, error, nextCursor, refresh } = useGlinkRequests();
  const [filter, setFilter] = useState11("all");
  const [selected, setSelected] = useState11(null);
  const [open, setOpen] = useState11(false);
  const auth = desktopMode && (needsDesktopAuth || status && !status.emailVerified && !glinkAccount || error?.code === "EMAIL_NOT_VERIFIED" || error?.code === "EMAIL_PROOF_EXPIRED");
  useEffect11(() => {
    if (!status && !autoFetch && !checking && !statusError && !auth)
      void refreshStatus().catch(() => {
      });
  }, [autoFetch, checking, status, statusError, auth, refreshStatus]);
  useEffect11(() => {
    if (status?.enabled && !auth && !loaded && !loading && !error)
      void refresh().catch(() => {
      });
  }, [status, auth, loaded, loading, error, refresh]);
  const visible = requests.filter(
    (item) => filter === "all" || item.closed === (filter === "closed")
  );
  const failure = error ?? (!status && statusError);
  const empty = loaded && !loading && !failure && !visible.length && !nextCursor;
  const reportButton = showReportButton && /* @__PURE__ */ jsx14(
    "button",
    {
      type: "button",
      className: "glink-btn glink-btn-primary glink-btn-xs",
      onClick: () => onOpenReport ? onOpenReport(dialog.defaultCategory) : setOpen(true),
      children: "+ Report"
    }
  );
  return /* @__PURE__ */ jsxs12(
    "section",
    {
      className: cn("glink-my-reports", className),
      "data-glink-theme": theme ?? providerTheme,
      "aria-label": "My reports",
      children: [
        showHeader && /* @__PURE__ */ jsx14("h2", { className: "glink-dialog-title", children: "My reports" }),
        auth ? /* @__PURE__ */ jsx14(GlinkDesktopAuthPanel, { initialEmail: reportingEmail ?? "" }) : selected ? /* @__PURE__ */ jsx14(
          GlinkThreadView,
          {
            requestId: selected,
            onBack: () => setSelected(null),
            prepareFile: dialog.prepareFile,
            maxRawFileBytes: dialog.maxRawFileBytes
          }
        ) : status && !status.enabled ? /* @__PURE__ */ jsx14("div", { className: "glink-empty", children: "Reporting unavailable." }) : /* @__PURE__ */ jsxs12(Fragment7, { children: [
          requestsHelpText && /* @__PURE__ */ jsx14("div", { className: "glink-reports-help", children: requestsHelpText }),
          /* @__PURE__ */ jsxs12("div", { className: "glink-reports-actions", children: [
            /* @__PURE__ */ jsx14("div", { className: "glink-segmented", role: "group", "aria-label": "Status", children: ["all", "open", "closed"].map((value) => /* @__PURE__ */ jsx14(
              "button",
              {
                type: "button",
                "aria-pressed": filter === value,
                className: cn(
                  "glink-segmented-btn",
                  filter === value && "glink-segmented-btn-active"
                ),
                onClick: () => setFilter(value),
                children: value === "all" ? "All" : value === "open" ? "Open" : "Closed"
              },
              value
            )) }),
            /* @__PURE__ */ jsx14(
              "button",
              {
                type: "button",
                className: "glink-icon-btn",
                "aria-label": "Refresh",
                title: "Refresh",
                disabled: loading || checking,
                onClick: () => void (status ? refresh() : refreshStatus()).catch(() => {
                }),
                children: /* @__PURE__ */ jsx14(RotateCcwIcon, { size: 15 })
              }
            ),
            !empty && reportButton
          ] }),
          failure && /* @__PURE__ */ jsx14("div", { className: "glink-alert glink-alert-error", role: "alert", children: failure.message }),
          !loaded && !failure && /* @__PURE__ */ jsx14("div", { className: "glink-empty", role: "status", children: "Loading reports\u2026" }),
          empty && /* @__PURE__ */ jsxs12("div", { className: "glink-empty", children: [
            filter === "all" ? "No reports yet." : `No ${filter} reports.`,
            reportButton
          ] }),
          visible.length > 0 && /* @__PURE__ */ jsx14(
            RequestList,
            {
              requests: visible,
              onSelect: setSelected,
              showZeroComments: true
            }
          ),
          nextCursor && /* @__PURE__ */ jsx14(
            "button",
            {
              type: "button",
              className: "glink-btn glink-btn-secondary glink-btn-xs",
              disabled: loading,
              onClick: () => void store.fetchRequests({ cursor: nextCursor }).catch(() => {
              }),
              children: loading ? "Loading\u2026" : "Load more"
            }
          ),
          extraContent,
          footer
        ] }),
        !onOpenReport && /* @__PURE__ */ jsx14(
          GlinkReportDialog,
          {
            ...dialog,
            theme,
            open,
            onOpenChange: setOpen
          }
        )
      ]
    }
  );
}

export {
  GLINK_PREPARE_FILE_EXTRA_ACCEPT,
  GlinkProvider,
  useGlink,
  useGlinkStatus,
  useGlinkBell,
  useGlinkChangelogs,
  useGlinkRequests,
  useGlinkThread,
  useGlinkUpload,
  useGlinkAccount,
  GlinkDigestView,
  BellIcon,
  MegaphoneIcon,
  BugIcon,
  GlinkClaimModal,
  GlinkDesktopAuthPanel,
  GlinkAttachmentPicker,
  GlinkReportDialog,
  GlinkThreadView,
  GlinkNotificationBell,
  GlinkUpdates,
  GlinkEmbed,
  GlinkBugReporter,
  createGlinkSpotlightCommands,
  GlinkMyReports
};
//# sourceMappingURL=chunk-BUJMRAWW.js.map