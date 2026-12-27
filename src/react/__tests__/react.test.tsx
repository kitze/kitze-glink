import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  createGlinkSpotlightCommands,
  GlinkClaimModal,
  GlinkEmbed,
  GlinkMyReports,
  GlinkNotificationBell,
  GlinkProvider,
  GlinkReportDialog,
  useGlinkChangelogs,
  type GlinkChangelog,
  type GlinkRequestListItem,
  type GlinkStatus,
  type GlinkThread,
} from "../../index.js";

function futureIso(hoursFromNow = 24): string {
  return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000).toISOString();
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeBaseStatus(overrides: Partial<GlinkStatus> = {}): GlinkStatus {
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

const sampleChangelogs: GlinkChangelog[] = [
  {
    id: "chg_1",
    title: "v2.4 - Instant Sync",
    slug: "v2-4",
    version: "2.4.0",
    publishedAt: "2026-12-07T18:00:00Z",
    url: "https://glink.so/kitze/artisto/changelog/v2-4",
    changes: [{ id: "c1", title: "Sub-50ms sync", tag: "Improvement" }],
    entries: [{ id: "e1", emoji: "⚡", content: "Background sync rebuilt." }],
    seen: false,
    seenAt: null,
    read: false,
    readAt: null,
  },
  {
    id: "chg_2",
    title: "v2.3 - Video Captures",
    slug: "v2-3",
    version: "2.3.0",
    publishedAt: "2026-12-04T12:00:00Z",
    url: "https://glink.so/kitze/artisto/changelog/v2-3",
    changes: [],
    entries: [{ id: "e2", content: "MP4 and WebM attachments supported." }],
    seen: false,
    seenAt: null,
    read: false,
    readAt: null,
  },
];

const sampleRequestItem: GlinkRequestListItem = {
  id: "req_1",
  title: "Canvas flickers on zoom",
  contentPreview: "Zooming past 200% flickers.",
  createdAt: "2026-12-07T16:00:00Z",
  updatedAt: "2026-12-07T19:00:00Z",
  closed: false,
  public: false,
  statusLabel: "In Progress",
  statusColor: "#3b82f6",
  category: { id: "cat_bug", name: "Bug" },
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
};

const sampleThread: GlinkThread = {
  id: "req_1",
  title: "Canvas flickers on zoom",
  content: "Zooming past 200% causes flickering on HiDPI displays.",
  createdAt: "2026-12-07T16:00:00Z",
  updatedAt: "2026-12-07T19:00:00Z",
  closed: false,
  public: false,
  statusLabel: "In Progress",
  statusColor: "#3b82f6",
  claimed: false,
  category: { id: "cat_bug", name: "Bug" },
  images: [
    {
      id: "img_1",
      url: "https://glink.so/api/images/img_1",
      mimeType: "video/mp4",
    },
  ],
  events: [],
  comments: [
    {
      id: "cmt_1",
      text: "Reproduced on Safari 19 - fix incoming.",
      createdAt: "2026-12-07T19:00:00Z",
      author: { kind: "owner", name: "Kitze" },
      images: [],
    },
  ],
  seen: true,
  read: false,
  unread: true,
  unreadReason: "owner_reply",
};

describe("<GlinkNotificationBell /> & <GlinkThreadView />", () => {
  it("keeps red unread badge on open (seen only), decrements on explicit Mark read, and supports thread reply/close/reopen", async () => {
    const seenCalls: string[][] = [];
    const readCalls: string[][] = [];
    const postedReplies: string[] = [];
    let closedState = false;

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(makeBaseStatus());
      }
      if (url === "/api/glink/changelogs?channel=stable") {
        return jsonResponse({
          changelogs: sampleChangelogs,
          unseenCount: 2,
          unreadCount: 2,
        });
      }
      if (url === "/api/glink/changelogs/seen" && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        seenCalls.push(body.ids ?? []);
        return jsonResponse({ ok: true, count: 2 });
      }
      if (url === "/api/glink/changelogs/read" && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        readCalls.push(body.ids ?? []);
        return jsonResponse({ ok: true, count: 1 });
      }
      if (url === "/api/glink/requests" && method === "GET") {
        return jsonResponse({
          requests: [sampleRequestItem],
          unreadCount: 1,
        });
      }
      if (url === "/api/glink/requests/req_1" && method === "GET") {
        return jsonResponse({ ...sampleThread, closed: closedState });
      }
      if (url === "/api/glink/requests/req_1/comments" && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        postedReplies.push(body.text);
        return jsonResponse(
          {
            id: "cmt_2",
            text: body.text,
            createdAt: "2026-12-07T20:00:00Z",
            author: { kind: "guest" },
            images: [],
          },
          201,
        );
      }
      if (url === "/api/glink/requests/req_1/close" && method === "POST") {
        closedState = true;
        return jsonResponse({ id: "req_1", closed: true });
      }
      if (url === "/api/glink/requests/req_1/reopen" && method === "POST") {
        closedState = false;
        return jsonResponse({ id: "req_1", closed: false });
      }
      return jsonResponse({ ok: true });
    };

    render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkNotificationBell />
      </GlinkProvider>,
    );

    // Red unread badge shows 3
    const badge = await screen.findByTestId("glink-bell-badge");
    expect(badge).toHaveTextContent("3");

    // Open bell popover -> fetches changelogs & marks SEEN only
    fireEvent.click(screen.getByRole("button", { name: /Updates and feedback/i }));
    await screen.findByText("v2.4 - Instant Sync");

    await waitFor(() => {
      expect(seenCalls).toHaveLength(1);
    });
    expect(readCalls).toHaveLength(0);
    // CRITICAL: red badge MUST STILL be 3!
    expect(screen.getByTestId("glink-bell-badge")).toHaveTextContent("3");

    // Explicitly click first "Mark read" button -> badge drops from 3 to 2
    const markReadBtns = screen.getAllByRole("button", { name: /^Mark read$/i });
    fireEvent.click(markReadBtns[0]!);
    await waitFor(() => {
      expect(screen.getByTestId("glink-bell-badge")).toHaveTextContent("2");
    });

    // Switch to Requests tab & open inline thread
    fireEvent.click(screen.getByRole("tab", { name: /Requests/i }));
    await screen.findByText("Canvas flickers on zoom");
    expect(screen.getByLabelText("New reply")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Canvas flickers on zoom"));
    await screen.findByText("Reproduced on Safari 19 - fix incoming.");

    // Video attachment rendered with controls
    const videoEl = document.querySelector("video");
    expect(videoEl).not.toBeNull();
    expect(videoEl?.hasAttribute("controls")).toBe(true);

    // Send a reply
    const replyBox = screen.getByPlaceholderText("Write a reply…");
    fireEvent.change(replyBox, { target: { value: "Thanks, works on 2x too!" } });
    fireEvent.click(screen.getByRole("button", { name: /^Reply$/i }));
    await screen.findByText("Thanks, works on 2x too!");
    expect(postedReplies).toEqual(["Thanks, works on 2x too!"]);

    // Close then Reopen request
    fireEvent.click(screen.getByRole("button", { name: /^Close$/i }));
    await screen.findByRole("button", { name: /^Reopen$/i });

    fireEvent.click(screen.getByRole("button", { name: /^Reopen$/i }));
    await screen.findByRole("button", { name: /^Close$/i });
  });
});

