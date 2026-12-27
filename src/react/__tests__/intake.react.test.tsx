import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createGlinkStore,
  GlinkDigestView,
  GlinkMyReports,
  GlinkNotificationBell,
  GlinkProvider,
  GlinkReportDialog,
  type IntakeDigest,
} from "../../index.js";
import { createIntakeAdapter } from "../../core/intake-adapter.js";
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
          title: "What's new from v5 to v15",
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

describe("Intake reporter details", () => {
  const email = () => screen.getByLabelText("Email (optional)");
  const name = () => screen.getByLabelText("Name (optional)");
  const change = (input: HTMLElement, value: string) =>
    fireEvent.change(input, { target: { value } });

  function setup(diagnosticsProvider?: () => string) {
    const { fetchImpl, calls } = fixture();
    const dialog = (
      defaultReporterEmail?: string,
      defaultReporterName?: string,
      open = true,
    ) => (
      <GlinkProvider
        intakeKey={intakeKey}
        fetchImpl={fetchImpl}
        pollIntervalMs={0}
      >
        <GlinkReportDialog
          open={open}
          onOpenChange={vi.fn()}
          defaultReporterEmail={defaultReporterEmail}
          defaultReporterName={defaultReporterName}
          diagnosticsProvider={diagnosticsProvider}
          defaultIncludeDiagnostics
        />
      </GlinkProvider>
    );
    const { rerender } = render(dialog());
    return {
      calls,
      update: (...args: Parameters<typeof dialog>) => rerender(dialog(...args)),
    };
  }

  async function submit(calls: ReturnType<typeof fixture>["calls"]) {
    change(screen.getByLabelText("Title"), "Flicker");
    change(screen.getByLabelText("Description"), "Resize window");
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await screen.findByText("Report sent");
    const posts = calls.filter(
      (c) => c.path === "/reports" && c.init.method === "POST",
    );
    expect(posts).toHaveLength(1);
    return JSON.parse(String(posts[0]!.init.body));
  }

  it("follows late defaults, account switches and removal until edited", async () => {
    const { update } = setup();
    await screen.findByRole("radio", { name: "Feature" });
    expect(email()).toHaveValue("");
    expect(name()).toHaveValue("");
    update("ada@example.org", "Ada");
    expect(email()).toHaveValue("ada@example.org");
    expect(name()).toHaveValue("Ada");
    update("bea@example.org", "Bea");
    expect(email()).toHaveValue("bea@example.org");
    expect(name()).toHaveValue("Bea");
    update(undefined, "");
    expect(email()).toHaveValue("");
    expect(name()).toHaveValue("");
    update("c@example.org", "C");
    update("", undefined);
    expect(email()).toHaveValue("");
    expect(name()).toHaveValue("");
  });

  it("preserves independent edits and explicit clears until the next open", async () => {
    const { update } = setup();
    change(email(), "mine@example.org");
    update("ada@example.org", "Ada");
    expect(email()).toHaveValue("mine@example.org");
    expect(name()).toHaveValue("Ada");
    change(name(), "Custom");
    change(email(), "");
    update("bea@example.org", "Bea");
    expect(email()).toHaveValue("");
    expect(name()).toHaveValue("Custom");
    change(name(), "");
    update("cam@example.org", "Cam");
    expect(name()).toHaveValue("");
    update(undefined, undefined, false);
    update("dee@example.org", "Dee");
    expect(email()).toHaveValue("dee@example.org");
    expect(name()).toHaveValue("Dee");
    await screen.findByRole("radio", { name: "Feature" });
  });

  it("prefills a bell report from the provider and forwards late bell overrides", async () => {
    const { fetchImpl, calls } = fixture();
    const bell = (address?: string, displayName?: string) => (
      <GlinkProvider
        intakeKey={intakeKey}
        fetchImpl={fetchImpl}
        pollIntervalMs={0}
        defaultReporterEmail="shared@example.org"
        defaultReporterName="Shared"
      >
        <GlinkNotificationBell
          defaultOpen
          defaultReporterEmail={address}
          defaultReporterName={displayName}
        />
      </GlinkProvider>
    );
    const { rerender } = render(bell());
    fireEvent.click(await screen.findByRole("button", { name: "Report" }));
    expect(email()).toHaveValue("shared@example.org");
    expect(name()).toHaveValue("Shared");
    rerender(bell(" a+bug@example.org ", " Ada Lovelace "));
    expect(email()).toHaveValue(" a+bug@example.org ");
    expect(name()).toHaveValue(" Ada Lovelace ");
    expect(await submit(calls)).toMatchObject({
      reporterEmail: "a+bug@example.org",
      reporterName: "Ada Lovelace",
    });
  });

  it("omits cleared and whitespace-only contacts even after defaults change", async () => {
    const { update, calls } = setup();
    update("ada@example.org", "Ada");
    change(email(), "");
    change(name(), "   ");
    update("bea@example.org", "Bea");
    const payload = await submit(calls);
    expect(payload).not.toHaveProperty("reporterEmail");
    expect(payload).not.toHaveProperty("reporterName");
  });

  it.each([
    "user@localhost",
    ".test@example.org",
    "user@host..com",
    "a b@example.org",
    "Ada <ada@example.org>",
    "a@@example.org",
    "a@.example",
    "a@example.",
    "\u0085@example.com",
    "a@example.\u0085",
    "é".repeat(155) + "@example.org",
  ])("submits without malformed email %s", async (invalid) => {
    const { update, calls } = setup();
    update(invalid, "Ada");
    const payload = await submit(calls);
    expect(payload).not.toHaveProperty("reporterEmail");
    expect(payload.reporterName).toBe("Ada");
  });

  it.each([
    ["Ada\nLovelace", "Ada Lovelace"],
    ["Ada\r\nLovelace", "Ada Lovelace"],
    ["Ada\u0000Lovelace", "AdaLovelace"],
  ])("shows and sends the single-line version of %j", async (raw, expected) => {
    const { update, calls } = setup();
    update(undefined, raw);
    expect(name()).toHaveValue(expected);
    expect((await submit(calls)).reporterName).toBe(expected);
  });

  it("strips control characters from edited names", async () => {
    const { calls } = setup();
    change(name(), "Ada\u0000Lovelace");
    expect((await submit(calls)).reporterName).toBe("AdaLovelace");
  });

  it.each(["e", "Al"])(
    "keeps short names like %s and partial matches intact",
    async (short) => {
      const { update, calls } = setup(
        () =>
          "e Al MaxListeners _Max Max2 [redacted] MAX ADA@EXAMPLE.ORG Xada@example.org",
      );
      update("ada@example.org", short);
      change(name(), "Max");
      const payload = await submit(calls);
      expect(payload.content).toContain(
        "e Al MaxListeners _Max Max2 [redacted] [redacted] [redacted] Xada@example.org",
      );
    },
  );

  it("preserves existing and newly inserted redaction markers", async () => {
    const { update, calls } = setup(() => "[redacted] ada@example.org");
    update("ada@example.org", "redacted");
    expect((await submit(calls)).content).toContain("[redacted] [redacted]");
  });

  it("matches longer contacts first", async () => {
    const { update, calls } = setup(
      () => "Max Person MAX max+bug@example.org maxXbug@example.org",
    );
    update("max+bug@example.org", "Max");
    change(name(), "Max Person");
    expect((await submit(calls)).content).toContain(
      "[redacted] [redacted] [redacted] maxXbug@example.org",
    );
  });

  it("keeps typed and default contacts out of storage, metadata and diagnostics", async () => {
    const { fetchImpl, calls } = fixture();
    const writes = vi.spyOn(localStorage, "setItem");
    const contacts = [
      "host@example.org",
      "Host Person",
      "typed@example.org",
      "Typed Person",
    ];
    const diagnostics = vi.fn(() => "Build 42\n" + contacts.join("\n"));
    render(
      <GlinkProvider
        intakeKey={intakeKey}
        fetchImpl={fetchImpl}
        pollIntervalMs={0}
      >
        <GlinkReportDialog
          open
          onOpenChange={vi.fn()}
          defaultReporterEmail={contacts[0]}
          defaultReporterName={contacts[1]}
          diagnosticsProvider={diagnostics}
          defaultIncludeDiagnostics
        />
      </GlinkProvider>,
    );
    change(email(), " typed@example.org ");
    change(name(), " Typed Person ");
    const payload = await submit(calls);
    expect(payload.reporterEmail).toBe("typed@example.org");
    expect(payload.reporterName).toBe("Typed Person");
    expect(diagnostics).toHaveBeenCalledWith();
    expect(payload.content).toContain("Build 42");
    expect(writes).toHaveBeenCalled();
    for (const contact of contacts) {
      expect(JSON.stringify(writes.mock.calls)).not.toContain(contact);
      expect(JSON.stringify([payload.content, payload.meta])).not.toContain(
        contact,
      );
    }
  });
});

