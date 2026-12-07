import { describe, expect, it, vi } from "vitest";
import {
  buildGlinkEmbedUrl,
  createGlinkClient,
  createGlinkStore,
  GlinkApiError,
  GLINK_MAX_IMAGE_BYTES,
  GLINK_MAX_VIDEO_BYTES,
  validateGlinkUploadFile,
  type GlinkChangelog,
  type GlinkStatus,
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
    title: "v2.4 — Instant Sync",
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

    // Presigned PUT check: raw file body, Content-Type set, no API key or BFF headers
    expect(calls[1]?.url).toBe("https://r2.example.com/presigned/img_99?sig=abc");
    expect(calls[1]?.init?.method).toBe("PUT");
    expect(calls[1]?.init?.body).toBe(file);
    const putHeaders = calls[1]?.init?.headers as Record<string, string>;
    expect(putHeaders["Content-Type"]).toBe("image/png");
    expect(putHeaders["x-api-key"]).toBeUndefined();
    expect(putHeaders["x-custom-bff"]).toBeUndefined();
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
      if (url === "/api/glink/status") {
        return jsonResponse(makeStatus());
      }
      if (url === "/api/glink/changelogs") {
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
    expect(calls).toContain("DELETE /api/glink/changelogs/read");
  });

  it("rolls back optimistic changelog read state when BFF request fails", async () => {
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "/api/glink/status") {
        return jsonResponse(makeStatus({ unreadChangelogs: 1, unseenChangelogs: 0, unreadRequests: 0, totalUnread: 1 }));
      }
      if (url === "/api/glink/changelogs") {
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

  it("strictly validates event.origin === window.location.origin in connectAccount()", async () => {
    let statusFetchCount = 0;
    const fetchImpl: typeof fetch = async (input) => {
      if (String(input) === "/api/glink/status") {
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

    const fakePopup = { closed: false, close: vi.fn() } as unknown as Window;
    const openSpy = vi.spyOn(window, "open").mockReturnValue(fakePopup);

    const store = createGlinkStore({ fetchImpl });
    const connectPromise = store.connectAccount({ timeoutMs: 5000 });

    expect(openSpy).toHaveBeenCalledWith(
      "/api/glink/account/connect?popup=1",
      "glink_oauth_connect",
      expect.stringContaining("popup=yes"),
    );

    // Evil cross-origin message MUST be ignored
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://evil.attacker.example",
        data: { type: "glink:oauth", ok: true },
      }),
    );
    expect(fakePopup.close).not.toHaveBeenCalled();
    expect(statusFetchCount).toBe(0);

    // Wrong message type from same origin MUST be ignored
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: window.location.origin,
        data: { type: "other:event", ok: true },
      }),
    );
    expect(fakePopup.close).not.toHaveBeenCalled();

    // Legitimate same-origin glink:oauth message succeeds & refreshes status
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: window.location.origin,
        data: { type: "glink:oauth", ok: true },
      }),
    );

    const result = await connectPromise;
    expect(result).toEqual({ ok: true, error: undefined });
    expect(fakePopup.close).toHaveBeenCalledTimes(1);
    expect(statusFetchCount).toBe(1);
    expect(store.getSnapshot().status?.glinkAccount?.username).toBe("kitze");

    openSpy.mockRestore();
  });
});
