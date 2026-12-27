import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  buildGlinkEmbedUrl,
  GlinkBugReporter,
  type GlinkPrepareFile,
  GlinkEmbed,
} from "../../index.js";

const EMBED_ORIGIN = "https://glink.so";

function postFromIframe(
  iframe: HTMLIFrameElement,
  data: unknown,
  origin = EMBED_ORIGIN,
) {
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        origin,
        data,
        source: iframe.contentWindow,
      }),
    );
  });
}

describe("buildGlinkEmbedUrl request form kinds", () => {
  it("maps bug and feedback to the create-request embed path", () => {
    expect(
      buildGlinkEmbedUrl({ username: "kitze", projectSlug: "sizzy", kind: "bug" }),
    ).toBe("https://glink.so/kitze/sizzy/create-request/embed?category=bug");
    expect(
      buildGlinkEmbedUrl({
        username: "kitze",
        projectSlug: "sizzy",
        kind: "feedback",
      }),
    ).toBe("https://glink.so/kitze/sizzy/create-request/embed");
  });

  it("keeps create-request output unchanged without prefill", () => {
    expect(
      buildGlinkEmbedUrl({
        username: "kitze",
        projectSlug: "sizzy",
        kind: "create-request",
        theme: "dark",
      }),
    ).toBe("https://glink.so/kitze/sizzy/create-request/embed?theme=dark");
  });

  it("encodes prefill values, skips blanks, and caps lengths", () => {
    const url = new URL(
      buildGlinkEmbedUrl({
        baseUrl: "https://glink.example.com/",
        username: "kitze",
        projectSlug: "sizzy",
        kind: "bug",
        theme: "light",
        prefill: {
          title: "  Crash & burn?  ",
          description: "Line 1\nLine 2 #hash &x=1",
          category: "Feature Request",
          env: "Chrome 131 / macOS",
          guestEmail: "a+b@example.com",
        },
      }),
    );
    expect(url.origin).toBe("https://glink.example.com");
    expect(url.pathname).toBe("/kitze/sizzy/create-request/embed");
    expect(url.hash).toBe("");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      theme: "light",
      title: "Crash & burn?",
      description: "Line 1\nLine 2 #hash &x=1",
      category: "Feature Request",
      env: "Chrome 131 / macOS",
      guestEmail: "a+b@example.com",
    });
    expect(url.search).toContain("guestEmail=a%2Bb%40example.com");
    expect(url.search).toContain("title=Crash+%26+burn%3F");

    const capped = new URL(
      buildGlinkEmbedUrl({
        username: "kitze",
        projectSlug: "sizzy",
        kind: "feedback",
        prefill: { title: "x".repeat(500), description: "   ", env: "" },
      }),
    );
    expect(capped.searchParams.get("title")).toHaveLength(200);
    expect(capped.searchParams.has("description")).toBe(false);
    expect(capped.searchParams.has("env")).toBe(false);
    expect(capped.searchParams.has("category")).toBe(false);
  });

  it("ignores prefill on non-form kinds and rejects unsafe base URLs", () => {
    expect(
      buildGlinkEmbedUrl({
        username: "kitze",
        projectSlug: "sizzy",
        kind: "widget",
        prefill: { title: "nope" },
      }),
    ).toBe("https://glink.so/kitze/sizzy/widget");
    expect(() =>
      buildGlinkEmbedUrl({
        baseUrl: "javascript:alert(1)",
        username: "kitze",
        projectSlug: "sizzy",
        kind: "bug",
      }),
    ).toThrow(/Invalid Glink embed baseUrl/);
  });
});

