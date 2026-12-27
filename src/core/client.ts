import {
  isAllowedRemoteUrl,
  validateGlinkScopeToken,
  validateGlinkVisibilityMode,
} from "./embed.js";
import {
  GlinkApiError,
  type GlinkChangelogsResponse,
  type GlinkClaimConfirmResult,
  type GlinkClaimHandoff,
  type GlinkClaimPreview,
  type GlinkCloseReopenResponse,
  type GlinkComment,
  type GlinkCreatedRequest,
  type GlinkCreateRequestInput,
  type GlinkEmbedKind,
  type GlinkEmbedTheme,
  type GlinkEmbedUrlResponse,
  type GlinkListChangelogsOptions,
  type GlinkOkCountResponse,
  type GlinkOkResponse,
  type GlinkRequestsResponse,
  type GlinkRequestStatusFilter,
  type GlinkStatus,
  type GlinkThread,
  type GlinkUploadedFile,
  type GlinkUploadInitResponse,
  type GlinkVerifyConfirm,
  type GlinkVerifyStart,
  type GlinkVisibilityMode,
} from "./types.js";

export const GLINK_ALLOWED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
] as const;

export const GLINK_ALLOWED_VIDEO_TYPES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
] as const;

export const GLINK_ALLOWED_UPLOAD_TYPES = [
  ...GLINK_ALLOWED_IMAGE_TYPES,
  ...GLINK_ALLOWED_VIDEO_TYPES,
] as const;

export const GLINK_MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MiB
export const GLINK_MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MiB

export const GLINK_DEFAULT_MAX_RAW_IMAGE_BYTES = 50 * 1024 * 1024;
export const GLINK_DEFAULT_MAX_RAW_VIDEO_BYTES = 500 * 1024 * 1024;

const IMAGE_TYPE_SET = new Set<string>(GLINK_ALLOWED_IMAGE_TYPES);
const VIDEO_TYPE_SET = new Set<string>(GLINK_ALLOWED_VIDEO_TYPES);

export function isGlinkImageMime(mimeType: string): boolean {
  return IMAGE_TYPE_SET.has(mimeType.toLowerCase());
}

export function isGlinkVideoMime(mimeType: string): boolean {
  return VIDEO_TYPE_SET.has(mimeType.toLowerCase());
}

export function validateGlinkUploadFile(file: {
  name?: string;
  type: string;
  size: number;
}): void {
  const mime = (file.type || "").toLowerCase();
  const isImage = IMAGE_TYPE_SET.has(mime);
  const isVideo = VIDEO_TYPE_SET.has(mime);

  if (!isImage && !isVideo) {
    throw new GlinkApiError(
      `Unsupported file type "${file.type || "unknown"}". Allowed: PNG, JPEG, GIF, WebP, AVIF, MP4, WebM, MOV.`,
      400,
      "INVALID_FILE_TYPE",
    );
  }

  if (file.size <= 0) {
    throw new GlinkApiError("File is empty.", 400, "EMPTY_FILE");
  }

  if (isImage && file.size > GLINK_MAX_IMAGE_BYTES) {
    throw new GlinkApiError(
      `Image exceeds 10 MiB limit (${(file.size / (1024 * 1024)).toFixed(1)} MiB).`,
      400,
      "FILE_TOO_LARGE",
    );
  }

  if (isVideo && file.size > GLINK_MAX_VIDEO_BYTES) {
    throw new GlinkApiError(
      `Video exceeds 100 MiB limit (${(file.size / (1024 * 1024)).toFixed(1)} MiB).`,
      400,
      "FILE_TOO_LARGE",
    );
  }
}