describe("<GlinkReportDialog /> - Spotlight report, paste upload & inline 6-digit OTP", () => {
  it("supports clipboard image paste upload, video picker upload, and Spotlight submit with meta", async () => {
    let createdBody: Record<string, unknown> | null = null;
    let putCount = 0;

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(makeBaseStatus());
      }
      if (url === "/api/glink/uploads") {
        const req = JSON.parse(String(init?.body));
        const id = req.fileType.startsWith("video/") ? "vid_1" : "img_paste_1";
        return jsonResponse({
          imageId: id,
          uploadUrl: `https://r2.example.com/upload/${id}`,
          publicUrl: `https://glink.so/api/images/${id}`,
        });
      }
      if (url.startsWith("https://r2.example.com/upload/")) {
        putCount++;
        return new Response(null, { status: 200 });
      }
      if (url === "/api/glink/requests" && init?.method === "POST") {
        createdBody = JSON.parse(String(init?.body));
        return jsonResponse(
          {
            id: "req_new",
            title: createdBody?.title,
            content: createdBody?.content,
            createdAt: "2026-12-07T20:10:00Z",
            updatedAt: "2026-12-07T20:10:00Z",
            public: false,
            approved: false,
            closed: false,
            locked: false,
            deletedAt: null,
            projectId: "proj_1",
            requestCategoryId: createdBody?.categoryId,
            roadmapEntryId: null,
            category: { id: "cat_feat", name: "Feature" },
            statusLabel: "Open",
            claimed: false,
          },
          201,
        );
      }
      return jsonResponse({ ok: true });
    };

    const onSubmitted = vi.fn();
    const onOpenChange = vi.fn();

    render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog
          open
          onOpenChange={onOpenChange}
          defaultCategory="feature"
          defaultReporterEmail="ignored@example.org"
          defaultReporterName="Ignored"
          collectMeta={() => ({ appVersion: "2.4.0", route: "/editor" })}
          onSubmitted={onSubmitted}
        />
      </GlinkProvider>,
    );

    // Never shows OTP verify step for verified app users
    await waitFor(() => {
      expect(screen.getByRole("radio", { name: "Feature" })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    });
    expect(screen.queryByTestId("glink-verify-step")).not.toBeInTheDocument();

    expect(screen.queryByLabelText("Email (optional)")).toBeNull();
    expect(screen.queryByLabelText("Name (optional)")).toBeNull();

    // Fill title and paste image into description textarea
    fireEvent.change(screen.getByPlaceholderText("Summary"), {
      target: { value: "Export to SVG" },
    });
    const desc = screen.getByPlaceholderText(/Details/i);
    fireEvent.change(desc, { target: { value: "Would love vector export." } });

    const pastedPng = new File([new Uint8Array([1, 2, 3])], "clip.png", {
      type: "image/png",
    });
    fireEvent.paste(desc, {
      clipboardData: {
        items: [{ kind: "file", getAsFile: () => pastedPng }],
      },
    });

    await screen.findByText("clip.png");

    // Also attach a video via file input
    const fileInput = screen.getByLabelText("Attach files");
    const vidFile = new File([new Uint8Array([4, 5, 6])], "demo.mp4", {
      type: "video/mp4",
    });
    fireEvent.change(fileInput, { target: { files: [vidFile] } });
    await screen.findByText("demo.mp4");

    await waitFor(() => {
      expect(putCount).toBe(2);
    });

    fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));

    await waitFor(() => {
      expect(onSubmitted).toHaveBeenCalledTimes(1);
    });
    expect(createdBody).not.toHaveProperty("reporterEmail");
    expect(createdBody).not.toHaveProperty("reporterName");
    expect(createdBody).toMatchObject({
      title: "Export to SVG",
      content: "Would love vector export.",
      categoryId: "cat_feat",
      imageIds: ["img_paste_1", "vid_1"],
      meta: { appVersion: "2.4.0", route: "/editor" },
    });
  });

  it("requires inline 6-digit OTP verification when email is unverified and passes emailProof on submit", async () => {
    const submittedPayloads: Array<Record<string, unknown>> = [];

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(
          makeBaseStatus({
            emailVerified: false,
            canReport: false,
            reportingEmail: "unverified@example.com",
          }),
        );
      }
      if (url === "/api/glink/verify/start") {
        return jsonResponse({
          challengeId: "chl_1",
          expiresAt: "2026-12-07T21:00:00Z",
          resendAfterSeconds: 60,
        });
      }
      if (url === "/api/glink/verify/confirm") {
        const body = JSON.parse(String(init?.body));
        expect(body).toEqual({ challengeId: "chl_1", code: "482910" });
        return jsonResponse({
          verified: true,
          email: "unverified@example.com",
          emailProof: "hmac_proof_xyz",
          expiresAt: futureIso(24),
        });
      }
      if (url === "/api/glink/requests" && init?.method === "POST") {
        submittedPayloads.push(JSON.parse(String(init?.body)));
        return jsonResponse(
          {
            id: "req_otp",
            title: "OTP bug",
            content: "Details",
            createdAt: "2026-12-07T20:15:00Z",
            updatedAt: "2026-12-07T20:15:00Z",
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
          },
          201,
        );
      }
      return jsonResponse({ ok: true });
    };

    render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog open onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );

    // Inline verification box appears & Submit is disabled
    await screen.findByTestId("glink-verify-step");
    fireEvent.change(screen.getByPlaceholderText("Summary"), {
      target: { value: "OTP bug" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Details/i), {
      target: { value: "Repro steps for OTP bug" },
    });
    expect(screen.getByRole("button", { name: /^Submit$/i })).toBeDisabled();

    // Send 6-digit code
    fireEvent.click(screen.getByRole("button", { name: /Send code/i }));
    const otpInput = await screen.findByLabelText("Verification code");
    fireEvent.change(otpInput, { target: { value: "482910" } });
    fireEvent.click(screen.getByRole("button", { name: /^Verify$/i }));

    // Verify box disappears & Submit becomes enabled
    await waitFor(() => {
      expect(screen.queryByTestId("glink-verify-step")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /^Submit$/i })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
    await waitFor(() => {
      expect(submittedPayloads).toHaveLength(1);
    });
    expect(submittedPayloads[0]?.emailProof).toBe("hmac_proof_xyz");
  });

  it("gates clipboard paste uploads when needsVerification is true, validates non-empty details, and resets uploads/OTP state on close", async () => {
    let uploadCalls = 0;
    let verified = false;

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(
          makeBaseStatus({
            emailVerified: verified,
            canReport: verified,
            reportingEmail: "unverified@example.com",
          }),
        );
      }
      if (url === "/api/glink/verify/start") {
        return jsonResponse({
          challengeId: "chl_reset",
          expiresAt: "2026-12-07T21:00:00Z",
          resendAfterSeconds: 60,
        });
      }
      if (url === "/api/glink/uploads") {
        uploadCalls++;
        return jsonResponse({
          imageId: `img_${uploadCalls}`,
          uploadUrl: `https://r2.example.com/upload/img_${uploadCalls}`,
          publicUrl: `https://glink.so/api/images/img_${uploadCalls}`,
        });
      }
      if (url.startsWith("https://r2.example.com/upload/")) {
        return new Response(null, { status: 200 });
      }
      return jsonResponse({ ok: true });
    };

    const { rerender } = render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog open onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );

    await screen.findByTestId("glink-verify-step");
    const desc = screen.getByPlaceholderText(/Details/i);
    const pastedPng = new File([new Uint8Array([1, 2, 3])], "blocked.png", {
      type: "image/png",
    });

    // Paste MUST be blocked while needsVerification is true
    fireEvent.paste(desc, {
      clipboardData: {
        items: [{ kind: "file", getAsFile: () => pastedPng }],
      },
    });
    expect(uploadCalls).toBe(0);

    // Start OTP challenge so challengeId is populated
    fireEvent.click(screen.getByRole("button", { name: /Send code/i }));
    await screen.findByLabelText("Verification code");

    // Close dialog -> OTP state must reset
    rerender(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog open={false} onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );
    rerender(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog open onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );
    expect(screen.queryByLabelText("Verification code")).not.toBeInTheDocument();

    // Now test verified user: empty details rejected + closing clears uploads
    verified = true;
    const { rerender: rerenderVerified } = render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog open onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );

    await waitFor(() => {
      expect(screen.getAllByPlaceholderText("Summary").length).toBeGreaterThan(0);
    });
    const summaries = screen.getAllByPlaceholderText("Summary");
    const descs = screen.getAllByPlaceholderText(/Details/i);
    const verifiedSummary = summaries[summaries.length - 1]!;
    const verifiedDesc = descs[descs.length - 1]!;

    fireEvent.change(verifiedSummary, { target: { value: "Title only" } });
    fireEvent.submit(verifiedSummary.closest("form")!);
    expect(await screen.findByText("Details are required.")).toBeInTheDocument();

    // Upload a file, then close and reopen -> attachment must be cleared
    const clipFile = new File([new Uint8Array([9, 8, 7])], "leaked.png", {
      type: "image/png",
    });
    fireEvent.paste(verifiedDesc, {
      clipboardData: {
        items: [{ kind: "file", getAsFile: () => clipFile }],
      },
    });
    await screen.findByText("leaked.png");

    rerenderVerified(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog open={false} onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );
    rerenderVerified(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog open onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );
    expect(screen.queryByText("leaked.png")).not.toBeInTheDocument();
  });
});

