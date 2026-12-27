import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createGlinkStore,
  GlinkAttachmentPicker,
  GlinkProvider,
  GlinkReportDialog,
  GLINK_PREPARE_FILE_EXTRA_ACCEPT,
  type GlinkPrepareFile,
  type GlinkPrepareFileContext,
} from "../../index.js";
import { compressImage } from "../image-compress.js";

const MiB = 1024 ** 2;
const intakeKey = "gl_intake_" + "b".repeat(64);
const fetchImpl = async () => Response.json({ categories: [] });
const file = (name = "shot.png", type = "image/png", size = 42) =>
  Object.defineProperty(new File(["x"], name, { type }), "size", {
    value: size,
  });
const attach = (...files: File[]) =>
  fireEvent.change(screen.getByLabelText("Attach files"), {
    target: { files },
  });
const submit = () => screen.getByRole("button", { name: "Submit" });

function setup(prepareFile?: GlinkPrepareFile) {
  function dialog(open: boolean) {
    return (
      <GlinkProvider
        autoFetch={false}
        fetchImpl={fetchImpl}
        intakeKey={intakeKey}
        prepareFile={prepareFile}
      >
        <GlinkReportDialog open={open} onOpenChange={vi.fn()} />
      </GlinkProvider>
    );
  }
  const view = render(dialog(true));
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Crash" },
  });
  fireEvent.change(screen.getByLabelText("Description"), {
    target: { value: "On start" },
  });
  return {
    close: () => view.rerender(dialog(false)),
    reopen: () => view.rerender(dialog(true)),
    unmount: view.unmount,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("report attachments", () => {
  it.each([
    [{ image: 512 * 1024 }, "512 KiB img / 500 MiB vid"],
    [{ video: 300 * MiB }, "50 MiB img / 300 MiB vid"],
    [{ image: 1.5 * MiB + 1, video: 800 }, "1.5 MiB img / 800 bytes vid"],
  ] as const)("shows standalone raw limits %o", (maxRawFileBytes, hint) => {
    render(
      <GlinkAttachmentPicker
        uploads={[]}
        onAddFiles={vi.fn()}
        onRemove={vi.fn()}
        prepareFile={(input) => input}
        maxRawFileBytes={maxRawFileBytes}
      />,
    );
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it("uses the same provider and dialog overrides for hints and validation", async () => {
    const prepare = vi.fn<GlinkPrepareFile>((input) => input);
    render(
      <GlinkProvider
        autoFetch={false}
        fetchImpl={fetchImpl}
        intakeKey={intakeKey}
        prepareFile={prepare}
        maxRawFileBytes={{ image: MiB / 2, video: 300 * MiB }}
      >
        <GlinkReportDialog
          open
          onOpenChange={vi.fn()}
          maxRawFileBytes={{ video: 1.5 * MiB + 1 }}
        />
      </GlinkProvider>,
    );
    expect(
      await screen.findByText("5 files · 512 KiB img / 1.5 MiB vid"),
    ).toBeInTheDocument();
    attach(
      file("large.png", "image/png", MiB / 2 + 1),
      file("large.mp4", "video/mp4", 1.5 * MiB + 2),
      file("exact.mp4", "video/mp4", 1.5 * MiB + 1),
    );
    expect(screen.getByText(/up to 512 KiB before/)).toBeInTheDocument();
    expect(screen.getByText(/up to 1.5 MiB before/)).toBeInTheDocument();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare.mock.calls[0]![0].name).toBe("exact.mp4");
  });

  it.each(["video/quicktime", ""])(
    "prepares a 200 MiB MOV (%s) before validation, clamps progress and stages the 4 MiB MP4",
    async (type) => {
      let context!: GlinkPrepareFileContext;
      let finish!: (file: File) => void;
      setup((_, ctx) => {
        context = ctx;
        return new Promise<File>((resolve) => {
          finish = resolve;
        });
      });
      const picker = screen.getByLabelText("Attach files") as HTMLInputElement;
      expect(picker.accept.split(",")).toEqual(
        expect.arrayContaining([...GLINK_PREPARE_FILE_EXTRA_ACCEPT]),
      );
      expect(
        screen.getByText("5 files · 50 MiB img / 500 MiB vid"),
      ).toBeInTheDocument();
      attach(file("demo.MOV", type, 200 * MiB));
      expect(context).toMatchObject({ maxBytes: 25 * MiB, intake: true });
      expect(context.allowedMimeTypes).not.toContain("video/quicktime");
      expect(screen.getByText("Compressing...")).toBeInTheDocument();
      expect(submit()).toBeDisabled();
      for (const [value, expected] of [
        [-1, "0"],
        [0.42, "42"],
        [4, "100"],
      ] as const) {
        act(() => context.onProgress(value));
        expect(screen.getByRole("progressbar")).toHaveAttribute(
          "aria-valuenow",
          expected,
        );
      }
      await act(async () => finish(file("demo.mp4", "video/mp4", 4 * MiB)));
      expect(screen.getByText("demo.mp4")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(submit()).toBeEnabled();
    },
  );

  it("uses the external limit, skips Canvas for custom hooks, and waits for upload", async () => {
    const decode = vi.fn();
    vi.stubGlobal("createImageBitmap", decode);
    const store = createGlinkStore({ fetchImpl });
    let resolve!: () => void;
    const upload = vi.spyOn(store.client, "uploadFile").mockImplementation(
      (output) =>
        new Promise((done) => {
          resolve = () =>
            done({
              imageId: "id",
              publicUrl: "",
              fileName: output.name,
              fileType: output.type,
            });
        }),
    );
    const prepare = vi.fn<GlinkPrepareFile>((input) =>
      input.type ? input : file("clip.mp4", "video/mp4"),
    );
    render(
      <GlinkProvider store={store} autoFetch={false}>
        <GlinkReportDialog open onOpenChange={vi.fn()} prepareFile={prepare} />
      </GlinkProvider>,
    );
    expect(screen.getByText("50 MiB img / 500 MiB vid")).toBeInTheDocument();
    attach(file());
    expect(prepare.mock.calls[0]![1].maxBytes).toBe(10 * MiB);
    expect(decode).not.toHaveBeenCalled();
    await act(async () => resolve());
    attach(file("clip.mov", "", 200 * MiB));
    expect(prepare.mock.calls[1]![1]).toMatchObject({
      intake: false,
      maxBytes: 100 * MiB,
    });
    expect(upload.mock.calls[1]![0].name).toBe("clip.mp4");
    expect(screen.getByRole("button", { name: "Uploading…" })).toBeDisabled();
    await act(async () => resolve());
  });

  it("uses Canvas without a hook, tries smaller encodings and preserves fitting GIFs", async () => {
    const close = vi.fn();
    const decode = vi
      .fn()
      .mockResolvedValue({ width: 5000, height: 3000, close });
    vi.stubGlobal("createImageBitmap", decode);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    const encode = vi
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation(function (
        this: HTMLCanvasElement,
        done,
        type,
        quality,
      ) {
        done(
          this.width === 2048 && quality === 0.72
            ? new Blob(["small"], { type })
            : null,
        );
      });
    setup();
    expect(
      screen.getByLabelText("Attach files").getAttribute("accept"),
    ).not.toContain("quicktime");
    attach(
      file("big.png", "image/png", 12 * MiB),
      file("animation.gif", "image/gif"),
    );
    await screen.findByText("big.webp");
    expect(encode.mock.calls[0]![1]).toBe("image/png");
    expect(drawImage.mock.calls.map((call) => call[3])).toEqual([3072, 2048]);
    expect(screen.getByText("animation.gif")).toBeInTheDocument();
    expect(decode).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalled();
  });

  it("passes through if Canvas is unavailable", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    const image = file();
    expect(
      await compressImage(image, {
        maxBytes: MiB,
        allowedMimeTypes: [],
        signal: new AbortController().signal,
        intake: true,
        onProgress: vi.fn(),
      }),
    ).toBe(image);
  });

  it.each(["remove", "close", "unmount"])(
    "aborts on %s and ignores late resolutions",
    async (action) => {
      let context!: GlinkPrepareFileContext;
      let finish!: (file: File) => void;
      const view = setup((_, ctx) => {
        context = ctx;
        return new Promise<File>((resolve) => {
          finish = resolve;
        });
      });
      attach(file());
      if (action === "remove")
        fireEvent.click(screen.getByLabelText("Remove shot.png"));
      if (action === "close") {
        view.close();
        view.reopen();
      }
      if (action === "unmount") view.unmount();
      expect(context.signal.aborted).toBe(true);
      await act(async () => {
        context.onProgress(0.9);
        finish(file("late.png"));
      });
      expect(screen.queryByText("late.png")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("silently cancels AbortError on remove and close", async () => {
    const view = setup(
      (_, { signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () =>
            reject(new DOMException("Cancelled", "AbortError")),
          );
        }),
    );
    attach(file());
    fireEvent.click(screen.getByLabelText("Remove shot.png"));
    attach(file());
    view.close();
    view.reopen();
    await act(async () => {});
    expect(screen.queryByText("shot.png")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reports per-file errors, enforces raw ceilings before preparation and validates output", async () => {
    const prepare = vi.fn<GlinkPrepareFile>(async (input) => {
      if (input.name === "bad.heic") throw new Error("Cannot decode HEIC");
      if (input.name === "cancel.png")
        throw new DOMException("Cancelled", "AbortError");
      return input;
    });
    setup(prepare);
    attach(
      file("bad.heic", ""),
      file("raw.mov", "video/quicktime"),
      file("huge.mkv", "", 501 * MiB),
      file("large.mp4", "video/mp4", 26 * MiB),
      file("cancel.png"),
    );
    await screen.findByText("Cannot decode HEIC");
    expect(prepare).toHaveBeenCalledTimes(4);
    expect(prepare.mock.calls[0]![1].maxBytes).toBe(10 * MiB);
    expect(screen.getByText(/Choose PNG/)).toBeInTheDocument();
    expect(screen.getByText(/500 MiB before/)).toBeInTheDocument();
    expect(screen.getByText(/exceeds 25 MiB/)).toBeInTheDocument();
    expect(screen.queryByText("cancel.png")).toBeNull();
    attach(file(), file());
    expect(screen.getByText("Choose up to 5 files.")).toBeInTheDocument();
  });

  it("focuses Title once, handles nested drag events, drop and paste without consuming text", async () => {
    const prepare = vi.fn<GlinkPrepareFile>((input) => input);
    setup(prepare);
    const title = screen.getByLabelText("Title");
    expect(title).toHaveFocus();
    const dialog = screen.getByRole("dialog");
    const email = screen.getByLabelText("Email (optional)");
    email.focus();
    const dataTransfer = { types: ["Files"], files: [file()] };
    fireEvent.dragEnter(dialog, { dataTransfer });
    fireEvent.dragEnter(title, { dataTransfer });
    fireEvent.dragLeave(dialog, { dataTransfer });
    expect(
      screen.getByText("Drop images or videos to attach"),
    ).toBeInTheDocument();
    expect(fireEvent.dragOver(title, { dataTransfer })).toBe(false);
    fireEvent.drop(title, { dataTransfer });
    expect(screen.queryByText("Drop images or videos to attach")).toBeNull();
    fireEvent.drop(screen.getByText(/Drop or paste/), { dataTransfer });
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(
      fireEvent.paste(email, {
        clipboardData: { items: [], files: [file("paste.webm", "video/webm")] },
      }),
    ).toBe(false);
    expect(screen.getByText("paste.webm")).toBeInTheDocument();
    expect(
      fireEvent.paste(title, {
        clipboardData: { items: [{ kind: "string" }] },
      }),
    ).toBe(true);
    await waitFor(() => expect(email).toHaveFocus());
  });
});

describe("clipboard content", () => {
  it.each(["Title", "Description", "Email (optional)"])(
    "preserves mixed text and image paste in %s",
    async (label) => {
      const prepare = vi.fn<GlinkPrepareFile>((input) => input);
      setup(prepare);
      const input = await screen.findByLabelText(label);
      const image = file();
      const clipboardData = {
        getData: (type: string) => (type === "text/plain" ? "pasted text" : ""),
        items: [{ kind: "file", getAsFile: () => image }],
        files: [image],
      };
      expect(fireEvent.paste(input, { clipboardData })).toBe(true);
      expect(prepare).not.toHaveBeenCalled();
      expect(screen.queryByText(image.name)).toBeNull();
    },
  );

  it("ignores PDF paste and attaches only media from a mixed file list", async () => {
    setup();
    const dialog = await screen.findByRole("dialog");
    const pdf = file("notes.pdf", "application/pdf");
    expect(fireEvent.paste(dialog, { clipboardData: { files: [pdf] } })).toBe(
      true,
    );
    expect(
      fireEvent.paste(dialog, {
        clipboardData: { files: [pdf, file("demo.MP4", "", 15 * MiB)] },
      }),
    ).toBe(false);
    expect(screen.getByText("demo.MP4")).toBeInTheDocument();
    expect(screen.queryByText("notes.pdf")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

it.each([
  { intake: true, custom: undefined, expected: 25 },
  { intake: false, custom: undefined, expected: 100 },
  { intake: true, custom: 500, expected: 25 },
  { intake: false, custom: 500, expected: 100 },
  { intake: true, custom: 10, expected: 10 },
  { intake: false, custom: 10, expected: 10 },
])(
  "shows and enforces $expected MiB without a hook (Intake $intake, custom $custom)",
  async ({ intake, custom, expected }) => {
    await act(async () => {
      render(
        <GlinkProvider
          autoFetch={false}
          fetchImpl={fetchImpl}
          intakeKey={intake ? intakeKey : undefined}
          maxRawFileBytes={
            custom === undefined ? undefined : { video: custom * MiB }
          }
        >
          <GlinkReportDialog open onOpenChange={vi.fn()} />
        </GlinkProvider>,
      );
    });
    expect(
      screen.getByText(
        `${intake ? "5 files · " : ""}50 MiB img / ${expected} MiB vid`,
      ),
    ).toBeInTheDocument();
    attach(file("large.mp4", "video/mp4", 600 * MiB));
    expect(screen.getByRole("alert")).toHaveTextContent(
      `Video exceeds ${expected} MiB limit.`,
    );
  },
);

it("shows Waiting only until the next video starts compressing", async () => {
  let finish!: () => void;
  setup(
    (input) =>
      new Promise<File>((resolve) => {
        finish = () => resolve(input);
      }),
  );
  const chip = (name: string) =>
    within(screen.getByTitle(name).closest<HTMLElement>(".glink-upload-chip")!);
  attach(file("first.mp4", "video/mp4"));
  expect(screen.queryByText("Waiting...")).toBeNull();
  expect(screen.getByText("Compressing...")).toBeInTheDocument();
  attach(file("second.mp4", "video/mp4"));
  expect(chip("first.mp4").getByText("Compressing...")).toBeInTheDocument();
  expect(chip("second.mp4").getByText("Waiting...")).toBeInTheDocument();
  expect(
    chip("second.mp4").getByRole("progressbar", { name: "Waiting" }),
  ).not.toHaveAttribute("aria-valuenow");
  expect(submit()).toBeDisabled();
  await act(async () => finish());
  expect(screen.queryByText("Waiting...")).toBeNull();
  expect(chip("first.mp4").queryByRole("progressbar")).toBeNull();
  expect(chip("second.mp4").getByText("Compressing...")).toBeInTheDocument();
  expect(
    screen.getByRole("progressbar", { name: "Compressing" }),
  ).toBeVisible();
  expect(submit()).toBeDisabled();
  await act(async () => finish());
  expect(submit()).toBeEnabled();
});

it("removing a waiting video leaves the active encoder and queue order intact", async () => {
  let finish!: () => void;
  const prepare = vi.fn<GlinkPrepareFile>(
    (input) =>
      new Promise<File>((resolve) => {
        finish = () => resolve(input);
      }),
  );
  setup(prepare);
  attach(...["a.mp4", "b.mp4", "c.mp4"].map((name) => file(name, "video/mp4")));
  expect(screen.getAllByText("Waiting...")).toHaveLength(2);
  await act(async () => {
    fireEvent.click(screen.getByLabelText("Remove b.mp4"));
  });
  expect(screen.queryByText("b.mp4")).toBeNull();
  expect(screen.getByText("Waiting...")).toBeInTheDocument();
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(prepare.mock.calls[0]![1].signal.aborted).toBe(false);
  await act(async () => finish());
  expect(prepare.mock.calls.map(([input]) => input.name)).toEqual([
    "a.mp4",
    "c.mp4",
  ]);
  expect(screen.queryByText("Waiting...")).toBeNull();
  await act(async () => finish());
  expect(submit()).toBeEnabled();
});

it("serializes video preparation across selections, skips removals and continues after errors", async () => {
  const finish: Array<() => void> = [];
  const started: string[] = [];
  const prepare: GlinkPrepareFile = (input) => {
    if (input.type === "image/png") return input;
    started.push(input.name);
    return new Promise((resolve, reject) => {
      finish.push(() => {
        if (input.name === "1.mov") reject(new Error("Encoding failed"));
        else resolve(file(input.name + ".mp4", "video/mp4"));
      });
    });
  };
  setup(prepare);
  attach(file("1.mov", ""), file("2.webm", "video/webm"), file("3.mkv", ""));
  attach(file("4.mov", "video/quicktime"), file());
  expect(started).toEqual(["1.mov"]);
  expect(screen.getByText("shot.png")).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Remove 3.mkv"));
  await act(async () => finish.shift()!());
  expect(started).toEqual(["1.mov", "2.webm"]);
  expect(screen.getByText("Encoding failed")).toBeInTheDocument();
  await act(async () => finish.shift()!());
  expect(started).toEqual(["1.mov", "2.webm", "4.mov"]);
  expect(submit()).toBeDisabled();
  await act(async () => finish.shift()!());
  expect(submit()).toBeEnabled();
});

it("excludes HEIC and HEIF from the extra picker formats", () => {
  expect(GLINK_PREPARE_FILE_EXTRA_ACCEPT).not.toContain("image/heic");
  expect(GLINK_PREPARE_FILE_EXTRA_ACCEPT).not.toContain(".heic");
  expect(GLINK_PREPARE_FILE_EXTRA_ACCEPT).not.toContain("image/heif");
  expect(GLINK_PREPARE_FILE_EXTRA_ACCEPT).not.toContain(".heif");
  expect(GLINK_PREPARE_FILE_EXTRA_ACCEPT).toEqual(
    expect.arrayContaining([
      "video/quicktime",
      ".mov",
      ".m4v",
      ".mkv",
      "image/tiff",
      ".tif",
      ".tiff",
      "image/bmp",
      ".bmp",
    ]),
  );
});

it("releases the video queue when a removed encoder ignores abort forever", async () => {
  const prepare = vi.fn<GlinkPrepareFile>((input) =>
    input.name === "stuck.mov"
      ? new Promise<File>(() => {})
      : file("ready.mp4", "video/mp4"),
  );
  setup(prepare);
  attach(file("stuck.mov", ""), file("next.mov", ""));
  expect(prepare).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByLabelText("Remove stuck.mov"));
  await screen.findByText("ready.mp4");
  expect(prepare.mock.calls[0]![1].signal.aborted).toBe(true);
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(submit()).toBeEnabled();
  expect(screen.queryByRole("alert")).toBeNull();
});