export interface GlinkClientOptions {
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

export interface GlinkUploadFileOptions {
  onProgress?: (progress: number) => void;
  onProgressError?: (error: unknown) => void;
  emailProof?: string;
  signal?: AbortSignal;
}

function notifyUploadProgress(
  onProgress: ((progress: number) => void) | undefined,
  progress: number,
  onProgressError?: (error: unknown) => void,
): void {
  if (!onProgress) return;
  try {
    onProgress(progress);
  } catch (err) {
    if (onProgressError) {
      try {
        onProgressError(err);
      } catch {
        // Never allow observer error handlers to fail uploads
      }
    } else if (typeof console !== "undefined" && typeof console.error === "function") {
      console.error("[glink] upload onProgress callback failed:", err);
    }
  }
}

export interface GlinkEmbedUrlQuery {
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

export interface GlinkClient {
  readonly baseUrl: string;
  readonly intake?: import("./intake.js").GlinkIntakeClient;
  markRepliesRead?(): void;
  /** Intake counts individual owner replies in its badge. */
  getUnreadReplyCount?(id: string): number;
  getStatus(signal?: AbortSignal, scope?: GlinkListChangelogsOptions): Promise<GlinkStatus>;
  getChangelogs(
    options?: GlinkListChangelogsOptions,
  ): Promise<GlinkChangelogsResponse>;
  listChangelogs(
    options?: GlinkListChangelogsOptions,
  ): Promise<GlinkChangelogsResponse>;
  markChangelogsSeen(ids?: string[]): Promise<GlinkOkCountResponse>;
  markChangelogsRead(ids?: string[]): Promise<GlinkOkCountResponse>;
  markChangelogsUnread(ids: string[]): Promise<GlinkOkCountResponse>;
  getRequests(options?: {
    cursor?: string;
    status?: GlinkRequestStatusFilter;
    signal?: AbortSignal;
  }): Promise<GlinkRequestsResponse>;
  createRequest(input: GlinkCreateRequestInput): Promise<GlinkCreatedRequest>;
  getRequest(
    id: string,
    options?: { signal?: AbortSignal },
  ): Promise<GlinkThread>;
  markRequestRead(id: string): Promise<GlinkOkResponse>;
  markRequestUnread(id: string): Promise<GlinkOkResponse>;
  addComment(
    requestId: string,
    input: { text: string; imageIds?: string[] },
  ): Promise<GlinkComment>;
  closeRequest(id: string): Promise<GlinkCloseReopenResponse>;
  reopenRequest(id: string): Promise<GlinkCloseReopenResponse>;
  createUpload(input: {
    fileName: string;
    fileType: string;
    fileSize: number;
    emailProof?: string;
    signal?: AbortSignal;
  }): Promise<GlinkUploadInitResponse>;
  uploadFile(
    file: File,
    options?: GlinkUploadFileOptions,
  ): Promise<GlinkUploadedFile>;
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

export function assertNoRedirect(res: Response): void {
  if (
    res.type === "opaqueredirect" ||
    (res.status >= 300 && res.status < 400)
  ) {
    throw new GlinkApiError(
      "Unexpected redirect",
      res.status || 0,
      "REDIRECT_REJECTED",
    );
  }
}

export async function parseGlinkErrorResponse(res: Response): Promise<GlinkApiError> {
  let body: unknown = null;
  let message = `Request failed with status ${res.status}`;
  let code: string | undefined;

  try {
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      body = await res.json();
      if (body && typeof body === "object") {
        const record = body as Record<string, unknown>;
        if (typeof record.error === "string" && record.error.trim()) {
          message = record.error;
        } else if (typeof record.message === "string" && record.message.trim()) {
          message = record.message;
        }
        if (typeof record.code === "string" && record.code.trim()) {
          code = record.code;
        }
      }
    } else {
      const text = await res.text();
      if (text.trim()) {
        message = text.trim().slice(0, 300);
      }
    }
  } catch {
    // Keep fallback status message
  }

  return new GlinkApiError(message, res.status, code, body);
}

export function createGlinkClient(options: GlinkClientOptions = {}): GlinkClient {
  const baseUrl = (options.baseUrl ?? "/api/glink").replace(/\/+$/, "");
  const credentials = options.credentials ?? "include";
  const defaultHeaders = options.headers ?? {};

  const resolveFetch = (): typeof fetch => {
    const fn = options.fetchImpl ?? globalThis.fetch;
    if (typeof fn !== "function") {
      throw new GlinkApiError("fetch implementation is not available.", 0, "NO_FETCH");
    }
    return fn;
  };

  async function requestJson<T>(
    path: string,
    init: {
      method?: string;
      body?: unknown;
      signal?: AbortSignal;
      headers?: Record<string, string>;
      allowEmptyResponse?: boolean;
    } = {},
  ): Promise<T> {
    const fetchFn = resolveFetch();
    const dynamicHeaders = options.getHeaders
      ? await options.getHeaders()
      : undefined;
    // Always include a non-safelisted header ("X-Requested-With": "glink") so
    // state-changing requests cannot be forged as CORS simple requests (e.g.
    // cross-site <form method="post">). Host BFFs should require this header
    // alongside SameSite / CSRF protections.
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...defaultHeaders,
      ...dynamicHeaders,
      ...init.headers,
      "X-Requested-With": "glink",
    };

    let serializedBody: string | undefined;
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(init.body);
    }

    const res = await fetchFn(`${baseUrl}${path}`, {
      method: init.method ?? "GET",
      credentials,
      redirect: "manual",
      headers,
      body: serializedBody,
      signal: init.signal,
    });

    assertNoRedirect(res);

    if (!res.ok) {
      throw await parseGlinkErrorResponse(res);
    }