describe("Direct mode", () => {
  it.each(["current", "initial", "downgrade", "upgrade"] as const)(
    "shows newer channel releases under an unread badge when the %s digest is empty",
    async (direction) => {
      const paths: string[] = [];
      const fetchImpl: typeof fetch = async (input) => {
        const url = new URL(String(input));
        paths.push(
          url.pathname.slice("/api/intake/v1".length) +
            "?" +
            url.searchParams.get("channel") +
            "/" +
            url.searchParams.get("app"),
        );
        if (url.pathname.endsWith("/status"))
          return Response.json({
            checkedAt: "2026-03-01T00:00:00Z",
            unreadChangelogs: 1,
            unreadReplies: 0,
          });
        if (url.pathname.endsWith("/digest"))
          return Response.json({
            direction,
            releaseCount: 0,
            releases: [],
            groups,
          });
        return Response.json({
          changelogs: [
            {
              id: "later",
              title: "Available in v3",
              version: "3.0.0",
              publishedAt: "2026-03-02T00:00:00Z",
              changes: [],
              entries: [],
              url: "https://glink.so/releases/3",
            },
          ],
        });
      };
      render(
        <GlinkProvider
          intakeKey={intakeKey}
          fetchImpl={fetchImpl}
          pollIntervalMs={0}
          currentVersion="2.0.0"
          appSlug="mac"
          channel="desktop.Next_1"
        >
          <GlinkNotificationBell defaultOpen />
        </GlinkProvider>,
      );
      expect(await screen.findByText("Available in v3")).toBeInTheDocument();
      expect(screen.getByText("1 unread")).toBeInTheDocument();
      expect(screen.queryByText("You’re up to date.")).toBeNull();
      expect(paths).toEqual([
        "/status?desktop.Next_1/mac",
        "/changelogs/digest?desktop.Next_1/mac",
        "/changelogs?desktop.Next_1/mac",
      ]);
    },
  );

  it("captures an upgrade even when the previous build never opened the bell or polled", async () => {
    const { calls, fetchImpl } = fixture();
    const first = render(
      <GlinkProvider
        intakeKey={intakeKey}
        currentVersion="5"
        fetchImpl={fetchImpl}
        autoFetch={false}
      >
        <GlinkNotificationBell />
      </GlinkProvider>,
    );
    first.unmount();
    expect(calls).toHaveLength(0);
    render(
      <GlinkProvider
        intakeKey={intakeKey}
        currentVersion="15"
        fetchImpl={fetchImpl}
        pollIntervalMs={0}
      >
        <GlinkNotificationBell defaultOpen />
      </GlinkProvider>,
    );
    await screen.findByText("What's new from v5 to v15");
    const range = calls.find((c) => c.path.endsWith("/digest"))!.params;
    expect(range.get("fromVersion")).toBe("5");
    expect(range.get("toVersion")).toBe("15");
    expect(screen.getByText("Written release notes").textContent).toBe(
      "Written release notes",
    );
  });

  it.each([0, 2])(
    "preserves the digest across reload until explicit acknowledgement with %i unread",
    async (unread) => {
      const { fetchImpl: base } = fixture();
      const ranges: string[] = [];
      const fetchImpl: typeof fetch = async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/status"))
          return Response.json({
            checkedAt: report.createdAt,
            unreadChangelogs: unread,
            unreadReplies: 0,
          });
        if (url.pathname.endsWith("/digest")) {
          const from = url.searchParams.get("fromVersion")!;
          ranges.push(from);
          if (from === "15")
            return Response.json({
              direction: "current",
              releaseCount: 0,
              groups,
              releases: [],
            });
        }
        return base(input, init);
      };
      function launch(version: string, open = true) {
        return render(
          <GlinkProvider
            intakeKey={intakeKey}
            currentVersion={version}
            fetchImpl={fetchImpl}
            pollIntervalMs={0}
            autoFetch={open}
          >
            <GlinkNotificationBell defaultOpen={open} />
          </GlinkProvider>,
        );
      }
      launch("5", false).unmount();
      const upgrade = launch("15");
      await screen.findByText("Written release notes");
      upgrade.unmount();
      const reloaded = launch("15");
      await screen.findByText("Written release notes");
      expect(ranges).toEqual(["5", "5"]);
      fireEvent.click(screen.getByText(unread ? "Mark all read" : "Dismiss"));
      await screen.findByText("No updates yet.");
      reloaded.unmount();
      launch("15");
      await screen.findByText("No updates yet.");
      expect(ranges.at(-1)).toBe("15");
    },
  );

  it("stages attachments until submit, skips OTP, accepts optional email and displays a one-hour link", async () => {
    const { calls, fetchImpl } = fixture();
    const onOpenChange = vi.fn();
    const meta = { os: "Linux", _hidden: "ignored" };
    const openExternalUrl = vi.fn();
    render(
      <GlinkProvider
        intakeKey={intakeKey}
        openExternalUrl={openExternalUrl}
        fetchImpl={fetchImpl}
        pollIntervalMs={0}
      >
        <GlinkReportDialog
          open
          onOpenChange={onOpenChange}
          collectMeta={() => meta}
        />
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
    meta.os = "Changed during upload";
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
    });
    expect(payload).not.toHaveProperty("reporterEmail");
    expect(payload.meta).toEqual({ os: "Linux" });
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
      await screen.findByText("What's new from v5 to v15"),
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

describe("inline My reports", () => {
  it("clears both owner replies when opening one report and stays clear after polling", async () => {
    const first = report.createdAt;
    const second = "2026-01-13T00:00:00Z";
    const reply = (id: string, createdAt: string) => ({
      id,
      createdAt,
      text: id,
      author: { kind: "owner" },
      attachments: [],
    });
    const recent = { ...report, lastOwnerReplyAt: second, commentCount: 2 };
    const client = createIntakeAdapter({
      intakeKey,
      fetchImpl: async (input) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/reports"))
          return Response.json({ reports: [recent] });
        if (url.pathname.endsWith("/reports/r"))
          return Response.json({
            report: {
              ...recent,
              comments: [
                reply("Reproduced", "2026-01-12T00:00:00Z"),
                reply("Resolved", second),
              ],
            },
          });
        const since = url.searchParams.get("since");
        return Response.json({
          checkedAt: since ? second : first,
          unreadChangelogs: 0,
          unreadReplies: since === first ? 2 : 0,
        });
      },
    });
    const store = createGlinkStore({ client });
    await store.fetchStatus();
    await store.fetchStatus();
    const view = render(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkNotificationBell />
        <GlinkMyReports />
      </GlinkProvider>,
    );
    await screen.findByText("Flicker");
    expect(screen.getByTestId("glink-bell-badge")).toHaveTextContent("2");
    fireEvent.click(screen.getByText("Flicker"));
    await screen.findByText("Resolved");
    expect(store.getSnapshot().unreadRequestsCount).toBe(0);
    expect(screen.queryByTestId("glink-bell-badge")).toBeNull();
    fireEvent.click(screen.getByText("Back"));
    await act(async () => {
      await store.fetchStatus();
      await store.fetchRequests();
    });
    expect(store.getSnapshot().status?.unreadRequests).toBe(0);
    expect(screen.queryByTestId("glink-bell-badge")).toBeNull();
    expect(screen.queryByLabelText("New reply")).toBeNull();
    view.unmount();
    store.destroy();
  });

  it("loads the shared inbox, filters locally, paginates, drills in and syncs reads with the Bell", async () => {
    const { fetchImpl } = fixture();
    const token = "r".repeat(40);
    const storage = { get: () => token, set: vi.fn() };
    const recent = {
      ...report,
      lastOwnerReplyAt: "2026-01-12T00:00:00Z",
      category: { id: "b", name: "Bug" },
    };
    let lists = 0;
    const fetchReports: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/status"))
        return Response.json({
          checkedAt: report.createdAt,
          unreadChangelogs: 0,
          unreadReplies: 1,
        });
      if (url.pathname.endsWith("/reports")) {
        lists++;
        expect(new Headers(init?.headers).get("X-Glink-Reporter-Token")).toBe(
          token,
        );
        if (url.searchParams.get("cursor") === "p2")
          return Response.json({
            reports: [
              {
                ...report,
                id: "c",
                title: "Fixed typo",
                closed: true,
                status: "Done",
              },
            ],
          });
        return Response.json({ reports: [recent], nextCursor: "p2" });
      }
      if (url.pathname.endsWith("/reports/r"))
        return Response.json({
          report: {
            ...recent,
            comments: [
              {
                id: "reply",
                text: "Reproduced",
                author: { kind: "owner" },
                createdAt: recent.lastOwnerReplyAt,
                attachments: [],
              },
            ],
          },
        });
      return fetchImpl(input, init);
    };
    render(
      <GlinkProvider
        intakeKey={intakeKey}
        reporterTokenStorage={storage}
        fetchImpl={fetchReports}
        pollIntervalMs={0}
      >
        <GlinkNotificationBell />
        <GlinkMyReports
          extraContent={<p>Legacy reports</p>}
          footer={<p>Archive</p>}
        />
      </GlinkProvider>,
    );
    expect(screen.getByText("Loading reports…")).toBeInTheDocument();
    await screen.findByText("Flicker");
    expect(screen.getByText("Legacy reports")).toBeInTheDocument();
    expect(screen.getByText("Archive")).toBeInTheDocument();
    expect(screen.getByTestId("glink-bell-badge")).toHaveTextContent("1");
    expect(screen.getByLabelText("New reply")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Load more"));
    await screen.findByText("Fixed typo");
    const filter = (name: string) =>
      fireEvent.click(screen.getByRole("button", { name }));
    filter("Closed");
    expect(screen.queryByText("Flicker")).toBeNull();
    filter("Open");
    expect(screen.queryByText("Fixed typo")).toBeNull();
    filter("All");
    expect(screen.getByText("Fixed typo")).toBeInTheDocument();
    expect(lists).toBe(2);
    fireEvent.click(screen.getByText("Flicker"));
    await screen.findByText("Reproduced");
    await waitFor(() =>
      expect(screen.queryByTestId("glink-bell-badge")).toBeNull(),
    );
    fireEvent.click(screen.getByText("Get claim link"));
    await screen.findByText("Valid for 1 hour");
    fireEvent.click(screen.getByText("Back"));
    expect(screen.queryByLabelText("New reply")).toBeNull();
    filter("Refresh");
    await waitFor(() => expect(lists).toBe(3));
    expect(screen.queryByLabelText("New reply")).toBeNull();
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("opens the empty state CTA with contact, media, category and diagnostics overrides", async () => {
    const { fetchImpl, calls } = fixture();
    const prepareFile = vi.fn((file: File) => file);
    const inherited = vi.fn((file: File) => file);
    const fetchEmpty: typeof fetch = (input, init) =>
      String(input).endsWith("/reports") && init?.method !== "POST"
        ? Promise.resolve(Response.json({ reports: [] }))
        : fetchImpl(input, init);
    render(
      <GlinkProvider
        intakeKey={intakeKey}
        fetchImpl={fetchEmpty}
        prepareFile={inherited}
        pollIntervalMs={0}
      >
        <GlinkMyReports
          showHeader={false}
          defaultCategory="feature"
          prepareFile={prepareFile}
          maxRawFileBytes={{ image: 2 }}
          defaultReporterEmail="me@example.com"
          defaultReporterName="Kim"
          diagnosticsProvider={() => "Diagnostic sample"}
          defaultIncludeDiagnostics
          collectMeta={() => ({ os: "Mac" })}
        />
      </GlinkProvider>,
    );
    await screen.findByText("No reports yet.");
    expect(screen.queryByRole("heading")).toBeNull();
    fireEvent.click(screen.getByText("+ Report"));
    expect(screen.getByLabelText("Email (optional)")).toHaveValue(
      "me@example.com",
    );
    expect(screen.getByLabelText("Name (optional)")).toHaveValue("Kim");
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Feature" })).toHaveAttribute(
        "aria-checked",
        "true",
      ),
    );
    expect(screen.getByLabelText("Include diagnostics")).toBeChecked();
    fireEvent.change(screen.getByLabelText("Attach files"), {
      target: {
        files: [
          new File(["abc"], "big.png", { type: "image/png" }),
          new File(["a"], "ok.png", { type: "image/png" }),
        ],
      },
    });
    expect(prepareFile).toHaveBeenCalledTimes(1);
    expect(inherited).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Remove big.png"));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Issue" },
    });
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "Details" },
    });
    fireEvent.click(screen.getByText("Submit"));
    await screen.findByText("Report sent");
    const sent = JSON.parse(
      String(calls.find((c) => c.path === "/reports")!.init.body),
    );
    expect(sent).toMatchObject({
      meta: { os: "Mac" },
      reporterName: "Kim",
      reporterEmail: "me@example.com",
      attachmentIds: ["file"],
    });
    expect(sent.content).toContain("Diagnostic sample");
  });
});

