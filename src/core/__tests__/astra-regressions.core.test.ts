import { describe, expect, it, vi } from "vitest";
import {
  createGlinkClient,
  createGlinkStore,
  GlinkApiError,
  type GlinkChangelog,
  type GlinkComment,
  type GlinkCreatedRequest,
  type GlinkRequestListItem,
  type GlinkStatus,
  type GlinkThread,
} from "../../core.js";
import { createDesktopGlinkClient, isDesktopClient } from "../../desktop.js";
import pkg from "../../../package.json";

async function readWorkspaceFile(relPath: string): Promise<string> {
  const fsMod = "node:fs";
  const fs = (await import(/* @vite-ignore */ fsMod)) as {
    readFileSync: (path: URL, encoding: string) => string;
  };
  return fs.readFileSync(new URL(relPath, import.meta.url), "utf8");
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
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
    categories: [{ id: "cat_bug", name: "Bug" }],
    ...overrides,
  };
}

function makeChangelog(overrides: Partial<GlinkChangelog> = {}): GlinkChangelog {
  return {
    id: "chg_1",
    title: "v1.0",
    slug: "v1-0",
    version: "1.0.0",
    publishedAt: "2026-12-07T18:00:00Z",
    url: "https://glink.so/kitze/app/changelog/v1-0",
    changes: [],
    entries: [],
    seen: false,
    seenAt: null,
    read: false,
    readAt: null,
    ...overrides,
  };
}

function makeRequest(
  overrides: Partial<GlinkRequestListItem> = {},
): GlinkRequestListItem {
  return {
    id: "req_1",
    title: "Request 1",
    contentPreview: "Details",
    createdAt: "2026-12-07T16:00:00Z",
    updatedAt: "2026-12-07T18:00:00Z",
    closed: false,
    public: false,
    statusLabel: "Open",
    statusColor: null,
    category: null,
    commentCount: 0,
    lastCommentAt: null,
    lastCommentByOwner: false,
    lastStatusChangeAt: null,
    lastOwnerActivityAt: null,
    lastOwnerActivityKind: null,
    claimed: false,
    seen: false,
    seenAt: null,
    read: false,
    readAt: null,
    unread: true,
    unreadReason: "owner_reply",
    ...overrides,
  };
}

function makeThread(overrides: Partial<GlinkThread> = {}): GlinkThread {
  return {
    id: "req_1",
    title: "Request 1",
    content: "Details",
    createdAt: "2026-12-07T16:00:00Z",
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
    read: false,
    unread: true,
    unreadReason: "owner_reply",
    ...overrides,
  };
}

