import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  createGlinkStore,
  GlinkAttachmentPicker,
  GlinkClaimModal,
  GlinkEmbed,
  GlinkNotificationBell,
  GlinkProvider,
  GlinkReportDialog,
  GlinkThreadView,
  useGlink,
  useGlinkUpload,
  type GlinkChangelog,
  type GlinkStatus,
  type GlinkStore,
  type GlinkThread,
} from "../../index.js";
import { getFocusableElements } from "../focus.js";
import { formatRelativeDate } from "../utils.js";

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
    unreadChangelogs: 1,
    unseenChangelogs: 1,
    unreadRequests: 0,
    totalUnread: 1,
    categories: [
      { id: "cat_bug", name: "Bug" },
      { id: "cat_feat", name: "Feature" },
      { id: "cat_imp", name: "Improvement" },
    ],
    ...overrides,
  };
}

function makeThread(id: string, title: string): GlinkThread {
  return {
    id,
    title,
    content: `Content for ${id}`,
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
    read: true,
    unread: false,
    unreadReason: null,
  };
}

const sampleChangelog: GlinkChangelog = {
  id: "chg_1",
  title: "v3.0 Release",
  slug: "v3-0",
  version: "3.0.0",
  publishedAt: "2026-12-07T18:00:00Z",
  url: "https://glink.so/kitze/app/changelog/v3-0",
  changes: [],
  entries: [],
  seen: false,
  seenAt: null,
  read: false,
  readAt: null,
};