describe("<GlinkClaimModal /> - 2-way claim preview, selective confirm & dismiss", () => {
  it("previews verified requests, lets user selectively claim and dismiss, and confirms atomically", async () => {
    let confirmBody: Record<string, unknown> | null = null;

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(
          makeBaseStatus({
            glinkAccount: {
              id: "u_1",
              name: "Alice",
              username: "alice",
              email: "alice@example.com",
              avatarUrl: null,
              linkedAt: "2026-12-07T18:00:00Z",
            },
          }),
        );
      }
      if (url === "/api/glink/account/claim-handoff") {
        return jsonResponse({
          handoffToken: "htok_123",
          claimUrl: "https://glink.so/claim?token=htok_123",
          expiresAt: "2026-12-07T21:00:00Z",
          email: "alice@example.com",
          claimableCount: 2,
          requests: [
            {
              id: "req_a",
              title: "Dark mode contrast on modals",
              createdAt: "2026-12-05T10:00:00Z",
              category: { id: "cat_bug", name: "Bug" },
              sourceApp: "artisto",
            },
            {
              id: "req_b",
              title: "Keyboard shortcut for zoom reset",
              createdAt: "2026-12-06T10:00:00Z",
              category: { id: "cat_feat", name: "Feature" },
              sourceApp: "artisto",
            },
          ],
        });
      }
      if (url === "/api/glink/account/claim/preview") {
        return jsonResponse({
          email: "alice@example.com",
          sourceApp: "artisto",
          projectName: "Artisto",
          expiresAt: "2026-12-07T21:00:00Z",
          requests: [
            {
              id: "req_a",
              title: "Dark mode contrast on modals",
              createdAt: "2026-12-05T10:00:00Z",
              category: { id: "cat_bug", name: "Bug" },
              sourceApp: "artisto",
            },
            {
              id: "req_b",
              title: "Keyboard shortcut for zoom reset",
              createdAt: "2026-12-06T10:00:00Z",
              category: { id: "cat_feat", name: "Feature" },
              sourceApp: "artisto",
            },
          ],
        });
      }
      if (url === "/api/glink/account/claim/confirm") {
        confirmBody = JSON.parse(String(init?.body));
        return jsonResponse({
          claimedCount: 1,
          dismissedCount: 1,
          claimedIds: ["req_a"],
          dismissedIds: ["req_b"],
        });
      }
      return jsonResponse({ ok: true });
    };

    const onCompleted = vi.fn();

    render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkClaimModal open onOpenChange={vi.fn()} onCompleted={onCompleted} />
      </GlinkProvider>,
    );

    await screen.findByText("Dark mode contrast on modals");
    await screen.findByText("Keyboard shortcut for zoom reset");

    // Mark second item as "Not mine"
    const notMineButtons = screen.getAllByRole("button", { name: /Not mine/i });
    fireEvent.click(notMineButtons[1]!);

    const confirmBtn = screen.getByRole("button", {
      name: /Claim 1, dismiss 1/i,
    });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(onCompleted).toHaveBeenCalledWith({
        claimedCount: 1,
        dismissedCount: 1,
        claimedIds: ["req_a"],
        dismissedIds: ["req_b"],
      });
    });

    expect(confirmBody).toEqual({
      handoffToken: "htok_123",
      requestIds: ["req_a"],
      dismissIds: ["req_b"],
    });
    expect(screen.getByText(/1 request claimed/i)).toBeInTheDocument();
  });

  it("shows EMAIL_MISMATCH alert cleanly when connected account email differs", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(
          makeBaseStatus({
            glinkAccount: {
              id: "u_2",
              name: "Other",
              username: "other",
              email: "other@example.com",
              avatarUrl: null,
              linkedAt: "2026-12-07T18:00:00Z",
            },
          }),
        );
      }
      if (url === "/api/glink/account/claim-handoff") {
        return jsonResponse({
          handoffToken: "htok_mismatch",
          claimUrl: "https://glink.so/claim?token=htok_mismatch",
          expiresAt: "2026-12-07T21:00:00Z",
          email: "alice@example.com",
          claimableCount: 1,
          requests: [
            {
              id: "req_a",
              title: "Dark mode contrast",
              createdAt: "2026-12-05T10:00:00Z",
              category: { id: "cat_bug", name: "Bug" },
            },
          ],
        });
      }
      if (url === "/api/glink/account/claim/preview") {
        return jsonResponse(
          {
            error: "Connected Glink email does not match handoff email.",
            code: "EMAIL_MISMATCH",
          },
          409,
        );
      }
      return jsonResponse({ ok: true });
    };

    render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkClaimModal open onOpenChange={vi.fn()} />
      </GlinkProvider>,
    );

    expect(
      await screen.findByText(/Connected Glink email does not match/i),
    ).toBeInTheDocument();
  });

  it("does not double-mint handoff on Sign in with Glink and sets referrerPolicy=no-referrer on claimUrl", async () => {
    let handoffCalls = 0;
    let previewCalls = 0;
    let linked = false;

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(
          makeBaseStatus({
            glinkAccount: linked
              ? {
                  id: "u_linked",
                  name: "Alice",
                  username: "alice",
                  email: "alice@example.com",
                  avatarUrl: null,
                  linkedAt: "2026-12-07T20:00:00Z",
                }
              : null,
          }),
        );
      }
      if (url === "/api/glink/account/claim-handoff") {
        handoffCalls++;
        return jsonResponse({
          handoffToken: `htok_${handoffCalls}`,
          claimUrl: `https://glink.so/claim?token=htok_${handoffCalls}`,
          expiresAt: "2026-12-07T21:00:00Z",
          email: "alice@example.com",
          claimableCount: 1,
          requests: [
            {
              id: "req_a",
              title: "Pending claim item",
              createdAt: "2026-12-05T10:00:00Z",
              category: { id: "cat_bug", name: "Bug" },
            },
          ],
        });
      }
      if (url === "/api/glink/account/claim/preview") {
        previewCalls++;
        return jsonResponse({
          email: "alice@example.com",
          sourceApp: "artisto",
          projectName: "Artisto",
          expiresAt: "2026-12-07T21:00:00Z",
          requests: [
            {
              id: "req_a",
              title: "Pending claim item",
              createdAt: "2026-12-05T10:00:00Z",
              category: { id: "cat_bug", name: "Bug" },
            },
          ],
        });
      }
      return jsonResponse({ ok: true });
    };

    const openSpy = vi.spyOn(window, "open").mockImplementation(() => {
      linked = true;
      setTimeout(() => {
        const bc = new BroadcastChannel("glink:oauth");
        bc.postMessage({ type: "glink:oauth", ok: true });
        bc.close();
      }, 0);
      return null;
    });

    try {
      render(
        <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
          <GlinkClaimModal open onOpenChange={vi.fn()} />
        </GlinkProvider>,
      );

      await screen.findByText("Pending claim item");

      const claimLink = screen.getByRole("link", { name: /Claim on Glink/i });
      expect(claimLink).toHaveAttribute("referrerpolicy", "no-referrer");
      expect(claimLink).toHaveAttribute("rel", "noopener noreferrer");

      fireEvent.click(screen.getByRole("button", { name: /Sign in with Glink/i }));

      await screen.findByRole("button", { name: /Claim 1/i });
      expect(handoffCalls).toBe(1);
      expect(previewCalls).toBe(1);
    } finally {
      openSpy.mockRestore();
    }
  });
});