it("keeps text in thread replies and accepts only pasted media", async () => {
  const { fetchImpl } = fixture();
  const prepare = vi.fn((file: File) => file);
  render(
    <GlinkProvider
      intakeKey={intakeKey}
      pollIntervalMs={0}
      fetchImpl={fetchImpl}
      prepareFile={prepare}
    >
      <GlinkMyReports />
    </GlinkProvider>,
  );
  fireEvent.click(await screen.findByText("Flicker"));
  const reply = await screen.findByPlaceholderText("Write a reply…");
  const image = new File(["x"], "shot.png", { type: "image/png" });
  const pdf = new File(["x"], "notes.pdf", { type: "application/pdf" });
  expect(
    fireEvent.paste(reply, {
      clipboardData: { files: [image], getData: () => "Keep this text" },
    }),
  ).toBe(true);
  expect(fireEvent.paste(reply, { clipboardData: { files: [pdf] } })).toBe(
    true,
  );
  expect(prepare).not.toHaveBeenCalled();
  expect(
    fireEvent.paste(reply, {
      clipboardData: { items: [], files: [pdf, image] },
    }),
  ).toBe(false);
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(prepare.mock.calls[0]![0]).toBe(image);
  expect(screen.getByText("shot.png")).toBeInTheDocument();
  expect(screen.queryByText("notes.pdf")).toBeNull();
});
