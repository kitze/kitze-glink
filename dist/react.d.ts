import { X as GlinkPrepareFile, Z as GlinkRawFileLimits, y as GlinkClientOptions, R as GlinkIntakeOptions, x as GlinkClient, ab as GlinkVisibilityMode, k as GlinkAccountProfile, T as GlinkOAuthPopupResult, aa as GlinkVerifyStart, a9 as GlinkVerifyConfirm, E as GlinkDesktopAuthConfirmInput, F as GlinkDesktopAuthSession, u as GlinkClaimHandoff, v as GlinkClaimPreview, t as GlinkClaimConfirmResult, a2 as GlinkStatus, ai as IntakeDigest, o as GlinkChangelog, l as GlinkApiError, S as GlinkListChangelogsOptions, _ as GlinkRequestListItem, $ as GlinkRequestStatusFilter, C as GlinkCreateRequestInput, D as GlinkCreatedRequest, a3 as GlinkThread, A as GlinkComment, a8 as GlinkUploadedFile, K as GlinkEmbedKind, N as GlinkEmbedTheme, M as GlinkEmbedPrefill } from './client-Bus1Q6Yy.js';
export { Y as GlinkPrepareFileContext } from './client-Bus1Q6Yy.js';
import { d as GlinkStore, c as GlinkSnapshot, G as GlinkConnectPopupOptions } from './store-CQiPLhNM.js';
import * as react from 'react';
import { ReactNode, ButtonHTMLAttributes, Ref, ReactElement, SVGProps, CSSProperties } from 'react';

