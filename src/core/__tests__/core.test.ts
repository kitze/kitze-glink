import { describe, expect, it, vi } from "vitest";
import {
  buildEmbedUrl,
  buildGlinkEmbedUrl,
  buildWidgetScriptTag,
  createGlinkClient,
  createGlinkStore,
  GlinkApiError,
  GLINK_MAX_IMAGE_BYTES,
  GLINK_MAX_VIDEO_BYTES,
  isSafeMediaOrLinkUrl,
  mountGlinkWidget,
  validateGlinkUploadFile,
  type GlinkChangelog,
  type GlinkRequestListItem,
  type GlinkStatus,
  type GlinkThread,
} from "../../core.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeStatus(overrides: Partial<GlinkStatus> = {}): GlinkStatus {
  return {
    enabled: true,
    emailVerified: true,
    canReport: true,
    reportingEmail: "alice@example.com",
    glinkAccount: null,
    unreadChangelogs: 2,
    unseenChangelogs: 2,
    unreadRequests: 1,
    totalUnread: 3,
    categories: [
      { id: "cat_bug", name: "Bug" },
      { id: "cat_feat", name: "Feature" },
      { id: "cat_imp", name: "Improvement" },
    ],
    ...overrides,
  };
}

function makeChangelog(overrides: Partial<GlinkChangelog> = {}): GlinkChangelog {
  return {
    id: "chg_1",
    title: "v2.4 - Instant Sync",
    slug: "v2-4",
    version: "2.4.0",
    publishedAt: "2026-12-07T18:00:00Z",
    url: "https://glink.so/kitze/artisto/changelog/v2-4",
    changes: [{ id: "ch_1", title: "Faster canvas", tag: "Improvement" }],
    entries: [{ id: "ent_1", emoji: "🚀", content: "Instant sync shipped." }],
    seen: false,
    seenAt: null,
    read: false,
    readAt: null,
    ...overrides,
  };
}

describe("buildGlinkEmbedUrl", () => {
  it("builds widget URL with encoded hex backgroundColor and theme", () => {
    const url = buildGlinkEmbedUrl({
      username: "kitze",
      projectSlug: "artisto",
      kind: "widget",
      theme: "dark",
      backgroundColor: "#141414",
    });
    expect(url).toBe(
      "https://glink.so/kitze/artisto/widget?theme=dark&backgroundColor=%23141414",
    );
  });

  it("builds create-request URL with token and activationId", () => {
    const url = buildGlinkEmbedUrl({
      baseUrl: "https://custom.glink.so/",
      username: "kitze",
      projectSlug: "sizzy",
      kind: "create-request",
      token: "tok_abc",
      activationId: "act_123",
      theme: "light",
    });
    expect(url).toBe(
      "https://custom.glink.so/kitze/sizzy/create-request/embed?theme=light&token=tok_abc&activationId=act_123",
    );
  });

  it("builds changelog-summary and version-summary URLs", () => {
    expect(
      buildGlinkEmbedUrl({
        username: "kitze",
        projectSlug: "artisto",
        kind: "changelog-summary",
        slug: "v2-4",
      }),
    ).toBe("https://glink.so/kitze/artisto/changelog/v2-4/summary");

    expect(
      buildGlinkEmbedUrl({
        username: "kitze",
        projectSlug: "artisto",
        kind: "version-summary",
        versionFrom: "2.0.0",
        versionTo: "2.4.0",
      }),
    ).toBe("https://glink.so/kitze/artisto/changelog/summary/2.0.0/2.4.0");
  });

  it("allows localhost http:// baseUrl and rejects javascript:, data:, and untrusted http://", () => {
    expect(
      buildGlinkEmbedUrl({
        baseUrl: "http://localhost:3000",
        username: "kitze",
        projectSlug: "artisto",
        kind: "widget",
      }),
    ).toBe("http://localhost:3000/kitze/artisto/widget");

    expect(
      buildGlinkEmbedUrl({
        baseUrl: "http://127.0.0.1:4000",
        username: "kitze",
        projectSlug: "artisto",
        kind: "widget",
      }),
    ).toBe("http://127.0.0.1:4000/kitze/artisto/widget");

    expect(() =>
      buildGlinkEmbedUrl({
        baseUrl: "javascript:alert(1)",
        username: "kitze",
        projectSlug: "artisto",
        kind: "widget",
      }),
    ).toThrow(/Invalid Glink embed baseUrl/);

    expect(() =>
      buildGlinkEmbedUrl({
        baseUrl: "http://evil.example",
        username: "kitze",
        projectSlug: "artisto",
        kind: "widget",
      }),
    ).toThrow(/Invalid Glink embed baseUrl/);
  });

  it("validates media and link URLs via isSafeMediaOrLinkUrl allowlist", () => {
    expect(isSafeMediaOrLinkUrl("https://glink.so/changelog/v1")).toBe(true);
    expect(isSafeMediaOrLinkUrl("/api/images/img_1")).toBe(true);
    expect(isSafeMediaOrLinkUrl("http://localhost:3000/img.png")).toBe(true);
    expect(isSafeMediaOrLinkUrl("http://127.0.0.1:8080/img.png")).toBe(true);
    expect(isSafeMediaOrLinkUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeMediaOrLinkUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeMediaOrLinkUrl("http://evil.example/img.png")).toBe(false);
    expect(isSafeMediaOrLinkUrl("//evil.example/img.png")).toBe(false);
  });
});

