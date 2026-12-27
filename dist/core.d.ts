import { K as GlinkEmbedKind, M as GlinkEmbedPrefill, L as GlinkEmbedOptions, ab as GlinkVisibilityMode, ad as IntakeChallenge } from './client-B5DhwOb1.js';
export { G as GLINK_ALLOWED_IMAGE_TYPES, a as GLINK_ALLOWED_UPLOAD_TYPES, b as GLINK_ALLOWED_VIDEO_TYPES, c as GLINK_DEFAULT_MAX_RAW_IMAGE_BYTES, d as GLINK_DEFAULT_MAX_RAW_VIDEO_BYTES, e as GLINK_INTAKE_MAX_BYTES, f as GLINK_INTAKE_MAX_FILES, g as GLINK_INTAKE_MAX_IMAGE_BYTES, h as GLINK_INTAKE_MAX_VIDEO_BYTES, i as GLINK_MAX_IMAGE_BYTES, j as GLINK_MAX_VIDEO_BYTES, k as GlinkAccountProfile, l as GlinkApiError, m as GlinkAttachment, n as GlinkCategory, o as GlinkChangelog, p as GlinkChangelogChange, q as GlinkChangelogEntry, r as GlinkChangelogMedia, s as GlinkChangelogsResponse, t as GlinkClaimConfirmResult, u as GlinkClaimHandoff, v as GlinkClaimPreview, w as GlinkClaimableRequest, x as GlinkClient, y as GlinkClientOptions, z as GlinkCloseReopenResponse, A as GlinkComment, B as GlinkCommentAuthor, C as GlinkCreateRequestInput, D as GlinkCreatedRequest, E as GlinkDesktopAuthConfirmInput, F as GlinkDesktopAuthSession, H as GlinkDesktopAuthStartInput, I as GlinkDesktopOAuthPollResponse, J as GlinkDesktopOAuthStartResponse, N as GlinkEmbedTheme, O as GlinkEmbedUrlQuery, P as GlinkEmbedUrlResponse, Q as GlinkIntakeClient, R as GlinkIntakeOptions, S as GlinkListChangelogsOptions, T as GlinkOAuthPopupResult, U as GlinkOkCountResponse, V as GlinkOkResponse, W as GlinkOwnerActivityKind, X as GlinkPrepareFile, Y as GlinkPrepareFileContext, Z as GlinkRawFileLimits, _ as GlinkRequestListItem, $ as GlinkRequestStatusFilter, a0 as GlinkRequestUnreadReason, a1 as GlinkRequestsResponse, a2 as GlinkStatus, a3 as GlinkThread, a4 as GlinkThreadEvent, a5 as GlinkTokenStorage, a6 as GlinkUploadFileOptions, a7 as GlinkUploadInitResponse, a8 as GlinkUploadedFile, a9 as GlinkVerifyConfirm, aa as GlinkVerifyStart, ac as IntakeAttachment, ae as IntakeChangelog, af as IntakeChannel, ag as IntakeClaimLink, ah as IntakeComment, ai as IntakeDigest, aj as IntakeDigestChange, ak as IntakeNewReport, al as IntakeReport, am as IntakeStatus, an as IntakeTokenStore, ao as createGlinkClient, ap as createGlinkIntakeClient, aq as isGlinkImageMime, ar as isGlinkVideoMime, as as validateGlinkUploadFile } from './client-B5DhwOb1.js';
export { G as GlinkConnectPopupOptions, a as GlinkErrorState, b as GlinkLoadingState, c as GlinkSnapshot, d as GlinkStore, e as GlinkStoreOptions, f as createGlinkStore } from './store-D-NtMeEk.js';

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
/** True for embed kinds that render the public request form (`create-request`, `bug`, `feedback`). */
declare function isGlinkRequestFormKind(kind: GlinkEmbedKind): boolean;
/**
 * Writes request form prefill values onto `params` (trimmed, length-capped,
 * empty values skipped). `kind: "bug"` defaults `category` to `"bug"`.
 */
declare function applyGlinkEmbedPrefill(params: URLSearchParams, kind: GlinkEmbedKind, prefill: GlinkEmbedPrefill | null | undefined): void;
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

type Challenge = Pick<IntakeChallenge, "difficultyBits" | "nonce"> & Partial<IntakeChallenge>;
/** Intake v1 checks the decimal solution, including zero, against the server nonce. */
declare function solveGlinkPow(challenge: Challenge, signal?: AbortSignal): Promise<string>;

export { GlinkEmbedKind, GlinkEmbedOptions, GlinkEmbedPrefill, type GlinkMountWidgetOptions, type GlinkMountedWidget, GlinkVisibilityMode, type GlinkWidgetCrossOrigin, type GlinkWidgetOptions, IntakeChallenge, applyGlinkEmbedPrefill, buildEmbedUrl, buildGlinkEmbedUrl, buildWidgetScriptTag, extractOrigin, isAllowedRemoteUrl, isGlinkRequestFormKind, isSafeMediaOrLinkUrl, mountGlinkWidget, solveGlinkPow, validateGlinkScopeToken, validateGlinkVisibilityMode };
