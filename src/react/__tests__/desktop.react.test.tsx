import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  createDesktopGlinkClient,
  createMemoryTokenStorage,
} from "../../desktop.js";
import {
  GlinkClaimModal,
  GlinkMyReports,
  GlinkNotificationBell,
  GlinkProvider,
  GlinkReportDialog,
  type GlinkChangelog,
  type GlinkStatus,
} from "../../index.js";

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
    reportingEmail: "desktop-user@example.com",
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

const sampleChangelog: GlinkChangelog = {
  id: "chg_desk_1",
  title: "v3.0 - Desktop Release",
  slug: "v3-0",
  version: "3.0.0",
  publishedAt: "2026-12-08T06:00:00Z",
  url: "https://glink.so/kitze/mindy/changelog/v3-0",
  changes: [{ id: "ch_1", title: "Native tray icon", tag: "Feature" }],
  entries: [],
  seen: false,
  seenAt: null,
  read: false,
  readAt: null,
};

describe("Desktop mode React UI (<GlinkReportDialog />, <GlinkNotificationBell />, <GlinkClaimModal />)", () => {
  it("<GlinkReportDialog /> in desktop unlicensed mode shows 2-step email -> 6-digit OTP verify flow and immediately unlocks submission", async () => {
    const tokenStorage = createMemoryTokenStorage();
    const submittedPayloads: Array<Record<string, unknown>> = [];

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const isAuthed = headers["Authorization"] === "Bearer glk_desk_valid_1";

      if (url.endsWith("/desktop/auth/start") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        expect(body).toEqual({
          email: "trial@example.com",
          deviceName: "Mindy Desktop",
        });
        return jsonResponse({
          challengeId: "dchl_ui_1",
          expiresAt: "2026-12-08T10:00:00Z",
          resendAfterSeconds: 60,
        });
      }

      if (url.endsWith("/desktop/auth/confirm") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        expect(body).toEqual({
          challengeId: "dchl_ui_1",
          email: "trial@example.com",
          code: "192837",
          deviceName: "Mindy Desktop",
        });
        return jsonResponse({
          token: "glk_desk_valid_1",
          expiresAt: "2027-01-07T00:00:00Z",
          email: "trial@example.com",
          ownerId: "desk:abcd1234",
        });
      }

      if (!isAuthed) {
        return jsonResponse({ error: "Authentication required" }, 401);
      }

      if (url.endsWith("/status?channel=stable")) {
        return jsonResponse(
          makeStatus({ reportingEmail: "trial@example.com" }),
        );
      }

      if (url.endsWith("/requests") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        submittedPayloads.push(body);
        return jsonResponse(
          {
            id: "req_desk_1",
            title: body.title,
            content: body.content,
            createdAt: "2026-12-08T07:00:00Z",
            updatedAt: "2026-12-08T07:00:00Z",
            public: false,
            approved: false,
            closed: false,
            locked: false,
            deletedAt: null,
            projectId: "proj_mindy",
            requestCategoryId: body.categoryId ?? "cat_bug",
            roadmapEntryId: null,
            category: { id: "cat_bug", name: "Bug" },
            statusLabel: "Open",
            claimed: false,
          },
          201,
        );
      }

      return jsonResponse({ ok: true });
    };

    const client = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      tokenStorage,
      deviceName: "Mindy Desktop",
      openExternalUrl: vi.fn(),
      fetchImpl,
    });

    const onSubmitted = vi.fn();
    render(
      <GlinkProvider client={client} pollIntervalMs={0}>
        <GlinkReportDialog
          open
          onOpenChange={vi.fn()}
          onSubmitted={onSubmitted}
        />
      </GlinkProvider>,
    );

    // Inline Desktop Email Verification appears automatically after 401
    await screen.findByTestId("glink-desktop-auth");

    // Fill out report fields - Submit MUST stay disabled until desktop OTP finishes
    fireEvent.change(screen.getByPlaceholderText("Summary"), {
      target: { value: "Window flickers on second monitor" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Details/i), {
      target: { value: "Occurs when dragging across displays." },
    });
    expect(screen.getByRole("button", { name: /^Submit$/i })).toBeDisabled();

    // Step 1: Enter email and click Send code
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "trial@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send code/i }));

    // Step 2: Enter 6-digit code and click Verify
    const otpInput = await screen.findByLabelText("Verification code");
    fireEvent.change(otpInput, { target: { value: "192837" } });
    fireEvent.click(screen.getByRole("button", { name: /^Verify$/i }));

    // Desktop auth panel disappears and Submit immediately unlocks!
    await waitFor(() => {
      expect(screen.queryByTestId("glink-desktop-auth")).not.toBeInTheDocument();
    });
    expect(await tokenStorage.get()).toBe("glk_desk_valid_1");
    expect(screen.getByRole("button", { name: /^Submit$/i })).toBeEnabled();

    // Submit succeeds using the newly stored glk_desk_ token!
    fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
    await waitFor(() => {
      expect(onSubmitted).toHaveBeenCalledTimes(1);
    });
    expect(submittedPayloads[0]).toMatchObject({
      title: "Window flickers on second monitor",
      content: "Occurs when dragging across displays.",
      categoryId: "cat_bug",
    });
  });

  it("never shows desktop auth panel for licensed desktop users or web users", async () => {
    // 1. Licensed desktop user (200 status via ReleaseFlow headers)
    const licensedClient = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      getAuthHeaders: () => ({
        "X-ReleaseFlow-License-Key": "LIC-VALID",
        "X-ReleaseFlow-Activation-Id": "ACT-VALID",
      }),
      openExternalUrl: vi.fn(),
      fetchImpl: async () => jsonResponse(makeStatus()),
    });

    const { unmount } = render(
      <GlinkProvider client={licensedClient} pollIntervalMs={0}>
        <GlinkReportDialog open onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("desktop-user@example.com")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("glink-desktop-auth")).not.toBeInTheDocument();
    unmount();

    // 2. Web user even on 401 -> NEVER shows desktop auth panel
    render(
      <GlinkProvider
        fetchImpl={async () => jsonResponse({ error: "Unauthorized" }, 401)}
        pollIntervalMs={0}
      >
        <GlinkReportDialog open onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );

    await waitFor(() => {
      expect(screen.getByPlaceholderText("Summary")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("glink-desktop-auth")).not.toBeInTheDocument();
  });

  it("<GlinkNotificationBell /> shows desktop OTP panel on 401, refreshes changelogs after verify, routes external links via openExternalUrl, and supports Sign out", async () => {
    const tokenStorage = createMemoryTokenStorage();
    const openExternalUrl = vi.fn();
    let revoked = false;

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const isAuthed =
        !revoked && headers["Authorization"] === "Bearer glk_desk_bell_1";

      if (url.endsWith("/desktop/auth/start") && method === "POST") {
        return jsonResponse({
          challengeId: "dchl_bell_1",
          expiresAt: "2026-12-08T10:00:00Z",
          resendAfterSeconds: 60,
        });
      }
      if (url.endsWith("/desktop/auth/confirm") && method === "POST") {
        revoked = false;
        return jsonResponse({
          token: "glk_desk_bell_1",
          expiresAt: "2027-01-07T00:00:00Z",
          email: "bell@example.com",
          ownerId: "desk:bell123",
        });
      }
      if (url.endsWith("/desktop/auth") && method === "DELETE") {
        revoked = true;
        return jsonResponse({ ok: true });
      }
      if (!isAuthed) {
        return jsonResponse({ error: "Unauthorized" }, 401);
      }
      if (url.endsWith("/status?channel=stable")) {
        return jsonResponse(makeStatus({ reportingEmail: "bell@example.com" }));
      }
      if (url.endsWith("/changelogs?channel=stable")) {
        return jsonResponse({
          changelogs: [sampleChangelog],
          unseenCount: 1,
          unreadCount: 1,
        });
      }
      if (url.endsWith("/changelogs/seen")) {
        return jsonResponse({ ok: true, count: 1 });
      }
      return jsonResponse({ ok: true });
    };

    const client = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      tokenStorage,
      openExternalUrl,
      fetchImpl,
    });

    render(
      <GlinkProvider client={client} pollIntervalMs={0}>
        <GlinkNotificationBell />
      </GlinkProvider>,
    );

    // Open bell -> shows Desktop Email Verification panel
    fireEvent.click(screen.getByRole("button", { name: /Updates and feedback/i }));
    await screen.findByTestId("glink-desktop-auth");

    // Complete 2-step desktop OTP
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "bell@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send code/i }));
    const otpInput = await screen.findByLabelText("Verification code");
    fireEvent.change(otpInput, { target: { value: "112233" } });
    fireEvent.click(screen.getByRole("button", { name: /^Verify$/i }));

    // Immediately refreshes status & changelogs!
    const changelogLink = await screen.findByRole("link", {
      name: /v3\.0 - Desktop Release/i,
    });

    // Clicking changelog external link invokes openExternalUrl
    fireEvent.click(changelogLink);
    expect(openExternalUrl).toHaveBeenCalledWith(
      "https://glink.so/kitze/mindy/changelog/v3-0",
    );

    // Footer shows Sign out button for desktop OTP session
    const signOutBtn = await screen.findByRole("button", {
      name: /^Sign out$/i,
    });
    fireEvent.click(signOutBtn);

    // Sign out revokes session, clears token, and returns to Desktop Email Verification panel
    await screen.findByTestId("glink-desktop-auth");
    expect(await tokenStorage.get()).toBeNull();
  });

  it("<GlinkClaimModal /> invokes openExternalUrl when clicking claimUrl in desktop mode", async () => {
    const openExternalUrl = vi.fn();

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/status?channel=stable")) {
        return jsonResponse(makeStatus());
      }
      if (url.endsWith("/account/claim-handoff")) {
        return jsonResponse({
          handoffToken: "htok_desk_1",
          claimUrl: "https://glink.so/claim?token=htok_desk_1",
          expiresAt: "2026-12-08T10:00:00Z",
          email: "desktop-user@example.com",
          claimableCount: 1,
          requests: [
            {
              id: "req_1",
              title: "Offline mode",
              createdAt: "2026-12-07T10:00:00Z",
              category: { id: "cat_feat", name: "Feature" },
            },
          ],
        });
      }
      return jsonResponse({ ok: true });
    };

    const client = createDesktopGlinkClient({
      baseUrl: "https://releaseflow.net/api/glink/kitze/mindy",
      getAuthHeaders: () => ({
        "X-ReleaseFlow-License-Key": "LIC-1",
        "X-ReleaseFlow-Activation-Id": "ACT-1",
      }),
      openExternalUrl,
      fetchImpl,
    });

    render(
      <GlinkProvider client={client} pollIntervalMs={0}>
        <GlinkClaimModal open onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );

    const claimLink = await screen.findByRole("link", {
      name: /Claim on Glink/i,
    });
    fireEvent.click(claimLink);
    expect(openExternalUrl).toHaveBeenCalledWith(
      "https://glink.so/claim?token=htok_desk_1",
    );
  });
});