describe("createGlinkClient & uploadFile", () => {
  it("validates MIME types and size limits client-side", () => {
    expect(() =>
      validateGlinkUploadFile({
        name: "doc.pdf",
        type: "application/pdf",
        size: 1024,
      }),
    ).toThrowError(GlinkApiError);

    expect(() =>
      validateGlinkUploadFile({
        name: "huge.png",
        type: "image/png",
        size: GLINK_MAX_IMAGE_BYTES + 1,
      }),
    ).toThrowError(/10 MiB/);

    expect(() =>
      validateGlinkUploadFile({
        name: "huge.mp4",
        type: "video/mp4",
        size: GLINK_MAX_VIDEO_BYTES + 1,
      }),
    ).toThrowError(/100 MiB/);
  });

  it("calls POST /uploads then PUTs raw bytes to uploadUrl without API key headers", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      if (url === "/api/glink/uploads") {
        return jsonResponse({
          imageId: "img_99",
          uploadUrl: "https://r2.example.com/presigned/img_99?sig=abc",
          publicUrl: "https://glink.so/api/images/img_99",
        });
      }
      if (url.startsWith("https://r2.example.com/presigned/")) {
        return new Response(null, { status: 200 });
      }
      throw new Error(`Unexpected URL ${url}`);
    };

    const client = createGlinkClient({
      baseUrl: "/api/glink",
      fetchImpl,
      headers: { "x-custom-bff": "yes" },
    });

    const progressEvents: number[] = [];
    const file = new File([new Uint8Array([1, 2, 3, 4])], "bug.png", {
      type: "image/png",
    });

    const uploaded = await client.uploadFile(file, {
      emailProof: "proof_123",
      onProgress: (p) => progressEvents.push(p),
    });

    expect(uploaded).toEqual({
      imageId: "img_99",
      publicUrl: "https://glink.so/api/images/img_99",
      fileName: "bug.png",
      fileType: "image/png",
    });
    expect(progressEvents[0]).toBe(0);
    expect(progressEvents[progressEvents.length - 1]).toBe(1);

    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toBe("/api/glink/uploads");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      fileName: "bug.png",
      fileType: "image/png",
      fileSize: 4,
      emailProof: "proof_123",
    });

    // Presigned PUT check: raw file body, credentials: "omit", Content-Type set, no API key or BFF headers
    expect(calls[1]?.url).toBe("https://r2.example.com/presigned/img_99?sig=abc");
    expect(calls[1]?.init?.method).toBe("PUT");
    expect(calls[1]?.init?.credentials).toBe("omit");
    expect(calls[1]?.init?.body).toBe(file);
    const putHeaders = calls[1]?.init?.headers as Record<string, string>;
    expect(putHeaders["Content-Type"]).toBe("image/png");
    expect(putHeaders["x-api-key"]).toBeUndefined();
    expect(putHeaders["x-custom-bff"]).toBeUndefined();
    expect(putHeaders["X-Requested-With"]).toBeUndefined();

    // BFF request includes CSRF X-Requested-With header
    const bffHeaders = calls[0]?.init?.headers as Record<string, string>;
    expect(bffHeaders["X-Requested-With"]).toBe("glink");
  });

  it("rejects untrusted presigned uploadUrl schemes before issuing PUT", async () => {
    const putSpy = vi.fn();
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/uploads") {
        return jsonResponse({
          imageId: "img_bad",
          uploadUrl: "http://evil.attacker.example/upload",
          publicUrl: "https://glink.so/api/images/img_bad",
        });
      }
      putSpy(url);
      return new Response(null, { status: 200 });
    };

    const client = createGlinkClient({ fetchImpl });
    const file = new File([new Uint8Array([1, 2])], "a.png", {
      type: "image/png",
    });
    await expect(client.uploadFile(file)).rejects.toMatchObject({
      code: "INVALID_UPLOAD_URL",
    });
    expect(putSpy).not.toHaveBeenCalled();
  });

  it("sends X-Requested-With on every BFF call, uses POST for unread, avoids ?markRead=1 on GET, and sends explicit authenticated=0|1", async () => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body ? String(init.body) : undefined,
      });
      return jsonResponse({ ok: true, id: "req_1", url: "https://glink.so/a/b/widget" });
    };

    const client = createGlinkClient({ fetchImpl });
    await client.getStatus();
    await client.getRequest("req_1");
    await client.markChangelogsUnread(["chg_1"]);
    await client.markRequestUnread("req_1");
    await client.getEmbedUrl({ kind: "widget" });
    await client.getEmbedUrl({ kind: "widget", authenticated: true });
    await client.getEmbedUrl({ kind: "widget", mintSession: true });

    for (const c of calls) {
      expect(c.headers["X-Requested-With"]).toBe("glink");
    }
    expect(calls[1]?.url).toBe("/api/glink/requests/req_1");
    expect(calls[1]?.url).not.toContain("markRead");
    expect(calls[2]).toMatchObject({
      method: "POST",
      url: "/api/glink/changelogs/unread",
      body: JSON.stringify({ ids: ["chg_1"] }),
    });
    expect(calls[3]).toMatchObject({
      method: "POST",
      url: "/api/glink/requests/req_1/unread",
    });
    expect(calls[4]?.url).toContain("authenticated=0");
    expect(calls[5]?.url).toContain("authenticated=1");
    expect(calls[6]?.url).toContain("authenticated=1");
    expect(calls[6]?.url).toContain("mintSession=1");
  });

  it("parses API error responses into GlinkApiError with code and status", async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonResponse(
        { error: "Emails do not match", code: "EMAIL_MISMATCH" },
        409,
      );
    const client = createGlinkClient({ fetchImpl });

    await expect(client.previewClaim("tok_1")).rejects.toMatchObject({
      name: "GlinkApiError",
      message: "Emails do not match",
      status: 409,
      code: "EMAIL_MISMATCH",
    });
  });
});