interface GlinkFileOptions {
    prepareFile?: GlinkPrepareFile;
    maxRawFileBytes?: GlinkRawFileLimits;
}
type GlinkThemeMode = "light" | "dark" | "auto";
interface GlinkReporterDefaults {
    /** Editable Intake contact fields. Ignored for BFF and desktop reports. */
    defaultReporterEmail?: string;
    defaultReporterName?: string;
}
interface GlinkProviderProps extends GlinkClientOptions, GlinkReporterDefaults, GlinkFileOptions {
    intakeKey?: string;
    baseOrigin?: string;
    appSlug?: string;
    currentVersion?: string;
    lastSeenVersion?: string;
    reporterTokenStorage?: GlinkIntakeOptions["reporterTokenStorage"];
    /** Optional external store instance (takes precedence over client/baseUrl/fetchImpl). */
    store?: GlinkStore;
    /** Optional pre-configured client instance (e.g. from `createDesktopGlinkClient`). */
    client?: GlinkClient;
    /** Explicitly enable/disable desktop mode. Auto-detected when using `createDesktopGlinkClient`. */
    desktopMode?: boolean;
    /** Optional external URL opener (e.g. Electron `shell.openExternal`). */
    openExternalUrl?: (url: string) => Promise<void> | void;
    /** Polling interval in ms. Set 0 to disable. @default 60000 */
    pollIntervalMs?: number;
    /** Refresh status on window focus / visibility change. @default true */
    refreshOnFocus?: boolean;
    /** Automatically fetch status and start polling on mount. @default true */
    autoFetch?: boolean;
    /** Default visual theme applied to Glink components. @default "auto" */
    theme?: GlinkThemeMode;
    /** Optional release channel slug scoped on changelog queries and widget embeds. */
    channel?: string;
    /** Optional product/app slug scoped on changelog queries and widget embeds. */
    app?: string;
    /** Optional release channel visibility mode (`cumulative` | `exact`). */
    visibilityMode?: GlinkVisibilityMode;
    children: ReactNode;
}
declare function GlinkProvider({ intakeKey, prepareFile, maxRawFileBytes, defaultReporterEmail, defaultReporterName, baseOrigin, appSlug, currentVersion, lastSeenVersion, reporterTokenStorage, store: externalStore, client, desktopMode, openExternalUrl, baseUrl, fetchImpl, credentials, headers, getHeaders, pollIntervalMs, refreshOnFocus, autoFetch, theme, channel, app, visibilityMode, children, }: GlinkProviderProps): react.JSX.Element;
declare function useGlink(): {
    store: GlinkStore;
    client: GlinkClient;
    snapshot: GlinkSnapshot;
    theme: GlinkThemeMode;
    autoFetch: boolean;
    desktopMode: boolean;
    openExternalUrl?: (url: string) => Promise<void> | void;
};
declare function useGlinkStatus(): {
    status: GlinkStatus | null;
    loading: boolean;
    error: GlinkApiError | null;
    refresh: () => Promise<GlinkStatus>;
};
declare function useGlinkBell(): {
    totalUnread: number;
    unreadChangelogs: number;
    unseenChangelogs: number;
    unreadRequests: number;
    badgeText: string | null;
    refresh: () => Promise<GlinkStatus>;
};
declare function useGlinkChangelogs(): {
    digest: IntakeDigest | undefined;
    changelogs: GlinkChangelog[];
    loaded: boolean;
    channel: string | null;
    app: string | null;
    visibilityMode: GlinkVisibilityMode | null;
    unseenCount: number;
    unreadCount: number;
    loading: boolean;
    error: GlinkApiError | null;
    refresh: (options?: number | GlinkListChangelogsOptions) => Promise<GlinkChangelog[]>;
    setChannel: (channel: string | null | undefined) => void;
    markSeen: (ids?: string[]) => Promise<void>;
    markRead: (ids?: string[]) => Promise<void>;
    markUnread: (ids: string[]) => Promise<void>;
    markAllRead: () => Promise<void>;
};
declare function useGlinkRequests(): {
    requests: GlinkRequestListItem[];
    nextCursor: string | null | undefined;
    loaded: boolean;
    unreadCount: number;
    loading: boolean;
    submitting: boolean;
    error: GlinkApiError | null;
    refresh: (status?: GlinkRequestStatusFilter) => Promise<GlinkRequestListItem[]>;
    createRequest: (input: GlinkCreateRequestInput) => Promise<GlinkCreatedRequest>;
    markRead: (id: string) => Promise<void>;
    markUnread: (id: string) => Promise<void>;
    closeRequest: (id: string) => Promise<void>;
    reopenRequest: (id: string) => Promise<void>;
};
declare function useGlinkThread(id: string | null): {
    thread: GlinkThread | null;
    loading: boolean;
    submitting: boolean;
    error: GlinkApiError | null;
    refresh: () => Promise<GlinkThread> | Promise<null>;
    addComment: (input: {
        text: string;
        imageIds?: string[];
    }) => Promise<GlinkComment>;
    close: () => Promise<void>;
    reopen: () => Promise<void>;
    markRead: () => Promise<void>;
    markUnread: () => Promise<void>;
};
interface GlinkUploadItem {
    localId: string;
    fileName: string;
    fileType: string;
    fileSize: number;
    previewUrl: string | null;
    status: "preparing" | "queued" | "uploading" | "uploaded" | "ready" | "error";
    progress: number;
    imageId?: string;
    publicUrl?: string;
    error?: string;
}
interface UseGlinkUploadOptions extends GlinkFileOptions {
    /** Maximum number of concurrent file uploads. @default 3 */
    maxConcurrent?: number;
}
declare function useGlinkUpload(options?: UseGlinkUploadOptions): {
    uploads: GlinkUploadItem[];
    uploading: boolean;
    flushing: boolean;
    readyImageIds: string[];
    error: string | null;
    uploadFiles: (files: FileList | File[], emailProof?: string) => Promise<GlinkUploadedFile[]>;
    removeUpload: (id: string) => void;
    clearUploads: () => void;
    flush: () => Promise<string[]>;
    prepareFile: GlinkPrepareFile | undefined;
};
declare function useGlinkAccount(): {
    glinkAccount: GlinkAccountProfile | null;
    reportingEmail: string | null;
    emailVerified: boolean;
    canReport: boolean;
    emailProof: string | null;
    emailProofExpiresAt: number | null;
    desktopMode: boolean;
    needsDesktopAuth: boolean;
    hasDesktopSession: boolean;
    checkEmailProofExpiry: () => boolean;
    connect: (options?: GlinkConnectPopupOptions) => Promise<GlinkOAuthPopupResult>;
    disconnect: () => Promise<void>;
    startVerify: () => Promise<GlinkVerifyStart>;
    confirmVerify: (challengeId: string, code: string) => Promise<GlinkVerifyConfirm>;
    startDesktopAuth: (email: string, deviceName?: string) => Promise<GlinkVerifyStart>;
    confirmDesktopAuth: (input: GlinkDesktopAuthConfirmInput) => Promise<GlinkDesktopAuthSession>;
    signOutDesktop: () => Promise<void>;
    startClaimHandoff: () => Promise<GlinkClaimHandoff>;
    previewClaim: (token: string) => Promise<GlinkClaimPreview>;
    confirmClaim: (token: string, requestIds: string[], dismissIds?: string[]) => Promise<GlinkClaimConfirmResult>;
};

