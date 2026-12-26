import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GlinkNotificationBell,
  GlinkProvider,
  GlinkUpdates,
  type GlinkChangelog,
  type GlinkRequestListItem,
  type GlinkStatus,
} from "../../index.js";
import { formatChangeTag } from "../utils.js";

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
    ],
    ...overrides,
  };
}

const sampleChangelogs: GlinkChangelog[] = [
  {
    id: "chg_1",
    title: "v2.5 - Faster Search",
    slug: "v2-5",
    version: "2.5.0",
    publishedAt: "2026-12-13T12:00:00Z",
    url: "https://glink.so/kitze/tinkerer/changelog/v2-5",
    changes: [
      { id: "c1", title: "Instant command search", tag: "Feature" },
      { id: "c2", title: "Fixed duplicate results", tag: "BugFix" },
    ],
    entries: [{ id: "e1", content: "Search index rebuilt." }],
    seen: false,
    seenAt: null,
    read: false,
    readAt: null,
  },
];

const sampleRequests: GlinkRequestListItem[] = [
  {
    id: "req_1",
    title: "Dark mode contrast tweak",
    contentPreview: "Sidebar border is faint.",
    createdAt: "2026-12-12T10:00:00Z",
    updatedAt: "2026-12-13T11:00:00Z",
    closed: false,
    public: false,
    statusLabel: "Planned",
    statusColor: "#3b82f6",
    category: { id: "cat_feat", name: "Feature" },
    commentCount: 1,
    lastCommentAt: "2026-12-13T11:00:00Z",
    lastCommentByOwner: true,
    lastStatusChangeAt: null,
    lastOwnerActivityAt: "2026-12-13T11:00:00Z",
    lastOwnerActivityKind: "owner_reply",
    claimed: false,
    seen: false,
    seenAt: null,
    read: false,
    readAt: null,
    unread: true,
    unreadReason: "owner_reply",
  },
];

function makeFetch(
  statusOverrides: Partial<GlinkStatus> = {},
  onCall?: (url: string, method: string) => void,
): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    onCall?.(url, method);

    if (url === "/api/glink/status?channel=stable") {
      return jsonResponse(makeStatus(statusOverrides));
    }
    if (url === "/api/glink/changelogs?channel=stable") {
      return jsonResponse({
        changelogs: sampleChangelogs,
        unseenCount: statusOverrides.unseenChangelogs ?? 2,
        unreadCount: statusOverrides.unreadChangelogs ?? 2,
      });
    }
    if (url === "/api/glink/requests") {
      return jsonResponse({
        requests: sampleRequests,
        unreadCount: statusOverrides.unreadRequests ?? 1,
      });
    }
    return jsonResponse({ ok: true });
  };
}

const originalInnerWidth = window.innerWidth;
const originalInnerHeight = window.innerHeight;

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: originalInnerWidth,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    writable: true,
    value: originalInnerHeight,
  });
});

describe("Changelog change tags", () => {
  it.each([
    ["BugFix", "Bug fix"],
    ["bugfix", "Bug fix"],
    ["bug_fix", "Bug fix"],
    ["bug-fix", "Bug fix"],
    [" BUG FIX ", "Bug fix"],
    ["Feature", "Feature"],
    ["Improvement", "Improvement"],
    ["  API_Update  ", "API_Update"],
    ["   ", ""],
  ])("formats '%s' as '%s'", (tag, label) => {
    expect(formatChangeTag(tag)).toBe(label);
  });

  it("renders sentence case in the change pill", async () => {
    render(
      <GlinkProvider fetchImpl={makeFetch()} pollIntervalMs={0}>
        <GlinkNotificationBell defaultOpen />
      </GlinkProvider>,
    );
    expect(await screen.findByText("Bug fix")).toHaveClass("glink-pill");
    expect(screen.queryByText("BugFix")).toBeNull();
    expect(screen.getByText("Feature")).toHaveClass("glink-pill");
  });
});