describe("GlinkProvider store lifecycle, StrictMode, and external polling", () => {
  it("disposes retired internal stores A -> B -> C exactly once and preserves current store", async () => {
    const stores: GlinkStore[] = [];
    const destroySpies: ReturnType<typeof vi.spyOn>[] = [];

    function StoreSpy() {
      const { store } = useGlink();
      useEffect(() => {
        if (!stores.includes(store)) {
          stores.push(store);
          destroySpies.push(vi.spyOn(store, "destroy"));
        }
      }, [store]);
      return null;
    }

    const fetchImpl: typeof fetch = async () => jsonResponse(makeStatus());
    const { rerender, unmount } = render(
      <GlinkProvider baseUrl="/api/a" fetchImpl={fetchImpl} pollIntervalMs={0}>
        <StoreSpy />
      </GlinkProvider>,
    );

    rerender(
      <GlinkProvider baseUrl="/api/b" fetchImpl={fetchImpl} pollIntervalMs={0}>
        <StoreSpy />
      </GlinkProvider>,
    );

    rerender(
      <GlinkProvider baseUrl="/api/c" fetchImpl={fetchImpl} pollIntervalMs={0}>
        <StoreSpy />
      </GlinkProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(stores).toHaveLength(3);
    expect(destroySpies[0]).toHaveBeenCalledTimes(1);
    expect(destroySpies[1]).toHaveBeenCalledTimes(1);
    expect(destroySpies[2]).toHaveBeenCalledTimes(0);

    // Current store C still works
    await act(async () => {
      await expect(stores[2]!.fetchStatus()).resolves.toMatchObject({ enabled: true });
    });

    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(destroySpies[2]).toHaveBeenCalledTimes(1);
  });

  it("does not destroy the internal store when toggling autoFetch true -> false -> true under StrictMode", async () => {
    let activeStore: GlinkStore | null = null;
    let destroySpy: ReturnType<typeof vi.spyOn> | null = null;
    let statusCalls = 0;

    function CaptureStore() {
      const { store } = useGlink();
      if (activeStore !== store) {
        activeStore = store;
        destroySpy = vi.spyOn(store, "destroy");
      }
      return null;
    }

    const fetchImpl: typeof fetch = async () => {
      statusCalls++;
      return jsonResponse(makeStatus({ unreadChangelogs: statusCalls, totalUnread: statusCalls }));
    };

    const { rerender } = render(
      <StrictMode>
        <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0} autoFetch={true}>
          <CaptureStore />
        </GlinkProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(statusCalls).toBeGreaterThanOrEqual(1);
    });

    rerender(
      <StrictMode>
        <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0} autoFetch={false}>
          <CaptureStore />
        </GlinkProvider>
      </StrictMode>,
    );

    rerender(
      <StrictMode>
        <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0} autoFetch={true}>
          <CaptureStore />
        </GlinkProvider>
      </StrictMode>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(destroySpy).not.toHaveBeenCalled();
    await act(async () => {
      await expect(activeStore!.fetchStatus()).resolves.toMatchObject({ enabled: true });
    });
  });

  it("does not stop polling on an external polling store when autoFetch={false} provider unmounts", async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      const externalStore = createGlinkStore({
        pollIntervalMs: 1_000,
        fetchImpl: async () => {
          calls++;
          return jsonResponse(makeStatus());
        },
      });
      externalStore.startPolling(1_000);

      const { unmount } = render(
        <GlinkProvider store={externalStore} autoFetch={false}>
          <div />
        </GlinkProvider>,
      );

      unmount();
      await vi.advanceTimersByTimeAsync(1_100);
      expect(calls).toBe(1);

      externalStore.destroy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("GlinkThreadView requestId isolation", () => {
  it("resets reply draft and attachments when switching requestId and ignores pending submit from request A", async () => {
    const dCommentA = deferred<Response>();

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") return jsonResponse(makeStatus());
      if (url === "/api/glink/requests/req_a" && (!init?.method || init.method === "GET")) {
        return jsonResponse(makeThread("req_a", "Thread A"));
      }
      if (url === "/api/glink/requests/req_b" && (!init?.method || init.method === "GET")) {
        return jsonResponse(makeThread("req_b", "Thread B"));
      }
      if (url === "/api/glink/uploads") {
        return jsonResponse({
          imageId: "img_a",
          uploadUrl: "https://r2.example.com/put/img_a",
          publicUrl: "https://glink.so/api/images/img_a",
        });
      }
      if (url.startsWith("https://r2.example.com/")) {
        return new Response(null, { status: 200 });
      }
      if (url === "/api/glink/requests/req_a/comments") {
        return dCommentA.promise;
      }
      return jsonResponse({ ok: true });
    };

    const { rerender } = render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkThreadView requestId="req_a" />
      </GlinkProvider>,
    );

    await screen.findByText("Thread A");
    const boxA = screen.getByPlaceholderText("Write a reply…") as HTMLTextAreaElement;
    fireEvent.change(boxA, { target: { value: "Draft for A" } });

    const fileA = new File([new Uint8Array([1, 2])], "a.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Attach files"), {
      target: { files: [fileA] },
    });
    await screen.findByText("a.png");

    // Start submitting on A, then switch to B before A resolves
    fireEvent.click(screen.getByRole("button", { name: /^Reply$/i }));

    rerender(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkThreadView requestId="req_b" />
      </GlinkProvider>,
    );

    await screen.findByText("Thread B");
    const boxB = screen.getByPlaceholderText("Write a reply…") as HTMLTextAreaElement;
    expect(boxB.value).toBe("");
    expect(screen.queryByText("a.png")).not.toBeInTheDocument();

    // Draft something on B, then resolve A's pending comment -> B's draft MUST stay intact
    fireEvent.change(boxB, { target: { value: "Draft for B" } });
    await act(async () => {
      dCommentA.resolve(
        jsonResponse({
          id: "cmt_a",
          text: "Draft for A",
          createdAt: "2026-12-07T20:00:00Z",
          author: { kind: "guest" },
          images: [],
        }),
      );
      await Promise.resolve();
    });
    expect(boxB.value).toBe("Draft for B");
  });
});