describe('<GlinkEmbed kind="bug" />', () => {
  it("builds the URL and grants allow-same-origin only for bug/feedback cross-origin embeds", () => {
    render(
      <GlinkEmbed
        kind="bug"
        username="kitze"
        projectSlug="sizzy"
        theme="dark"
        title="Bug form"
        prefill={{ title: "Broken", env: "v1.2.3" }}
      />,
    );
    const iframe = screen.getByTitle("Bug form") as HTMLIFrameElement;
    expect(iframe.src).toBe(
      "https://glink.so/kitze/sizzy/create-request/embed?theme=dark&title=Broken&env=v1.2.3&category=bug",
    );
    expect(iframe.getAttribute("sandbox")).toBe(
      "allow-scripts allow-forms allow-popups allow-same-origin",
    );
    expect(iframe.getAttribute("referrerpolicy")).toBe("no-referrer");
  });

  it("keeps the isolated sandbox when the embed shares the host origin", () => {
    render(
      <GlinkEmbed
        kind="bug"
        username="kitze"
        projectSlug="sizzy"
        baseUrl={window.location.origin}
      />,
    );
    expect(screen.getByTitle("Glink bug").getAttribute("sandbox")).toBe(
      "allow-scripts allow-forms allow-popups",
    );
  });

  it("leaves create-request sandbox and explicit sandbox untouched", () => {
    render(
      <>
        <GlinkEmbed kind="create-request" username="kitze" projectSlug="sizzy" />
        <GlinkEmbed
          kind="feedback"
          username="kitze"
          projectSlug="sizzy"
          sandbox="allow-scripts"
        />
      </>,
    );
    expect(
      screen.getByTitle("Glink create-request").getAttribute("sandbox"),
    ).toBe("allow-scripts allow-forms allow-popups");
    expect(screen.getByTitle("Glink feedback").getAttribute("sandbox")).toBe(
      "allow-scripts",
    );
  });

  it("fires onCreated only for origin- and source-verified glink:request-created", () => {
    const onCreated = vi.fn();
    render(
      <GlinkEmbed
        kind="bug"
        username="kitze"
        projectSlug="sizzy"
        autoResize={false}
        onCreated={onCreated}
      />,
    );
    const iframe = screen.getByTitle("Glink bug") as HTMLIFrameElement;
    const ok = { type: "glink:request-created", requestId: "req_1" };

    // Wrong origin
    postFromIframe(iframe, ok, "https://evil.example");
    // Opaque (sandboxed) origin
    postFromIframe(iframe, ok, "null");
    // Lookalike origin
    postFromIframe(iframe, ok, "https://glink.so.evil.example");
    // Right origin, wrong source window
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: EMBED_ORIGIN,
          data: ok,
          source: window,
        }),
      );
    });
    // Right origin + source, wrong shapes
    postFromIframe(iframe, { type: "request-created", requestId: "req_1" });
    postFromIframe(iframe, { type: "glink:request-created" });
    postFromIframe(iframe, { type: "glink:request-created", requestId: 42 });
    postFromIframe(iframe, { type: "glink:request-created", requestId: "  " });
    postFromIframe(iframe, "glink:request-created");
    expect(onCreated).not.toHaveBeenCalled();

    postFromIframe(iframe, ok);
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onCreated).toHaveBeenCalledWith("req_1");
  });

  it("does not fire onCreated on non-form kinds", () => {
    const onCreated = vi.fn();
    render(
      <GlinkEmbed
        kind="widget"
        username="kitze"
        projectSlug="sizzy"
        onCreated={onCreated}
      />,
    );
    postFromIframe(screen.getByTitle("Glink widget") as HTMLIFrameElement, {
      type: "glink:request-created",
      requestId: "req_1",
    });
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe("<GlinkBugReporter />", () => {
  it("renders without a provider and opens/closes via trigger, close button, Escape and backdrop", () => {
    const onOpenChange = vi.fn();
    render(
      <GlinkBugReporter
        username="kitze"
        projectSlug="sizzy"
        onOpenChange={onOpenChange}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Report bug" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Report bug" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect((screen.getByTitle("Report bug") as HTMLIFrameElement).src).toBe(
      "https://glink.so/kitze/sizzy/create-request/embed?category=bug",
    );

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(trigger);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("dialog").parentElement!);
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("passes prefill, theme, baseUrl and kind to the embed", () => {
    render(
      <GlinkBugReporter
        username="kitze"
        projectSlug="sizzy"
        baseUrl="https://feedback.example.com"
        kind="feedback"
        theme="dark"
        defaultOpen
        prefill={{
          title: "Idea",
          description: "More cowbell",
          category: "feature",
          env: "web",
          guestEmail: "me@example.com",
        }}
      />,
    );
    expect(screen.getByRole("button", { name: "Send feedback" })).toBeInTheDocument();
    const overlay = screen.getByRole("dialog").parentElement!;
    expect(overlay).toHaveAttribute("data-glink-theme", "dark");
    expect(overlay.parentElement).toBe(document.body);
    const url = new URL(
      (screen.getByTitle("Send feedback") as HTMLIFrameElement).src,
    );
    expect(url.origin + url.pathname).toBe(
      "https://feedback.example.com/kitze/sizzy/create-request/embed",
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      theme: "dark",
      title: "Idea",
      description: "More cowbell",
      category: "feature",
      env: "web",
      guestEmail: "me@example.com",
    });
  });

  it("omits theme from the embed URL in auto mode", () => {
    render(<GlinkBugReporter username="kitze" projectSlug="sizzy" defaultOpen />);
    expect(screen.getByRole("dialog").parentElement).toHaveAttribute(
      "data-glink-theme",
      "auto",
    );
    expect(
      new URL(
        (screen.getByTitle("Report bug") as HTMLIFrameElement).src,
      ).searchParams.has("theme"),
    ).toBe(false);
  });

  it("supports a custom trigger and controlled open state", () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <GlinkBugReporter
        username="kitze"
        projectSlug="sizzy"
        open={false}
        onOpenChange={onOpenChange}
        trigger={({ open }, props) => (
          <button {...props} data-open={open}>
            Found a bug?
          </button>
        )}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Found a bug?" });
    fireEvent.click(trigger);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(
      <GlinkBugReporter
        username="kitze"
        projectSlug="sizzy"
        open
        onOpenChange={onOpenChange}
        trigger={({ open }, props) => (
          <button {...props} data-open={open}>
            Found a bug?
          </button>
        )}
      />,
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(trigger).toHaveAttribute("data-open", "true");
  });

  it("calls onCreated for verified messages only and honors closeOnCreated", () => {
    const onCreated = vi.fn();
    render(
      <GlinkBugReporter
        username="kitze"
        projectSlug="sizzy"
        defaultOpen
        closeOnCreated
        onCreated={onCreated}
      />,
    );
    const iframe = screen.getByTitle("Report bug") as HTMLIFrameElement;
    const data = { type: "glink:request-created", requestId: "req_9" };

    postFromIframe(iframe, data, "https://evil.example");
    expect(onCreated).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    postFromIframe(iframe, data);
    expect(onCreated).toHaveBeenCalledWith("req_9");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows an error instead of an iframe for an unsafe baseUrl", () => {
    const onError = vi.fn();
    render(
      <GlinkBugReporter
        username="kitze"
        projectSlug="sizzy"
        baseUrl="http://evil.example"
        defaultOpen
        onError={onError}
      />,
    );
    expect(document.querySelector("iframe")).toBeNull();
    expect(screen.getByText(/Invalid Glink embed baseUrl/)).toBeInTheDocument();
    expect(onError).toHaveBeenCalled();
  });
});

it("only prepares media requested by the pinned public form and cancels on close", async () => {
  const prepareFile = vi.fn<GlinkPrepareFile>((file, context) => {
    context.onProgress(2);
    return file;
  });
  const view = render(
    <GlinkBugReporter
      defaultOpen
      username="kitze"
      projectSlug="demo"
      prepareFile={prepareFile}
    />,
  );
  const iframe = (await screen.findByTitle("Report bug")) as HTMLIFrameElement;
  const post = vi
    .spyOn(iframe.contentWindow!, "postMessage")
    .mockImplementation(() => {});
  const file = new File(["x"], "demo.mp4", { type: "video/mp4" });
  const data = { type: "glink:prepare-file", id: "a", file };
  postFromIframe(iframe, data, "https://other.invalid");
  window.dispatchEvent(
    new MessageEvent("message", { origin: EMBED_ORIGIN, data, source: window }),
  );
  expect(prepareFile).not.toHaveBeenCalled();
  await act(async () => postFromIframe(iframe, data));
  expect(post).toHaveBeenCalledWith(
    { type: "glink:file-progress", id: "a", progress: 1 },
    EMBED_ORIGIN,
  );
  expect(post).toHaveBeenCalledWith(
    { type: "glink:file-prepared", id: "a", file },
    EMBED_ORIGIN,
  );
  prepareFile.mockImplementation(() => new Promise(() => {}));
  postFromIframe(iframe, data);
  view.unmount();
  expect(prepareFile.mock.calls[1]![1].signal.aborted).toBe(true);
});

it("keeps iframe preparation across inline callback changes and responds to AbortError", async () => {
  let finish!: () => void;
  let signal!: AbortSignal;
  const first: GlinkPrepareFile = (input, context) => {
    signal = context.signal;
    return new Promise((resolve) => {
      finish = () => resolve(input);
    });
  };
  const reporter = (prepare: GlinkPrepareFile) => (
    <GlinkBugReporter
      defaultOpen
      username="kitze"
      projectSlug="demo"
      prepareFile={(file, context) => prepare(file, context)}
      maxRawFileBytes={{ video: 1024 }}
    />
  );
  const view = render(reporter(first));
  const iframe = (await screen.findByTitle("Report bug")) as HTMLIFrameElement;
  const post = vi
    .spyOn(iframe.contentWindow!, "postMessage")
    .mockImplementation(() => {});
  const file = new File(["x"], "demo.mp4", { type: "video/mp4" });
  postFromIframe(iframe, { type: "glink:prepare-file", id: "a", file });
  view.rerender(
    reporter(async () => {
      throw new DOMException("Cancelled", "AbortError");
    }),
  );
  expect(signal.aborted).toBe(false);
  await act(async () => finish());
  expect(post).toHaveBeenCalledWith(
    { type: "glink:file-prepared", id: "a", file },
    EMBED_ORIGIN,
  );
  await act(async () =>
    postFromIframe(iframe, { type: "glink:prepare-file", id: "b", file }),
  );
  expect(post).toHaveBeenCalledWith(
    { type: "glink:file-error", id: "b", error: "Cancelled." },
    EMBED_ORIGIN,
  );
});