describe("Inline bell positioning", () => {
  it.each(["left", "right"] as const)(
    "clamps %s alignment on mobile and restores the desktop anchor on resize",
    async (align) => {
      window.innerWidth = 390;
      let anchorLeft = 301;
      let width = 366;
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
        function (this: HTMLElement) {
          if (this.classList.contains("glink-bell-root")) {
            return new DOMRect(anchorLeft, 24, 34, 34);
          }
          return new DOMRect(0, 0, width, 240);
        },
      );
      render(
        <GlinkProvider fetchImpl={makeFetch()} pollIntervalMs={0}>
          <GlinkNotificationBell align={align} defaultOpen />
        </GlinkProvider>,
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Updates and feedback",
      });
      expect(dialog).toHaveClass(`glink-popover-${align}`);
      expect(dialog.style.getPropertyValue("--glink-popover-max-width")).toBe("366px");
      function popoverLeft() {
        const inset = parseFloat(
          dialog.style.getPropertyValue("--glink-popover-inset"),
        );
        return align === "left"
          ? anchorLeft + inset
          : anchorLeft + 34 - width - inset;
      }

      expect(popoverLeft()).toBe(12);
      for (const position of [0, 178, 356]) {
        anchorLeft = position;
        fireEvent.scroll(window);
        expect(popoverLeft()).toBeGreaterThanOrEqual(8);
        expect(popoverLeft() + width).toBeLessThanOrEqual(382);
      }

      width = 400;
      window.innerWidth = 480;
      anchorLeft = 446;
      fireEvent.resize(window);
      expect(popoverLeft()).toBe(68);

      window.innerWidth = 1440;
      anchorLeft = 700;
      fireEvent.resize(window);
      expect(popoverLeft()).toBe(align === "left" ? 700 : 334);
    },
  );
});