function makeCreated(
  overrides: Partial<GlinkCreatedRequest> = {},
): GlinkCreatedRequest {
  return {
    id: "req_new",
    title: "New bug",
    content: "Repro steps",
    createdAt: "2026-12-07T20:00:00Z",
    updatedAt: "2026-12-07T20:00:00Z",
    public: false,
    approved: false,
    closed: false,
    locked: false,
    deletedAt: null,
    projectId: "proj_1",
    requestCategoryId: "cat_bug",
    roadmapEntryId: null,
    category: { id: "cat_bug", name: "Bug" },
    statusLabel: "Open",
    claimed: false,
    ...overrides,
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractCssBlockTokens(css: string, blockHeader: string): Record<string, string> {
  const idx = css.indexOf(blockHeader);
  if (idx < 0) throw new Error(`Block "${blockHeader}" not found`);
  const start = css.indexOf("{", idx);
  let depth = 0;
  let end = -1;
  for (let i = start; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  const block = css.slice(start + 1, end);
  const tokens: Record<string, string> = {};
  const re = /(--glink-[a-z-]+)\s*:\s*([^;]+);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) {
    // Resolve the stock palette when the host supplies no overrides.
    const name = m[1]!.replace("--glink-palette-", "--glink-");
    const value = m[2]!.trim();
    tokens[name] = value.match(/#[a-f0-9]{6}/i)?.[0] ?? value;
  }
  if (tokens["--glink-bg-unread"]?.includes("--glink-bg-subtle")) {
    tokens["--glink-bg-unread"] = tokens["--glink-bg-subtle"]!;
  }
  return tokens;
}

describe("Package metadata, styles WCAG contrast, and dist bundle identity", () => {
  it("preserves CSS files in package.json sideEffects and emits dist/styles.css", async () => {
    expect(pkg.sideEffects).toEqual(["**/*.css"]);
    const distCss = await readWorkspaceFile("../../../dist/styles.css");
    expect(distCss).toContain(".glink-bell-trigger");
  });

  it("uses neutral unread surfaces, inherited host colors and an accent dot", async () => {
    const css = await readWorkspaceFile("../../styles.css");
    for (const selector of ['[data-glink-theme="light"]', '[data-glink-theme="dark"] {', '[data-glink-theme="auto"]:not(']) {
      const tokens = extractCssBlockTokens(css, selector);
      const [r, g, b] = hexToRgb(tokens["--glink-bg-unread"]!);
      expect(r).toBe(g);
      expect(g).toBe(b);
    }
    for (const selector of [".glink-request-row-unread", ".glink-changelog-card-unread"]) {
      expect(css.split(selector)[1]?.split("}")[0]).toContain("background: var(--glink-bg-unread)");
    }
    expect(css).toContain("--glink-unread-dot: var(--glink-accent");
    expect(css).toContain("var(--popover,");
    expect(css).toContain("var(--border,");
  });

  it.each(["auto", "dark"])("keeps %s readable on a light host with a dark OS", async (theme) => {
    const css = await readWorkspaceFile("../../styles.css");
    const style = document.createElement("style");
    const panel = document.createElement("div");
    panel.dataset.glinkTheme = theme;
    document.head.append(style);
    document.body.append(panel);
    try {
      // jsdom does not expose a system theme. Include dark media rules in cascade order.
      style.textContent = css;
      const rules = Array.from(style.sheet!.cssRules);
      const darkOS = rules.flatMap((rule) =>
        rule instanceof CSSMediaRule && rule.conditionText.includes("prefers-color-scheme: dark")
          ? Array.from(rule.cssRules, (inner) => inner.cssText)
          : [rule.cssText],
      );
      style.textContent = "body { --popover: #ffffff; --popover-foreground: #000000; }" + darkOS.join("\n");
      const computed = getComputedStyle(panel);
      const token = (name: string) => computed.getPropertyValue("--glink-" + name).trim();
      if (theme === "auto") {
        expect(token("default-bg")).toContain("var(--popover,");
        expect(token("default-fg")).toContain("var(--popover-foreground,");
        expect(token("surface")).toContain("var(--glink-default-bg)");
        expect(token("text")).toContain("var(--glink-default-fg)");
        expect(token("default-bg-subtle")).toBe("color-mix(in srgb, var(--glink-text) 3%, var(--glink-surface))");
        expect(token("bg-hover")).toContain("color-mix(in srgb, var(--glink-text) 6%, var(--glink-surface))");
      } else {
        expect(token("default-bg")).toBe("var(--glink-palette-bg)");
        expect(token("default-fg")).toBe("var(--glink-palette-fg)");
        expect(token("palette-bg")).toBe("#171717");
        expect(contrastRatio(token("palette-fg"), token("bg-hover"))).toBeGreaterThan(4.5);
      }
    } finally {
      panel.remove();
      style.remove();
    }
  });

  it("meets WCAG AA >= 4.5:1 normal-text contrast for badge and subtle/muted text in light and dark themes", async () => {
    const stylesCss = await readWorkspaceFile("../../styles.css");
    const light = extractCssBlockTokens(stylesCss, '[data-glink-theme="light"]');
    const dark = extractCssBlockTokens(stylesCss, '[data-glink-theme="dark"] {');

    // Light theme
    expect(contrastRatio(light["--glink-badge-fg"]!, light["--glink-badge-bg"]!)).toBeGreaterThanOrEqual(4.5);
    for (const bgKey of ["--glink-bg", "--glink-bg-subtle", "--glink-bg-unread"]) {
      expect(contrastRatio(light["--glink-fg-subtle"]!, light[bgKey]!)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(light["--glink-fg-muted"]!, light[bgKey]!)).toBeGreaterThanOrEqual(4.5);
    }

    // Dark theme
    expect(contrastRatio(dark["--glink-badge-fg"]!, dark["--glink-badge-bg"]!)).toBeGreaterThanOrEqual(4.5);
    for (const bgKey of ["--glink-bg", "--glink-bg-subtle", "--glink-bg-unread"]) {
      expect(contrastRatio(dark["--glink-fg-subtle"]!, dark[bgKey]!)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(dark["--glink-fg-muted"]!, dark[bgKey]!)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("shares GlinkApiError identity across built dist/core.js, dist/desktop.js, and dist/index.js and scopes use-client directives", async () => {
    const coreCode = await readWorkspaceFile("../../../dist/core.js");
    const desktopCode = await readWorkspaceFile("../../../dist/desktop.js");
    const indexCode = await readWorkspaceFile("../../../dist/index.js");
    const reactCode = await readWorkspaceFile("../../../dist/react.js");

    expect(coreCode.startsWith('"use client";')).toBe(false);
    expect(desktopCode.startsWith('"use client";')).toBe(false);
    expect(coreCode).not.toContain('from "react"');
    expect(desktopCode).not.toContain('from "react"');
    expect(indexCode.startsWith('"use client";')).toBe(true);
    expect(reactCode.startsWith('"use client";')).toBe(true);

    const coreDistPath = "../../../dist/core.js";
    const desktopDistPath = "../../../dist/desktop.js";
    const indexDistPath = "../../../dist/index.js";

    const coreMod = (await import(/* @vite-ignore */ coreDistPath)) as typeof import("../../core.js");
    const desktopMod = (await import(/* @vite-ignore */ desktopDistPath)) as typeof import("../../desktop.js");
    const indexMod = (await import(/* @vite-ignore */ indexDistPath)) as typeof import("../../index.js");

    expect(coreMod.GlinkApiError).toBe(indexMod.GlinkApiError);

    const desktopClient = desktopMod.createDesktopGlinkClient({
      baseUrl: "https://glink.so/api/glink",
      openExternalUrl: () => {},
      fetchImpl: async () =>
        jsonResponse({ error: "Teapot error", code: "TEAPOT", extra: 42 }, 418),
    });

    const store = coreMod.createGlinkStore({ client: desktopClient });
    let caught: unknown;
    try {
      await store.fetchStatus();
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(coreMod.GlinkApiError);
    expect(caught).toBeInstanceOf(indexMod.GlinkApiError);
    expect(caught).toMatchObject({
      status: 418,
      code: "TEAPOT",
      message: "Teapot error",
      details: { error: "Teapot error", code: "TEAPOT", extra: 42 },
    });
  });
});

describe("GlinkStore optimistic rollback queue", () => {
  it("does not undo a newer successful markChangelogsRead when an earlier one fails (both orders) and reverts if both fail", async () => {
    const d1 = deferred<Response>();
    const d2 = deferred<Response>();
    let readCall = 0;

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(makeStatus({ unreadChangelogs: 1, unseenChangelogs: 1, unreadRequests: 0, totalUnread: 1 }));
      }
      if (url === "/api/glink/changelogs?channel=stable") {
        return jsonResponse({
          changelogs: [makeChangelog({ id: "chg_1", seen: false, read: false })],
          unseenCount: 1,
          unreadCount: 1,
        });
      }
      if (url === "/api/glink/changelogs/read") {
        readCall++;
        return readCall === 1 ? d1.promise : d2.promise;
      }
      return jsonResponse({ ok: true });
    };

    // Order A: second succeeds first, then first fails -> stays read!
    const store = createGlinkStore({ fetchImpl });
    await store.fetchStatus();
    await store.fetchChangelogs();

    const p1 = store.markChangelogsRead(["chg_1"]);
    const p2 = store.markChangelogsRead(["chg_1"]);

    d2.resolve(jsonResponse({ ok: true, count: 1 }));
    await p2;

    d1.resolve(jsonResponse({ error: "Timeout" }, 504));
    await expect(p1).rejects.toThrow(/Timeout/);

    expect(store.getSnapshot().changelogs[0]?.read).toBe(true);
    expect(store.getSnapshot().unreadChangelogsCount).toBe(0);

    // Order B: first fails first while second is still pending, then second succeeds -> stays read!
    readCall = 0;
    const d3 = deferred<Response>();
    const d4 = deferred<Response>();
    const store2 = createGlinkStore({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/glink/changelogs?channel=stable") {
          return jsonResponse({
            changelogs: [makeChangelog({ id: "chg_1", seen: true, read: false })],
            unseenCount: 0,
            unreadCount: 1,
          });
        }
        if (url === "/api/glink/changelogs/read") {
          readCall++;
          return readCall === 1 ? d3.promise : d4.promise;
        }
        return jsonResponse({ ok: true });
      },
    });
    await store2.fetchChangelogs();

    const q1 = store2.markChangelogsRead(["chg_1"]);
    const q2 = store2.markChangelogsRead(["chg_1"]);
    d3.resolve(jsonResponse({ error: "Fail 1" }, 500));
    await expect(q1).rejects.toThrow(/Fail 1/);
    expect(store2.getSnapshot().changelogs[0]?.read).toBe(true);

    d4.resolve(jsonResponse({ ok: true, count: 1 }));
    await q2;
    expect(store2.getSnapshot().changelogs[0]?.read).toBe(true);
    expect(store2.getSnapshot().unreadChangelogsCount).toBe(0);

    // Both fail -> reverts to unread!
    readCall = 0;
    const d5 = deferred<Response>();
    const d6 = deferred<Response>();
    const store3 = createGlinkStore({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/glink/changelogs?channel=stable") {
          return jsonResponse({
            changelogs: [makeChangelog({ id: "chg_1", seen: true, read: false })],
            unseenCount: 0,
            unreadCount: 1,
          });
        }
        if (url === "/api/glink/changelogs/read") {
          readCall++;
          return readCall === 1 ? d5.promise : d6.promise;
        }
        return jsonResponse({ ok: true });
      },
    });
    await store3.fetchChangelogs();

    const r1 = store3.markChangelogsRead(["chg_1"]);
    const r2 = store3.markChangelogsRead(["chg_1"]);
    d5.resolve(jsonResponse({ error: "Fail 1" }, 500));
    await expect(r1).rejects.toThrow(/Fail 1/);
    d6.resolve(jsonResponse({ error: "Fail 2" }, 500));
    await expect(r2).rejects.toThrow(/Fail 2/);
    expect(store3.getSnapshot().changelogs[0]?.read).toBe(false);
    expect(store3.getSnapshot().unreadChangelogsCount).toBe(1);
  });

  it("handles opposite concurrent read/unread operations on changelogs and requests cleanly", async () => {
    const dRead = deferred<Response>();
    const dUnread = deferred<Response>();

    const store = createGlinkStore({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/glink/requests") {
          return jsonResponse({
            requests: [makeRequest({ id: "req_1", unread: true, read: false })],
            unreadCount: 1,
          });
        }
        if (url === "/api/glink/requests/req_1/read") return dRead.promise;
        if (url === "/api/glink/requests/req_1/unread") return dUnread.promise;
        return jsonResponse({ ok: true });
      },
    });
    await store.fetchRequests();

    const pRead = store.markRequestRead("req_1");
    const pUnread = store.markRequestUnread("req_1");
    expect(store.getSnapshot().requests[0]?.unread).toBe(true);

    // Read succeeds, unread fails -> settles to confirmed read state!
    dRead.resolve(jsonResponse({ ok: true }));
    await pRead;
    dUnread.resolve(jsonResponse({ error: "Unread failed" }, 500));
    await expect(pUnread).rejects.toThrow(/Unread failed/);

    expect(store.getSnapshot().requests[0]?.unread).toBe(false);
    expect(store.getSnapshot().unreadRequestsCount).toBe(0);
  });
});