type GlinkDiagnosticsProvider = () => Promise<string | null> | string | null;
interface GlinkReportDialogProps extends GlinkReporterDefaults, GlinkFileOptions {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    defaultCategory?: "bug" | "feature" | "improvement" | (string & {});
    collectMeta?: () => Record<string, unknown>;
    /**
     * Optional async diagnostics collector. Runs strictly asynchronously on submit
     * only when the user opts in via the "Include diagnostics" checkbox. Never touches
     * the system clipboard or blocks dialog open.
     */
    diagnosticsProvider?: GlinkDiagnosticsProvider;
    /** Maximum ms to wait for `diagnosticsProvider` before submitting without diagnostics. @default 5000 */
    diagnosticsTimeoutMs?: number;
    /** Initial checked state for the "Include diagnostics" checkbox. @default false */
    defaultIncludeDiagnostics?: boolean;
    onSubmitted?: (created: GlinkCreatedRequest) => void;
    theme?: GlinkThemeMode;
    className?: string;
}
declare function GlinkReportDialog({ open, onOpenChange, defaultCategory, collectMeta, diagnosticsProvider, diagnosticsTimeoutMs, defaultIncludeDiagnostics, defaultReporterEmail, defaultReporterName, prepareFile, maxRawFileBytes, onSubmitted, theme: themeProp, className, }: GlinkReportDialogProps): react.JSX.Element | null;

type GlinkBellTab = "changelogs" | "requests";
type GlinkUpdatesBadgeMode = "dot" | "count" | "none";
type GlinkUpdatesPlacement = "bottom-start" | "bottom-end" | "top-start" | "top-end" | "right-start" | "right-end" | "left-start" | "left-end";
type GlinkUpdatesPresentation = "auto" | "popover" | "sheet";
interface GlinkUpdatesTriggerState {
    open: boolean;
    totalUnread: number;
    unreadChangelogs: number;
    unreadRequests: number;
    hasUnread: boolean;
}
type GlinkUpdatesTriggerProps = ButtonHTMLAttributes<HTMLButtonElement> & {
    ref: Ref<HTMLButtonElement>;
};
interface GlinkNotificationBellProps extends GlinkReporterDefaults, GlinkFileOptions {
    requestsHelpText?: ReactNode;
    defaultOpen?: boolean;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    defaultTab?: GlinkBellTab;
    activeTab?: GlinkBellTab;
    onTabChange?: (tab: GlinkBellTab) => void;
    onOpenReport?: (category?: string) => void;
    collectMeta?: () => Record<string, unknown>;
    diagnosticsProvider?: GlinkDiagnosticsProvider;
    defaultIncludeDiagnostics?: boolean;
    align?: "left" | "right";
    theme?: GlinkThemeMode;
    className?: string;
    buttonClassName?: string;
    popoverClassName?: string;
    icon?: ReactNode;
    label?: ReactNode;
    ariaLabel?: string;
    badge?: GlinkUpdatesBadgeMode;
    placement?: GlinkUpdatesPlacement;
    presentation?: GlinkUpdatesPresentation;
    sideOffset?: number;
    collisionPadding?: number;
    portalContainer?: HTMLElement | null;
    renderTrigger?: (state: GlinkUpdatesTriggerState, triggerProps: GlinkUpdatesTriggerProps) => ReactElement;
}
type GlinkUpdatesProps = GlinkNotificationBellProps;
declare function GlinkNotificationBell(props: GlinkNotificationBellProps): react.JSX.Element;
declare function GlinkUpdates(props: GlinkUpdatesProps): react.JSX.Element;

type IconProps = SVGProps<SVGSVGElement> & {
    size?: number;
};
declare function BellIcon(props: IconProps): react.JSX.Element;
declare function MegaphoneIcon({ strokeWidth, ...props }: IconProps): react.JSX.Element;
declare function BugIcon(props: IconProps): react.JSX.Element;

interface GlinkThreadViewProps extends GlinkFileOptions {
    requestId: string;
    onBack?: () => void;
    className?: string;
}
declare function GlinkThreadView(props: GlinkThreadViewProps): react.JSX.Element;

interface GlinkAttachmentPickerProps {
    uploads: GlinkUploadItem[];
    onAddFiles: (files: FileList | File[]) => void;
    onRemove: (localId: string) => void;
    disabled?: boolean;
    compact?: boolean;
    intake?: boolean;
    prepareFile?: GlinkPrepareFile;
    className?: string;
}
declare function GlinkAttachmentPicker({ uploads, onAddFiles, onRemove, disabled, compact, intake, prepareFile, className, }: GlinkAttachmentPickerProps): react.JSX.Element;