    if (res.status === 204) {
      if (init.allowEmptyResponse) {
        return undefined as T;
      }
      throw new GlinkApiError(
        "Unexpected empty response (204 No Content).",
        204,
        "EMPTY_RESPONSE",
      );
    }

    return (await res.json()) as T;
  }

  function fetchChangelogsList(
    opts?: GlinkListChangelogsOptions,
  ): Promise<GlinkChangelogsResponse> {
    const params = new URLSearchParams();
    if (opts?.limit !== undefined) {
      params.set("limit", String(opts.limit));
    }
    params.set("channel", validateGlinkScopeToken(opts?.channel?.trim() || "stable", "channel"));
    if (opts?.app !== undefined && opts.app.trim() !== "") {
      params.set("app", validateGlinkScopeToken(opts.app, "app"));
    }
    const mode = opts?.mode ?? opts?.visibilityMode;
    if (mode !== undefined) {
      params.set("mode", validateGlinkVisibilityMode(mode));
    }
    const query = params.toString();
    return requestJson<GlinkChangelogsResponse>(
      query ? `/changelogs?${query}` : "/changelogs",
      { signal: opts?.signal },
    );
  }

  const client: GlinkClient = {
    baseUrl,

    getStatus(signal, scope) {
      const params = new URLSearchParams({
        channel: validateGlinkScopeToken(scope?.channel?.trim() || "stable", "channel"),
      });
      if (scope?.app) params.set("app", validateGlinkScopeToken(scope.app, "app"));
      const mode = scope?.mode ?? scope?.visibilityMode;
      if (mode) params.set("mode", validateGlinkVisibilityMode(mode));
      return requestJson<GlinkStatus>(`/status?${params}`, { signal });
    },

    getChangelogs(opts) {
      return fetchChangelogsList(opts);
    },

    listChangelogs(opts) {
      return fetchChangelogsList(opts);
    },

    async markChangelogsSeen(ids) {
      const res = await requestJson<GlinkOkCountResponse | undefined>(
        "/changelogs/seen",
        {
          method: "POST",
          body: ids ? { ids } : {},
          allowEmptyResponse: true,
        },
      );
      return res ?? { ok: true, count: 0 };
    },

    async markChangelogsRead(ids) {
      const res = await requestJson<GlinkOkCountResponse | undefined>(
        "/changelogs/read",
        {
          method: "POST",
          body: ids ? { ids } : {},
          allowEmptyResponse: true,
        },
      );
      return res ?? { ok: true, count: 0 };
    },

    async markChangelogsUnread(ids) {
      const res = await requestJson<GlinkOkCountResponse | undefined>(
        "/changelogs/unread",
        {
          method: "POST",
          body: { ids },
          allowEmptyResponse: true,
        },
      );
      return res ?? { ok: true, count: 0 };
    },

    getRequests(opts) {
      const params = new URLSearchParams();
      if (opts?.status) {
        params.set("status", opts.status);
      }
      const query = params.toString();
      return requestJson<GlinkRequestsResponse>(
        query ? `/requests?${query}` : "/requests",
        { signal: opts?.signal },
      );
    },

    createRequest(input) {
      return requestJson<GlinkCreatedRequest>("/requests", {
        method: "POST",
        body: input,
      });
    },

    getRequest(id, opts) {
      const encodedId = encodeURIComponent(id);
      return requestJson<GlinkThread>(`/requests/${encodedId}`, {
        signal: opts?.signal,
      });
    },

    async markRequestRead(id) {
      const res = await requestJson<GlinkOkResponse | undefined>(
        `/requests/${encodeURIComponent(id)}/read`,
        { method: "POST", allowEmptyResponse: true },
      );
      return res ?? { ok: true };
    },

    async markRequestUnread(id) {
      const res = await requestJson<GlinkOkResponse | undefined>(
        `/requests/${encodeURIComponent(id)}/unread`,
        { method: "POST", allowEmptyResponse: true },
      );
      return res ?? { ok: true };
    },

    addComment(requestId, input) {
      return requestJson<GlinkComment>(
        `/requests/${encodeURIComponent(requestId)}/comments`,
        {
          method: "POST",
          body: input,
        },
      );
    },

    closeRequest(id) {
      return requestJson<GlinkCloseReopenResponse>(
        `/requests/${encodeURIComponent(id)}/close`,
        { method: "POST" },
      );
    },

    reopenRequest(id) {
      return requestJson<GlinkCloseReopenResponse>(
        `/requests/${encodeURIComponent(id)}/reopen`,
        { method: "POST" },
      );
    },

    createUpload(input) {
      const { signal, ...payload } = input;
      return requestJson<GlinkUploadInitResponse>("/uploads", {
        method: "POST",
        body: payload,
        signal,
      });
    },

    async uploadFile(file, opts = {}) {
      validateGlinkUploadFile(file);
      notifyUploadProgress(opts.onProgress, 0, opts.onProgressError);

      const fileName = file.name || `upload-${Date.now()}`;
      const fileType = file.type;

      const init = await client.createUpload({
        fileName,
        fileType,
        fileSize: file.size,
        emailProof: opts.emailProof,
        signal: opts.signal,
      });

      notifyUploadProgress(opts.onProgress, 0.2, opts.onProgressError);

      if (!isAllowedRemoteUrl(init.uploadUrl)) {
        throw new GlinkApiError(
          `Invalid presigned upload URL "${init.uploadUrl}". Only https:// (or localhost http://) URLs are allowed.`,
          0,
          "INVALID_UPLOAD_URL",
        );
      }

      // Direct PUT of raw bytes to presigned object-storage URL:
      // NEVER send API keys or host-app cookies to S3/R2!
      const fetchFn = resolveFetch();
      const putRes = await fetchFn(init.uploadUrl, {
        method: "PUT",
        credentials: "omit",
        redirect: "manual",
        headers: {
          "Content-Type": fileType,
        },
        body: file,
        signal: opts.signal,
      });

      assertNoRedirect(putRes);

      if (!putRes.ok) {
        throw await parseGlinkErrorResponse(putRes);
      }

      notifyUploadProgress(opts.onProgress, 1, opts.onProgressError);

      return {
        imageId: init.imageId,
        publicUrl: init.publicUrl,
        fileName,
        fileType,
      };
    },

    startVerify() {
      return requestJson<GlinkVerifyStart>("/verify/start", {
        method: "POST",
      });
    },

    confirmVerify(input) {
      return requestJson<GlinkVerifyConfirm>("/verify/confirm", {
        method: "POST",
        body: input,
      });
    },

    getAccountConnectUrl(opts = {}) {
      const params = new URLSearchParams();
      if (opts.popup) {
        params.set("popup", "1");
      }
      if (opts.returnTo) {
        params.set("returnTo", opts.returnTo);
      }
      const query = params.toString();
      return query
        ? `${baseUrl}/account/connect?${query}`
        : `${baseUrl}/account/connect`;
    },

    async disconnectAccount() {
      const res = await requestJson<GlinkOkResponse | undefined>("/account", {
        method: "DELETE",
        allowEmptyResponse: true,
      });
      return res ?? { ok: true };
    },

    startClaimHandoff() {
      return requestJson<GlinkClaimHandoff>("/account/claim-handoff", {
        method: "POST",
      });
    },

    previewClaim(handoffToken) {
      return requestJson<GlinkClaimPreview>("/account/claim/preview", {
        method: "POST",
        body: { handoffToken },
      });
    },

    confirmClaim(input) {
      return requestJson<GlinkClaimConfirmResult>("/account/claim/confirm", {
        method: "POST",
        body: {
          handoffToken: input.handoffToken,
          requestIds: input.requestIds,
          dismissIds: input.dismissIds ?? [],
        },
      });
    },

    getEmbedUrl(query) {
      const params = new URLSearchParams();
      // BFFs only know the canonical request form kind.
      params.set(
        "kind",
        query.kind === "bug" || query.kind === "feedback"
          ? "create-request"
          : query.kind,
      );
      if (query.slug) params.set("slug", query.slug);
      if (query.versionFrom) params.set("versionFrom", query.versionFrom);
      if (query.versionTo) params.set("versionTo", query.versionTo);
      if (query.theme) params.set("theme", query.theme);
      if (query.backgroundColor) params.set("backgroundColor", query.backgroundColor);
      if (query.channel !== undefined && query.channel.trim() !== "") {
        params.set("channel", validateGlinkScopeToken(query.channel, "channel"));
      }
      if (query.app !== undefined && query.app.trim() !== "") {
        params.set("app", validateGlinkScopeToken(query.app, "app"));
      }
      if (query.mode !== undefined) {
        params.set("mode", validateGlinkVisibilityMode(query.mode));
      }
      if (query.switcher !== undefined) {
        params.set("switcher", query.switcher ? "true" : "false");
      }
      const shouldAuth = query.authenticated ?? query.mintSession ?? false;
      params.set("authenticated", shouldAuth ? "1" : "0");
      if (query.mintSession !== undefined) {
        params.set("mintSession", query.mintSession ? "1" : "0");
      }
      if (query.activationId) params.set("activationId", query.activationId);
      return requestJson<GlinkEmbedUrlResponse>(
        `/embed-url?${params.toString()}`,
        { signal: query.signal },
      );
    },
  };

  return client;
}