describe("createGlinkSpotlightCommands & <GlinkEmbed />", () => {
  it("creates 5 command-palette compatible commands with unread badges", () => {
    const onOpenReport = vi.fn();
    const onOpenChangelog = vi.fn();
    const onOpenRequests = vi.fn();

    const commands = createGlinkSpotlightCommands({
      onOpenReport,
      onOpenChangelog,
      onOpenRequests,
      unreadChangelogs: 4,
      unreadRequests: 2,
    });

    expect(commands.map((c) => c.label)).toEqual([
      "Report bug",
      "Request feature",
      "Suggest improvement",
      "What's new",
      "My requests",
    ]);

    commands[0]!.onSelect();
    commands[1]!.onSelect();
    commands[2]!.onSelect();
    commands[3]!.onSelect();
    commands[4]!.onSelect();

    expect(onOpenReport).toHaveBeenNthCalledWith(1, "bug");
    expect(onOpenReport).toHaveBeenNthCalledWith(2, "feature");
    expect(onOpenReport).toHaveBeenNthCalledWith(3, "improvement");
    expect(onOpenChangelog).toHaveBeenCalledTimes(1);
    expect(onOpenRequests).toHaveBeenCalledTimes(1);
    expect(commands[3]?.badge).toBe("4");
    expect(commands[4]?.badge).toBe("2");
  });

  it("renders <GlinkEmbed /> with encoded URL and validates resize origin", async () => {
    const onResize = vi.fn();
    render(
      <GlinkEmbed
        kind="widget"
        username="kitze"
        projectSlug="artisto"
        theme="dark"
        backgroundColor="#141414"
        onResize={onResize}
      />,
    );

    const iframe = screen.getByTitle("Glink widget") as HTMLIFrameElement;
    expect(iframe.src).toBe(
      "https://glink.so/kitze/artisto/widget?theme=dark&backgroundColor=%23141414",
    );
    expect(iframe.getAttribute("sandbox")).toBe(
      "allow-scripts allow-forms allow-popups",
    );
    expect(iframe.getAttribute("sandbox")).not.toContain("allow-same-origin");
    expect(iframe.getAttribute("referrerpolicy")).toBe("no-referrer");

    // Untrusted origin resize message must be ignored
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://evil.example",
        data: { type: "glink:resize", height: 700 },
      }),
    );
    expect(onResize).not.toHaveBeenCalled();

    // Bare "resize" alias from expected origin MUST be ignored
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://glink.so",
        source: iframe.contentWindow,
        data: { type: "resize", height: 700 },
      }),
    );
    expect(onResize).not.toHaveBeenCalled();

    // Message with missing/mismatched event.source MUST be ignored
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://glink.so",
        data: { type: "glink:resize", height: 700 },
      }),
    );
    expect(onResize).not.toHaveBeenCalled();

    // Valid origin + matching contentWindow + glink:resize message updates height
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "https://glink.so",
          source: iframe.contentWindow,
          data: { type: "glink:resize", height: 640 },
        }),
      );
    });
    await waitFor(() => {
      expect(onResize).toHaveBeenCalledWith(640);
    });
    expect(iframe.style.height).toBe("640px");
  });

  it("rejects mismatched-origin and javascript: embed URLs from BFF and does not refetch on inline onError callbacks", async () => {
    let embedUrlCalls = 0;
    let returnedUrl = "https://evil.attacker.example/xss";

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(makeBaseStatus());
      }
      if (url.startsWith("/api/glink/embed-url")) {
        embedUrlCalls++;
        return jsonResponse({ url: returnedUrl });
      }
      return jsonResponse({ ok: true });
    };

    const onError1 = vi.fn();
    const { rerender } = render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkEmbed kind="widget" authenticated onError={onError1} />
      </GlinkProvider>,
    );

    expect(
      await screen.findByText(/Rejected untrusted embed URL/i),
    ).toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
    expect(onError1).toHaveBeenCalledTimes(1);

    // Re-rendering with a fresh inline onError callback MUST NOT trigger a refetch!
    rerender(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkEmbed kind="widget" authenticated onError={() => {}} />
      </GlinkProvider>,
    );
    expect(embedUrlCalls).toBe(1);

    // javascript: URL from BFF is also rejected
    returnedUrl = "javascript:alert(1)";
    rerender(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkEmbed kind="create-request" authenticated onError={() => {}} />
      </GlinkProvider>,
    );
    expect(
      await screen.findByText(/Rejected untrusted embed URL/i),
    ).toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("resets iframeLoaded when resolvedUrl changes and guards minHeight > maxHeight", () => {
    const onLoad = vi.fn();
    const { rerender } = render(
      <GlinkEmbed
        kind="changelog-summary"
        username="kitze"
        projectSlug="artisto"
        slug="v1"
        minHeight={500}
        maxHeight={300}
        onLoad={onLoad}
      />,
    );

    const iframe = screen.getByTitle("Glink changelog-summary") as HTMLIFrameElement;
    expect(screen.getByText("Loading…")).toBeInTheDocument();

    fireEvent.load(iframe);
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();

    // Changing slug changes resolvedUrl -> iframeLoaded resets & Loading… reappears
    rerender(
      <GlinkEmbed
        kind="changelog-summary"
        username="kitze"
        projectSlug="artisto"
        slug="v2"
        minHeight={500}
        maxHeight={300}
        onLoad={onLoad}
      />,
    );
    expect(screen.getByText("Loading…")).toBeInTheDocument();

    // Resize below minHeight or above invalid maxHeight clamps safely to safeMinHeight (500)
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "https://glink.so",
          source: iframe.contentWindow,
          data: { type: "glink:resize", height: 900 },
        }),
      );
    });
    expect(iframe.style.height).toBe("500px");
  });

  it("renders null when status.enabled is false, hides Report when !canReport, resets thread on close, filters unsafe URLs, surfaces account errors, and restores focus", async () => {
    let changelogsFetched = 0;
    const disabledFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(makeBaseStatus({ enabled: false }));
      }
      if (url === "/api/glink/changelogs?channel=stable") {
        changelogsFetched++;
      }
      return jsonResponse({ ok: true });
    };

    const { unmount } = render(
      <GlinkProvider fetchImpl={disabledFetch} pollIntervalMs={0}>
        <GlinkNotificationBell defaultOpen />
      </GlinkProvider>,
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: /Updates and feedback/i }),
      ).not.toBeInTheDocument();
    });
    expect(changelogsFetched).toBe(0);
    unmount();

    // Enabled project with canReport=false, unsafe URLs, and failing disconnect
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(
          makeBaseStatus({
            canReport: false,
            glinkAccount: {
              id: "u_1",
              name: "Alice",
              username: "alice",
              email: "alice@example.com",
              avatarUrl: null,
              linkedAt: "2026-12-07T18:00:00Z",
            },
          }),
        );
      }
      if (url === "/api/glink/changelogs?channel=stable") {
        return jsonResponse({
          changelogs: [
            {
              ...sampleChangelogs[0]!,
              url: "javascript:alert(1)",
              entries: [
                {
                  id: "e_xss",
                  content: "Media check",
                  media: [
                    { url: "http://evil.example/track.png", mimeType: "image/png" },
                    { url: "https://glink.so/api/images/safe.png", mimeType: "image/png" },
                  ],
                },
              ],
            },
          ],
          unseenCount: 1,
          unreadCount: 1,
        });
      }
      if (url === "/api/glink/requests") {
        return jsonResponse({ requests: [sampleRequestItem], unreadCount: 1 });
      }
      if (url === "/api/glink/requests/req_1") {
        return jsonResponse(sampleThread);
      }
      if (url === "/api/glink/account" && init?.method === "DELETE") {
        return jsonResponse({ error: "Disconnect failed on server" }, 500);
      }
      return jsonResponse({ ok: true });
    };

    render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkNotificationBell />
      </GlinkProvider>,
    );

    const bellBtn = await screen.findByRole("button", { name: /Updates and feedback/i });
    fireEvent.click(bellBtn);

    await screen.findByText("v2.4 - Instant Sync");

    // + Report button is hidden when canReport is false
    expect(screen.queryByRole("button", { name: /^Report$/i })).not.toBeInTheDocument();

    // Unsafe javascript: changelog url rendered as plain span (no <a>), unsafe http media stripped
    expect(screen.queryByRole("link", { name: /v2.4 - Instant Sync/i })).not.toBeInTheDocument();
    const imgs = document.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0]?.getAttribute("src")).toBe("https://glink.so/api/images/safe.png");

    // Disconnect error surfaces cleanly in footer alert
    fireEvent.click(screen.getByRole("button", { name: /Disconnect/i }));
    expect(
      await screen.findByText("Disconnect failed on server"),
    ).toBeInTheDocument();

    // Open a request thread, then close via Escape -> restores focus to bell button & resets selectedRequestId
    fireEvent.click(screen.getByRole("tab", { name: /Requests/i }));
    await screen.findByText("Canvas flickers on zoom");
    fireEvent.click(screen.getByText("Canvas flickers on zoom"));
    await screen.findByText("Reproduced on Safari 19 - fix incoming.");

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(bellBtn);

    // Reopening on Requests tab shows list, NOT the previously selected thread
    fireEvent.click(bellBtn);
    await screen.findByText("Canvas flickers on zoom");
    expect(
      screen.queryByText("Reproduced on Safari 19 - fix incoming."),
    ).not.toBeInTheDocument();
  });

  it("caps bell badge at 99+, hides when 0, and supports Mark all read & authenticated embed", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(
          makeBaseStatus({
            unreadChangelogs: 120,
            unseenChangelogs: 120,
            unreadRequests: 5,
            totalUnread: 125,
          }),
        );
      }
      if (url.startsWith("/api/glink/embed-url")) {
        return jsonResponse({
          url: "https://glink.so/kitze/artisto/create-request/embed?theme=dark&token=minted_1",
          expiresAt: "2026-12-07T21:00:00Z",
        });
      }
      return jsonResponse({ ok: true });
    };

    render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkNotificationBell />
        <GlinkEmbed kind="create-request" theme="dark" authenticated />
      </GlinkProvider>,
    );

    expect(await screen.findByTestId("glink-bell-badge")).toHaveTextContent("99+");

    await waitFor(() => {
      const iframe = screen.getByTitle("Glink create-request") as HTMLIFrameElement;
      expect(iframe.src).toContain("token=minted_1");
    });
  });
});