describe("GlinkReportDialog regressions", () => {
  it("preserves user category, diagnostics checkbox, and validation error across background status refreshes", async () => {
    const store = createGlinkStore({
      fetchImpl: async () => jsonResponse(makeStatus()),
    });
    await store.fetchStatus();

    render(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkReportDialog
          open
          onOpenChange={vi.fn()}
          diagnosticsProvider={() => "diag"}
        />
      </GlinkProvider>,
    );

    // User selects Feature, checks Include diagnostics, and triggers validation error
    fireEvent.click(screen.getByRole("radio", { name: "Feature" }));
    fireEvent.click(screen.getByLabelText("Include diagnostics"));
    fireEvent.submit(screen.getByPlaceholderText("Summary").closest("form")!);
    expect(await screen.findByText("Title is required.")).toBeInTheDocument();

    // Trigger background status refresh producing a new status object
    await act(async () => {
      await store.fetchStatus();
    });

    expect(screen.getByRole("radio", { name: "Feature" })).toHaveAttribute("aria-checked", "true");
    expect((screen.getByLabelText("Include diagnostics") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("Title is required.")).toBeInTheDocument();
  });

  it("prevents earlier pending diagnostics or createRequest from overwriting or closing a reopened dialog", async () => {
    const dDiag = deferred<string | null>();
    const dCreate = deferred<Response>();
    let createCalls = 0;

    const store = createGlinkStore({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url === "/api/glink/status?channel=stable") return jsonResponse(makeStatus());
        if (url === "/api/glink/requests" && init?.method === "POST") {
          createCalls++;
          return dCreate.promise;
        }
        return jsonResponse({ ok: true });
      },
    });
    await store.fetchStatus();

    const onOpenChange = vi.fn();
    const { rerender } = render(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkReportDialog
          open
          onOpenChange={onOpenChange}
          diagnosticsProvider={() => dDiag.promise}
          defaultIncludeDiagnostics
        />
      </GlinkProvider>,
    );

    // Case 1: pending diagnostics, then close & reopen before diagnostics resolves
    fireEvent.change(screen.getByPlaceholderText("Summary"), { target: { value: "Old report" } });
    fireEvent.change(screen.getByPlaceholderText(/Details/i), { target: { value: "Old details" } });
    fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));

    rerender(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkReportDialog
          open={false}
          onOpenChange={onOpenChange}
          diagnosticsProvider={() => dDiag.promise}
          defaultIncludeDiagnostics
        />
      </GlinkProvider>,
    );
    rerender(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkReportDialog
          open
          onOpenChange={onOpenChange}
          diagnosticsProvider={() => dDiag.promise}
          defaultIncludeDiagnostics
        />
      </GlinkProvider>,
    );

    await act(async () => {
      dDiag.resolve("late diag");
      await Promise.resolve();
    });
    expect(createCalls).toBe(0);

    // Case 2: pending createRequest (without diagnostics), close & reopen, type new draft, resolve old createRequest
    fireEvent.click(screen.getByLabelText("Include diagnostics")); // uncheck
    fireEvent.change(screen.getByPlaceholderText("Summary"), { target: { value: "First submit" } });
    fireEvent.change(screen.getByPlaceholderText(/Details/i), { target: { value: "First details" } });
    fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
    await waitFor(() => expect(createCalls).toBe(1));

    rerender(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkReportDialog open={false} onOpenChange={onOpenChange} />
      </GlinkProvider>,
    );
    rerender(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkReportDialog open onOpenChange={onOpenChange} />
      </GlinkProvider>,
    );

    const newTitle = screen.getByPlaceholderText("Summary") as HTMLInputElement;
    fireEvent.change(newTitle, { target: { value: "Second draft" } });

    await act(async () => {
      dCreate.resolve(
        jsonResponse({
          id: "req_1",
          title: "First submit",
          content: "First details",
          createdAt: "2026-12-07T20:00:00Z",
          updatedAt: "2026-12-07T20:00:00Z",
          public: false,
          approved: false,
          closed: false,
          locked: false,
          deletedAt: null,
          projectId: "proj_1",
          requestCategoryId: null,
          roadmapEntryId: null,
          category: null,
          statusLabel: "Open",
          claimed: false,
        }),
      );
      await Promise.resolve();
    });

    expect(newTitle.value).toBe("Second draft");
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("disables controls while collecting diagnostics and times out a hanging diagnosticsProvider", async () => {
    vi.useFakeTimers();
    try {
      const submitted: Array<Record<string, unknown>> = [];
      let uploadCalls = 0;

      const store = createGlinkStore({
        fetchImpl: async (input, init) => {
          const url = String(input);
          if (url === "/api/glink/status?channel=stable") return jsonResponse(makeStatus());
          if (url === "/api/glink/uploads") {
            uploadCalls++;
            return jsonResponse({
              imageId: "img_1",
              uploadUrl: "https://r2.example.com/u",
              publicUrl: "https://glink.so/u",
            });
          }
          if (url === "/api/glink/requests" && init?.method === "POST") {
            submitted.push(JSON.parse(String(init.body)));
            return jsonResponse({
              id: "req_to",
              title: "Timeout test",
              content: "Body",
              createdAt: "2026-12-07T20:00:00Z",
              updatedAt: "2026-12-07T20:00:00Z",
              public: false,
              approved: false,
              closed: false,
              locked: false,
              deletedAt: null,
              projectId: "proj_1",
              requestCategoryId: null,
              roadmapEntryId: null,
              category: null,
              statusLabel: "Open",
              claimed: false,
            });
          }
          return jsonResponse({ ok: true });
        },
      });
      await store.fetchStatus();

      render(
        <GlinkProvider store={store} autoFetch={false}>
          <GlinkReportDialog
            open
            onOpenChange={vi.fn()}
            diagnosticsProvider={() => new Promise<string | null>(() => {})}
            diagnosticsTimeoutMs={500}
            defaultIncludeDiagnostics
          />
        </GlinkProvider>,
      );

      const titleInput = screen.getByPlaceholderText("Summary") as HTMLInputElement;
      const descInput = screen.getByPlaceholderText(/Details/i) as HTMLTextAreaElement;
      fireEvent.change(titleInput, { target: { value: "Timeout test" } });
      fireEvent.change(descInput, { target: { value: "Body" } });
      fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));

      // Controls & paste must be disabled while collecting diagnostics
      expect(titleInput).toBeDisabled();
      expect(descInput).toBeDisabled();
      expect(screen.getByRole("radio", { name: "Feature" })).toBeDisabled();
      const file = new File([new Uint8Array([1])], "p.png", { type: "image/png" });
      fireEvent.paste(descInput, {
        clipboardData: { items: [{ kind: "file", getAsFile: () => file }] },
      });
      expect(uploadCalls).toBe(0);

      // Advance past diagnosticsTimeoutMs -> submits without diagnostics
      await act(async () => {
        await vi.advanceTimersByTimeAsync(600);
      });
      expect(submitted).toHaveLength(1);
      expect(submitted[0]?.content).toBe("Body");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not report a submission failure when consumer onSubmitted throws", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let createCalls = 0;
    const onOpenChange = vi.fn();

    const store = createGlinkStore({
      fetchImpl: async (input, init) => {
        if (String(input) === "/api/glink/status?channel=stable") return jsonResponse(makeStatus());
        if (String(input) === "/api/glink/requests" && init?.method === "POST") {
          createCalls++;
          return jsonResponse({
            id: "req_cb",
            title: "T",
            content: "C",
            createdAt: "2026-12-07T20:00:00Z",
            updatedAt: "2026-12-07T20:00:00Z",
            public: false,
            approved: false,
            closed: false,
            locked: false,
            deletedAt: null,
            projectId: "proj_1",
            requestCategoryId: null,
            roadmapEntryId: null,
            category: null,
            statusLabel: "Open",
            claimed: false,
          });
        }
        return jsonResponse({ ok: true });
      },
    });
    await store.fetchStatus();

    try {
      render(
        <GlinkProvider store={store} autoFetch={false}>
          <GlinkReportDialog
            open
            onOpenChange={onOpenChange}
            onSubmitted={() => {
              throw new Error("consumer boom");
            }}
          />
        </GlinkProvider>,
      );

      fireEvent.change(screen.getByPlaceholderText("Summary"), { target: { value: "T" } });
      fireEvent.change(screen.getByPlaceholderText(/Details/i), { target: { value: "C" } });
      fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));

      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(createCalls).toBe(1);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    } finally {
      errSpy.mockRestore();
    }
  });

  it("focuses initial title input under React StrictMode when mounted initially open", async () => {
    vi.useFakeTimers();
    try {
      const store = createGlinkStore({
        fetchImpl: async () => jsonResponse(makeStatus()),
      });
      await store.fetchStatus();

      render(
        <StrictMode>
          <GlinkProvider store={store} autoFetch={false}>
            <GlinkReportDialog open onOpenChange={vi.fn()} />
          </GlinkProvider>
        </StrictMode>,
      );

      await act(async () => {
        vi.runAllTimers();
      });

      expect(document.activeElement).toBe(screen.getByPlaceholderText("Summary"));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("GlinkNotificationBell regressions", () => {
  it("does not mark changelogs seen when closed before fetchChangelogs resolves, and marks seen on reopen", async () => {
    const dChangelogs = deferred<Response>();
    let seenCalls = 0;

    const store = createGlinkStore({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/glink/status?channel=stable") return jsonResponse(makeStatus());
        if (url === "/api/glink/changelogs?channel=stable") return dChangelogs.promise;
        if (url === "/api/glink/changelogs/seen") {
          seenCalls++;
          return jsonResponse({ ok: true, count: 1 });
        }
        return jsonResponse({ ok: true });
      },
    });
    await store.fetchStatus();

    render(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkNotificationBell />
      </GlinkProvider>,
    );

    const bell = screen.getByRole("button", { name: /Updates and feedback/i });
    fireEvent.click(bell); // open
    fireEvent.click(bell); // close before changelogs resolve

    await act(async () => {
      dChangelogs.resolve(
        jsonResponse({ changelogs: [sampleChangelog], unseenCount: 1, unreadCount: 1 }),
      );
      await Promise.resolve();
    });
    expect(seenCalls).toBe(0);

    // Reopen -> now pane is visible so seen mutation fires
    fireEvent.click(bell);
    await waitFor(() => expect(seenCalls).toBe(1));
  });

  it("shows status error with Retry button when initial status fails under autoFetch={false} and recovers", async () => {
    let attempts = 0;
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        attempts++;
        if (attempts === 1) return jsonResponse({ error: "Service unavailable" }, 503);
        return jsonResponse(makeStatus());
      }
      if (url === "/api/glink/changelogs?channel=stable") {
        return jsonResponse({ changelogs: [sampleChangelog], unseenCount: 1, unreadCount: 1 });
      }
      return jsonResponse({ ok: true, count: 1 });
    };

    render(
      <GlinkProvider fetchImpl={fetchImpl} autoFetch={false} pollIntervalMs={0}>
        <GlinkNotificationBell />
      </GlinkProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Updates and feedback/i }));
    expect(await screen.findByText("Service unavailable")).toBeInTheDocument();
    expect(screen.queryByText("No updates yet.")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Retry$/i }));
    expect(await screen.findByText("v3.0 Release")).toBeInTheDocument();
  });

  it("updates outside-click and Escape listeners on disabled -> enabled transition and onOpenChange replacement", async () => {
    let enabled = false;
    const store = createGlinkStore({
      fetchImpl: async (input) => {
        if (String(input) === "/api/glink/status?channel=stable") {
          return jsonResponse(makeStatus({ enabled }));
        }
        return jsonResponse({ changelogs: [], unseenCount: 0, unreadCount: 0 });
      },
    });
    await store.fetchStatus();

    const onOpenChange1 = vi.fn();
    const onOpenChange2 = vi.fn();
    const { rerender } = render(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkNotificationBell open onOpenChange={onOpenChange1} />
      </GlinkProvider>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    enabled = true;
    await act(async () => {
      await store.fetchStatus();
    });
    await screen.findByRole("dialog");

    rerender(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkNotificationBell open onOpenChange={onOpenChange2} />
      </GlinkProvider>,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onOpenChange1).not.toHaveBeenCalled();
    expect(onOpenChange2).toHaveBeenCalledWith(false);
  });
});