describe("<GlinkUpdates /> (v0.2.4)", () => {
  it("renders MegaphoneIcon by default, labeled trigger with inline dot, and descriptive unread aria-label", async () => {
    render(
      <GlinkProvider fetchImpl={makeFetch()} pollIntervalMs={0}>
        <GlinkUpdates label="What's new" />
      </GlinkProvider>,
    );

    const trigger = await screen.findByRole("button", {
      name: "Updates & feedback, 2 unread updates, 1 unread request",
    });
    expect(trigger).toHaveClass("glink-updates-trigger");
    expect(trigger).toHaveClass("glink-updates-trigger-labeled");
    expect(trigger).toHaveTextContent("What's new");

    // MegaphoneIcon SVG path is rendered (not BellIcon)
    const svgPath = trigger.querySelector("svg path")?.getAttribute("d");
    expect(svgPath).toBe("m3 11 18-5v12L3 14v-3z");

    // Inline right-aligned dot (not corner badge, not count pill)
    const dot = screen.getByTestId("glink-updates-dot");
    expect(dot).toHaveClass("glink-updates-dot");
    expect(dot).not.toHaveClass("glink-updates-dot-corner");
    expect(screen.queryByTestId("glink-bell-badge")).toBeNull();
  });

  it("supports badge='none', badge='count', and custom icon override", async () => {
    const { rerender } = render(
      <GlinkProvider
        fetchImpl={makeFetch({
          unreadChangelogs: 1,
          unreadRequests: 0,
          totalUnread: 1,
        })}
        pollIntervalMs={0}
      >
        <GlinkUpdates
          badge="none"
          icon={<span data-testid="custom-icon">*</span>}
        />
      </GlinkProvider>,
    );

    const trigger = await screen.findByRole("button", {
      name: "Updates & feedback, 1 unread update",
    });
    expect(screen.getByTestId("custom-icon")).toBeInTheDocument();
    expect(screen.queryByTestId("glink-updates-dot")).toBeNull();
    expect(screen.queryByTestId("glink-bell-badge")).toBeNull();

    rerender(
      <GlinkProvider
        fetchImpl={makeFetch({
          unreadChangelogs: 1,
          unreadRequests: 0,
          totalUnread: 1,
        })}
        pollIntervalMs={0}
      >
        <GlinkUpdates label="Updates" badge="count" />
      </GlinkProvider>,
    );

    const countBadge = await screen.findByTestId("glink-bell-badge");
    expect(countBadge).toHaveClass("glink-updates-count");
    expect(countBadge).toHaveTextContent("1");
    expect(trigger).toBeTruthy();
  });

  it("supports renderTrigger with live unread state and triggerProps", async () => {
    render(
      <GlinkProvider fetchImpl={makeFetch()} pollIntervalMs={0}>
        <GlinkUpdates
          renderTrigger={(state, triggerProps) => (
            <button
              {...triggerProps}
              data-testid="custom-sidebar-row"
              data-open={String(state.open)}
              data-unread={String(state.totalUnread)}
            >
              Product updates {state.hasUnread ? "(new)" : ""}
            </button>
          )}
        />
      </GlinkProvider>,
    );

    const customBtn = await screen.findByTestId("custom-sidebar-row");
    await waitFor(() => {
      expect(customBtn).toHaveAttribute("data-unread", "3");
    });
    expect(customBtn).toHaveAttribute("data-open", "false");
    expect(customBtn).toHaveAttribute(
      "aria-label",
      "Updates & feedback, 2 unread updates, 1 unread request",
    );

    fireEvent.click(customBtn);
    await waitFor(() => {
      expect(customBtn).toHaveAttribute("data-open", "true");
    });
    expect(
      screen.getByRole("dialog", { name: "Updates & feedback" }),
    ).toBeInTheDocument();
  });

  it("smart-selects 'My requests' tab on open when unreadRequests > 0 and uses clearer copy", async () => {
    const calls: string[] = [];
    render(
      <GlinkProvider
        fetchImpl={makeFetch({}, (url) => calls.push(url))}
        pollIntervalMs={0}
      >
        <GlinkUpdates />
      </GlinkProvider>,
    );

    const trigger = await screen.findByRole("button", {
      name: /Updates & feedback, 2 unread updates, 1 unread request/i,
    });
    fireEvent.click(trigger);

    const requestsTab = await screen.findByRole("tab", {
      name: /My requests/i,
    });
    expect(requestsTab).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("button", { name: /Send feedback/i }),
    ).toBeInTheDocument();

    // Loads requests first and does not mark changelogs seen while on requests tab
    await screen.findByText("Dark mode contrast tweak");
    expect(calls).not.toContain("/api/glink/changelogs/seen");
  });

  it("defaults to 'What's new' when unreadRequests === 0 and respects explicit defaultTab", async () => {
    const { unmount } = render(
      <GlinkProvider
        fetchImpl={makeFetch({
          unreadChangelogs: 2,
          unreadRequests: 0,
          totalUnread: 2,
        })}
        pollIntervalMs={0}
      >
        <GlinkUpdates />
      </GlinkProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: /Updates & feedback, 2 unread updates/i,
      }),
    );
    expect(screen.getByRole("tab", { name: /What's new/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await screen.findByText("v2.5 - Faster Search");
    unmount();

    // Explicit defaultTab="changelogs" overrides smart tab even when unreadRequests > 0
    render(
      <GlinkProvider fetchImpl={makeFetch()} pollIntervalMs={0}>
        <GlinkUpdates defaultTab="changelogs" />
      </GlinkProvider>,
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: /Updates & feedback, 2 unread updates, 1 unread request/i,
      }),
    );
    expect(screen.getByRole("tab", { name: /What's new/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await screen.findByText("v2.5 - Faster Search");
  });

  it("portals popover to document.body, clamps fixed coordinates, and keeps open on inside clicks while closing on outside clicks", async () => {
    const { container } = render(
      <div>
        <div data-testid="outside-area">Outside</div>
        <div style={{ overflow: "hidden" }}>
          <GlinkProvider fetchImpl={makeFetch()} pollIntervalMs={0}>
            <GlinkUpdates label="Updates" placement="right-end" />
          </GlinkProvider>
        </div>
      </div>,
    );

    const trigger = await screen.findByRole("button", {
      name: /Updates & feedback/i,
    });
    fireEvent.click(trigger);

    const dialog = await screen.findByRole("dialog", {
      name: "Updates & feedback",
    });

    // Portaled outside the local React container into document.body
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
    expect(dialog).toHaveClass("glink-popover-portaled");
    expect(dialog).toHaveAttribute("data-glink-placement", "right-end");

    // Coordinates are clamped >= collisionPadding (16px)
    const topPx = Number.parseInt(dialog.style.top, 10);
    const leftPx = Number.parseInt(dialog.style.left, 10);
    expect(topPx).toBeGreaterThanOrEqual(16);
    expect(leftPx).toBeGreaterThanOrEqual(16);

    // Clicking inside the portaled popover (mousedown + click) must NOT close it!
    const whatsNewTab = screen.getByRole("tab", { name: /What's new/i });
    fireEvent.mouseDown(whatsNewTab);
    fireEvent.click(whatsNewTab);
    expect(
      screen.getByRole("dialog", { name: "Updates & feedback" }),
    ).toBeInTheDocument();
    await screen.findByText("v2.5 - Faster Search");

    // Clicking "Send feedback" opens the report dialog and clicking inside it keeps both open
    fireEvent.click(screen.getByRole("button", { name: /Send feedback/i }));
    const reportDialog = await screen.findByRole("dialog", {
      name: /New report/i,
    });
    fireEvent.mouseDown(reportDialog);
    expect(
      screen.getByRole("dialog", { name: /New report/i }),
    ).toBeInTheDocument();

    // Close report dialog via Escape, then outside click closes popover
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /New report/i })).toBeNull();
    });

    fireEvent.mouseDown(screen.getByTestId("outside-area"));
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Updates & feedback" }),
      ).toBeNull();
    });
  });

  it("renders a mobile bottom sheet for presentation='sheet' and auto-switches at <640px", async () => {
    const { unmount } = render(
      <GlinkProvider fetchImpl={makeFetch()} pollIntervalMs={0}>
        <GlinkUpdates presentation="sheet" />
      </GlinkProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: /Updates & feedback/i }),
    );
    const sheet = await screen.findByRole("dialog", {
      name: "Updates & feedback",
    });
    expect(sheet).toHaveClass("glink-sheet");
    expect(sheet).toHaveAttribute("data-glink-presentation", "sheet");
    expect(sheet).toHaveAttribute("aria-modal", "true");

    // Clicking inside sheet does not close it
    fireEvent.mouseDown(sheet);
    expect(
      screen.getByRole("dialog", { name: "Updates & feedback" }),
    ).toBeInTheDocument();

    // Clicking backdrop closes sheet
    fireEvent.mouseDown(screen.getByTestId("glink-sheet-backdrop"));
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Updates & feedback" }),
      ).toBeNull();
    });

    // Reopen and close via header X button
    fireEvent.click(
      screen.getByRole("button", { name: /Updates & feedback/i }),
    );
    const closeBtn = await screen.findByRole("button", { name: "Close" });
    fireEvent.click(closeBtn);
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Updates & feedback" }),
      ).toBeNull();
    });
    unmount();

    // presentation="auto" uses sheet on <640px viewport
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 390,
    });
    render(
      <GlinkProvider fetchImpl={makeFetch()} pollIntervalMs={0}>
        <GlinkUpdates presentation="auto" />
      </GlinkProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: /Updates & feedback/i }),
    );
    const autoSheet = await screen.findByRole("dialog", {
      name: "Updates & feedback",
    });
    expect(autoSheet).toHaveClass("glink-sheet");
  });

  it("keeps the count badge and inline popover on <GlinkNotificationBell />", async () => {
    const { container } = render(
      <GlinkProvider fetchImpl={makeFetch()} pollIntervalMs={0}>
        <GlinkNotificationBell />
      </GlinkProvider>,
    );

    const trigger = await screen.findByRole("button", {
      name: "Updates and feedback (3 unread)",
    });
    expect(trigger).toHaveClass("glink-bell-trigger");
    expect(screen.getByTestId("glink-bell-badge")).toHaveTextContent("3");

    // BellIcon path (not MegaphoneIcon)
    const svgPath = trigger.querySelector("svg path")?.getAttribute("d");
    expect(svgPath).toBe("M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9");

    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", {
      name: "Updates and feedback",
    });
    // Non-portaled inside local container
    expect(container.contains(dialog)).toBe(true);
    expect(dialog).toHaveClass("glink-popover-right");
    expect(screen.getByRole("tab", { name: /^My requests/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Report$/i })).toBeInTheDocument();
  });
});

