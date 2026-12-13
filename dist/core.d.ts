import { E as GlinkEmbedOptions, $ as GlinkVisibilityMode } from './client-5aTdde10.js';
export { G as GLINK_ALLOWED_IMAGE_TYPES, a as GLINK_ALLOWED_UPLOAD_TYPES, b as GLINK_ALLOWED_VIDEO_TYPES, c as GLINK_MAX_IMAGE_BYTES, d as GLINK_MAX_VIDEO_BYTES, e as GlinkAccountProfile, f as GlinkApiError, g as GlinkAttachment, h as GlinkCategory, i as GlinkChangelog, j as GlinkChangelogChange, k as GlinkChangelogEntry, l as GlinkChangelogMedia, m as GlinkChangelogsResponse, n as GlinkClaimConfirmResult, o as GlinkClaimHandoff, p as GlinkClaimPreview, q as GlinkClaimableRequest, r as GlinkClient, s as GlinkClientOptions, t as GlinkCloseReopenResponse, u as GlinkComment, v as GlinkCommentAuthor, w as GlinkCreateRequestInput, x as GlinkCreatedRequest, y as GlinkDesktopAuthConfirmInput, z as GlinkDesktopAuthSession, A as GlinkDesktopAuthStartInput, B as GlinkDesktopOAuthPollResponse, C as GlinkDesktopOAuthStartResponse, D as GlinkEmbedKind, F as GlinkEmbedTheme, H as GlinkEmbedUrlQuery, I as GlinkEmbedUrlResponse, J as GlinkListChangelogsOptions, K as GlinkOAuthPopupResult, L as GlinkOkCountResponse, M as GlinkOkResponse, N as GlinkOwnerActivityKind, O as GlinkRequestListItem, P as GlinkRequestStatusFilter, Q as GlinkRequestUnreadReason, R as GlinkRequestsResponse, S as GlinkStatus, T as GlinkThread, U as GlinkThreadEvent, V as GlinkTokenStorage, W as GlinkUploadFileOptions, X as GlinkUploadInitResponse, Y as GlinkUploadedFile, Z as GlinkVerifyConfirm, _ as GlinkVerifyStart, a0 as createGlinkClient, a1 as isGlinkImageMime, a2 as isGlinkVideoMime, a3 as validateGlinkUploadFile } from './client-5aTdde10.js';
export { G as GlinkConnectPopupOptions, a as GlinkErrorState, b as GlinkLoadingState, c as GlinkSnapshot, d as GlinkStore, e as GlinkStoreOptions, f as createGlinkStore } from './store-bGz3lItS.js';

/**
 * Strictly validates a release channel, app, username, or project slug token.
 * Must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`.
 */
declare function validateGlinkScopeToken(value: string, label: string): string;
/**
 * Strictly validates a release channel visibility mode (`"cumulative"` | `"exact"`).
 */
declare function validateGlinkVisibilityMode(value: string): GlinkVisibilityMode;
/**
 * Validates that a remote URL uses `https:` (or `http:` strictly for local dev
 * loopback hosts: localhost, 127.0.0.1, [::1]). Rejects `javascript:`, `data:`,
 * arbitrary `http:`, and malformed URLs.
 */
declare function isAllowedRemoteUrl(rawUrl: string | null | undefined): boolean;
/**
 * Validates URLs rendered in links or media (`<img>`, `<video>`, `<a>`).
 * Allows `https:`, loopback `http://localhost` / `http://127.0.0.1` / `http://[::1]`,
 * and safe same-origin relative paths starting with a single `/`.
 * Rejects protocol-relative `//`, `javascript:`, `data:`, and untrusted `http:`.
 */
declare function isSafeMediaOrLinkUrl(rawUrl: string | null | undefined): boolean;
/**
 * Builds a properly encoded Glink embed URL for widgets, request forms,
 * changelog summaries, and version-range summaries.
 */
declare function buildGlinkEmbedUrl(options: GlinkEmbedOptions): string;
/** Alias for `buildGlinkEmbedUrl`. */
declare const buildEmbedUrl: typeof buildGlinkEmbedUrl;
declare function extractOrigin(url: string): string | null;

type GlinkWidgetCrossOrigin = "" | "anonymous" | "use-credentials";
interface GlinkWidgetOptions {
    username: string;
    /** Glink project slug (`data-project`). */
    project?: string;
    /** Alias for `project`. */
    projectSlug?: string;
    /** Glink origin hosting `/widget.js`. @default "https://glink.so" */
    baseUrl?: string;
    /**
     * Allow loading `widget.js` from an arbitrary `https://` origin outside the
     * default allowlist (`glink.so`, `*.glink.so`, and loopback dev hosts
     * `127.0.0.1` / `localhost` / `[::1]`).
     * @default false
     */
    allowCustomOrigin?: boolean;
    /** Optional Subresource Integrity (SRI) hash passed to `<script integrity="...">`. */
    integrity?: string;
    /** Optional CORS setting passed to `<script crossorigin="...">`. */
    crossOrigin?: GlinkWidgetCrossOrigin;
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
interface GlinkMountWidgetOptions extends GlinkWidgetOptions {
    /** Target container where the `<script>` tag will be appended (defaults to `document.body ?? document.head`). */
    target?: HTMLElement | null;
    /** Optional custom Document instance (for tests or iframes). */
    document?: Document;
}
interface GlinkMountedWidget {
    readonly script: HTMLScriptElement;
    readonly src: string;
    unmount(): void;
}
/**
 * Builds an HTML `<script>` tag targeting `https://glink.so/widget.js`
 * with strictly validated `data-username`, `data-project`, `data-channel`,
 * `data-app`, `data-mode`, `data-switcher`, `data-theme`, and `data-mount` attributes.
 */
declare function buildWidgetScriptTag(options: GlinkWidgetOptions): string;
/**
 * Dynamically mounts Glink's `/widget.js` script tag into the DOM with
 * validated `data-*` attributes and returns a handle to cleanly unmount it.
 */
declare function mountGlinkWidget(options: GlinkMountWidgetOptions): GlinkMountedWidget;

export { GlinkEmbedOptions, type GlinkMountWidgetOptions, type GlinkMountedWidget, GlinkVisibilityMode, type GlinkWidgetCrossOrigin, type GlinkWidgetOptions, buildEmbedUrl, buildGlinkEmbedUrl, buildWidgetScriptTag, extractOrigin, isAllowedRemoteUrl, isSafeMediaOrLinkUrl, mountGlinkWidget, validateGlinkScopeToken, validateGlinkVisibilityMode };