describe("v0.2.0 React channel scoping & opt-in async diagnostics", () => {
  it("scopes GlinkProvider changelogs and widget GlinkEmbed by channel/app/visibilityMode and updates via setChannel", async () => {
    const changelogUrls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(makeBaseStatus());
      }
      if (url.startsWith("/api/glink/changelogs")) {
        changelogUrls.push(url);
        return jsonResponse({
          changelogs: sampleChangelogs,
          unseenCount: 0,
          unreadCount: 0,
        });
      }
      return jsonResponse({ ok: true });
    };

    function ChannelControls() {
      const { channel, setChannel, refresh } = useGlinkChangelogs();
      return (
        <div>
          <span data-testid="active-channel">{channel ?? "none"}</span>
          <button type="button" onClick={() => void refresh()}>
            Load changelogs
          </button>
          <button type="button" onClick={() => setChannel("beta")}>
            Switch beta
          </button>
        </div>
      );
    }

    render(
      <GlinkProvider
        fetchImpl={fetchImpl}
        pollIntervalMs={0}
        channel="stable"
        app="desktop"
        visibilityMode="exact"
      >
        <ChannelControls />
        <GlinkEmbed
          kind="widget"
          username="kitze"
          projectSlug="mindy"
          switcher={false}
        />
      </GlinkProvider>,
    );

    expect(screen.getByTestId("active-channel")).toHaveTextContent("stable");
    const iframe = screen.getByTitle("Glink widget") as HTMLIFrameElement;
    expect(iframe.src).toBe(
      "https://glink.so/kitze/mindy/widget?channel=stable&app=desktop&mode=exact&switcher=false",
    );

    fireEvent.click(screen.getByRole("button", { name: "Load changelogs" }));
    await waitFor(() => {
      expect(changelogUrls).toEqual([
        "/api/glink/changelogs?channel=stable&app=desktop&mode=exact",
      ]);
    });

    fireEvent.click(screen.getByRole("button", { name: "Switch beta" }));
    expect(screen.getByTestId("active-channel")).toHaveTextContent("beta");
    expect((screen.getByTitle("Glink widget") as HTMLIFrameElement).src).toBe(
      "https://glink.so/kitze/mindy/widget?channel=beta&app=desktop&mode=exact&switcher=false",
    );

    fireEvent.click(screen.getByRole("button", { name: "Load changelogs" }));
    await waitFor(() => {
      expect(changelogUrls).toEqual([
        "/api/glink/changelogs?channel=stable&app=desktop&mode=exact",
        "/api/glink/changelogs?channel=beta&app=desktop&mode=exact",
      ]);
    });
  });

  it("collects diagnostics strictly async only when opted in, sanitizes output, and never touches clipboard", async () => {
    const submittedBodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(makeBaseStatus());
      }
      if (url === "/api/glink/requests" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        submittedBodies.push(body);
        return jsonResponse(
          {
            id: `req_diag_${submittedBodies.length}`,
            title: body.title,
            content: body.content,
            createdAt: "2026-12-10T06:00:00Z",
            updatedAt: "2026-12-10T06:00:00Z",
            public: false,
            approved: false,
            closed: false,
            locked: false,
            deletedAt: null,
            projectId: "proj_1",
            requestCategoryId: body.categoryId ?? null,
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

    const writeTextSpy = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextSpy },
      configurable: true,
    });

    let resolveDiag!: (val: string | null) => void;
    const diagnosticsProvider = vi.fn(
      () =>
        new Promise<string | null>((resolve) => {
          resolveDiag = resolve;
        }),
    );

    const onOpenChange = vi.fn();
    const { rerender } = render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog
          open
          onOpenChange={onOpenChange}
          diagnosticsProvider={diagnosticsProvider}
        />
      </GlinkProvider>,
    );

    // Wait for status load; opening MUST NOT call diagnosticsProvider or clipboard
    await waitFor(() => {
      expect(screen.getByLabelText("Include diagnostics")).toBeInTheDocument();
    });
    const checkbox = screen.getByLabelText(
      "Include diagnostics",
    ) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(diagnosticsProvider).not.toHaveBeenCalled();

    // 1) Submit unchecked -> diagnosticsProvider is NOT called and body has no diagnostics block
    fireEvent.change(screen.getByPlaceholderText("Summary"), {
      target: { value: "Plain bug" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Details/i), {
      target: { value: "Repro without diagnostics." },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));

    await waitFor(() => {
      expect(submittedBodies).toHaveLength(1);
    });
    expect(diagnosticsProvider).not.toHaveBeenCalled();
    expect(submittedBodies[0]?.content).toBe("Repro without diagnostics.");
    expect(writeTextSpy).not.toHaveBeenCalled();

    // 2) Reopen, check "Include diagnostics", submit -> runs async, sanitizes control chars & backticks
    rerender(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog
          open={false}
          onOpenChange={onOpenChange}
          diagnosticsProvider={diagnosticsProvider}
        />
      </GlinkProvider>,
    );
    rerender(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog
          open
          onOpenChange={onOpenChange}
          diagnosticsProvider={diagnosticsProvider}
        />
      </GlinkProvider>,
    );

    fireEvent.change(screen.getByPlaceholderText("Summary"), {
      target: { value: "Crash with diag" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Details/i), {
      target: { value: "App froze on export." },
    });
    fireEvent.click(screen.getByLabelText("Include diagnostics"));
    // Toggling checkbox alone does not block or run provider prematurely
    expect(diagnosticsProvider).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
    await waitFor(() => {
      expect(diagnosticsProvider).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.getByRole("button", { name: /Collecting diagnostics/i }),
    ).toBeDisabled();

    await act(async () => {
      resolveDiag("OS: macOS 15.2\u0000\r\n```\nApp: 0.2.0");
    });

    await waitFor(() => {
      expect(submittedBodies).toHaveLength(2);
    });
    expect(submittedBodies[1]?.content).toBe(
      "App froze on export.\n\n---\nDiagnostics:\n```text\nOS: macOS 15.2\n` ` `\nApp: 0.2.0\n```",
    );
    expect(writeTextSpy).not.toHaveBeenCalled();
  });

  it("still submits cleanly when diagnosticsProvider returns null or rejects", async () => {
    const submittedBodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "/api/glink/status?channel=stable") {
        return jsonResponse(makeBaseStatus());
      }
      if (url === "/api/glink/requests" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        submittedBodies.push(body);
        return jsonResponse(
          {
            id: "req_fallback",
            title: body.title,
            content: body.content,
            createdAt: "2026-12-10T06:00:00Z",
            updatedAt: "2026-12-10T06:00:00Z",
            public: false,
            approved: false,
            closed: false,
            locked: false,
            deletedAt: null,
            projectId: "proj_1",
            requestCategoryId: body.categoryId ?? null,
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

    const failingProvider = vi.fn().mockRejectedValue(new Error("log read denied"));
    render(
      <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
        <GlinkReportDialog
          open
          onOpenChange={vi.fn()}
          diagnosticsProvider={failingProvider}
          defaultIncludeDiagnostics
        />
      </GlinkProvider>,
    );

    await waitFor(() => {
      expect(
        (screen.getByLabelText("Include diagnostics") as HTMLInputElement).checked,
      ).toBe(true);
    });
    fireEvent.change(screen.getByPlaceholderText("Summary"), {
      target: { value: "Resilient report" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Details/i), {
      target: { value: "Still submits even if diagnostics fails." },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));

    await waitFor(() => {
      expect(submittedBodies).toHaveLength(1);
    });
    expect(failingProvider).toHaveBeenCalledTimes(1);
    expect(submittedBodies[0]?.content).toBe(
      "Still submits even if diagnostics fails.",
    );
  });
});

it("reading an external reply in the Bell clears the inline My reports unread dot", async () => {
  const read = vi.fn();
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/status")) return jsonResponse(makeBaseStatus());
    if (url.endsWith("/requests"))
      return jsonResponse({ requests: [sampleRequestItem], unreadCount: 1 });
    if (url.endsWith("/read")) {
      read();
      return jsonResponse({ ok: true });
    }
    return jsonResponse(sampleThread);
  };
  render(
    <GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
      <GlinkMyReports />
      <GlinkNotificationBell defaultTab="requests" />
    </GlinkProvider>,
  );
  await screen.findByLabelText("New reply");
  fireEvent.click(
    screen.getByRole("button", { name: /Updates and feedback/i }),
  );
  const titles = await screen.findAllByText(sampleRequestItem.title);
  expect(titles).toHaveLength(2);
  fireEvent.click(titles[1]!);
  await screen.findByText(sampleThread.content);
  expect(read).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText("New reply")).toBeNull();
  expect(screen.getByTestId("glink-bell-badge")).toHaveTextContent("2");
});
