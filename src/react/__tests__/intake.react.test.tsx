import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GlinkDigestView,
  GlinkNotificationBell,
  GlinkProvider,
  GlinkReportDialog,
  type IntakeDigest,
} from "../../index.js";
import { ClaimLink } from "../Intake.js";

const intakeKey = "gl_intake_" + "c".repeat(64);
const report = {
  id: "r",
  title: "Flicker",
  content: "Resize window",
  createdAt: "2026-01-11T00:00:00Z",
  updatedAt: "2026-01-11T00:00:00Z",
  status: "Open",
  closed: false,
  locked: false,
  commentCount: 0,
  category: null,
};
const attachment = {
  id: "file",
  url: "https://other.invalid/private",
  mimeType: "image/png",
  requiresAuth: true,
};
const link = () => ({
  claimUrl: "https://glink.so/claim/example",
  claimExpiresAt: new Date(Date.now() + 3600000).toISOString(),
});
const groups = { features: [], improvements: [], bugFixes: [], other: [] };

beforeEach(async () => {
  const slots = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => slots.get(key) ?? null,
    setItem: (key: string, value: string) => slots.set(key, value),
  });
  const moduleName = "node:crypto";
  const { webcrypto } = await import(/* @vite-ignore */ moduleName);
  vi.stubGlobal("crypto", webcrypto);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fixture(locked = false) {
  const calls: { path: string; init: RequestInit; params: URLSearchParams }[] =
    [];
  const fetchImpl: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const path = url.pathname.slice("/api/intake/v1".length);
    calls.push({ path, init, params: url.searchParams });
    switch (path) {
      case "/status":
        return Response.json({
          checkedAt: report.createdAt,
          unreadChangelogs: 0,
          unreadReplies: 0,
        });
      case "/categories":
        return Response.json({
          categories: [
            { id: "b", name: "Bug" },
            { id: "f", name: "Feature" },
          ],
        });
      case "/challenge":
        return Response.json({
          nonce: "test",
          challengeId: "challenge",
          difficultyBits: 3,
        });
      case "/attachments":
        return Response.json({ attachment }, { status: 201 });
      case "/attachments/file":
        return new Response("private");
      case "/reports":
        return init.method === "POST"
          ? Response.json({ report, ...link() }, { status: 201 })
          : Response.json({ reports: [report], nextCursor: null });
      case "/reports/r":
        return Response.json({
          report: {
            ...report,
            locked,
            attachments: [attachment],
            comments: [],
          },
        });
      case "/reports/r/comments":
        return Response.json({
          comment: {
            id: "c",
            text: "Reply here",
            author: { kind: "reporter" },
            createdAt: report.createdAt,
            attachments: [],
          },
        });
      case "/reports/r/claim-link":
        return Response.json(link());
      case "/changelogs":
        return Response.json({ changelogs: [] });
      case "/changelogs/digest":
        return Response.json({
          direction: "upgrade",
          title: "What's new since v5 (v5 -> v15)",
          releaseCount: 100,
          groups: Object.fromEntries(
            Object.keys(groups).map((key) => [
              key,
              [{ id: key, title: key + " item" }],
            ]),
          ),
          releases: [
            { entries: [{ id: "text", content: "Written release notes" }] },
          ],
        });
      default:
        throw new Error("Unexpected route");
    }
  };
  return { calls, fetchImpl };
}