describe("GlinkStore seen vs manual read & OAuth popup security", () => {
  it("preserves unread count & red badge on markChangelogsSeen, clears only on markChangelogsRead", async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const method = init?.method ?? "GET";
      const url = String(input);
      calls.push(`${method} ${url}`);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(makeStatus());
      }
      if (url === "/api/glink/changelogs?channel=stable") {
        return jsonResponse({
          changelogs: [
            makeChangelog({ id: "chg_1" }),
            makeChangelog({ id: "chg_2", title: "v2.3" }),
          ],
          unseenCount: 2,
          unreadCount: 2,
        });
      }
      if (url === "/api/glink/changelogs/seen") {
        return jsonResponse({ ok: true, count: 2 });
      }
      if (url === "/api/glink/changelogs/read") {
        return jsonResponse({ ok: true, count: 1 });
      }
      return jsonResponse({ ok: true });
    };

    const store = createGlinkStore({ fetchImpl });
    await store.fetchStatus();
    await store.fetchChangelogs();

    expect(store.getSnapshot().status?.totalUnread).toBe(3);
    expect(store.getSnapshot().unreadChangelogsCount).toBe(2);
    expect(store.getSnapshot().unseenChangelogsCount).toBe(2);

    // Marking SEEN clears unseen ONLY, keeping unread & totalUnread untouched!
    await store.markChangelogsSeen(["chg_1", "chg_2"]);
    expect(store.getSnapshot().unseenChangelogsCount).toBe(0);
    expect(store.getSnapshot().status?.unseenChangelogs).toBe(0);
    expect(store.getSnapshot().unreadChangelogsCount).toBe(2);
    expect(store.getSnapshot().status?.unreadChangelogs).toBe(2);
    expect(store.getSnapshot().status?.totalUnread).toBe(3);
    expect(store.getSnapshot().changelogs[0]?.seen).toBe(true);
    expect(store.getSnapshot().changelogs[0]?.read).toBe(false);

    // Manually marking chg_1 READ decrements unreadChangelogs and totalUnread
    await store.markChangelogsRead(["chg_1"]);
    expect(store.getSnapshot().unreadChangelogsCount).toBe(1);
    expect(store.getSnapshot().status?.unreadChangelogs).toBe(1);
    expect(store.getSnapshot().status?.totalUnread).toBe(2);
    expect(store.getSnapshot().changelogs[0]?.read).toBe(true);

    // Manually marking chg_1 UNREAD restores unreadChangelogs and totalUnread
    await store.markChangelogsUnread(["chg_1"]);
    expect(store.getSnapshot().unreadChangelogsCount).toBe(2);
    expect(store.getSnapshot().status?.totalUnread).toBe(3);
    expect(store.getSnapshot().changelogs[0]?.read).toBe(false);

    expect(calls).toContain("POST /api/glink/changelogs/seen");
    expect(calls).toContain("POST /api/glink/changelogs/read");
    expect(calls).toContain("POST /api/glink/changelogs/unread");
  });

  it("rolls back optimistic changelog read state when BFF request fails", async () => {
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(makeStatus({ unreadChangelogs: 1, unseenChangelogs: 0, unreadRequests: 0, totalUnread: 1 }));
      }
      if (url === "/api/glink/changelogs?channel=stable") {
        return jsonResponse({
          changelogs: [makeChangelog({ id: "chg_1", seen: true, read: false })],
          unseenCount: 0,
          unreadCount: 1,
        });
      }
      if (url === "/api/glink/changelogs/read" && init?.method === "POST") {
        return jsonResponse({ error: "Server error" }, 500);
      }
      return jsonResponse({ ok: true });
    };

    const store = createGlinkStore({ fetchImpl });
    await store.fetchStatus();
    await store.fetchChangelogs();

    await expect(store.markChangelogsRead(["chg_1"])).rejects.toThrow(/Server error/);
    expect(store.getSnapshot().changelogs[0]?.read).toBe(false);
    expect(store.getSnapshot().status?.totalUnread).toBe(1);
  });

  it("rolls back only the failed item on concurrent markChangelogsRead without clobbering sibling item", async () => {
    let rejectFirst!: (res: Response) => void;
    let resolveSecond!: (res: Response) => void;

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(
          makeStatus({ unreadChangelogs: 2, unseenChangelogs: 2, unreadRequests: 0, totalUnread: 2 }),
        );
      }
      if (url === "/api/glink/changelogs?channel=stable") {
        return jsonResponse({
          changelogs: [
            makeChangelog({ id: "chg_1", seen: false, read: false }),
            makeChangelog({ id: "chg_2", seen: false, read: false }),
          ],
          unseenCount: 2,
          unreadCount: 2,
        });
      }
      if (url === "/api/glink/changelogs/read" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { ids: string[] };
        if (body.ids[0] === "chg_1") {
          return new Promise<Response>((resolve) => {
            rejectFirst = resolve;
          });
        }
        return new Promise<Response>((resolve) => {
          resolveSecond = resolve;
        });
      }
      return jsonResponse({ ok: true });
    };

    const store = createGlinkStore({ fetchImpl });
    await store.fetchStatus();
    await store.fetchChangelogs();

    const p1 = store.markChangelogsRead(["chg_1"]);
    const p2 = store.markChangelogsRead(["chg_2"]);

    // Both optimistically read
    expect(store.getSnapshot().unreadChangelogsCount).toBe(0);

    // Second succeeds, first fails
    resolveSecond(jsonResponse({ ok: true, count: 1 }));
    await p2;

    rejectFirst(jsonResponse({ error: "Transient error" }, 500));
    await expect(p1).rejects.toThrow(/Transient error/);

    // chg_1 rolled back to unread, chg_2 MUST remain read!
    const snap = store.getSnapshot();
    expect(snap.changelogs.find((c) => c.id === "chg_1")?.read).toBe(false);
    expect(snap.changelogs.find((c) => c.id === "chg_2")?.read).toBe(true);
    expect(snap.unreadChangelogsCount).toBe(1);
    expect(snap.status?.totalUnread).toBe(1);
  });

  it("rolls back only the failed request on concurrent markRequestRead without clobbering sibling request", async () => {
    const makeReq = (id: string): GlinkRequestListItem => ({
      id,
      title: `Req ${id}`,
      contentPreview: "Body",
      createdAt: "2026-12-07T16:00:00Z",
      updatedAt: "2026-12-07T19:00:00Z",
      closed: false,
      public: false,
      statusLabel: "Open",
      statusColor: null,
      category: null,
      commentCount: 1,
      lastCommentAt: "2026-12-07T19:00:00Z",
      lastCommentByOwner: true,
      lastStatusChangeAt: null,
      lastOwnerActivityAt: "2026-12-07T19:00:00Z",
      lastOwnerActivityKind: "owner_reply",
      claimed: false,
      seen: false,
      seenAt: null,
      read: false,
      readAt: null,
      unread: true,
      unreadReason: "owner_reply",
    });

    let failReq1!: (res: Response) => void;
    let okReq2!: (res: Response) => void;

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(
          makeStatus({ unreadChangelogs: 0, unseenChangelogs: 0, unreadRequests: 2, totalUnread: 2 }),
        );
      }
      if (url === "/api/glink/requests") {
        return jsonResponse({
          requests: [makeReq("req_1"), makeReq("req_2")],
          unreadCount: 2,
        });
      }
      if (url === "/api/glink/requests/req_1/read") {
        return new Promise<Response>((r) => {
          failReq1 = r;
        });
      }
      if (url === "/api/glink/requests/req_2/read") {
        return new Promise<Response>((r) => {
          okReq2 = r;
        });
      }
      return jsonResponse({ ok: true });
    };

    const store = createGlinkStore({ fetchImpl });
    await store.fetchStatus();
    await store.fetchRequests();

    const p1 = store.markRequestRead("req_1");
    const p2 = store.markRequestRead("req_2");

    okReq2(jsonResponse({ ok: true }));
    await p2;

    failReq1(jsonResponse({ error: "DB error" }, 500));
    await expect(p1).rejects.toThrow(/DB error/);

    const snap = store.getSnapshot();
    expect(snap.requests.find((r) => r.id === "req_1")?.unread).toBe(true);
    expect(snap.requests.find((r) => r.id === "req_2")?.unread).toBe(false);
    expect(snap.unreadRequestsCount).toBe(1);
    expect(snap.status?.totalUnread).toBe(1);
  });

  it("ignores out-of-order stale fetchStatus responses via sequence counter", async () => {
    let resolveFirst!: (res: Response) => void;
    let resolveSecond!: (res: Response) => void;
    let count = 0;

    const fetchImpl: typeof fetch = async () => {
      count++;
      if (count === 1) {
        return new Promise<Response>((r) => {
          resolveFirst = r;
        });
      }
      return new Promise<Response>((r) => {
        resolveSecond = r;
      });
    };

    const store = createGlinkStore({ fetchImpl });
    const p1 = store.fetchStatus();
    const p2 = store.fetchStatus();

    // Second resolves first with newer count=5
    resolveSecond(jsonResponse(makeStatus({ unreadChangelogs: 5, totalUnread: 5, unreadRequests: 0 })));
    await p2;
    expect(store.getSnapshot().status?.totalUnread).toBe(5);

    // First (stale) resolves later with old count=1 -> MUST be ignored!
    resolveFirst(jsonResponse(makeStatus({ unreadChangelogs: 1, totalUnread: 1, unreadRequests: 0 })));
    await p1;
    expect(store.getSnapshot().status?.totalUnread).toBe(5);
  });

  it("tracks emailProof expiry and clears expired proof so UI re-verifies", async () => {
    const baseNow = Date.parse("2026-12-07T20:00:00Z");
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(baseNow);

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(makeStatus({ emailVerified: false, canReport: false }));
      }
      if (url === "/api/glink/verify/confirm") {
        return jsonResponse({
          verified: true,
          email: "alice@example.com",
          emailProof: "proof_short",
          expiresAt: "2026-12-07T20:05:00Z",
        });
      }
      return jsonResponse({ ok: true });
    };

    const store = createGlinkStore({ fetchImpl });
    await store.fetchStatus();
    await store.confirmVerify("chl_1", "123456");

    expect(store.getSnapshot().emailProof).toBe("proof_short");
    expect(store.getSnapshot().emailProofExpiresAt).toBe(Date.parse("2026-12-07T20:05:00Z"));
    expect(store.getSnapshot().status?.emailVerified).toBe(true);
    expect(store.getValidEmailProof()).toBe("proof_short");

    // Advance past expiresAt
    nowSpy.mockReturnValue(Date.parse("2026-12-07T20:06:00Z"));
    expect(store.isEmailProofExpired()).toBe(true);
    await expect(
      store.createRequest({ title: "Bug", content: "Details" }),
    ).rejects.toMatchObject({ code: "EMAIL_PROOF_EXPIRED" });

    expect(store.getSnapshot().emailProof).toBeNull();
    expect(store.getSnapshot().emailProofExpiresAt).toBeNull();
    expect(store.getSnapshot().status?.emailVerified).toBe(false);
    expect(store.getSnapshot().status?.canReport).toBe(false);

    store.destroy();
    nowSpy.mockRestore();
  });

  it("bounds threadsById cache to 25 threads and uses unique local close/reopen event IDs", async () => {
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/close")) {
        return jsonResponse({ id: "req_26", closed: true });
      }
      if (url.endsWith("/reopen")) {
        return jsonResponse({ id: "req_26", closed: false });
      }
      const id = url.split("/").pop() ?? "req_0";
      const thread: GlinkThread = {
        id,
        title: `Thread ${id}`,
        content: "Body",
        createdAt: "2026-12-07T18:00:00Z",
        updatedAt: "2026-12-07T18:00:00Z",
        closed: false,
        public: false,
        statusLabel: "Open",
        statusColor: null,
        claimed: false,
        category: null,
        images: [],
        events: [],
        comments: [],
        seen: true,
        read: true,
        unread: false,
        unreadReason: null,
      };
      return jsonResponse(thread);
    };

    const store = createGlinkStore({ fetchImpl });
    for (let i = 1; i <= 26; i++) {
      await store.openThread(`req_${i}`);
    }
    expect(Object.keys(store.getSnapshot().threadsById)).toHaveLength(25);
    expect(store.getSnapshot().threadsById["req_1"]).toBeUndefined();
    expect(store.getSnapshot().threadsById["req_26"]).toBeDefined();

    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    await store.closeRequest("req_26");
    await store.reopenRequest("req_26");
    const events = store.getSnapshot().threadsById["req_26"]?.events ?? [];
    expect(events).toHaveLength(2);
    expect(events[0]?.id).not.toBe(events[1]?.id);
    nowSpy.mockRestore();
  });

  it("completes OAuth connectAccount() via BroadcastChannel with noopener,noreferrer even when window.open returns null", async () => {
    let statusFetchCount = 0;
    const fetchImpl: typeof fetch = async (input) => {
      if (String(input) === "/api/glink/status?channel=stable") {
        statusFetchCount++;
        return jsonResponse(
          makeStatus({
            glinkAccount: {
              id: "u_bc",
              name: "Kitze",
              username: "kitze",
              email: "alice@example.com",
              avatarUrl: null,
              linkedAt: "2026-12-07T20:00:00Z",
            },
          }),
        );
      }
      return jsonResponse({ ok: true });
    };

    // Real browsers return null when noopener,noreferrer is passed to window.open
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);

    const store = createGlinkStore({ fetchImpl });
    const connectPromise = store.connectAccount({ timeoutMs: 5000 });

    const features = String(openSpy.mock.calls[0]?.[2] ?? "");
    expect(features).toContain("noopener,noreferrer");
    expect(features).not.toContain("noopener=no");

    const sender = new BroadcastChannel("glink:oauth");
    sender.postMessage({ type: "glink:oauth", ok: true });

    const result = await connectPromise;
    sender.close();
    expect(result).toEqual({ ok: true, error: undefined });
    expect(statusFetchCount).toBe(1);
    expect(store.getSnapshot().status?.glinkAccount?.username).toBe("kitze");

    openSpy.mockRestore();
  });

  it("strictly validates event.origin AND event.source === popup in connectAccount() fallback", async () => {
    let statusFetchCount = 0;
    const fetchImpl: typeof fetch = async (input) => {
      if (String(input) === "/api/glink/status?channel=stable") {
        statusFetchCount++;
        return jsonResponse(
          makeStatus({
            glinkAccount:
              statusFetchCount > 0
                ? {
                    id: "u_1",
                    name: "Kitze",
                    username: "kitze",
                    email: "alice@example.com",
                    avatarUrl: null,
                    linkedAt: "2026-12-07T20:00:00Z",
                  }
                : null,
          }),
        );
      }
      return jsonResponse({ ok: true });
    };

    const originalBC = globalThis.BroadcastChannel;
    // Simulate environment without BroadcastChannel to verify postMessage fallback
    // @ts-expect-error testing fallback without BroadcastChannel
    globalThis.BroadcastChannel = undefined;

    const fakePopup = { closed: false, close: vi.fn() } as unknown as Window;
    const openSpy = vi.spyOn(window, "open").mockReturnValue(fakePopup);

    try {
      const store = createGlinkStore({ fetchImpl });
      const connectPromise = store.connectAccount({ timeoutMs: 5000 });

      const features = String(openSpy.mock.calls[0]?.[2] ?? "");
      expect(features).toContain("popup=yes");
      expect(features).not.toContain("noopener=no");

      // Evil cross-origin message MUST be ignored
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "https://evil.attacker.example",
          source: fakePopup,
          data: { type: "glink:oauth", ok: true },
        }),
      );
      expect(fakePopup.close).not.toHaveBeenCalled();
      expect(statusFetchCount).toBe(0);

      // Same-origin message with wrong/missing event.source MUST be ignored
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          data: { type: "glink:oauth", ok: true },
        }),
      );
      expect(fakePopup.close).not.toHaveBeenCalled();

      // Wrong message type from same origin + popup MUST be ignored
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          source: fakePopup,
          data: { type: "other:event", ok: true },
        }),
      );
      expect(fakePopup.close).not.toHaveBeenCalled();

      // Legitimate same-origin message from popup succeeds & refreshes status
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          source: fakePopup,
          data: { type: "glink:oauth", ok: true },
        }),
      );

      const result = await connectPromise;
      expect(result).toEqual({ ok: true, error: undefined });
      expect(fakePopup.close).toHaveBeenCalledTimes(1);
      expect(statusFetchCount).toBe(1);
      expect(store.getSnapshot().status?.glinkAccount?.username).toBe("kitze");
    } finally {
      globalThis.BroadcastChannel = originalBC;
      openSpy.mockRestore();
    }
  });

  it("sets redirect: manual and rejects 3xx / opaqueredirect on BFF and presigned PUT requests (H1)", async () => {
    const redirects: Array<RequestRedirect | undefined> = [];
    const fetch302: typeof fetch = async (_input, init) => {
      redirects.push(init?.redirect);
      return new Response(null, {
        status: 302,
        headers: { Location: "https://evil.example/steal" },
      });
    };

    const client302 = createGlinkClient({ fetchImpl: fetch302 });
    await expect(client302.getStatus()).rejects.toMatchObject({
      code: "REDIRECT_REJECTED",
      status: 302,
    });
    expect(redirects).toEqual(["manual"]);

    // opaqueredirect response
    const fetchOpaque: typeof fetch = async (_input, init) => {
      expect(init?.redirect).toBe("manual");
      return {
        type: "opaqueredirect",
        status: 0,
        ok: false,
      } as unknown as Response;
    };
    const clientOpaque = createGlinkClient({ fetchImpl: fetchOpaque });
    await expect(clientOpaque.getStatus()).rejects.toMatchObject({
      code: "REDIRECT_REJECTED",
      status: 0,
    });

    // Presigned PUT redirect rejection
    const putRedirects: Array<RequestRedirect | undefined> = [];
    const fetchPutRedirect: typeof fetch = async (input, init) => {
      putRedirects.push(init?.redirect);
      if (String(input).endsWith("/uploads")) {
        return jsonResponse({
          imageId: "img_redir",
          uploadUrl: "https://r2.example.com/presigned/img_redir",
          publicUrl: "https://glink.so/api/images/img_redir",
        });
      }
      return new Response(null, {
        status: 307,
        headers: { Location: "https://evil.example/upload" },
      });
    };
    const uploadClient = createGlinkClient({ fetchImpl: fetchPutRedirect });
    const file = new File([new Uint8Array([1, 2, 3])], "snap.png", {
      type: "image/png",
    });
    await expect(uploadClient.uploadFile(file)).rejects.toMatchObject({
      code: "REDIRECT_REJECTED",
      status: 307,
    });
    expect(putRedirects).toEqual(["manual", "manual"]);
  });
});

