// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createGlinkIntakeClient,
  createGlinkStore,
  GLINK_INTAKE_MAX_BYTES,
  GLINK_INTAKE_MAX_VIDEO_BYTES,
  GLINK_INTAKE_MAX_IMAGE_BYTES,
  GLINK_INTAKE_MAX_FILES,
  solveGlinkPow,
  type IntakeTokenStore,
} from "../../core.js";
import { createIntakeAdapter } from "../intake-adapter.js";

const intakeKey = "gl_intake_" + "a".repeat(64);
const challenge = { challengeId: "test", nonce: "sample", difficultyBits: 9 };
const json = (value: unknown) => Response.json(value);

function mockStorage() {
  let saved: string | null = null;
  return {
    get: vi.fn(async () => saved),
    set: vi.fn(async (value: string) => {
      saved = value;
    }),
  };
}

function mockClient(storage: IntakeTokenStore = mockStorage()) {
  const calls: { url: URL; init: RequestInit; headers: Headers }[] = [];
  let challenges = 0;
  const fetchImpl: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init, headers: new Headers(init.headers) });
    if (url.pathname.endsWith("/challenge"))
      return json({ ...challenge, challengeId: String(++challenges) });
    if (url.pathname.endsWith("/attachments"))
      return json({ attachment: { id: "file" } });
    if (url.pathname.endsWith("/attachments/file"))
      return new Response("bytes");
    if (url.pathname.endsWith("/changelogs")) return json({ changelogs: [] });
    if (url.pathname.endsWith("/reports"))
      return json({
        report: { id: "r" },
        claimExpiresAt: "later",
        reports: [],
      });
    return json({});
  };
  return {
    calls,
    fetchImpl,
    client: createGlinkIntakeClient({
      intakeKey,
      reporterTokenStorage: storage,
      fetchImpl,
    }),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("Intake v1", () => {
  it("uses the first decimal solution including non-byte-aligned difficulty", async () => {
    expect(await solveGlinkPow({ nonce: "sample", difficultyBits: 0 })).toBe(
      "0",
    );
    const solution = await solveGlinkPow(challenge);
    const digest = new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode("sample:" + solution),
      ),
    );
    expect(digest[0]).toBe(0);
    expect(digest[1]!).toBeLessThan(128);
    expect(solution).toBe("59");
  });
  it("uses elapsed time even when the device clock is ahead of the server", async () => {
    const skewed = { ...challenge, expiresAt: "2001-01-01T00:00:00Z" };
    await expect(solveGlinkPow(skewed)).resolves.toBe("59");
    const now = vi.fn().mockReturnValueOnce(42).mockReturnValue(300_042);
    vi.stubGlobal("performance", { now });
    await expect(solveGlinkPow(skewed)).rejects.toThrow("expired");
  });

  it("rejects unsupported and cancelled challenges", async () => {
    await expect(
      solveGlinkPow({ ...challenge, difficultyBits: 32 }),
    ).rejects.toThrow("Unsupported");
    await expect(
      solveGlinkPow(challenge, AbortSignal.abort()),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
  it("persists 256 random bits across reload and key rotation, with no identity on public reads", async () => {
    const slots = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => slots.get(k) ?? null,
      setItem: (k: string, v: string) => slots.set(k, v),
    });
    const { calls, fetchImpl } = mockClient();
    const client = createGlinkIntakeClient({ intakeKey, fetchImpl });
    await client.getChangelogs();
    expect(calls[0]!.headers.has("X-Glink-Reporter-Token")).toBe(false);
    expect(slots.size).toBe(0);
    await Promise.all([client.getStatus(), client.getReports()]);
    await createGlinkIntakeClient({
      intakeKey: "gl_intake_" + "b".repeat(64),
      fetchImpl,
    }).getReport("r");
    const saved = Array.from(slots.values())[0]!;
    expect(/^[a-f0-9]{64}$/.test(saved)).toBe(true);
    expect(
      calls
        .slice(1)
        .every((c) => c.headers.get("X-Glink-Reporter-Token") === saved),
    ).toBe(true);
  });
  it("shares one async initialization and retries locked storage without replacing the token", async () => {
    const storage = mockStorage();
    storage.get.mockRejectedValueOnce(new Error("locked"));
    const { client, calls } = mockClient(storage);
    await expect(client.getReports()).rejects.toThrow("storage unavailable");
    expect(calls).toHaveLength(0);
    expect(storage.set).not.toHaveBeenCalled();
    await Promise.all([client.getReports(), client.getStatus()]);
    expect(storage.set).toHaveBeenCalledTimes(1);
    expect(storage.get).toHaveBeenCalledTimes(2);
  });
  it("initializes missing storage when the browser denies Web Locks", async () => {
    const request = vi
      .fn()
      .mockRejectedValue(new DOMException("Denied", "SecurityError"));
    vi.stubGlobal("navigator", { locks: { request } });
    const set = vi.fn();
    const { client } = mockClient({ get: async () => undefined, set });
    await Promise.all([client.getReports(), client.getStatus()]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("does not mistake storage SecurityError for a denied lock", async () => {
    const request = (_: string, load: () => Promise<string>) => load();
    vi.stubGlobal("navigator", { locks: { request } });
    const storage = mockStorage();
    storage.get.mockRejectedValueOnce(
      new DOMException("Locked", "SecurityError"),
    );
    const { client } = mockClient(storage);
    await expect(client.getReports()).rejects.toThrow("storage unavailable");
    expect(storage.get).toHaveBeenCalledTimes(1);
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("drops invalid metadata keys and preserves appVersion within 32 flat values", async () => {
    const { calls, fetchImpl } = mockClient();
    const client = createIntakeAdapter({
      intakeKey,
      currentVersion: "1.2.3",
      reporterTokenStorage: mockStorage(),
      fetchImpl,
    });
    const meta = {
      _internal: true,
      "bad key": "no",
      ["k".repeat(65)]: 2,
      nested: { a: 1 },
      nan: NaN,
      missing: undefined,
      appVersion: "wrong",
      name: "🍒".repeat(501),
      "good.key-A_1": true,
      nil: null,
      count: 0,
      ...Object.fromEntries(
        Array.from({ length: 40 }, (_, i) => ["key" + i, i]),
      ),
    };
    await client.createRequest({ title: "Crash", content: "Steps", meta });
    const sent = JSON.parse(String(calls.at(-1)!.init.body)).meta;
    expect(Object.keys(sent)).toHaveLength(32);
    expect(sent).toMatchObject({
      appVersion: "1.2.3",
      name: "🍒".repeat(500),
      "good.key-A_1": true,
      nil: null,
      count: 0,
      key26: 26,
    });
    expect(
      Object.keys(sent).every((key) =>
        /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(key),
      ),
    ).toBe(true);
    expect(sent).not.toHaveProperty("nested");
    expect(sent).not.toHaveProperty("nan");
  });

  it("budgets UTF-8 bytes including Go JSON escapes before solving the proof", async () => {
    const { calls, client } = mockClient();
    const meta = {
      html: "<&>".repeat(150),
      extra: "🚀".repeat(400),
      small: "ok",
    };
    await client.createReport({ title: "Crash", content: "Steps", meta });
    const sent = JSON.parse(String(calls.at(-1)!.init.body)).meta;
    expect(sent).toEqual({ html: meta.html, small: "ok" });
    const bytes = new TextEncoder().encode(
      JSON.stringify(sent).replace(/[<>&]/g, "xxxxxx"),
    );
    expect(bytes.length).toBeLessThanOrEqual(4096);
  });

  it("enforces five attachments and per-type byte limits before proof", async () => {
    const { client, calls } = mockClient();
    expect(GLINK_INTAKE_MAX_FILES).toBe(5);
    expect(GLINK_INTAKE_MAX_VIDEO_BYTES).toBe(25 * 1024 ** 2);
    expect(GLINK_INTAKE_MAX_IMAGE_BYTES).toBe(10 * 1024 ** 2);
    const video = (size: number) =>
      Object.defineProperty(new Blob(["x"], { type: "video/webm" }), "size", {
        value: size,
      });
    await expect(
      client.uploadAttachment(video(GLINK_INTAKE_MAX_VIDEO_BYTES + 1)),
    ).rejects.toThrow("25 MiB");
    await expect(
      client.createReport({
        title: "Bug",
        content: "Details",
        attachmentIds: Array(6).fill("a"),
      }),
    ).rejects.toThrow("limits");
    expect(calls).toHaveLength(0);
    expect(
      (await client.uploadAttachment(video(GLINK_INTAKE_MAX_VIDEO_BYTES))).id,
    ).toBe("file");
  });

  it("caps files before requesting proof and spends separate proofs for upload and report", async () => {
    const { client, calls } = mockClient();
    await expect(
      client.uploadAttachment(
        new Blob([new Uint8Array(GLINK_INTAKE_MAX_BYTES + 1)]),
      ),
    ).rejects.toThrow("10 MiB");
    await expect(
      client.uploadAttachment(new Blob(["x"], { type: "video/quicktime" })),
    ).rejects.toThrow("PNG");
    expect(calls).toHaveLength(0);
    const file = new Blob([new Uint8Array(GLINK_INTAKE_MAX_BYTES)], {
      type: "image/png",
    });
    const { id } = await client.uploadAttachment(file);
    const result = await client.createReport({
      title: "Crash",
      content: "Steps",
      attachmentIds: [id],
    });
    expect(result.claimExpiresAt).toBe("later");
    expect(calls.map((c) => c.url.pathname.split("/").pop())).toEqual([
      "challenge",
      "attachments",
      "challenge",
      "reports",
    ]);
    expect(
      calls.every(
        (c) =>
          c.init.method === "POST" &&
          c.init.credentials === "omit" &&
          c.init.redirect === "error",
      ),
    ).toBe(true);
    expect(calls[1]!.init.body === file).toBe(true);
    expect(calls[1]!.headers.get("X-Glink-Pow-Challenge")).toBe("1");
    expect(calls[1]!.headers.get("X-Glink-Pow-Nonce")).toBe("59");
    expect(JSON.parse(String(calls[3]!.init.body))).toEqual({
      title: "Crash",
      content: "Steps",
      attachmentIds: ["file"],
      challengeId: "2",
      solution: "59",
    });
    expect(
      calls.every((c) => c.headers.get("X-Glink-Intake-Key") === intakeKey),
    ).toBe(true);
  });
  it("authenticates private bytes, reply and renewal without proof, and encodes IDs", async () => {
    const { client, calls } = mockClient();
    expect(await (await client.getAttachment("file")).text()).toBe("bytes");
    await client.getReports({ cursor: "next", limit: 5 });
    await client.getReport("a/b");
    await client.addComment("r", "Reply", ["file"]);
    await client.createClaimLink("r");
    expect(
      calls.map((c) => c.url.pathname.slice("/api/intake/v1".length)),
    ).toEqual([
      "/attachments/file",
      "/reports",
      "/reports/a%2Fb",
      "/reports/r/comments",
      "/reports/r/claim-link",
    ]);
    expect(calls[1]!.url.searchParams.get("cursor")).toBe("next");
    expect(JSON.parse(String(calls[3]!.init.body))).toEqual({
      text: "Reply",
      attachmentIds: ["file"],
    });
    expect(
      calls.every(
        (c) =>
          c.headers.has("X-Glink-Reporter-Token") &&
          c.headers.has("X-Glink-Intake-Key"),
      ),
    ).toBe(true);
  });
  it.each([
    "stable",
    "beta",
    "alpha",
    "prod",
    "production",
    "release",
    "rc",
    "release-candidate",
    "preview",
    "canary",
    "nightly",
    "dev",
    "all",
    "Team_1.2-rc",
    "x".repeat(64),
  ])("sends %s and app on status, list and digest", async (channel) => {
    const { calls, fetchImpl } = mockClient();
    const client = createGlinkIntakeClient({
      intakeKey,
      fetchImpl,
      reporterTokenStorage: mockStorage(),
      baseOrigin: "https://test.example/",
      channel,
      appSlug: "mac",
      currentVersion: "15.0.0",
      lastSeenVersion: "5.0.0",
    });
    await client.getStatus({ since: "2026-01-01T00:00:00Z" });
    await client.getChangelogs();
    await client.getDigest();
    for (const { url } of calls) {
      expect(url.origin).toBe("https://test.example");
      expect(url.searchParams.get("app")).toBe("mac");
      expect(url.searchParams.get("channel")).toBe(channel);
    }
    expect(calls[2]!.url.searchParams.get("fromVersion")).toBe("5.0.0");
    expect(calls[2]!.url.searchParams.get("toVersion")).toBe("15.0.0");
  });
  it("defaults all queries to stable, leaves out initial fromVersion and rejects unsafe origins", async () => {
    const { calls, client } = mockClient();
    await client.getStatus();
    await client.getChangelogs();
    await client.getDigest(undefined, "1.0.0");
    expect(
      calls.every(
        (c) =>
          c.url.searchParams.get("channel") === "stable" &&
          !c.url.searchParams.has("fromVersion"),
      ),
    ).toBe(true);
    expect(() =>
      createGlinkIntakeClient({ intakeKey, baseOrigin: "http://example.org" }),
    ).toThrow();
    for (const channel of [
      "",
      "../admin",
      "alpha&app=desktop",
      "_bad",
      "x".repeat(65),
    ]) {
      expect(() => createGlinkIntakeClient({ intakeKey, channel })).toThrow(
        "Invalid Intake channel",
      );
    }
  });
  it("advances only explicitly acknowledged cursors and preserves reply counts", async () => {
    const first = "2026-01-01T00:00:00Z";
    const second = "2026-01-02T00:00:00Z";
    const client = createIntakeAdapter({
      intakeKey,
      reporterTokenStorage: mockStorage(),
      fetchImpl: async (input) => {
        const since = new URL(String(input)).searchParams.get("since");
        return json({
          checkedAt: since ? second : first,
          unreadChangelogs: since === first ? 5 : 0,
          unreadReplies: since === first ? 2 : 0,
        });
      },
    });
    const store = createGlinkStore({ client });
    await store.fetchStatus();
    await store.fetchStatus();
    await store.fetchStatus();
    expect(store.getSnapshot().status?.totalUnread).toBe(7);
    await store.markChangelogsRead();
    await store.fetchStatus();
    expect(store.getSnapshot().status?.totalUnread).toBe(2);
    client.markRepliesRead!();
    await store.fetchStatus();
    expect(store.getSnapshot().status?.totalUnread).toBe(0);
    store.destroy();
  });

  it("refreshes BFF badge scope when a running build switches channels", async () => {
    const urls: string[] = [];
    const store = createGlinkStore({
      channel: "beta",
      app: "mac",
      fetchImpl: async (input) => {
        urls.push(String(input));
        return json({
          unreadChangelogs: urls.length === 1 ? 2 : 0,
          unseenChangelogs: 0,
          unreadRequests: 0,
          enabled: true,
        });
      },
    });
    await store.fetchStatus();
    expect(store.getSnapshot().status?.totalUnread).toBe(2);
    store.setChannel("stable");
    expect(store.getSnapshot().unreadChangelogsCount).toBe(0);
    await vi.waitFor(() =>
      expect(store.getSnapshot().status?.totalUnread).toBe(0),
    );
    expect(urls).toEqual([
      "/api/glink/status?channel=beta&app=mac",
      "/api/glink/status?channel=stable&app=mac",
    ]);
    store.destroy();
  });
  it("seeds the installed version per channel before any news fetch", async () => {
    const slots = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => slots.get(k) ?? null,
      setItem: (k: string, v: string) => slots.set(k, v),
    });
    const { calls, fetchImpl } = mockClient();
    for (const [currentVersion, channel] of [
      ["1.0.0", "stable"],
      ["2.0.0", "stable"],
      ["3.0.0", "beta"],
    ] as const) {
      const client = createIntakeAdapter({
        currentVersion,
        channel,
        intakeKey,
        fetchImpl,
        reporterTokenStorage: mockStorage(),
      });
      await client.getStatus();
      await client.getChangelogs();
    }
    const ranges = calls
      .filter((c) => c.url.pathname.endsWith("/digest"))
      .map(({ url }) => url.searchParams.get("fromVersion"));
    expect(ranges).toEqual(["1.0.0", "1.0.0", "3.0.0"]);
  });
  it("preserves rate-limit metadata without reflecting credentials in errors", async () => {
    const client = createGlinkIntakeClient({
      intakeKey,
      reporterTokenStorage: mockStorage(),
      fetchImpl: async (_, init) => {
        const headers = new Headers(init?.headers);
        return Response.json(
          {
            code: "RATE_LIMITED",
            error: headers.get("X-Glink-Reporter-Token"),
          },
          { status: 429, headers: { "Retry-After": "60" } },
        );
      },
    });
    await expect(client.getReports()).rejects.toMatchObject({
      status: 429,
      message: "Intake request failed.",
      code: "RATE_LIMITED",
      details: { retryAfter: 60 },
    });
  });
});

it("reading one Intake thread keeps other replies and release counts across refresh", async () => {
  const first = "2026-01-01T00:00:00Z";
  const second = "2026-01-02T00:00:00Z";
  const reports = ["a", "b"].map((id) => ({ id, lastOwnerReplyAt: second }));
  const client = createIntakeAdapter({
    intakeKey,
    reporterTokenStorage: mockStorage(),
    fetchImpl: async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/reports")) return json({ reports });
      if (url.pathname.endsWith("/reports/a"))
        return json({
          report: {
            ...reports[0],
            comments: [
              { author: { kind: "owner" }, createdAt: first },
              { author: { kind: "owner" }, createdAt: "2026-01-01T01:00:00Z" },
              {
                author: { kind: "reporter" },
                createdAt: "2026-01-01T02:00:00Z",
              },
              { author: { kind: "owner" }, createdAt: second },
            ],
          },
        });
      const since = url.searchParams.get("since");
      return json({
        checkedAt: since ? second : first,
        unreadChangelogs: since === first ? 3 : 0,
        unreadReplies: since === first ? 3 : 0,
      });
    },
  });
  const store = createGlinkStore({ client });
  await store.fetchStatus();
  await store.fetchStatus();
  await store.fetchRequests();
  await store.openThread("a");
  await store.markRequestRead("a");
  expect(store.getSnapshot().unreadRequestsCount).toBe(1);
  await store.fetchStatus();
  await store.fetchRequests();
  expect(store.getSnapshot().status?.totalUnread).toBe(4);
  expect(store.getSnapshot().requests.map((r) => r.unread)).toEqual([false, true]);
  store.destroy();
});

it("accepts known Intake extensions only for missing MIME and uses the video limit", async () => {
  const { client } = mockClient();
  for (const ext of [
    "MP4",
    "webm",
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "avif",
  ]) {
    const input = new File(["x"], `media.${ext}`);
    if (ext === "MP4")
      Object.defineProperty(input, "size", {
        value: GLINK_INTAKE_MAX_VIDEO_BYTES,
      });
    expect((await client.uploadAttachment(input)).id).toBe("file");
  }
  for (const input of [
    new File(["x"], "movie.mov"),
    new File(["x"], "movie.mp4", { type: "video/quicktime" }),
    new File(["x"], "document.pdf"),
  ])
    await expect(client.uploadAttachment(input)).rejects.toThrow("Choose PNG");
});

it("does not subtract a local read twice when another tab marks all replies read", async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  const first = "2026-01-01T00:00:00Z";
  const second = "2026-01-02T00:00:00Z";
  const third = "2026-01-03T00:00:00Z";
  let now = first;
  const reporterTokenStorage = mockStorage();
  const tab = () =>
    createIntakeAdapter({
      intakeKey,
      reporterTokenStorage,
      fetchImpl: async (input) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/reports/a"))
          return json({ report: { id: "a", lastOwnerReplyAt: second } });
        const since = url.searchParams.get("since");
        const timestamps =
          now === third ? [second, second, third] : [second, second];
        return json({
          checkedAt: now,
          unreadChangelogs: 0,
          unreadReplies: since
            ? timestamps.filter((time) => time > since).length
            : 0,
        });
      },
    });
  const a = tab();
  const b = tab();
  await a.getStatus();
  now = second;
  expect((await a.getStatus()).unreadRequests).toBe(2);
  await a.getRequest("a");
  await a.markRequestRead("a");
  expect((await a.getStatus()).unreadRequests).toBe(1);
  await b.getStatus();
  b.markRepliesRead!();
  now = third;
  expect((await a.getStatus()).unreadRequests).toBe(1);
  expect((await a.getStatus()).unreadRequests).toBe(1);
});
