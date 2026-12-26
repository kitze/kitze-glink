import { E as GlinkEmbedKind, H as GlinkEmbedPrefill, F as GlinkEmbedOptions, a3 as GlinkVisibilityMode, a5 as IntakeChallenge } from './client-Ctx80d0J.js';
export { G as GLINK_ALLOWED_IMAGE_TYPES, a as GLINK_ALLOWED_UPLOAD_TYPES, b as GLINK_ALLOWED_VIDEO_TYPES, c as GLINK_INTAKE_MAX_BYTES, d as GLINK_MAX_IMAGE_BYTES, e as GLINK_MAX_VIDEO_BYTES, f as GlinkAccountProfile, g as GlinkApiError, h as GlinkAttachment, i as GlinkCategory, j as GlinkChangelog, k as GlinkChangelogChange, l as GlinkChangelogEntry, m as GlinkChangelogMedia, n as GlinkChangelogsResponse, o as GlinkClaimConfirmResult, p as GlinkClaimHandoff, q as GlinkClaimPreview, r as GlinkClaimableRequest, s as GlinkClient, t as GlinkClientOptions, u as GlinkCloseReopenResponse, v as GlinkComment, w as GlinkCommentAuthor, x as GlinkCreateRequestInput, y as GlinkCreatedRequest, z as GlinkDesktopAuthConfirmInput, A as GlinkDesktopAuthSession, B as GlinkDesktopAuthStartInput, C as GlinkDesktopOAuthPollResponse, D as GlinkDesktopOAuthStartResponse, I as GlinkEmbedTheme, J as GlinkEmbedUrlQuery, K as GlinkEmbedUrlResponse, L as GlinkIntakeClient, M as GlinkIntakeOptions, N as GlinkListChangelogsOptions, O as GlinkOAuthPopupResult, P as GlinkOkCountResponse, Q as GlinkOkResponse, R as GlinkOwnerActivityKind, S as GlinkRequestListItem, T as GlinkRequestStatusFilter, U as GlinkRequestUnreadReason, V as GlinkRequestsResponse, W as GlinkStatus, X as GlinkThread, Y as GlinkThreadEvent, Z as GlinkTokenStorage, _ as GlinkUploadFileOptions, $ as GlinkUploadInitResponse, a0 as GlinkUploadedFile, a1 as GlinkVerifyConfirm, a2 as GlinkVerifyStart, a4 as IntakeAttachment, a6 as IntakeChangelog, a7 as IntakeChannel, a8 as IntakeClaimLink, a9 as IntakeComment, aa as IntakeDigest, ab as IntakeDigestChange, ac as IntakeNewReport, ad as IntakeReport, ae as IntakeStatus, af as IntakeTokenStore, ag as createGlinkClient, ah as createGlinkIntakeClient, ai as isGlinkImageMime, aj as isGlinkVideoMime, ak as validateGlinkUploadFile } from './client-Ctx80d0J.js';
export { G as GlinkConnectPopupOptions, a as GlinkErrorState, b as GlinkLoadingState, c as GlinkSnapshot, d as GlinkStore, e as GlinkStoreOptions, f as createGlinkStore } from './store-CS_HLSmk.js';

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
