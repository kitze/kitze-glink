import { describe, expect, it, vi } from "vitest";
import { createGlinkClient, createGlinkStore, type GlinkStatus } from "../../core.js";
import {
  createDesktopGlinkClient,
  createLocalStorageTokenStorage,
  createMemoryTokenStorage,
  isDesktopClient,
} from "../../desktop.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function futureIso(ms = 600_000): string {
  return new Date(Date.now() + ms).toISOString();
}

function makeStatus(overrides: Partial<GlinkStatus> = {}): GlinkStatus {
  return {
    enabled: true,
    emailVerified: true,
    canReport: true,
    reportingEmail: "alice@example.com",
    glinkAccount: null,
    unreadChangelogs: 1,
    unseenChangelogs: 1,
    unreadRequests: 0,
    totalUnread: 1,
    categories: [
      { id: "cat_bug", name: "Bug" },
      { id: "cat_feat", name: "Feature" },
    ],
    ...overrides,
  };
}

describe("@kitze/glink/desktop - createDesktopGlinkClient", () => {
  it("sends credentials: omit, X-Requested-With: glink, ReleaseFlow license headers, and glk_desk_ Bearer fallback without leaking to presigned PUT", async () => {
    const calls: Array<{
      url: string;
      method: string;
      credentials?: RequestCredentials;
      headers: Record<string, string>;
    }> = [];

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method ?? "GET",
        credentials: init?.credentials,
        headers: (init?.headers ?? {}) as Record<string, string>,
      });

      if (url.endsWith("/status?channel=stable")) {
        return jsonResponse(makeStatus());
      }
      if (url.endsWith("/uploads")) {
        return jsonResponse({
          imageId: "img_desk_1",
          uploadUrl: "https://r2.example.com/presigned/img_desk_1",
          publicUrl: "https://glink.so/api/images/img_desk_1",
        });
      }
      if (url.startsWith("https://r2.example.com/presigned/")) {
        return new Response(null, { status: 200 });
      }
      return jsonResponse({ ok: true });
    };

    // 1. ReleaseFlow license headers + tokenStorage fallback
    const storage = createMemoryTokenStorage("glk_desk_token_123");
    const rfClient = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy/",
      getAuthHeaders: async () => ({
        "X-ReleaseFlow-License-Key": "RF-KEY-001",
        "X-ReleaseFlow-Activation-Id": "ACT-999",
      }),
      tokenStorage: storage,
      openExternalUrl: vi.fn(),
      fetchImpl,
    });

    expect(isDesktopClient(rfClient)).toBe(true);
    expect(isDesktopClient(createGlinkClient())).toBe(false);
    expect(await rfClient.hasDesktopSession()).toBe(true);

    await rfClient.getStatus();
    expect(calls[0]).toMatchObject({
      url: "https://releaseflow.net/api/glink/kitze/mindy/status?channel=stable",
      method: "GET",
      credentials: "omit",
      headers: {
        Accept: "application/json",
        "X-Requested-With": "glink",
        "X-ReleaseFlow-License-Key": "RF-KEY-001",
        "X-ReleaseFlow-Activation-Id": "ACT-999",
        Authorization: "Bearer glk_desk_token_123",
      },
    });

    // Upload file: BFF POST gets desktop headers; presigned PUT gets ZERO auth/license headers!
    const file = new File([new Uint8Array([1, 2, 3])], "snap.png", {
      type: "image/png",
    });
    await rfClient.uploadFile(file);
    expect(calls[1]?.url).toBe(
      "https://releaseflow.net/api/glink/kitze/mindy/uploads",
    );
    expect(calls[1]?.credentials).toBe("omit");
    expect(calls[1]?.headers["X-ReleaseFlow-License-Key"]).toBe("RF-KEY-001");

    expect(calls[2]?.url).toBe("https://r2.example.com/presigned/img_desk_1");
    expect(calls[2]?.method).toBe("PUT");
    expect(calls[2]?.credentials).toBe("omit");
    expect(calls[2]?.headers["Content-Type"]).toBe("image/png");
    expect(calls[2]?.headers["Authorization"]).toBeUndefined();
    expect(calls[2]?.headers["X-ReleaseFlow-License-Key"]).toBeUndefined();
    expect(calls[2]?.headers["X-Requested-With"]).toBeUndefined();

    // 2. Sizzy Authorization header MUST NOT be overwritten by tokenStorage
    const sizzyClient = createDesktopGlinkClient({
      baseUrl: "https://portal.sizzy.co/api/glink",
      getAuthHeaders: () => ({ authorization: "Bearer sizzy_jwt_xyz" }),
      tokenStorage: storage,
      openExternalUrl: vi.fn(),
      fetchImpl,
    });

    await sizzyClient.getStatus();
    const sizzyCall = calls[3]!;
    expect(sizzyCall.credentials).toBe("omit");
    expect(sizzyCall.headers["X-Requested-With"]).toBe("glink");
    expect(sizzyCall.headers["authorization"]).toBe("Bearer sizzy_jwt_xyz");
    expect(sizzyCall.headers["Authorization"]).toBeUndefined();
  });

  it("handles desktop OTP startDesktopAuth -> confirmDesktopAuth (persists token) -> signOutDesktop (revokes & clears)", async () => {
    const requests: Array<{
      method: string;
      url: string;
      headers: Record<string, string>;
      body?: unknown;
    }> = [];

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      requests.push({
        method,
        url,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });

      if (url.endsWith("/desktop/auth/start") && method === "POST") {
        return jsonResponse({
          challengeId: "dchl_1",
          expiresAt: "2026-12-08T10:00:00Z",
          resendAfterSeconds: 60,
        });
      }
      if (url.endsWith("/desktop/auth/confirm") && method === "POST") {
        return jsonResponse({
          token: "glk_desk_secret_abc",
          expiresAt: "2027-01-07T00:00:00Z",
          email: "free@example.com",
          ownerId: "desk:0123456789abcdef0123456789abcdef",
        });
      }
      if (url.endsWith("/status?channel=stable") && method === "GET") {
        return jsonResponse(makeStatus({ reportingEmail: "free@example.com" }));
      }
      if (url.endsWith("/desktop/auth") && method === "DELETE") {
        return jsonResponse({ ok: true });
      }
      return jsonResponse({ ok: true });
    };

    const storage = createMemoryTokenStorage();
    const client = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      tokenStorage: storage,
      deviceName: "MacBook Pro",
      openExternalUrl: vi.fn(),
      fetchImpl,
    });

    expect(await client.hasDesktopSession()).toBe(false);

    const started = await client.startDesktopAuth("free@example.com");
    expect(started.challengeId).toBe("dchl_1");
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: "https://releaseflow.net/api/glink/kitze/mindy/desktop/auth/start",
      body: { email: "free@example.com", deviceName: "MacBook Pro" },
    });

    const session = await client.confirmDesktopAuth({
      challengeId: "dchl_1",
      email: "free@example.com",
      code: "654321",
    });
    expect(session.token).toBe("glk_desk_secret_abc");
    expect(await storage.get()).toBe("glk_desk_secret_abc");
    expect(await client.hasDesktopSession()).toBe(true);

    // Subsequent status call automatically sends Authorization: Bearer glk_desk_secret_abc
    await client.getStatus();
    expect(requests[2]?.headers["Authorization"]).toBe(
      "Bearer glk_desk_secret_abc",
    );

    // Sign out revokes on server and clears tokenStorage
    const signOutRes = await client.signOutDesktop();
    expect(signOutRes).toEqual({ ok: true });
    expect(requests[3]).toMatchObject({
      method: "DELETE",
      url: "https://releaseflow.net/api/glink/kitze/mindy/desktop/auth",
    });
    expect(requests[3]?.headers["Authorization"]).toBe(
      "Bearer glk_desk_secret_abc",
    );
    expect(await storage.get()).toBeNull();
    expect(await client.hasDesktopSession()).toBe(false);
  });

  it("supports createLocalStorageTokenStorage get/set/clear", () => {
    const map = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
      removeItem: (k: string) => {
        map.delete(k);
      },
    } as unknown as Storage;
    vi.stubGlobal("localStorage", mockStorage);
    try {
      const key = "glink_test_desktop_token";
      const storage = createLocalStorageTokenStorage(key);
      storage.clear();
      expect(storage.get()).toBeNull();
      storage.set("glk_desk_ls_1");
      expect(storage.get()).toBe("glk_desk_ls_1");
      expect(map.get(key)).toBe("glk_desk_ls_1");
      storage.clear();
      expect(storage.get()).toBeNull();
      expect(map.has(key)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("connectAccountDesktop validates https authorizeUrl, calls openExternalUrl, and polls with X-Glink-Poll-Token header until completed", async () => {
    let pollCalls = 0;
    const pollUrls: string[] = [];
    const pollHeaders: Array<Record<string, string>> = [];
    let startBody: unknown = null;

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/desktop/oauth/start")) {
        startBody = JSON.parse(String(init?.body ?? "{}"));
        return jsonResponse({
          authorizeUrl:
            "https://glink.so/api/external/oauth/authorize?client_id=proj_1&state=st_1",
          pollToken: "ptok_secret_999",
          expiresAt: futureIso(),
        });
      }
      if (url.endsWith("/desktop/oauth/poll")) {
        pollCalls++;
        pollUrls.push(url);
        pollHeaders.push((init?.headers ?? {}) as Record<string, string>);
        if (pollCalls < 2) {
          return jsonResponse({ status: "pending" });
        }
        return jsonResponse({
          status: "completed",
          account: {
            id: "u_desk_1",
            name: "Kitze",
            username: "kitze",
            email: "kitze@example.com",
            avatarUrl: null,
            linkedAt: "2026-12-08T08:00:00Z",
          },
        });
      }
      return jsonResponse({ ok: true });
    };

    const openExternalUrl = vi.fn();
    const client = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      deepLinkScheme: "mindy",
      tokenStorage: createMemoryTokenStorage("glk_desk_tok"),
      openExternalUrl,
      fetchImpl,
    });

    const result = await client.connectAccountDesktop({
      pollIntervalMs: 10,
      timeoutMs: 2_000,
    });

    expect(startBody).toEqual({ deepLinkScheme: "mindy" });
    expect(openExternalUrl).toHaveBeenCalledTimes(1);
    expect(openExternalUrl).toHaveBeenCalledWith(
      "https://glink.so/api/external/oauth/authorize?client_id=proj_1&state=st_1",
    );
    expect(pollCalls).toBe(2);
    // Poll token MUST be in X-Glink-Poll-Token header, NEVER in URL query string!
    expect(pollUrls[0]).toBe(
      "https://releaseflow.net/api/glink/kitze/mindy/desktop/oauth/poll",
    );
    expect(pollUrls[0]).not.toContain("ptok_secret_999");
    expect(pollHeaders[0]?.["X-Glink-Poll-Token"]).toBe("ptok_secret_999");
    expect(pollHeaders[0]?.["Authorization"]).toBe("Bearer glk_desk_tok");
    expect(pollHeaders[0]?.["X-Requested-With"]).toBe("glink");

    expect(result).toEqual({
      ok: true,
      account: {
        id: "u_desk_1",
        name: "Kitze",
        username: "kitze",
        email: "kitze@example.com",
        avatarUrl: null,
        linkedAt: "2026-12-08T08:00:00Z",
      },
    });
  });

  it("rejects non-https authorizeUrl before calling openExternalUrl", async () => {
    const openExternalUrl = vi.fn();
    const fetchImpl: typeof fetch = async () =>
      jsonResponse({
        authorizeUrl: "http://evil.attacker.example/oauth",
        pollToken: "ptok_bad",
        expiresAt: futureIso(),
      });

    const client = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      openExternalUrl,
      fetchImpl,
    });

    await expect(
      client.connectAccountDesktop({ pollIntervalMs: 10 }),
    ).rejects.toMatchObject({
      code: "INVALID_AUTHORIZE_URL",
    });
    expect(openExternalUrl).not.toHaveBeenCalled();
  });

  it("handles failed poll status and AbortSignal cancellation cleanly", async () => {
    const openExternalUrl = vi.fn();

    // Case 1: server returns failed
    const failFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/desktop/oauth/start")) {
        return jsonResponse({
          authorizeUrl: "https://glink.so/api/external/oauth/authorize?state=f",
          pollToken: "ptok_fail",
          expiresAt: futureIso(),
        });
      }
      return jsonResponse({
        status: "failed",
        error: "Access denied by user.",
      });
    };

    const failClient = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      openExternalUrl,
      fetchImpl: failFetch,
    });

    const failedRes = await failClient.connectAccountDesktop({
      pollIntervalMs: 10,
      timeoutMs: 2_000,
    });
    expect(failedRes).toEqual({
      ok: false,
      error: "Access denied by user.",
    });

    // Case 2: AbortSignal stops polling immediately
    let pendingPolls = 0;
    const controller = new AbortController();
    const abortFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/desktop/oauth/start")) {
        return jsonResponse({
          authorizeUrl: "https://glink.so/api/external/oauth/authorize?state=a",
          pollToken: "ptok_abort",
          expiresAt: futureIso(),
        });
      }
      pendingPolls++;
      controller.abort();
      return jsonResponse({ status: "pending" });
    };

    const abortClient = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      openExternalUrl,
      fetchImpl: abortFetch,
    });

    const abortRes = await abortClient.connectAccountDesktop({
      pollIntervalMs: 10,
      timeoutMs: 10_000,
      signal: controller.signal,
    });
    expect(abortRes.ok).toBe(false);
    expect(abortRes.aborted).toBe(true);
    expect(pendingPolls).toBe(1);
  });

  it("GlinkStore auto-detects desktop client, runs connectAccountDesktop instead of window.open, and sets needsDesktopAuth only in desktop mode", async () => {
    let statusCalls = 0;
    const openExternalUrl = vi.fn();
    const windowOpenSpy = vi.spyOn(window, "open");

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/status?channel=stable")) {
        statusCalls++;
        return jsonResponse(
          makeStatus({
            glinkAccount:
              statusCalls > 1
                ? {
                    id: "u_desk_9",
                    name: "Alice",
                    username: "alice",
                    email: "alice@example.com",
                    avatarUrl: null,
                    linkedAt: "2026-12-08T08:00:00Z",
                  }
                : null,
          }),
        );
      }
      if (url.endsWith("/desktop/oauth/start")) {
        return jsonResponse({
          authorizeUrl: "https://glink.so/api/external/oauth/authorize?s=1",
          pollToken: "ptok_store_1",
          expiresAt: futureIso(),
        });
      }
      if (url.endsWith("/desktop/oauth/poll")) {
        return jsonResponse({
          status: "completed",
          account: {
            id: "u_desk_9",
            name: "Alice",
            username: "alice",
            email: "alice@example.com",
            avatarUrl: null,
            linkedAt: "2026-12-08T08:00:00Z",
          },
        });
      }
      return jsonResponse({ ok: true });
    };

    const desktopClient = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      openExternalUrl,
      fetchImpl,
    });

    const store = createGlinkStore({ client: desktopClient });
    expect(store.desktopMode).toBe(true);
    expect(store.openExternalUrl).toBe(openExternalUrl);

    await store.fetchStatus();
    const res = await store.connectAccount({ pollIntervalMs: 10 });
    expect(res.ok).toBe(true);
    expect(openExternalUrl).toHaveBeenCalledTimes(1);
    expect(windowOpenSpy).not.toHaveBeenCalled();
    expect(store.getSnapshot().status?.glinkAccount?.username).toBe("alice");

    // Web store on 401 NEVER sets needsDesktopAuth
    const webStore = createGlinkStore({
      fetchImpl: async () => jsonResponse({ error: "Unauthorized" }, 401),
    });
    await expect(webStore.fetchStatus()).rejects.toMatchObject({ status: 401 });
    expect(webStore.desktopMode).toBe(false);
    expect(webStore.getSnapshot().needsDesktopAuth).toBe(false);

    windowOpenSpy.mockRestore();
  });

  it("validates baseUrl in createDesktopGlinkClient (M5)", () => {
    expect(() =>
      createDesktopGlinkClient({
        baseUrl: "http://insecure.example.com/api/glink",
        openExternalUrl: vi.fn(),
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_BASE_URL" }));

    expect(() =>
      createDesktopGlinkClient({
        baseUrl: "javascript:alert(1)",
        openExternalUrl: vi.fn(),
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_BASE_URL" }));

    // Loopback http and https are allowed
    expect(
      createDesktopGlinkClient({
        baseUrl: "http://localhost:3000/api/glink",
        openExternalUrl: vi.fn(),
      }).baseUrl,
    ).toBe("http://localhost:3000/api/glink");
    expect(
      createDesktopGlinkClient({
        baseUrl: "http://127.0.0.1:4321/api/glink/",
        openExternalUrl: vi.fn(),
      }).baseUrl,
    ).toBe("http://127.0.0.1:4321/api/glink");
  });

  it("passes redirect: manual and rejects 3xx / opaqueredirect on desktop endpoints (H1)", async () => {
    const fetch302: typeof fetch = async (_input, init) => {
      expect(init?.redirect).toBe("manual");
      return new Response(null, {
        status: 302,
        headers: { Location: "https://evil.example/leak" },
      });
    };
    const client = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      openExternalUrl: vi.fn(),
      fetchImpl: fetch302,
    });
    await expect(client.startDesktopOAuth()).rejects.toMatchObject({
      code: "REDIRECT_REJECTED",
      status: 302,
    });

    const fetchOpaque: typeof fetch = async (_input, init) => {
      expect(init?.redirect).toBe("manual");
      return {
        type: "opaqueredirect",
        status: 0,
        ok: false,
      } as unknown as Response;
    };
    const opaqueClient = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      openExternalUrl: vi.fn(),
      fetchImpl: fetchOpaque,
    });
    await expect(opaqueClient.startDesktopOAuth()).rejects.toMatchObject({
      code: "REDIRECT_REJECTED",
      status: 0,
    });
  });

  it("signOutDesktop clears local token only on 2xx or 401 and keeps token on transient errors (M10)", async () => {
    // 500 error -> keep token & rethrow
    const storage500 = createMemoryTokenStorage("glk_desk_keep_me");
    const client500 = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      tokenStorage: storage500,
      openExternalUrl: vi.fn(),
      fetchImpl: async () => jsonResponse({ error: "Server busy" }, 500),
    });
    await expect(client500.signOutDesktop()).rejects.toMatchObject({
      status: 500,
    });
    expect(await storage500.get()).toBe("glk_desk_keep_me");

    // Network error -> keep token & rethrow
    const storageNet = createMemoryTokenStorage("glk_desk_keep_net");
    const clientNet = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      tokenStorage: storageNet,
      openExternalUrl: vi.fn(),
      fetchImpl: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    await expect(clientNet.signOutDesktop()).rejects.toThrow("Failed to fetch");
    expect(await storageNet.get()).toBe("glk_desk_keep_net");

    // 401 error -> clear token & return { ok: true }
    const storage401 = createMemoryTokenStorage("glk_desk_expired");
    const client401 = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      tokenStorage: storage401,
      openExternalUrl: vi.fn(),
      fetchImpl: async () => jsonResponse({ error: "Expired" }, 401),
    });
    expect(await client401.signOutDesktop()).toEqual({ ok: true });
    expect(await storage401.get()).toBeNull();

    // 204 No Content -> clear token & return { ok: true }
    const storage204 = createMemoryTokenStorage("glk_desk_204");
    const client204 = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      tokenStorage: storage204,
      openExternalUrl: vi.fn(),
      fetchImpl: async () => new Response(null, { status: 204 }),
    });
    expect(await client204.signOutDesktop()).toEqual({ ok: true });
    expect(await storage204.get()).toBeNull();
  });

  it("strips empty authorization header keys before merging glk_desk_ fallback token", async () => {
    let capturedHeaders: Record<string, string> = {};
    const client = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      headers: { authorization: "   " },
      getAuthHeaders: () => ({ authorization: "" }),
      tokenStorage: createMemoryTokenStorage("glk_desk_clean_1"),
      openExternalUrl: vi.fn(),
      fetchImpl: async (_input, init) => {
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        return jsonResponse(makeStatus());
      },
    });

    await client.getStatus();
    expect(capturedHeaders["Authorization"]).toBe("Bearer glk_desk_clean_1");
    expect(capturedHeaders["authorization"]).toBeUndefined();
  });

  it("honors started.expiresAt when earlier than timeoutMs in connectAccountDesktop", async () => {
    const client = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      openExternalUrl: vi.fn(),
      fetchImpl: async (input) => {
        if (String(input).endsWith("/desktop/oauth/start")) {
          return jsonResponse({
            authorizeUrl: "https://glink.so/api/external/oauth/authorize?s=exp",
            pollToken: "ptok_exp",
            expiresAt: new Date(Date.now() + 30).toISOString(),
          });
        }
        return jsonResponse({ status: "pending" });
      },
    });

    const start = Date.now();
    const res = await client.connectAccountDesktop({
      pollIntervalMs: 10,
      timeoutMs: 60_000,
    });
    const elapsed = Date.now() - start;

    expect(res.ok).toBe(false);
    expect(res.timedOut).toBe(true);
    expect(elapsed).toBeLessThan(2_000);
  });
});
