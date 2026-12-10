import {
  isAllowedRemoteUrl,
  validateGlinkScopeToken,
  validateGlinkVisibilityMode,
} from "./embed.js";
import { GlinkApiError, type GlinkVisibilityMode } from "./types.js";

const DEFAULT_WIDGET_BASE_URL = "https://glink.so";
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

export interface GlinkWidgetOptions {
  username: string;
  /** Glink project slug (`data-project`). */
  project?: string;
  /** Alias for `project`. */
  projectSlug?: string;
  /** Glink origin hosting `/widget.js`. @default "https://glink.so" */
  baseUrl?: string;
  /** Optional release channel slug (`data-channel`). */
  channel?: string;
  /** Optional product/app slug scope (`data-app`). */
  app?: string;
  /** Optional release channel visibility mode (`data-mode`). */
  mode?: GlinkVisibilityMode;
  /** Optional channel switcher toggle (`data-switcher`). */
  switcher?: boolean;
  /** Optional explicit widget theme (`data-theme`). */
  theme?: "light" | "dark";
  /** Optional CSS selector to mount inline (`data-mount`). */
  mountSelector?: string;
  /** Sets the `async` attribute on the `<script>` tag. @default true */
  async?: boolean;
  /** Sets the `defer` attribute on the `<script>` tag. @default false */
  defer?: boolean;
}

export interface GlinkMountWidgetOptions extends GlinkWidgetOptions {
  /** Target container where the `<script>` tag will be appended (defaults to `document.body ?? document.head`). */
  target?: HTMLElement | null;
  /** Optional custom Document instance (for tests or iframes). */
  document?: Document;
}

export interface GlinkMountedWidget {
  readonly script: HTMLScriptElement;
  readonly src: string;
  unmount(): void;
}

interface ResolvedWidgetScriptAttrs {
  src: string;
  async: boolean;
  defer: boolean;
  dataAttributes: Array<[string, string]>;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function resolveWidgetAttrs(
  options: GlinkWidgetOptions,
): ResolvedWidgetScriptAttrs {
  const rawBaseUrl = (options.baseUrl ?? DEFAULT_WIDGET_BASE_URL).replace(
    /\/+$/,
    "",
  );
  if (!isAllowedRemoteUrl(rawBaseUrl)) {
    throw new GlinkApiError(
      `Invalid Glink widget baseUrl "${rawBaseUrl}". Only https:// (or localhost http://) URLs are allowed.`,
      400,
      "INVALID_BASE_URL",
    );
  }

  const username = validateGlinkScopeToken(options.username, "username");
  const rawProject = options.project ?? options.projectSlug ?? "";
  const project = validateGlinkScopeToken(rawProject, "project");

  const dataAttributes: Array<[string, string]> = [
    ["data-username", username],
    ["data-project", project],
  ];

  if (options.channel !== undefined && options.channel.trim() !== "") {
    dataAttributes.push([
      "data-channel",
      validateGlinkScopeToken(options.channel, "channel"),
    ]);
  }
  if (options.app !== undefined && options.app.trim() !== "") {
    dataAttributes.push(["data-app", validateGlinkScopeToken(options.app, "app")]);
  }
  if (options.mode !== undefined) {
    dataAttributes.push(["data-mode", validateGlinkVisibilityMode(options.mode)]);
  }
  if (options.switcher !== undefined) {
    dataAttributes.push([
      "data-switcher",
      options.switcher ? "true" : "false",
    ]);
  }
  if (options.theme !== undefined) {
    const normalizedTheme = options.theme.trim().toLowerCase();
    if (normalizedTheme !== "light" && normalizedTheme !== "dark") {
      throw new GlinkApiError(
        `Invalid Glink widget theme "${options.theme}". Expected "light" or "dark".`,
        400,
        "INVALID_THEME",
      );
    }
    dataAttributes.push(["data-theme", normalizedTheme]);
  }
  if (options.mountSelector !== undefined) {
    const selector = options.mountSelector.trim();
    if (selector) {
      if (selector.length > 256 || CONTROL_CHAR_RE.test(selector)) {
        throw new GlinkApiError(
          "Invalid Glink widget mountSelector.",
          400,
          "INVALID_MOUNT_SELECTOR",
        );
      }
      dataAttributes.push(["data-mount", selector]);
    }
  }

  return {
    src: `${rawBaseUrl}/widget.js`,
    async: options.async ?? true,
    defer: options.defer ?? false,
    dataAttributes,
  };
}

/**
 * Builds an HTML `<script>` tag targeting `https://glink.so/widget.js`
 * with strictly validated `data-username`, `data-project`, `data-channel`,
 * `data-app`, `data-mode`, `data-switcher`, `data-theme`, and `data-mount` attributes.
 */
export function buildWidgetScriptTag(options: GlinkWidgetOptions): string {
  const resolved = resolveWidgetAttrs(options);
  const attrs: string[] = [`src="${escapeHtmlAttr(resolved.src)}"`];
  for (const [name, value] of resolved.dataAttributes) {
    attrs.push(`${name}="${escapeHtmlAttr(value)}"`);
  }
  if (resolved.async) {
    attrs.push("async");
  }
  if (resolved.defer) {
    attrs.push("defer");
  }
  return `<script ${attrs.join(" ")}></script>`;
}

/**
 * Dynamically mounts Glink's `/widget.js` script tag into the DOM with
 * validated `data-*` attributes and returns a handle to cleanly unmount it.
 */
export function mountGlinkWidget(
  options: GlinkMountWidgetOptions,
): GlinkMountedWidget {
  const doc =
    options.document ??
    (typeof document !== "undefined" ? document : undefined);
  if (!doc) {
    throw new GlinkApiError(
      "Cannot mount Glink widget without a DOM document.",
      0,
      "NO_DOCUMENT",
    );
  }

  const resolved = resolveWidgetAttrs(options);
  const script = doc.createElement("script");
  script.src = resolved.src;
  script.async = resolved.async;
  script.defer = resolved.defer;
  for (const [name, value] of resolved.dataAttributes) {
    script.setAttribute(name, value);
  }

  const container = options.target ?? doc.body ?? doc.head ?? doc.documentElement;
  if (!container) {
    throw new GlinkApiError(
      "Cannot mount Glink widget: target container not found.",
      0,
      "NO_MOUNT_TARGET",
    );
  }
  container.appendChild(script);

  return {
    script,
    src: resolved.src,
    unmount() {
      script.remove();
    },
  };
}