describe("GlinkClaimModal regressions", () => {
  const account = {
    id: "u_1",
    name: "Alice",
    username: "alice",
    email: "alice@example.com",
    avatarUrl: null,
    linkedAt: "2026-12-07T18:00:00Z",
  };

  it("prevents stale handoff/preview reuse across reopenings, disables Confirm until preview resolves, and isolates onCompleted errors", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const dPrev1 = deferred<Response>();
    const dPrev2 = deferred<Response>();
    let handoffSeq = 0;

    const store = createGlinkStore({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url === "/api/glink/status?channel=stable") {
          return jsonResponse(makeStatus({ glinkAccount: account }));
        }
        if (url === "/api/glink/account/claim-handoff") {
          handoffSeq++;
          return jsonResponse({
            handoffToken: `tok_${handoffSeq}`,
            claimUrl: `https://glink.so/claim?token=tok_${handoffSeq}`,
            expiresAt: "2026-12-07T21:00:00Z",
            email: "alice@example.com",
            claimableCount: 1,
            requests: [
              { id: `req_h${handoffSeq}`, title: `Handoff ${handoffSeq}`, createdAt: "2026-12-05T10:00:00Z", category: null },
            ],
          });
        }
        if (url === "/api/glink/account/claim/preview") {
          const body = JSON.parse(String(init?.body)) as { handoffToken: string };
          return body.handoffToken === "tok_1" ? dPrev1.promise : dPrev2.promise;
        }
        if (url === "/api/glink/account/claim/confirm") {
          return jsonResponse({ claimedCount: 1, dismissedCount: 0, claimedIds: ["req_p2"], dismissedIds: [] });
        }
        return jsonResponse({ ok: true });
      },
    });
    await store.fetchStatus();

    try {
      const onCompleted = vi.fn(() => {
        throw new Error("onCompleted boom");
      });

      const { rerender } = render(
        <GlinkProvider store={store} autoFetch={false}>
          <GlinkClaimModal open onOpenChange={vi.fn()} onCompleted={onCompleted} />
        </GlinkProvider>,
      );

      // While preview 1 is loading, Confirm MUST be disabled!
      await screen.findByText("Loading verified requests…");
      expect(screen.getByRole("button", { name: /Claim 1|Confirm/i })).toBeDisabled();

      // Close and reopen -> starts handoff 2 + preview 2
      rerender(
        <GlinkProvider store={store} autoFetch={false}>
          <GlinkClaimModal open={false} onOpenChange={vi.fn()} onCompleted={onCompleted} />
        </GlinkProvider>,
      );
      rerender(
        <GlinkProvider store={store} autoFetch={false}>
          <GlinkClaimModal open onOpenChange={vi.fn()} onCompleted={onCompleted} />
        </GlinkProvider>,
      );

      await screen.findByText("Loading verified requests…");

      // Resolve preview 1 first (stale!) -> must NOT render or clear loading
      await act(async () => {
        dPrev1.resolve(
          jsonResponse({
            email: "alice@example.com",
            sourceApp: null,
            projectName: "App",
            expiresAt: "2026-12-07T21:00:00Z",
            requests: [{ id: "req_p1", title: "Stale Preview 1", createdAt: "2026-12-05T10:00:00Z", category: null }],
          }),
        );
        await Promise.resolve();
      });
      expect(screen.queryByText("Stale Preview 1")).not.toBeInTheDocument();
      expect(screen.getByText("Loading verified requests…")).toBeInTheDocument();

      // Now resolve preview 2 with updated list -> renders & enables Confirm
      await act(async () => {
        dPrev2.resolve(
          jsonResponse({
            email: "alice@example.com",
            sourceApp: null,
            projectName: "App",
            expiresAt: "2026-12-07T21:00:00Z",
            requests: [{ id: "req_p2", title: "Fresh Preview 2", createdAt: "2026-12-05T10:00:00Z", category: null }],
          }),
        );
        await Promise.resolve();
      });
      expect(await screen.findByText("Fresh Preview 2")).toBeInTheDocument();

      const confirmBtn = screen.getByRole("button", { name: /Claim 1/i });
      expect(confirmBtn).toBeEnabled();
      fireEvent.click(confirmBtn);

      expect(await screen.findByText(/1 request claimed/i)).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    } finally {
      errSpy.mockRestore();
    }
  });

  it("clears loading indicator when account is removed while preview is pending", async () => {
    let linked = true;
    const dPrev = deferred<Response>();

    const store = createGlinkStore({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/glink/status?channel=stable") {
          return jsonResponse(makeStatus({ glinkAccount: linked ? account : null }));
        }
        if (url === "/api/glink/account/claim-handoff") {
          return jsonResponse({
            handoffToken: "tok_drop",
            claimUrl: "https://glink.so/claim?token=tok_drop",
            expiresAt: "2026-12-07T21:00:00Z",
            email: "alice@example.com",
            claimableCount: 1,
            requests: [{ id: "req_1", title: "Item 1", createdAt: "2026-12-05T10:00:00Z", category: null }],
          });
        }
        if (url === "/api/glink/account/claim/preview") {
          return dPrev.promise;
        }
        return jsonResponse({ ok: true });
      },
    });
    await store.fetchStatus();

    render(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkClaimModal open onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );

    await screen.findByText("Loading verified requests…");

    // Disconnect account while preview is still pending -> loading indicator must disappear
    linked = false;
    await act(async () => {
      await store.fetchStatus();
    });

    await waitFor(() => {
      expect(screen.queryByText("Loading verified requests…")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Item 1")).toBeInTheDocument();
  });
});