describe("Direct mode", () => {
  it("stages attachments until submit, skips OTP, accepts optional email and displays a one-hour link", async () => {
    const { calls, fetchImpl } = fixture();
    const onOpenChange = vi.fn();
    const openExternalUrl = vi.fn();
    render(
      <GlinkProvider
        intakeKey={intakeKey}
        openExternalUrl={openExternalUrl}
        fetchImpl={fetchImpl}
        pollIntervalMs={0}
      >
        <GlinkReportDialog open onOpenChange={onOpenChange} />
      </GlinkProvider>,
    );
    await waitFor(() => expect(screen.getAllByRole("radio")).toHaveLength(2));
    fireEvent.click(screen.getByRole("radio", { name: "Feature" }));
    expect(screen.queryByText("Send code")).toBeNull();
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Flicker" },
    });
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "Resize window" },
    });
    fireEvent.change(screen.getByLabelText("Email (optional)"), {
      target: { value: "typo" },
    });
    fireEvent.change(screen.getByLabelText("Attach files"), {
      target: { files: [new File(["abc"], "demo.png", { type: "image/png" })] },
    });
    expect(screen.getByText("demo.png")).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/challenge")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(await screen.findByText("Valid for 1 hour")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
    const payload = JSON.parse(
      String(calls.find((c) => c.path === "/reports")!.init.body),
    );
    expect(payload).toMatchObject({
      title: "Flicker",
      content: "Resize window",
      categoryId: "f",
      attachmentIds: ["file"],
      reporterEmail: "typo",
    });
    expect(payload).not.toHaveProperty("emailProof");
    expect(calls.filter((c) => c.path === "/challenge")).toHaveLength(2);
    fireEvent.click(screen.getByRole("link", { name: "Claim on Glink" }));
    expect(openExternalUrl).toHaveBeenCalledWith(link().claimUrl);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("expires the CTA at the server deadline and renews only on demand", async () => {
    vi.useFakeTimers();
    const { fetchImpl, calls } = fixture();
    render(
      <GlinkProvider
        intakeKey={intakeKey}
        autoFetch={false}
        fetchImpl={fetchImpl}
      >
        <ClaimLink id="r" initial={link()} />
      </GlinkProvider>,
    );
    act(() => {
      vi.advanceTimersByTime(3599999);
    });
    expect(screen.getByRole("link")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole("link")).toBeNull();
    expect(calls).toHaveLength(0);
    await act(async () =>
      fireEvent.click(screen.getByText("Get new claim link")),
    );
    expect(calls.map((c) => c.path)).toEqual(["/reports/r/claim-link"]);
    expect(screen.getByText("Valid for 1 hour")).toBeInTheDocument();
  });

  it("uses authenticated bytes for private media, releases the blob and supports replies without OTP", async () => {
    const { calls, fetchImpl } = fixture();
    const revokeObjectURL = vi.fn();
    class BlobURL extends URL {
      static override createObjectURL = () => "blob:local";
      static override revokeObjectURL = revokeObjectURL;
    }
    vi.stubGlobal("URL", BlobURL);
    render(
      <GlinkProvider
        intakeKey={intakeKey}
        fetchImpl={fetchImpl}
        pollIntervalMs={0}
      >
        <GlinkNotificationBell defaultOpen defaultTab="requests" />
      </GlinkProvider>,
    );
    fireEvent.click(await screen.findByText("Flicker"));
    expect(await screen.findByAltText("Attachment")).toHaveAttribute(
      "src",
      "blob:local",
    );
    const headers = new Headers(
      calls.find((c) => c.path === "/attachments/file")!.init.headers,
    );
    expect(
      headers.has("X-Glink-Reporter-Token") &&
        headers.has("X-Glink-Intake-Key"),
    ).toBe(true);
    expect(screen.queryByText("Reopen")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Write a reply…"), {
      target: { value: "Reply here" },
    });
    fireEvent.change(screen.getByLabelText("Attach files"), {
      target: {
        files: [new File(["demo"], "demo.webm", { type: "video/webm" })],
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    expect(
      await screen.findByText("Reply here", { selector: "p" }),
    ).toBeInTheDocument();
    const body = calls.find((c) => c.path.endsWith("/comments"))!.init.body;
    expect(JSON.parse(String(body))).toEqual({
      text: "Reply here",
      attachmentIds: ["file"],
    });
    fireEvent.click(screen.getByText("Back"));
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:local");
  });

  it("loads older reports by cursor while keeping newer ones", async () => {
    const { fetchImpl } = fixture();
    const paged: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      if (!url.pathname.endsWith("/reports")) return fetchImpl(input, init);
      return Response.json(
        url.searchParams.get("cursor") === "second"
          ? {
              reports: [{ ...report, id: "past", title: "Older request" }],
              nextCursor: null,
            }
          : { reports: [report], nextCursor: "second" },
      );
    };
    render(
      <GlinkProvider intakeKey={intakeKey} fetchImpl={paged} pollIntervalMs={0}>
        <GlinkNotificationBell defaultOpen defaultTab="requests" />
      </GlinkProvider>,
    );
    fireEvent.click(await screen.findByText("Load more"));
    expect(await screen.findByText("Older request")).toBeInTheDocument();
    expect(screen.getByText("Flicker")).toBeInTheDocument();
    expect(screen.queryByText("Load more")).toBeNull();
  });

  it("respects locked threads", async () => {
    const { fetchImpl } = fixture(true);
    render(
      <GlinkProvider
        intakeKey={intakeKey}
        fetchImpl={fetchImpl}
        pollIntervalMs={0}
      >
        <GlinkNotificationBell defaultOpen defaultTab="requests" />
      </GlinkProvider>,
    );
    fireEvent.click(await screen.findByText("Flicker"));
    expect(await screen.findByText("Replies are locked.")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Write a reply…")).toBeNull();
  });

  it("combines a large jump, includes written entries and never loads the card list", async () => {
    const { fetchImpl, calls } = fixture();
    const { container } = render(
      <GlinkProvider
        intakeKey={intakeKey}
        fetchImpl={fetchImpl}
        pollIntervalMs={0}
        appSlug="mac"
        currentVersion="15"
        lastSeenVersion="5"
        channel="beta"
      >
        <GlinkNotificationBell defaultOpen />
      </GlinkProvider>,
    );
    expect(
      await screen.findByText("What's new since v5 (v5 -> v15)"),
    ).toBeInTheDocument();
    for (const text of [
      "Features",
      "Improvements",
      "Bug fixes",
      "Other",
      "Written release notes",
    ])
      expect(screen.getByText(text)).toBeInTheDocument();
    expect(container.querySelector(".glink-changelog-card")).toBeNull();
    expect(calls.map((c) => c.path)).toEqual(["/status", "/changelogs/digest"]);
    expect(
      calls.every(
        (c) =>
          c.params.get("channel") === "beta" && c.params.get("app") === "mac",
      ),
    ).toBe(true);
  });

  it.each(["initial", "current", "downgrade", "upgrade"] as const)(
    "keeps an empty %s digest compact",
    (direction) => {
      const digest: IntakeDigest = {
        direction,
        groups,
        releaseCount: 0,
        title: "Unused",
        releases: [],
        fromVersion: "",
        toVersion: "1.0",
        channel: "stable",
      };
      render(<GlinkDigestView digest={digest} />);
      expect(screen.queryByRole("heading")).toBeNull();
      expect(
        screen.getByText(
          direction === "current" ? "You’re up to date." : "No new updates.",
        ),
      ).toBeInTheDocument();
    },
  );
});
