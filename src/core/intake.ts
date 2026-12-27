import { GLINK_ALLOWED_UPLOAD_TYPES, isGlinkVideoMime } from "./client.js";
import { isAllowedRemoteUrl, validateGlinkScopeToken } from "./embed.js";
import { solveGlinkPow } from "./pow.js";
import { GlinkApiError, type GlinkCategory } from "./types.js";
import type {
  IntakeAttachment,
  IntakeChallenge,
  IntakeChangelog,
  IntakeChannel,
  IntakeClaimLink,
  IntakeComment,
  IntakeDigest,
  IntakeNewReport,
  IntakeReport,
  IntakeStatus,
  IntakeTokenStore,
} from "./intake-types.js";

export interface GlinkIntakeOptions {
  intakeKey: string;
  baseOrigin?: string;
  channel?: IntakeChannel;
  appSlug?: string;
  currentVersion?: string;
  lastSeenVersion?: string;
  reporterTokenStorage?: IntakeTokenStore;
  fetchImpl?: typeof fetch;
}

const INTAKE_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export function intakeChannel(value: string = "stable"): IntakeChannel {
  if (typeof value !== "string" || !INTAKE_NAME.test(value)) {
    throw new Error("Invalid Intake channel.");
  }
  return value;
}

// Go validates the byte length after json.Marshal, including its HTML escapes.
export function sanitizeIntakeMeta(
  input: Record<string, unknown> | undefined,
  currentVersion?: string,
): NonNullable<IntakeNewReport["meta"]> {
  const meta: NonNullable<IntakeNewReport["meta"]> = {};
  const encoder = new TextEncoder();
  let bytes = 2; // JSON braces
  let count = 0;

  function add(key: string, value: unknown) {
    if (!INTAKE_NAME.test(key) || Object.hasOwn(meta, key)) return;
    if (
      typeof value !== "string" &&
      typeof value !== "boolean" &&
      !(typeof value === "number" && Number.isFinite(value)) &&
      value !== null
    )
      return;
    // The limit counts Unicode code points, not UTF-16 code units.
    const scalar =
      typeof value === "string"
        ? Array.from(value.slice(0, 1000)).slice(0, 500).join("")
        : value;
    const encoded = JSON.stringify(scalar).replace(
      /[<>&\u2028\u2029]/g,
      "\\u0000",
    );
    const size =
      key.length + 3 + encoder.encode(encoded).length + (count ? 1 : 0);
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

export const GLINK_INTAKE_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const GLINK_INTAKE_MAX_VIDEO_BYTES = 25 * 1024 * 1024;
export const GLINK_INTAKE_MAX_FILES = 5;
/** @deprecated Use the per-type Intake limits instead. */
export const GLINK_INTAKE_MAX_BYTES = GLINK_INTAKE_MAX_IMAGE_BYTES;

export const GLINK_INTAKE_UPLOAD_TYPES: readonly string[] =
  GLINK_ALLOWED_UPLOAD_TYPES.filter((type) => type !== "video/quicktime");

const INTAKE_MIME_BY_EXTENSION = new Map([
  ["mp4", "video/mp4"],
  ["webm", "video/webm"],
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["avif", "image/avif"],
]);

export function intakeFileMime(file: Blob & { name?: string }) {
  if (file.type) return file.type.toLowerCase();
  const extension = file.name?.match(/\.([^.]+)$/)?.[1]?.toLowerCase();
  return INTAKE_MIME_BY_EXTENSION.get(extension ?? "") ?? "";
}

export function validateIntakeFile(file: Blob) {
  const mime = intakeFileMime(file);
  const video = isGlinkVideoMime(mime);
  const max = video
    ? GLINK_INTAKE_MAX_VIDEO_BYTES
    : GLINK_INTAKE_MAX_IMAGE_BYTES;
  if (!file.size) throw new Error("File is empty.");
  if (file.size > max) {
    throw new Error(
      `${video ? "Video" : "Image"} exceeds ${max / 1024 ** 2} MiB limit.`,
    );
  }
  if (!GLINK_INTAKE_UPLOAD_TYPES.includes(mime)) {
    throw new Error("Choose PNG, JPEG, GIF, WebP, AVIF, MP4 or WebM.");
  }
}

function reporterToken(storage: IntakeTokenStore) {
  let pending: Promise<string> | undefined;
  async function load() {
    // Keep synchronous storage read and initialization in the same turn.
    const value = storage.get();
    const saved =
      typeof value === "string" || value == null ? value : await value;
    if (saved != null) {
      if (!/^[!-~]{32,256}$/.test(saved)) throw new Error();
      return saved;
    }
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = Array.from(bytes, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    await storage.set(token);
    return token;
  }
  async function initialize(): Promise<string> {
    // Serialize first use across tabs and Electron windows when available.
    let entered = false;
    try {
      if (globalThis.navigator?.locks) {
        return await navigator.locks.request("glink-reporter", () => {
          entered = true;
          return load();
        });
      }
    } catch (error) {
      // Only a denied lock may fall back. Never retry a failed storage operation.
      if (
        entered ||
        (error as { name?: string } | null)?.name !== "SecurityError"
      ) {
        throw error;
      }
    }
    return load();
  }
  return () =>
    (pending ??= initialize().catch(() => {
      pending = undefined;
      throw new Error(
        "Reporter storage unavailable. Check storage access and retry.",
      );
    }));
}

function query(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) {
    if (v !== undefined && v !== "") params.set(k, String(v));
  }
  return params.size ? "?" + params.toString() : "";
}

function pathId(id: string) {
  if (!id || id === "." || id === "..") throw new Error("Invalid Intake ID.");
  return encodeURIComponent(id);
}

export function createGlinkIntakeClient(options: GlinkIntakeOptions) {
  const {
    intakeKey,
    channel = "stable",
    appSlug,
    currentVersion,
    lastSeenVersion,
  } = options;
  if (!/^gl_intake_[a-f0-9]{64}$/i.test(intakeKey))
    throw new Error("Invalid Intake key.");
  intakeChannel(channel);
  const url = new URL(options.baseOrigin ?? "https://glink.so");
  if (
    !isAllowedRemoteUrl(url.href) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("Expected an HTTPS Intake origin.");
  }
  const baseUrl = url.origin + "/api/intake/v1";
  // A project key can rotate. The reporter identity belongs to the install.
  const slot = "glink:reporter:" + url.origin;
  const token = reporterToken(
    options.reporterTokenStorage ?? {
      get: () => localStorage.getItem(slot),
      set: (value) => localStorage.setItem(slot, value),
    },
  );

  async function send(
    path: string,
    {
      method = "GET",
      body,
      signal,
      publicRead = false,
      headers = {},
    }: {
      method?: "POST" | "GET";
      body?: Blob | string;
      signal?: AbortSignal;
      publicRead?: boolean;
      headers?: Record<string, string>;
    } = {},
  ) {
    headers["X-Glink-Intake-Key"] = intakeKey;
    if (!publicRead) headers["X-Glink-Reporter-Token"] = await token();
    if (body !== undefined)
      headers["Content-Type"] =
        typeof body === "string"
          ? "application/json"
          : "application/octet-stream";
    const res = await (options.fetchImpl ?? fetch)(baseUrl + path, {
      method,
      signal,
      headers,
      body,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store",
    });
    if (!res.ok) {
      const problem = await res.json().catch(() => null);
      const safe = (value: unknown) =>
        typeof value === "string" &&
        ![intakeKey, headers["X-Glink-Reporter-Token"]].some(
          (sent) => sent && value.includes(sent),
        )
          ? value
          : undefined;
      throw new GlinkApiError(
        safe(problem?.error) ?? "Intake request failed.",
        res.status,
        safe(problem?.code),
        {
          retryAfter: Number(res.headers.get("Retry-After")) || null,
        },
      );
    }
    return res;
  }

  async function json<T>(
    path: string,
    init?: Parameters<typeof send>[1],
  ): Promise<T> {
    return (await send(path, init)).json();
  }

  async function proof(signal?: AbortSignal) {
    const challenge = await json<IntakeChallenge>("/challenge", {
      method: "POST",
      publicRead: true,
      signal,
    });
    return {
      challengeId: challenge.challengeId,
      solution: await solveGlinkPow(challenge, signal),
    };
  }

  function scope(selected = channel, app = appSlug) {
    return {
      channel: intakeChannel(selected),
      app: app ? validateGlinkScopeToken(app, "app") : undefined,
    };
  }
  type Scope = { channel?: IntakeChannel; app?: string; signal?: AbortSignal };

  return {
    baseUrl,
    getStatus({
      since,
      channel,
      app,
      signal,
    }: Scope & { since?: string } = {}) {
      return json<IntakeStatus>(
        "/status" + query({ ...scope(channel, app), since }),
        { signal },
      );
    },
    getChangelogs({
      channel,
      app,
      limit,
      signal,
    }: Scope & { limit?: number } = {}) {
      return json<{ changelogs: IntakeChangelog[] }>(
        "/changelogs" + query({ ...scope(channel, app), limit }),
        { signal, publicRead: true },
      );
    },
    getDigest(
      fromVersion = lastSeenVersion,
      toVersion = currentVersion,
      selected = channel,
      app = appSlug,
      signal?: AbortSignal,
    ) {
      return json<IntakeDigest>(
        "/changelogs/digest" +
          query({ fromVersion, toVersion, ...scope(selected, app) }),
        { signal, publicRead: true },
      );
    },
    getCategories(signal?: AbortSignal) {
      return json<{ categories: GlinkCategory[] }>("/categories", {
        signal,
        publicRead: true,
      });
    },
    async uploadAttachment(file: Blob, signal?: AbortSignal) {
      validateIntakeFile(file);
      const { challengeId, solution } = await proof(signal);
      const { attachment } = await json<{ attachment: IntakeAttachment }>(
        "/attachments",
        {
          method: "POST",
          signal,
          body: file,
          headers: {
            "X-Glink-Pow-Challenge": challengeId,
            "X-Glink-Pow-Nonce": solution,
          },
        },
      );
      return attachment;
    },
    async getAttachment(id: string, signal?: AbortSignal) {
      return (await send("/attachments/" + pathId(id), { signal })).blob();
    },
    async createReport(
      report: Omit<IntakeNewReport, "meta"> & {
        meta?: Record<string, unknown>;
      },
      signal?: AbortSignal,
    ) {
      if (
        report.title.length > 200 ||
        report.content.length > 10_000 ||
        (report.attachmentIds?.length ?? 0) > GLINK_INTAKE_MAX_FILES
      ) {
        throw new Error("Report exceeds Intake limits.");
      }
      const meta =
        report.meta || currentVersion
          ? sanitizeIntakeMeta(report.meta, currentVersion)
          : undefined;
      const body = JSON.stringify({
        ...report,
        meta,
        ...(await proof(signal)),
      });
      return json<{ report: IntakeReport } & IntakeClaimLink>("/reports", {
        method: "POST",
        body,
        signal,
      });
    },
    getReports({
      limit,
      cursor,
      signal,
    }: { limit?: number; cursor?: string; signal?: AbortSignal } = {}) {
      return json<{ reports: IntakeReport[]; nextCursor: string | null }>(
        "/reports" + query({ limit, cursor }),
        { signal },
      );
    },
    getReport(id: string, signal?: AbortSignal) {
      return json<{ report: IntakeReport }>("/reports/" + pathId(id), {
        signal,
      });
    },
    async addComment(
      id: string,
      text: string,
      attachmentIds: string[] = [],
      signal?: AbortSignal,
    ) {
      if (text.length > 4000 || attachmentIds.length > GLINK_INTAKE_MAX_FILES)
        throw new Error("Reply exceeds Intake limits.");
      return json<{ comment: IntakeComment }>(
        `/reports/${pathId(id)}/comments`,
        {
          method: "POST",
          body: JSON.stringify({ text, attachmentIds }),
          signal,
        },
      );
    },
    createClaimLink(id: string, signal?: AbortSignal) {
      return json<IntakeClaimLink>(`/reports/${pathId(id)}/claim-link`, {
        method: "POST",
        signal,
      });
    },
  };
}

export type GlinkIntakeClient = ReturnType<typeof createGlinkIntakeClient>;