describe("useGlinkUpload concurrency, removal/clearing, GlinkEmbed, focus, AttachmentPicker, and formatRelativeDate", () => {
  it("ignores late rejections for removed/cleared uploads, clears error when last failed upload is removed, and bounds concurrency", async () => {
    let active = 0;
    let maxActive = 0;
    const resolvers: Array<{ resolve: () => void; reject: (e: Error) => void }> = [];

    const store = createGlinkStore({
      fetchImpl: async () => jsonResponse(makeStatus()),
    });
    vi.spyOn(store.client, "uploadFile").mockImplementation(
      (file) =>
        new Promise((resolve, reject) => {
          active++;
          maxActive = Math.max(maxActive, active);
          resolvers.push({
            resolve: () => {
              active--;
              resolve({
                imageId: `img_${file.name}`,
                publicUrl: `https://glink.so/${file.name}`,
                fileName: file.name,
                fileType: file.type,
              });
            },
            reject: (err) => {
              active--;
              reject(err);
            },
          });
        }),
    );

    let api!: ReturnType<typeof useGlinkUpload>;
    function UploadHarness() {
      api = useGlinkUpload({ maxConcurrent: 3 });
      return <div data-testid="err">{api.error ?? "none"}</div>;
    }

    render(
      <GlinkProvider store={store} autoFetch={false}>
        <UploadHarness />
      </GlinkProvider>,
    );

    // 1. Bounded concurrency for 10 files (maxConcurrent=3)
    const tenFiles = Array.from({ length: 10 }, (_, i) =>
      new File([new Uint8Array([i + 1])], `f${i}.png`, { type: "image/png" }),
    );
    let batchPromise!: Promise<unknown>;
    act(() => {
      batchPromise = api.uploadFiles(tenFiles);
    });
    expect(maxActive).toBe(3);

    // Drain all 10
    while (resolvers.length > 0) {
      await act(async () => {
        const next = resolvers.shift();
        next?.resolve();
        await Promise.resolve();
      });
    }
    await batchPromise;
    expect(maxActive).toBe(3);

    act(() => api.clearUploads());

    // 2. Remove in-flight upload before it rejects -> no stale error
    const fRemove = new File([new Uint8Array([1])], "rem.png", { type: "image/png" });
    act(() => {
      void api.uploadFiles([fRemove]);
    });
    const remId = api.uploads[0]!.localId;
    act(() => api.removeUpload(remId));
    await act(async () => {
      resolvers.shift()?.reject(new Error("late boom"));
      await Promise.resolve();
    });
    expect(screen.getByTestId("err")).toHaveTextContent("none");

    // 3. Failing upload shows error, then removing that failed upload clears error
    const fFail = new File([new Uint8Array([1])], "fail.png", { type: "image/png" });
    act(() => {
      void api.uploadFiles([fFail]);
    });
    const failId = api.uploads[0]!.localId;
    await act(async () => {
      resolvers.shift()?.reject(new Error("upload rejected"));
      await Promise.resolve();
    });
    expect(screen.getByTestId("err")).toHaveTextContent("upload rejected");

    act(() => api.removeUpload(failId));
    expect(screen.getByTestId("err")).toHaveTextContent("none");
  });

  it("GlinkEmbed surfaces configuration error and removes Loading when username or projectSlug is missing", async () => {
    const onError1 = vi.fn();
    const { rerender } = render(
      <GlinkEmbed kind="widget" projectSlug="artisto" onError={onError1} />,
    );
    expect(await screen.findByText(/requires both `username` and `projectSlug`/i)).toBeInTheDocument();
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
    expect(onError1).toHaveBeenCalledTimes(1);

    const onError2 = vi.fn();
    rerender(<GlinkEmbed kind="widget" username="kitze" onError={onError2} />);
    expect(await screen.findByText(/requires both `username` and `projectSlug`/i)).toBeInTheDocument();
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
    expect(onError2).toHaveBeenCalledTimes(1);
  });

  it("getFocusableElements excludes display:none, visibility:hidden, [hidden], [inert], and disabled fieldset controls", () => {
    const container = document.createElement("div");
    container.innerHTML = `
      <button id="hidden-display" style="display: none">Hidden 1</button>
      <button id="hidden-vis" style="visibility: hidden">Hidden 2</button>
      <div hidden><button id="in-hidden">Hidden 3</button></div>
      <div inert><button id="in-inert">Inert</button></div>
      <fieldset disabled><button id="in-disabled-fs">Disabled FS</button></fieldset>
      <button id="real-first">First</button>
      <button id="real-last">Last</button>
    `;
    document.body.appendChild(container);
    try {
      const ids = getFocusableElements(container).map((el) => el.id);
      expect(ids).toEqual(["real-first", "real-last"]);
    } finally {
      container.remove();
    }
  });

  it("GlinkAttachmentPicker disables removal, file selection, and drop when disabled", () => {
    const onAddFiles = vi.fn();
    const onRemove = vi.fn();
    render(
      <GlinkAttachmentPicker
        uploads={[
          {
            localId: "up_1",
            fileName: "shot.png",
            fileType: "image/png",
            fileSize: 100,
            previewUrl: null,
            status: "ready",
            progress: 1,
            imageId: "img_1",
          },
        ]}
        onAddFiles={onAddFiles}
        onRemove={onRemove}
        disabled
      />,
    );

    const removeBtn = screen.getByRole("button", { name: "Remove shot.png" });
    expect(removeBtn).toBeDisabled();
    fireEvent.click(removeBtn);
    expect(onRemove).not.toHaveBeenCalled();

    const file = new File([new Uint8Array([1])], "new.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Attach files"), {
      target: { files: [file] },
    });
    expect(onAddFiles).not.toHaveBeenCalled();

    const dropzone = screen.getByText(/Drop or paste/i).closest('[role="button"]')!;
    fireEvent.drop(dropzone, { dataTransfer: { files: [file] } });
    expect(onAddFiles).not.toHaveBeenCalled();
  });

  it("formatRelativeDate avoids 0m for 45-59s and formats far-future timestamps instead of Just now", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    const spy = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      expect(formatRelativeDate(new Date(now - 44_000).toISOString())).toBe("Just now");
      expect(formatRelativeDate(new Date(now - 45_000).toISOString())).toBe("Just now");
      expect(formatRelativeDate(new Date(now - 59_000).toISOString())).toBe("Just now");
      expect(formatRelativeDate(new Date(now - 60_000).toISOString())).toBe("1m");
      expect(formatRelativeDate(new Date(now - 120_000).toISOString())).toBe("2m");
      // Slight clock skew (30s future) -> Just now
      expect(formatRelativeDate(new Date(now + 30_000).toISOString())).toBe("Just now");
      // Far future (2 hours / 3 days ahead) -> formatted date, NOT "Just now"
      const future2h = formatRelativeDate(new Date(now + 2 * 3600_000).toISOString());
      expect(future2h).not.toBe("Just now");
      expect(future2h.length).toBeGreaterThan(0);
      const future3d = formatRelativeDate(new Date(now + 3 * 86400_000).toISOString());
      expect(future3d).not.toBe("Just now");
      expect(future3d.length).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
    }
  });
});