interface GlinkClaimModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialHandoff?: GlinkClaimHandoff | null;
    theme?: GlinkThemeMode;
    className?: string;
    onCompleted?: (result: GlinkClaimConfirmResult) => void;
}
declare function GlinkClaimModal(props: GlinkClaimModalProps): react.JSX.Element | null;

interface GlinkEmbedProps extends GlinkFileOptions {
    kind: GlinkEmbedKind;
    /** Glink username (required when `authenticated` is false). */
    username?: string;
    /** Glink project slug (required when `authenticated` is false). */
    projectSlug?: string;
    /** Glink server origin. @default "https://glink.so" */
    baseUrl?: string;
    slug?: string;
    versionFrom?: string;
    versionTo?: string;
    theme?: GlinkEmbedTheme;
    backgroundColor?: string;
    token?: string;
    activationId?: string;
    /** Optional release channel slug (used on `widget` embeds). */
    channel?: string;
    /** Optional product/app slug scope (used on `widget` embeds). */
    app?: string;
    /** Optional release channel visibility mode (`cumulative` | `exact`, used on `widget` embeds). */
    mode?: GlinkVisibilityMode;
    /** Optional channel switcher toggle (`true` | `false`, used on `widget` embeds). */
    switcher?: boolean;
    /**
     * Request form prefill (used on `create-request`, `bug`, `feedback` embeds).
     * `kind="bug"` defaults `category` to `"bug"`.
     */
    prefill?: GlinkEmbedPrefill;
    /**
     * When true, asks the host app BFF (`GET /api/glink/embed-url`) to build
     * the themed embed URL and optionally mint a short-lived reporter session token.
     */
    authenticated?: boolean;
    title?: string;
    minHeight?: number;
    maxHeight?: number;
    /**
     * Listen for strict origin-verified `glink:resize` messages from the iframe.
     * Note: the default sandbox omits `allow-same-origin` for isolation, which gives
     * browsers an opaque origin (`"null"`). Cross-origin consumers requiring browser
     * postMessage auto-resize can pass `sandbox="allow-scripts allow-forms allow-popups allow-same-origin"`.
     * @default true
     */
    autoResize?: boolean;
    /**
     * iframe `sandbox` attribute. Defaults to `"allow-scripts allow-forms allow-popups"`
     * (without `allow-same-origin` to prevent sandbox escape on same-origin hosts).
     * `bug` / `feedback` embeds add `allow-same-origin` when the embed origin differs
     * from the host page, so the form can submit and report `glink:request-created`.
     */
    sandbox?: string;
    className?: string;
    style?: CSSProperties;
    onResize?: (height: number) => void;
    onLoad?: () => void;
    onError?: (error: Error) => void;
    /**
     * Called with the new request id when the embedded request form posts a strict
     * origin-verified `glink:request-created` message (`create-request`, `bug`, `feedback`).
     * `create-request` needs `allow-same-origin` in `sandbox` for the origin check to pass.
     */
    onCreated?: (requestId: string) => void;
}
declare function GlinkEmbed({ kind, username, projectSlug, baseUrl, slug, versionFrom, versionTo, theme, backgroundColor, token, activationId, channel: channelProp, app: appProp, mode: modeProp, switcher, prefill, prepareFile, maxRawFileBytes, authenticated, title, minHeight, maxHeight, autoResize, sandbox: sandboxProp, className, style, onResize, onLoad, onError, onCreated, }: GlinkEmbedProps): react.JSX.Element;

type GlinkBugReporterKind = "bug" | "feedback";
interface GlinkBugReporterTriggerState {
    open: boolean;
}
type GlinkBugReporterTriggerProps = ButtonHTMLAttributes<HTMLButtonElement> & {
    ref: Ref<HTMLButtonElement>;
};
interface GlinkBugReporterProps extends GlinkFileOptions {
    /** Glink username that owns the project. */
    username: string;
    /** Glink project slug. */
    projectSlug: string;
    /** Glink server origin. @default "https://glink.so" */
    baseUrl?: string;
    /** `"bug"` pre-selects the bug category; `"feedback"` leaves it open. @default "bug" */
    kind?: GlinkBugReporterKind;
    prefill?: GlinkEmbedPrefill;
    /** Defaults to the surrounding `<GlinkProvider>` theme, or `"auto"` without one. */
    theme?: GlinkThemeMode;
    defaultOpen?: boolean;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** Called with the new request id after a successful submission. */
    onCreated?: (requestId: string) => void;
    /** Close the dialog as soon as the request is created. @default false */
    closeOnCreated?: boolean;
    /** Trigger button text and dialog heading. Defaults to `"Report bug"` / `"Send feedback"`. */
    label?: ReactNode;
    /** Custom trigger. Spread `triggerProps` onto a `<button>`. */
    trigger?: (state: GlinkBugReporterTriggerState, triggerProps: GlinkBugReporterTriggerProps) => ReactElement;
    /** Embed height in px (capped to the viewport). @default 640 */
    height?: number;
    className?: string;
    dialogClassName?: string;
    onError?: (error: Error) => void;
}
/**
 * Trigger button + modal with the public Glink request form embedded.
 * Talks to Glink directly: no `<GlinkProvider>` and no `/api/glink/*` BFF needed.
 */
