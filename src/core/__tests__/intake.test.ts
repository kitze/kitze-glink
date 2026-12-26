// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createGlinkIntakeClient,
  createGlinkStore,
  GLINK_INTAKE_MAX_BYTES,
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
  it("rejects expired, unsupported and cancelled challenges", async () => {
    await expect(
      solveGlinkPow({ ...challenge, expiresAt: "2001-01-01T00:00:00Z" }),
    ).rejects.toThrow("expired");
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
  it("caps files before requesting proof and spends separate proofs for upload and report", async () => {
    const { client, calls } = mockClient();
    await expect(
      client.uploadAttachment(
        new Blob([new Uint8Array(GLINK_INTAKE_MAX_BYTES + 1)]),
      ),
    ).rejects.toThrow("5 MiB");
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
  it.each(["stable", "beta", "alpha"] as const)(
    "sends %s and app on status, list and digest",
    async (channel) => {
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
    },
  );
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
    expect(() =>
      createGlinkIntakeClient({ intakeKey, channel: "all" as "alpha" }),
    ).toThrow();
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
  it("persists a version per build channel after the first news fetch", async () => {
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
    expect(ranges).toEqual([null, "1.0.0", null]);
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