it("labels the bell, keeps signed-out news clean and shows optional help with the requests empty state", async () => {
  const fetchImpl: typeof fetch = async (input) => {
    if (String(input).endsWith("/requests")) return jsonResponse({ requests: [], unreadCount: 0 });
    return makeFetch({ unreadChangelogs: 0, unreadRequests: 0, totalUnread: 0 })(input);
  };
  const {container} = render(<GlinkProvider fetchImpl={fetchImpl} pollIntervalMs={0}>
    <GlinkNotificationBell defaultOpen requestsHelpText="Private replies appear here." />
  </GlinkProvider>);
  await screen.findByText(sampleChangelogs[0]!.title);
  const title = "Updates and feedback";
  expect(screen.getByRole("button", {name: title})).toHaveAttribute("title", title);
  expect(container.querySelector(".glink-popover-footer-wrap")).toBeNull();
  expect(screen.queryByText("Private replies appear here.")).toBeNull();
  fireEvent.click(screen.getByRole("tab",{name:"My requests"}));
  expect(await screen.findByText("No requests yet. Use Report to send your first one.")).toBeInTheDocument();
  expect(screen.getByText("Private replies appear here.")).toBeInTheDocument();
  expect(screen.getByText("Link Glink account")).toBeInTheDocument();
});