declare function GlinkBugReporter({ username, projectSlug, baseUrl, kind, prefill, prepareFile, maxRawFileBytes, theme: themeProp, defaultOpen, open: openProp, onOpenChange, onCreated, closeOnCreated, label, trigger, height, className, dialogClassName, onError, }: GlinkBugReporterProps): react.JSX.Element;

interface GlinkSpotlightCommandItem {
    readonly id: string;
    readonly label: string;
    readonly keywords?: readonly string[];
    readonly badge?: string;
    readonly onSelect: () => void;
    readonly meta?: Readonly<Record<string, unknown>>;
}
interface CreateGlinkSpotlightCommandsOptions {
    onOpenReport?: (category?: "bug" | "feature" | "improvement" | string) => void;
    onOpenChangelog?: () => void;
    onOpenRequests?: () => void;
    unreadChangelogs?: number;
    unreadRequests?: number;
}
/**
 * Returns a ready-to-drop command array structurally compatible with
 * `@kitze/command-palette`'s `CommandItem[]`.
 */
declare function createGlinkSpotlightCommands(options: CreateGlinkSpotlightCommandsOptions): GlinkSpotlightCommandItem[];

declare function GlinkDigestView({ digest }: {
    digest: IntakeDigest;
}): react.JSX.Element;

interface GlinkDesktopAuthPanelProps {
    initialEmail?: string;
    onAuthenticated?: () => void;
}
declare function GlinkDesktopAuthPanel({ initialEmail, onAuthenticated, }: GlinkDesktopAuthPanelProps): react.JSX.Element;

declare const GLINK_PREPARE_FILE_EXTRA_ACCEPT: readonly ["video/quicktime", ".mov", ".m4v", ".mkv", "image/heic", ".heic", "image/heif", ".heif", "image/tiff", ".tif", ".tiff", "image/bmp", ".bmp"];

interface GlinkMyReportsProps extends Omit<GlinkReportDialogProps, "open" | "onOpenChange" | "onSubmitted"> {
    showHeader?: boolean;
    showReportButton?: boolean;
    requestsHelpText?: ReactNode;
    onOpenReport?: (category?: string) => void;
    extraContent?: ReactNode;
    footer?: ReactNode;
}
declare function GlinkMyReports({ className, theme, showHeader, showReportButton, requestsHelpText, onOpenReport, extraContent, footer, ...dialog }: GlinkMyReportsProps): react.JSX.Element;

export { BellIcon, BugIcon, type CreateGlinkSpotlightCommandsOptions, GLINK_PREPARE_FILE_EXTRA_ACCEPT, GlinkAttachmentPicker, type GlinkAttachmentPickerProps, type GlinkBellTab, GlinkBugReporter, type GlinkBugReporterKind, type GlinkBugReporterProps, type GlinkBugReporterTriggerProps, type GlinkBugReporterTriggerState, GlinkClaimModal, type GlinkClaimModalProps, GlinkDesktopAuthPanel, type GlinkDesktopAuthPanelProps, type GlinkDiagnosticsProvider, GlinkDigestView, GlinkEmbed, type GlinkEmbedProps, GlinkMyReports, type GlinkMyReportsProps, GlinkNotificationBell, type GlinkNotificationBellProps, GlinkPrepareFile, GlinkProvider, type GlinkProviderProps, GlinkRawFileLimits, GlinkReportDialog, type GlinkReportDialogProps, type GlinkSpotlightCommandItem, type GlinkThemeMode, GlinkThreadView, type GlinkThreadViewProps, GlinkUpdates, type GlinkUpdatesBadgeMode, type GlinkUpdatesPlacement, type GlinkUpdatesPresentation, type GlinkUpdatesProps, type GlinkUpdatesTriggerProps, type GlinkUpdatesTriggerState, type GlinkUploadItem, MegaphoneIcon, type UseGlinkUploadOptions, createGlinkSpotlightCommands, useGlink, useGlinkAccount, useGlinkBell, useGlinkChangelogs, useGlinkRequests, useGlinkStatus, useGlinkThread, useGlinkUpload };