describe("GlinkStore stale fetches vs mutations, filters, counters, comments, polling, and lifecycle", () => {
  it("discards stale fetchRequests resolving after createRequest, addComment, closeRequest, and markRequestRead", async () => {
    const staleList1 = deferred<Response>();
    const staleList2 = deferred<Response>();
    let listCall = 0;

    const store = createGlinkStore({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url === "/api/glink/requests" && (!init?.method || init.method === "GET")) {
          listCall++;
          return listCall === 1 ? staleList1.promise : staleList2.promise;
        }
        if (url === "/api/glink/requests" && init?.method === "POST") {
          return jsonResponse(makeCreated({ id: "req_created", title: "Created" }), 201);
        }
        if (url === "/api/glink/requests/req_created/comments") {
          return jsonResponse({
            id: "cmt_1",
            text: "Hello",
            createdAt: "2026-12-07T20:05:00Z",
            author: { kind: "guest" },
            images: [],
          });
        }
        if (url === "/api/glink/requests/req_created/close") {
          return jsonResponse({ id: "req_created", closed: true });
        }
        return jsonResponse({ ok: true });
      },
    });

    const pFetch1 = store.fetchRequests();
    await store.createRequest({ title: "Created", content: "Body" });
    staleList1.resolve(jsonResponse({ requests: [], unreadCount: 0 }));
    await pFetch1;

    expect(store.getSnapshot().requests.map((r) => r.id)).toEqual(["req_created"]);
    expect(store.getSnapshot().loading.requests).toBe(false);

    const pFetch2 = store.fetchRequests();
    await store.addComment("req_created", { text: "Hello" });
    await store.closeRequest("req_created");
    staleList2.resolve(
      jsonResponse({
        requests: [makeRequest({ id: "req_created", commentCount: 0, closed: false })],
        unreadCount: 1,
      }),
    );
    await pFetch2;

    expect(store.getSnapshot().requests[0]?.commentCount).toBe(1);
    expect(store.getSnapshot().requests[0]?.closed).toBe(true);
    expect(store.getSnapshot().loading.requests).toBe(false);
  });

  it("resets loading.changelogs and clears obsolete changelogs when scope changes during a pending fetch", async () => {
    const d1 = deferred<Response>();
    const d2 = deferred<Response>();
    const d3 = deferred<Response>();
    let n = 0;

    const store = createGlinkStore({
      fetchImpl: async () => {
        n++;
        return n === 1 ? d1.promise : n === 2 ? d2.promise : d3.promise;
      },
    });

    const p1 = store.fetchChangelogs();
    expect(store.getSnapshot().loading.changelogs).toBe(true);
    store.setChannel("beta");
    expect(store.getSnapshot().loading.changelogs).toBe(false);
    expect(store.getSnapshot().changelogs).toEqual([]);
    d1.resolve(jsonResponse({ changelogs: [makeChangelog({ id: "old_1" })], unseenCount: 1, unreadCount: 1 }));
    await p1;
    expect(store.getSnapshot().changelogs).toEqual([]);
    expect(store.getSnapshot().loading.changelogs).toBe(false);

    const p2 = store.fetchChangelogs();
    store.setApp("desktop");
    expect(store.getSnapshot().loading.changelogs).toBe(false);
    d2.resolve(jsonResponse({ changelogs: [makeChangelog({ id: "old_2" })], unseenCount: 1, unreadCount: 1 }));
    await p2;
    expect(store.getSnapshot().changelogs).toEqual([]);

    const p3 = store.fetchChangelogs();
    store.setVisibilityMode("exact");
    expect(store.getSnapshot().loading.changelogs).toBe(false);
    d3.resolve(jsonResponse({ changelogs: [makeChangelog({ id: "old_3" })], unseenCount: 1, unreadCount: 1 }));
    await p3;
    expect(store.getSnapshot().changelogs).toEqual([]);
  });

  it("invalidates pending openThread on closeActiveThread for both resolved and rejected fetches", async () => {
    const dOk = deferred<Response>();
    const dErr = deferred<Response>();
    let call = 0;

    const store = createGlinkStore({
      fetchImpl: async () => {
        call++;
        return call === 1 ? dOk.promise : dErr.promise;
      },
    });

    const pOk = store.openThread("req_1");
    store.closeActiveThread();
    expect(store.getSnapshot().loading.thread).toBe(false);
    dOk.resolve(jsonResponse(makeThread({ id: "req_1" })));
    await pOk;
    expect(store.getSnapshot().activeThreadId).toBeNull();
    expect(store.getSnapshot().activeThread).toBeNull();
    expect(store.getSnapshot().loading.thread).toBe(false);

    const pErr = store.openThread("req_2");
    store.closeActiveThread();
    dErr.resolve(jsonResponse({ error: "Not found" }, 404));
    await expect(pErr).rejects.toThrow(/Not found/);
    expect(store.getSnapshot().activeThreadId).toBeNull();
    expect(store.getSnapshot().errors.thread).toBeNull();
    expect(store.getSnapshot().loading.thread).toBe(false);
  });

  it("preserves aggregate unread counts on partial changelog lists and filtered request lists", async () => {
    const store = createGlinkStore({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/glink/status?channel=stable") {
          return jsonResponse(
            makeStatus({ unreadChangelogs: 20, unseenChangelogs: 15, unreadRequests: 10, totalUnread: 30 }),
          );
        }
        if (url === "/api/glink/changelogs?channel=stable") {
          return jsonResponse({
            changelogs: [
              makeChangelog({ id: "c1", seen: false, read: false }),
              makeChangelog({ id: "c2", seen: false, read: false }),
              makeChangelog({ id: "c3", seen: false, read: false }),
              makeChangelog({ id: "c4", seen: false, read: false }),
              makeChangelog({ id: "c5", seen: false, read: false }),
            ],
            unseenCount: 15,
            unreadCount: 20,
          });
        }
        if (url.startsWith("/api/glink/requests")) {
          return jsonResponse({
            requests: [
              makeRequest({ id: "r1", unread: true, read: false }),
              makeRequest({ id: "r2", unread: true, read: false }),
            ],
            unreadCount: 10,
          });
        }
        return jsonResponse({ ok: true, count: 1 });
      },
    });

    await store.fetchStatus();
    await store.fetchChangelogs();
    await store.markChangelogsRead(["c1"]);
    expect(store.getSnapshot().unreadChangelogsCount).toBe(19);
    expect(store.getSnapshot().unseenChangelogsCount).toBe(14);
    expect(store.getSnapshot().status?.totalUnread).toBe(29);

    await store.fetchRequests({ status: "open" });
    await store.markRequestRead("r1");
    expect(store.getSnapshot().unreadRequestsCount).toBe(9);
    expect(store.getSnapshot().status?.totalUnread).toBe(28);
  });

  it("keeps unloaded read/unread operations idempotent without inflating aggregate counters", async () => {
    const store = createGlinkStore({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/glink/status?channel=stable") {
          return jsonResponse(
            makeStatus({ unreadChangelogs: 3, unseenChangelogs: 2, unreadRequests: 2, totalUnread: 5 }),
          );
        }
        if (url === "/api/glink/requests/req_cached") {
          return jsonResponse(makeThread({ id: "req_cached", unread: true, read: false }));
        }
        return jsonResponse({ ok: true, count: 0 });
      },
    });

    await store.fetchStatus();
    await store.openThread("req_cached");

    // Cached thread is already unread -> repeated markRequestUnread must not inflate count
    await store.markRequestUnread("req_cached");
    await store.markRequestUnread("req_cached");
    expect(store.getSnapshot().unreadRequestsCount).toBe(2);

    // Unknown unloaded request -> must not blindly increment/decrement
    await store.markRequestUnread("req_unknown");
    await store.markRequestUnread("req_unknown");
    expect(store.getSnapshot().unreadRequestsCount).toBe(2);

    // Unloaded changelogs -> repeated markChangelogsUnread must not inflate count
    await store.markChangelogsUnread(["chg_unknown"]);
    await store.markChangelogsUnread(["chg_unknown"]);
    expect(store.getSnapshot().unreadChangelogsCount).toBe(3);
  });

  it("deduplicates slow automatic polling refreshes so responses are never starved", async () => {
    vi.useFakeTimers();
    try {
      let inFlight = 0;
      let maxInFlight = 0;
      let completed = 0;

      const store = createGlinkStore({
        pollIntervalMs: 1_000,
        fetchImpl: async () => {
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          await new Promise<void>((r) => setTimeout(r, 2_500));
          inFlight--;
          completed++;
          return jsonResponse(
            makeStatus({ unreadChangelogs: completed, unreadRequests: 0, totalUnread: completed }),
          );
        },
      });

      store.startPolling(1_000);

      // t=1000 triggers fetch #1; t=2000 & t=3000 must NOT overlap; t=3500 completes fetch #1
      await vi.advanceTimersByTimeAsync(3_600);
      expect(maxInFlight).toBe(1);
      expect(completed).toBe(1);
      expect(store.getSnapshot().status?.totalUnread).toBe(1);
      expect(store.getSnapshot().loading.status).toBe(false);

      store.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps loading.submitting true until all overlapping submissions settle", async () => {
    const dReq = deferred<Response>();
    const dCmt = deferred<Response>();

    const store = createGlinkStore({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/glink/requests") return dReq.promise;
        if (url.endsWith("/comments")) return dCmt.promise;
        return jsonResponse({ ok: true });
      },
    });

    const p1 = store.createRequest({ title: "A", content: "B" });
    const p2 = store.addComment("req_1", { text: "C" });
    expect(store.getSnapshot().loading.submitting).toBe(true);

    dReq.resolve(jsonResponse({ error: "Failed" }, 500));
    await expect(p1).rejects.toThrow(/Failed/);
    expect(store.getSnapshot().loading.submitting).toBe(true);

    dCmt.resolve(
      jsonResponse({
        id: "cmt_1",
        text: "C",
        createdAt: "2026-12-07T20:00:00Z",
        author: { kind: "guest" },
        images: [],
      }),
    );
    await p2;
    expect(store.getSnapshot().loading.submitting).toBe(false);
  });

  it("deduplicates comments by ID when thread refresh precedes addComment resolution and preserves newest timestamps", async () => {
    const dCmt = deferred<Response>();
    const newComment: GlinkComment = {
      id: "cmt_same",
      text: "Hello",
      createdAt: "2026-12-07T20:00:00Z",
      author: { kind: "guest" },
      images: [],
    };
    const newerComment: GlinkComment = {
      id: "cmt_newer",
      text: "Newer",
      createdAt: "2026-12-07T20:10:00Z",
      author: { kind: "owner", name: "Team" },
      images: [],
    };

    const store = createGlinkStore({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url === "/api/glink/requests" && (!init?.method || init.method === "GET")) {
          return jsonResponse({
            requests: [makeRequest({ id: "req_1", commentCount: 0 })],
            unreadCount: 0,
          });
        }
        if (url === "/api/glink/requests/req_1" && (!init?.method || init.method === "GET")) {
          return jsonResponse(
            makeThread({
              id: "req_1",
              updatedAt: "2026-12-07T20:10:00Z",
              comments: [newComment, newerComment],
            }),
          );
        }
        if (url === "/api/glink/requests/req_1/comments") {
          return dCmt.promise;
        }
        return jsonResponse({ ok: true });
      },
    });

    await store.fetchRequests();
    const pendingComment = store.addComment("req_1", { text: "Hello" });

    // Thread refresh lands BEFORE addComment resolves, already containing cmt_same & cmt_newer
    await store.openThread("req_1");
    expect(store.getSnapshot().activeThread?.comments).toHaveLength(2);
    expect(store.getSnapshot().requests[0]?.commentCount).toBe(2);

    // Now original addComment resolves with older timestamp and already-present ID
    dCmt.resolve(jsonResponse(newComment));
    await pendingComment;

    expect(store.getSnapshot().activeThread?.comments).toHaveLength(2);
    expect(store.getSnapshot().activeThread?.updatedAt).toBe("2026-12-07T20:10:00Z");
    expect(store.getSnapshot().requests[0]?.commentCount).toBe(2);
  });

  it("preserves request status filters across createRequest, closeRequest, reopenRequest, and confirmClaim refresh", async () => {
    const requestedUrls: string[] = [];
    const store = createGlinkStore({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.startsWith("/api/glink/requests") && (!init?.method || init.method === "GET")) {
          requestedUrls.push(url);
          if (url.includes("status=closed")) {
            return jsonResponse({
              requests: [makeRequest({ id: "req_closed", closed: true, statusLabel: "Closed" })],
              unreadCount: 0,
            });
          }
          return jsonResponse({
            requests: [makeRequest({ id: "req_open", closed: false, statusLabel: "Open" })],
            unreadCount: 0,
          });
        }
        if (url === "/api/glink/requests" && init?.method === "POST") {
          return jsonResponse(makeCreated({ id: "req_new_open", closed: false }), 201);
        }
        if (url.endsWith("/close")) {
          return jsonResponse({ id: "req_open", closed: true });
        }
        if (url.endsWith("/reopen")) {
          return jsonResponse({ id: "req_closed", closed: false });
        }
        if (url === "/api/glink/account/claim/confirm") {
          return jsonResponse({ claimedCount: 1, dismissedCount: 0, claimedIds: ["req_closed"], dismissedIds: [] });
        }
        if (url === "/api/glink/status?channel=stable") {
          return jsonResponse(makeStatus());
        }
        return jsonResponse({ ok: true });
      },
    });

    // Viewing closed requests: creating an open request MUST NOT insert it into closed list
    await store.fetchRequests({ status: "closed" });
    await store.createRequest({ title: "Open bug", content: "Details" });
    expect(store.getSnapshot().requests.map((r) => r.id)).toEqual(["req_closed"]);

    // Reopening a closed request removes it from closed-only list
    await store.reopenRequest("req_closed");
    expect(store.getSnapshot().requests).toEqual([]);

    // confirmClaim refresh preserves status=closed filter
    await store.confirmClaim("tok", ["req_closed"]);
    expect(requestedUrls[requestedUrls.length - 1]).toBe("/api/glink/requests?status=closed");

    // Viewing open requests: closing removes it from open-only list
    await store.fetchRequests({ status: "open" });
    await store.closeRequest("req_open");
    expect(store.getSnapshot().requests).toEqual([]);
  });

  it("isolates throwing subscribers so later subscribers still run and mutations still resolve", async () => {
    const errors: unknown[] = [];
    const secondListener = vi.fn();

    const store = createGlinkStore({
      onListenerError: (err) => errors.push(err),
      fetchImpl: async () => jsonResponse(makeCreated({ id: "req_ok" }), 201),
    });

    store.subscribe(() => {
      throw new Error("subscriber boom");
    });
    store.subscribe(secondListener);

    const created = await store.createRequest({ title: "T", content: "C" });
    expect(created.id).toBe("req_ok");
    expect(secondListener).toHaveBeenCalled();
    expect(errors.length).toBeGreaterThan(0);
  });

  it("invalidates in-flight fetches and prevents post-destroy timers or snapshot changes", async () => {
    vi.useFakeTimers();
    try {
      const dStatus = deferred<Response>();
      const dThread = deferred<Response>();
      const dVerify = deferred<Response>();

      const store = createGlinkStore({
        fetchImpl: async (input) => {
          const url = String(input);
          if (url === "/api/glink/status?channel=stable") return dStatus.promise;
          if (url.includes("/requests/")) return dThread.promise;
          if (url.includes("/verify/confirm")) return dVerify.promise;
          return jsonResponse({ ok: true });
        },
      });

      const pStatus = store.fetchStatus();
      const pThread = store.openThread("req_1");
      const pVerify = store.confirmVerify("chl_1", "123456");

      const snapBeforeDestroy = store.getSnapshot();
      store.destroy();

      dStatus.resolve(jsonResponse(makeStatus({ unreadChangelogs: 99, totalUnread: 99 })));
      dThread.resolve(jsonResponse(makeThread({ id: "req_1" })));
      dVerify.resolve(
        jsonResponse({
          verified: true,
          email: "a@example.com",
          emailProof: "proof_late",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }),
      );

      await Promise.all([pStatus, pThread, pVerify]);

      expect(store.getSnapshot()).toBe(snapBeforeDestroy);
      expect(store.getSnapshot().emailProof).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("handles web connectAccount abort signals and never hangs on a stalled post-connect fetchStatus", async () => {
    vi.useFakeTimers();
    try {
      const fakePopup = { closed: false, close: vi.fn() } as unknown as Window;
      const openSpy = vi.spyOn(window, "open").mockReturnValue(fakePopup);

      try {
        const store = createGlinkStore({
          fetchImpl: () => new Promise<Response>(() => {}),
        });

        // Pre-aborted signal must not open popup
        const preAborted = new AbortController();
        preAborted.abort();
        const resPre = await store.connectAccount({ signal: preAborted.signal });
        expect(resPre).toMatchObject({ ok: false, aborted: true });
        expect(openSpy).not.toHaveBeenCalled();

        // Aborted after popup opens closes popup & resolves aborted
        const midAbort = new AbortController();
        const pMid = store.connectAccount({ signal: midAbort.signal, timeoutMs: 5_000 });
        expect(openSpy).toHaveBeenCalledTimes(1);
        midAbort.abort();
        const resMid = await pMid;
        expect(resMid).toMatchObject({ ok: false, aborted: true });
        expect(fakePopup.close).toHaveBeenCalledTimes(1);

        // Popup succeeds but fetchStatus never resolves -> resolves within timeoutMs instead of hanging
        const pHang = store.connectAccount({ timeoutMs: 500 });
        const bc = new BroadcastChannel("glink:oauth");
        bc.postMessage({ type: "glink:oauth", ok: true });
        bc.close();

        await vi.advanceTimersByTimeAsync(600);
        const resHang = await pHang;
        expect(resHang).toEqual({ ok: true, error: undefined });
      } finally {
        openSpy.mockRestore();
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Client 204 handling, upload progress isolation, desktop guard, and desktop OAuth timeout", () => {
  it("rejects unexpected 204 responses on JSON endpoints and normalizes allowed empty mutation endpoints", async () => {
    const client = createGlinkClient({
      fetchImpl: async () => new Response(null, { status: 204 }),
    });

    await expect(client.getStatus()).rejects.toMatchObject({
      code: "EMPTY_RESPONSE",
      status: 204,
    });
    await expect(client.getRequest("req_1")).rejects.toMatchObject({
      code: "EMPTY_RESPONSE",
      status: 204,
    });
    await expect(
      client.createUpload({ fileName: "a.png", fileType: "image/png", fileSize: 10 }),
    ).rejects.toMatchObject({
      code: "EMPTY_RESPONSE",
      status: 204,
    });

    await expect(client.disconnectAccount()).resolves.toEqual({ ok: true });
    await expect(client.markRequestRead("req_1")).resolves.toEqual({ ok: true });
    await expect(client.markChangelogsRead(["c1"])).resolves.toEqual({ ok: true, count: 0 });

    const desktopClient = createDesktopGlinkClient({
      baseUrl: "https://glink.so/api/glink",
      openExternalUrl: () => {},
      fetchImpl: async () => new Response(null, { status: 204 }),
    });
    await expect(desktopClient.startDesktopOAuth()).rejects.toMatchObject({
      code: "EMPTY_RESPONSE",
      status: 204,
    });
    await expect(desktopClient.signOutDesktop()).resolves.toEqual({ ok: true });
  });

  it("isolates throwing onProgress callbacks so completed uploads still resolve with exactly one PUT", async () => {
    let putCount = 0;
    const progressErrors: unknown[] = [];

    const client = createGlinkClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith("/uploads")) {
          return jsonResponse({
            imageId: "img_1",
            uploadUrl: "https://r2.example.com/put/img_1",
            publicUrl: "https://glink.so/api/images/img_1",
          });
        }
        putCount++;
        return new Response(null, { status: 200 });
      },
    });

    const file = new File([new Uint8Array([1, 2, 3])], "snap.png", {
      type: "image/png",
    });
    const uploaded = await client.uploadFile(file, {
      onProgress: (p) => {
        if (p === 1) throw new Error("UI progress error");
      },
      onProgressError: (err) => progressErrors.push(err),
    });

    expect(uploaded).toMatchObject({ imageId: "img_1", fileName: "snap.png" });
    expect(putCount).toBe(1);
    expect(progressErrors).toHaveLength(1);
  });

  it("rejects marker-only and partial desktop adapters in isDesktopClient and GlinkStore", async () => {
    const markerOnly = { ...createGlinkClient(), isDesktop: true };
    const partial = {
      ...createGlinkClient(),
      isDesktop: true,
      startDesktopAuth: vi.fn(),
      confirmDesktopAuth: vi.fn(),
      connectAccountDesktop: vi.fn(),
      // Missing hasDesktopSession, signOutDesktop, startDesktopOAuth, pollDesktopOAuth, openExternalUrl
    };
    const complete = createDesktopGlinkClient({
      baseUrl: "https://glink.so/api/glink",
      openExternalUrl: vi.fn(),
      fetchImpl: async () => jsonResponse(makeStatus()),
    });

    expect(isDesktopClient(markerOnly)).toBe(false);
    expect(isDesktopClient(partial)).toBe(false);
    expect(isDesktopClient(complete)).toBe(true);

    const storePartial = createGlinkStore({
      client: {
        ...partial,
        getStatus: async () => makeStatus(),
      },
    });
    expect(storePartial.desktopMode).toBe(false);
    // Must not throw TypeError calling missing hasDesktopSession()
    await expect(storePartial.fetchStatus()).resolves.toMatchObject({ enabled: true });
    await expect(storePartial.signOutDesktop()).rejects.toMatchObject({
      code: "NOT_DESKTOP_CLIENT",
    });
  });

  it("bounds entire connectAccountDesktop lifecycle (start, openExternalUrl, poll, and post-deadline response)", async () => {
    vi.useFakeTimers();
    try {
      // 1. Stalled startDesktopOAuth times out at timeoutMs
      const stalledStart = createDesktopGlinkClient({
        baseUrl: "https://glink.so/api/glink",
        openExternalUrl: vi.fn(),
        fetchImpl: () => new Promise<Response>(() => {}),
      });
      const pStartTimeout = stalledStart.connectAccountDesktop({ timeoutMs: 200 });
      await vi.advanceTimersByTimeAsync(250);
      expect(await pStartTimeout).toMatchObject({ ok: false, timedOut: true });

      // 2. Cancellation during startDesktopOAuth
      const ctrl = new AbortController();
      const pStartAbort = stalledStart.connectAccountDesktop({
        timeoutMs: 5_000,
        signal: ctrl.signal,
      });
      ctrl.abort();
      expect(await pStartAbort).toMatchObject({ ok: false, aborted: true });

      // 3. Stalled openExternalUrl times out at timeoutMs
      const stalledOpen = createDesktopGlinkClient({
        baseUrl: "https://glink.so/api/glink",
        openExternalUrl: () => new Promise<void>(() => {}),
        fetchImpl: async () =>
          jsonResponse({
            authorizeUrl: "https://glink.so/oauth",
            pollToken: "ptok_1",
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          }),
      });
      const pOpenTimeout = stalledOpen.connectAccountDesktop({ timeoutMs: 200 });
      await vi.advanceTimersByTimeAsync(250);
      expect(await pOpenTimeout).toMatchObject({ ok: false, timedOut: true });

      // 4. Stalled pollDesktopOAuth times out at timeoutMs
      const stalledPoll = createDesktopGlinkClient({
        baseUrl: "https://glink.so/api/glink",
        openExternalUrl: vi.fn(),
        fetchImpl: async (input) => {
          if (String(input).endsWith("/desktop/oauth/start")) {
            return jsonResponse({
              authorizeUrl: "https://glink.so/oauth",
              pollToken: "ptok_2",
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
            });
          }
          return new Promise<Response>(() => {});
        },
      });
      const pPollTimeout = stalledPoll.connectAccountDesktop({
        pollIntervalMs: 50,
        timeoutMs: 200,
      });
      await vi.advanceTimersByTimeAsync(250);
      expect(await pPollTimeout).toMatchObject({ ok: false, timedOut: true });

      // 5. Sleep reaches exact deadline -> must NOT issue another poll or return ok:true after expiration
      let pollCount = 0;
      const latePoll = createDesktopGlinkClient({
        baseUrl: "https://glink.so/api/glink",
        openExternalUrl: vi.fn(),
        fetchImpl: async (input) => {
          if (String(input).endsWith("/desktop/oauth/start")) {
            return jsonResponse({
              authorizeUrl: "https://glink.so/oauth",
              pollToken: "ptok_3",
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
            });
          }
          pollCount++;
          return jsonResponse({
            status: "completed",
            account: {
              id: "u_late",
              name: "Late",
              username: "late",
              email: "late@example.com",
              avatarUrl: null,
              linkedAt: null,
            },
          });
        },
      });
      const pExactDeadline = latePoll.connectAccountDesktop({
        pollIntervalMs: 500,
        timeoutMs: 100,
      });
      await vi.advanceTimersByTimeAsync(150);
      expect(await pExactDeadline).toMatchObject({ ok: false, timedOut: true });
      expect(pollCount).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