it("prefills the desktop email and focuses the OTP without fetching private requests prematurely", async () => {
  const requests = vi.fn();
  const client = createDesktopGlinkClient({
    baseUrl: "https://example.org/api/glink",
    openExternalUrl: vi.fn(),
    getAuthHeaders: () => ({}),
    fetchImpl: async (input) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/requests")) requests();
      if (path.endsWith("/desktop/auth/start")) return jsonResponse({challengeId:"otp"});
      return jsonResponse(makeStatus({emailVerified:false,canReport:false}));
    },
  });
  render(<GlinkProvider client={client} pollIntervalMs={0}>
    <GlinkNotificationBell defaultOpen defaultTab="requests" requestsHelpText="Verify to see private replies." />
  </GlinkProvider>);
  expect(await screen.findByLabelText("Email")).toHaveValue("desktop-user@example.com");
  expect(screen.getByText("Verify to see private replies.")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Send code"));
  expect(await screen.findByLabelText("Verification code")).toHaveFocus();
  expect(requests).not.toHaveBeenCalled();
});

it("My reports prompts for desktop sign-in when required", async () => {
  const client = createDesktopGlinkClient({
    baseUrl: "https://example.com/api/glink",
    tokenStorage: createMemoryTokenStorage(),
    openExternalUrl: vi.fn(),
    fetchImpl: async () =>
      jsonResponse({ error: "Authentication required" }, 401),
  });
  render(
    <GlinkProvider client={client} pollIntervalMs={0}>
      <GlinkMyReports />
    </GlinkProvider>,
  );
  await screen.findByTestId("glink-desktop-auth");
  expect(screen.queryByText("+ Report")).toBeNull();
});