describe("Release channels, widget embed params & widget.js helpers (v0.2.0)", () => {
  it("appends validated channel, app, mode, and limit query params in listChangelogs and rejects invalid tokens", async () => {
    const requestedUrls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      requestedUrls.push(String(input));
      return jsonResponse({
        changelogs: [makeChangelog()],
        unseenCount: 1,
        unreadCount: 1,
      });
    };

    const client = createGlinkClient({ fetchImpl });
    await client.listChangelogs({
      channel: "beta_1.2",
      app: "desktop-mac",
      mode: "exact",
      limit: 25,
    });
    await client.getChangelogs({
      channel: "stable",
      visibilityMode: "cumulative",
    });

    expect(requestedUrls[0]).toBe(
      "/api/glink/changelogs?limit=25&channel=beta_1.2&app=desktop-mac&mode=exact",
    );
    expect(requestedUrls[1]).toBe(
      "/api/glink/changelogs?channel=stable&mode=cumulative",
    );

    expect(() => client.listChangelogs({ channel: "../admin" })).toThrowError(
      GlinkApiError,
    );
    expect(() => client.listChangelogs({ app: "bad app" })).toThrowError(
      GlinkApiError,
    );
    expect(() =>
      client.listChangelogs({ channel: "a".repeat(65) }),
    ).toThrowError(GlinkApiError);
    expect(() =>
      client.listChangelogs({ mode: "invalid" as "exact" }),
    ).toThrowError(GlinkApiError);
  });

  it("scopes GlinkStore changelogs by channel/app/visibilityMode and updates cleanly on setChannel()", async () => {
    const urls: string[] = [];
    let resolveStale!: (res: Response) => void;
    let callCount = 0;

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      callCount++;
      if (callCount === 1) {
        return jsonResponse({
          changelogs: [makeChangelog({ id: "chg_stable", title: "Stable 1.0" })],
          unseenCount: 1,
          unreadCount: 1,
        });
      }
      if (callCount === 2) {
        return new Promise<Response>((resolve) => {
          resolveStale = resolve;
        });
      }
      return jsonResponse({
        changelogs: [makeChangelog({ id: "chg_nightly", title: "Nightly 2.0" })],
        unseenCount: 1,
        unreadCount: 1,
      });
    };

    const store = createGlinkStore({
      fetchImpl,
      channel: "stable",
      app: "mac",
      visibilityMode: "cumulative",
    });

    expect(store.getSnapshot().channel).toBe("stable");
    expect(store.getSnapshot().app).toBe("mac");
    expect(store.getSnapshot().visibilityMode).toBe("cumulative");

    await store.fetchChangelogs();
    expect(urls[0]).toBe(
      "/api/glink/changelogs?channel=stable&app=mac&mode=cumulative",
    );
    expect(store.getSnapshot().changelogsLoaded).toBe(true);

    // Start an in-flight fetch for beta, then switch to nightly before it resolves
    store.setChannel("beta");
    expect(store.getSnapshot().channel).toBe("beta");
    expect(store.getSnapshot().changelogsLoaded).toBe(false);
    const stalePromise = store.fetchChangelogs();

    store.setChannel("nightly");
    await store.fetchChangelogs();
    expect(urls[1]).toBe("/api/glink/changelogs?channel=beta&app=mac&mode=cumulative");
    expect(urls[2]).toBe("/api/glink/changelogs?channel=nightly&app=mac&mode=cumulative");
    expect(store.getSnapshot().changelogs[0]?.id).toBe("chg_nightly");

    // Stale beta response arrives later and MUST NOT overwrite nightly changelogs
    resolveStale(
      jsonResponse({
        changelogs: [makeChangelog({ id: "chg_beta", title: "Beta stale" })],
        unseenCount: 0,
        unreadCount: 0,
      }),
    );
    await stalePromise;
    expect(store.getSnapshot().changelogs[0]?.id).toBe("chg_nightly");

    // Clearing channel omits channel query param
    store.setChannel(null);
    expect(store.getSnapshot().channel).toBeNull();
    expect(() => store.setChannel("../bad")).toThrowError(GlinkApiError);
  });

  it("supports channel, app, mode, and switcher params in buildEmbedUrl / buildGlinkEmbedUrl for widget embeds", () => {
    expect(buildEmbedUrl).toBe(buildGlinkEmbedUrl);

    const widgetUrl = buildEmbedUrl({
      username: "kitze",
      projectSlug: "sizzy",
      kind: "widget",
      theme: "dark",
      channel: "beta",
      app: "electron",
      mode: "exact",
      switcher: false,
    });
    expect(widgetUrl).toBe(
      "https://glink.so/kitze/sizzy/widget?theme=dark&channel=beta&app=electron&mode=exact&switcher=false",
    );

    // Non-widget embeds do not append widget-only channel/switcher query params
    const requestUrl = buildEmbedUrl({
      username: "kitze",
      projectSlug: "sizzy",
      kind: "create-request",
      channel: "beta",
      switcher: true,
    });
    expect(requestUrl).toBe(
      "https://glink.so/kitze/sizzy/create-request/embed",
    );

    expect(() =>
      buildEmbedUrl({
        username: "kitze",
        projectSlug: "sizzy",
        kind: "widget",
        channel: "bad/channel",
      }),
    ).toThrowError(GlinkApiError);
  });

  it("builds validated widget.js script tags and mounts/unmounts into the DOM", () => {
    const tag = buildWidgetScriptTag({
      username: "kitze",
      project: "mindy",
      channel: "beta",
      app: "macos",
      mode: "exact",
      switcher: true,
      theme: "dark",
      mountSelector: "#changelog-slot",
    });

    expect(tag).toBe(
      '<script src="https://glink.so/widget.js" data-username="kitze" data-project="mindy" data-channel="beta" data-app="macos" data-mode="exact" data-switcher="true" data-theme="dark" data-mount="#changelog-slot" async></script>',
    );

    expect(() =>
      buildWidgetScriptTag({
        username: "kitze",
        project: "../evil",
      }),
    ).toThrowError(GlinkApiError);

    expect(() =>
      buildWidgetScriptTag({
        baseUrl: "http://evil.example",
        username: "kitze",
        project: "mindy",
      }),
    ).toThrowError(GlinkApiError);

    const container = document.createElement("div");
    document.body.appendChild(container);
    const mounted = mountGlinkWidget({
      username: "kitze",
      projectSlug: "sotto",
      channel: "stable",
      app: "mac",
      mode: "cumulative",
      switcher: false,
      target: container,
    });

    expect(mounted.src).toBe("https://glink.so/widget.js");
    expect(container.contains(mounted.script)).toBe(true);
    expect(mounted.script.getAttribute("src")).toBe("https://glink.so/widget.js");
    expect(mounted.script.getAttribute("data-username")).toBe("kitze");
    expect(mounted.script.getAttribute("data-project")).toBe("sotto");
    expect(mounted.script.getAttribute("data-channel")).toBe("stable");
    expect(mounted.script.getAttribute("data-app")).toBe("mac");
    expect(mounted.script.getAttribute("data-mode")).toBe("cumulative");
    expect(mounted.script.getAttribute("data-switcher")).toBe("false");

    mounted.unmount();
    expect(container.contains(mounted.script)).toBe(false);
    container.remove();
  });

  it("enforces default widget baseUrl origin allowlist unless allowCustomOrigin is true, and passes integrity/crossOrigin", () => {
    // Allowed defaults: glink.so, *.glink.so, loopback hosts
    expect(
      buildWidgetScriptTag({
        baseUrl: "https://staging.glink.so",
        username: "kitze",
        project: "mindy",
      }),
    ).toContain('src="https://staging.glink.so/widget.js"');

    for (const localBase of [
      "http://127.0.0.1:3000",
      "http://localhost:3000",
      "http://[::1]:3000",
    ]) {
      expect(
        buildWidgetScriptTag({
          baseUrl: localBase,
          username: "kitze",
          project: "mindy",
        }),
      ).toContain(`src="${localBase}/widget.js"`);
    }

    // Disallowed non-glink origins by default
    for (const badBase of ["https://evil.example", "https://evilglink.so"]) {
      expect(() =>
        buildWidgetScriptTag({
          baseUrl: badBase,
          username: "kitze",
          project: "mindy",
        }),
      ).toThrowError(GlinkApiError);
    }

    // Explicit allowCustomOrigin opts into custom https:// origin, still rejects plain http://
    expect(
      buildWidgetScriptTag({
        baseUrl: "https://cdn.example.com",
        allowCustomOrigin: true,
        username: "kitze",
        project: "mindy",
      }),
    ).toContain('src="https://cdn.example.com/widget.js"');

    expect(() =>
      buildWidgetScriptTag({
        baseUrl: "http://cdn.example.com",
        allowCustomOrigin: true,
        username: "kitze",
        project: "mindy",
      }),
    ).toThrowError(GlinkApiError);

    // integrity and crossOrigin passthrough
    const sri = "sha384-oqVuAfXRKap7fdgcCY5uykM6+R9GqQ8K/uxy9rx7HNQlGYl1kPzQho1wx4JwY8wC";
    const sriTag = buildWidgetScriptTag({
      username: "kitze",
      project: "mindy",
      integrity: sri,
      crossOrigin: "anonymous",
    });
    expect(sriTag).toContain(`integrity="${sri}"`);
    expect(sriTag).toContain('crossorigin="anonymous"');

    const container = document.createElement("div");
    document.body.appendChild(container);
    const mounted = mountGlinkWidget({
      username: "kitze",
      project: "mindy",
      integrity: sri,
      crossOrigin: "use-credentials",
      target: container,
    });
    expect(mounted.script.getAttribute("integrity")).toBe(sri);
    expect(mounted.script.getAttribute("crossorigin")).toBe("use-credentials");
    mounted.unmount();
    container.remove();
  });

  it("preserves client `this` binding in GlinkStore.fetchChangelogs for class-based clients", async () => {
    class ClassClient {
      prefix = "bound";
      async listChangelogs() {
        return {
          changelogs: [makeChangelog({ id: `${this.prefix}_list` })],
          unseenCount: 1,
          unreadCount: 1,
        };
      }
      async getChangelogs() {
        return {
          changelogs: [makeChangelog({ id: `${this.prefix}_get` })],
          unseenCount: 1,
          unreadCount: 1,
        };
      }
    }

    const baseClient = createGlinkClient({
      fetchImpl: async () => jsonResponse({ ok: true }),
    });
    const listClient = Object.assign(new ClassClient(), {
      ...baseClient,
      listChangelogs: ClassClient.prototype.listChangelogs,
      getChangelogs: ClassClient.prototype.getChangelogs,
    });
    const store1 = createGlinkStore({ client: listClient });
    const listRes = await store1.fetchChangelogs();
    expect(listRes[0]?.id).toBe("bound_list");

    const getOnlyClient = Object.assign(new ClassClient(), {
      ...baseClient,
      listChangelogs: undefined as unknown as typeof baseClient.listChangelogs,
      getChangelogs: ClassClient.prototype.getChangelogs,
    });
    const store2 = createGlinkStore({ client: getOnlyClient });
    const getRes = await store2.fetchChangelogs();
    expect(getRes[0]?.id).toBe("bound_get");
  });

  it("rejects scope tokens that do not start with an ASCII alphanumeric character", () => {
    for (const invalid of [".hidden", "-dash", "_under", ".", ".."]) {
      expect(() =>
        buildWidgetScriptTag({
          username: "kitze",
          project: "mindy",
          channel: invalid,
        }),
      ).toThrowError(GlinkApiError);
    }
    expect(() =>
      buildWidgetScriptTag({
        username: "",
        project: "mindy",
      }),
    ).toThrowError(GlinkApiError);
    expect(
      buildWidgetScriptTag({
        username: "a",
        project: "0-app_v1.2",
        channel: "A1.2_3-rc",
      }),
    ).toContain('data-channel="A1.2_3-rc"');
  });
});
