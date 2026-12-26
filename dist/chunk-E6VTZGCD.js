import {
  GlinkApiError,
  isAllowedRemoteUrl,
  validateGlinkScopeToken,
  validateGlinkVisibilityMode
} from "./chunk-QKUN5YQ7.js";

// src/core/widget.ts
var DEFAULT_WIDGET_BASE_URL = "https://glink.so";
var CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
var LOOPBACK_HOSTS = /* @__PURE__ */ new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
var VALID_CROSS_ORIGIN = /* @__PURE__ */ new Set(["", "anonymous", "use-credentials"]);
function isDefaultAllowedWidgetOrigin(url) {
  const host = url.hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host)) {
    return true;
  }
  if (url.protocol !== "https:") {
    return false;
  }
  if (host === "glink.so") {
    return true;
  }
  return host.endsWith(".glink.so") && host.length > ".glink.so".length && !host.startsWith(".");
}
function escapeHtmlAttr(value) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function resolveWidgetAttrs(options) {
  const rawBaseUrl = (options.baseUrl ?? DEFAULT_WIDGET_BASE_URL).replace(
    /\/+$/,
    ""
  );
  if (!isAllowedRemoteUrl(rawBaseUrl)) {
    throw new GlinkApiError(
      `Invalid Glink widget baseUrl "${rawBaseUrl}". Only https:// (or localhost http://) URLs are allowed.`,
      400,
      "INVALID_BASE_URL"
    );
  }
  const parsedBaseUrl = new URL(rawBaseUrl);
  if (!options.allowCustomOrigin && !isDefaultAllowedWidgetOrigin(parsedBaseUrl)) {
    throw new GlinkApiError(
      `Disallowed Glink widget baseUrl origin "${parsedBaseUrl.origin}". Only glink.so, *.glink.so, and loopback hosts are allowed by default; pass allowCustomOrigin: true to opt into custom origins.`,
      400,
      "DISALLOWED_WIDGET_ORIGIN"
    );
  }
  let integrity;
  if (options.integrity !== void 0) {
    const trimmedIntegrity = options.integrity.trim();
    if (trimmedIntegrity) {
      if (trimmedIntegrity.length > 512 || CONTROL_CHAR_RE.test(trimmedIntegrity)) {
        throw new GlinkApiError(
          "Invalid Glink widget integrity attribute.",
          400,
          "INVALID_INTEGRITY"
        );
      }
      integrity = trimmedIntegrity;
    }
  }
  let crossOrigin;
  if (options.crossOrigin !== void 0) {
    if (!VALID_CROSS_ORIGIN.has(options.crossOrigin)) {
      throw new GlinkApiError(
        `Invalid Glink widget crossOrigin "${String(options.crossOrigin)}". Expected "", "anonymous", or "use-credentials".`,
        400,
        "INVALID_CROSS_ORIGIN"
      );
    }
    crossOrigin = options.crossOrigin;
  }
  const username = validateGlinkScopeToken(options.username, "username");
  const rawProject = options.project ?? options.projectSlug ?? "";
  const project = validateGlinkScopeToken(rawProject, "project");
  const dataAttributes = [
    ["data-username", username],
    ["data-project", project]
  ];
  if (options.channel !== void 0 && options.channel.trim() !== "") {
    dataAttributes.push([
      "data-channel",
      validateGlinkScopeToken(options.channel, "channel")
    ]);
  }
  if (options.app !== void 0 && options.app.trim() !== "") {
    dataAttributes.push(["data-app", validateGlinkScopeToken(options.app, "app")]);
  }
  if (options.mode !== void 0) {
    dataAttributes.push(["data-mode", validateGlinkVisibilityMode(options.mode)]);
  }
  if (options.switcher !== void 0) {
    dataAttributes.push([
      "data-switcher",
      options.switcher ? "true" : "false"
    ]);
  }
  if (options.theme !== void 0) {
    const normalizedTheme = options.theme.trim().toLowerCase();
    if (normalizedTheme !== "light" && normalizedTheme !== "dark") {
      throw new GlinkApiError(
        `Invalid Glink widget theme "${options.theme}". Expected "light" or "dark".`,
        400,
        "INVALID_THEME"
      );
    }
    dataAttributes.push(["data-theme", normalizedTheme]);
  }
  if (options.mountSelector !== void 0) {
    const selector = options.mountSelector.trim();
    if (selector) {
      if (selector.length > 256 || CONTROL_CHAR_RE.test(selector)) {
        throw new GlinkApiError(
          "Invalid Glink widget mountSelector.",
          400,
          "INVALID_MOUNT_SELECTOR"
        );
      }
      dataAttributes.push(["data-mount", selector]);
    }
  }
  return {
    src: `${rawBaseUrl}/widget.js`,
    async: options.async ?? true,
    defer: options.defer ?? false,
    integrity,
    crossOrigin,
    dataAttributes
  };
}
function buildWidgetScriptTag(options) {
  const resolved = resolveWidgetAttrs(options);
  const attrs = [`src="${escapeHtmlAttr(resolved.src)}"`];
  if (resolved.integrity !== void 0) {
    attrs.push(`integrity="${escapeHtmlAttr(resolved.integrity)}"`);
  }
  if (resolved.crossOrigin !== void 0) {
    attrs.push(`crossorigin="${escapeHtmlAttr(resolved.crossOrigin)}"`);
  }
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
function mountGlinkWidget(options) {
  const doc = options.document ?? (typeof document !== "undefined" ? document : void 0);
  if (!doc) {
    throw new GlinkApiError(
      "Cannot mount Glink widget without a DOM document.",
      0,
      "NO_DOCUMENT"
    );
  }
  const resolved = resolveWidgetAttrs(options);
  const script = doc.createElement("script");
  script.src = resolved.src;
  script.async = resolved.async;
  script.defer = resolved.defer;
  if (resolved.integrity !== void 0) {
    script.setAttribute("integrity", resolved.integrity);
  }
  if (resolved.crossOrigin !== void 0) {
    script.setAttribute("crossorigin", resolved.crossOrigin);
  }
  for (const [name, value] of resolved.dataAttributes) {
    script.setAttribute(name, value);
  }
  const container = options.target ?? doc.body ?? doc.head ?? doc.documentElement;
  if (!container) {
    throw new GlinkApiError(
      "Cannot mount Glink widget: target container not found.",
      0,
      "NO_MOUNT_TARGET"
    );
  }
  container.appendChild(script);
  return {
    script,
    src: resolved.src,
    unmount() {
      script.remove();
    }
  };
}

export {
  buildWidgetScriptTag,
  mountGlinkWidget
};
//# sourceMappingURL=chunk-E6VTZGCD.js.map