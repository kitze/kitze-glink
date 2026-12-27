export interface GlinkCategory {
  id: string;
  name: string;
}

export interface GlinkAccountProfile {
  id: string;
  name: string | null;
  username: string | null;
  email: string;
  avatarUrl: string | null;
  linkedAt: string | null;
}

export interface GlinkStatus {
  enabled: boolean;
  emailVerified: boolean;
  canReport: boolean;
  reportingEmail: string | null;
  glinkAccount: GlinkAccountProfile | null;
  unreadChangelogs: number;
  unseenChangelogs: number;
  unreadRequests: number;
  totalUnread: number;
  categories: GlinkCategory[];
}

export interface GlinkAttachment {
  requiresAuth?: boolean;
  id: string;
  url: string;
  mimeType: string;
  fileName?: string;
}

export interface GlinkUploadInitResponse {
  imageId: string;
  uploadUrl: string;
  publicUrl: string;
}

export interface GlinkUploadedFile {
  imageId: string;
  publicUrl: string;
  fileName: string;
  fileType: string;
}

export interface GlinkChangelogChange {
  id: string;
  title: string;
  tag?: string | null;
}

export interface GlinkChangelogMedia {
  url: string;
  mimeType: string;
}

export interface GlinkChangelogEntry {
  id: string;
  emoji?: string | null;
  content: string;
  media?: GlinkChangelogMedia[];
}

export interface GlinkChangelog {
  id: string;
  title: string;
  slug: string;
  version: string | null;
  publishedAt: string;
  url: string;
  changes: GlinkChangelogChange[];
  entries: GlinkChangelogEntry[];
  seen: boolean;
  seenAt: string | null;
  read: boolean;
  readAt: string | null;
}

export type GlinkVisibilityMode = "cumulative" | "exact";

export interface GlinkListChangelogsOptions {
  limit?: number;
  channel?: string;
  app?: string;
  mode?: GlinkVisibilityMode;
  /** Compatibility alias for `mode`. */
  visibilityMode?: GlinkVisibilityMode;
  signal?: AbortSignal;
}

export interface GlinkChangelogsResponse {
  digest?: import("./intake-types.js").IntakeDigest;
  changelogs: GlinkChangelog[];
  unseenCount: number;
  unreadCount: number;
}

export type GlinkRequestStatusFilter = "open" | "closed" | "all";

export type GlinkOwnerActivityKind = "owner_reply" | "status_change" | null;

export type GlinkRequestUnreadReason =
  | "owner_reply"
  | "status_change"
  | (string & {})
  | null;

export interface GlinkRequestListItem {
  id: string;
  title: string;
  contentPreview: string;
  createdAt: string;
  updatedAt: string;
  closed: boolean;
  public: boolean;
  statusLabel: string;
  statusColor: string | null;
  category: GlinkCategory | null;
  commentCount: number;
  lastCommentAt: string | null;
  lastCommentByOwner: boolean;
  lastStatusChangeAt: string | null;
  lastOwnerActivityAt: string | null;
  lastOwnerActivityKind: GlinkOwnerActivityKind;
  claimed: boolean;
  seen: boolean;
  seenAt: string | null;
  read: boolean;
  readAt: string | null;
  unread: boolean;
  unreadReason: GlinkRequestUnreadReason;
}

export interface GlinkRequestsResponse {
  nextCursor?: string | null;
  requests: GlinkRequestListItem[];
  unreadCount: number;
}

export interface GlinkCreateRequestInput {
  reporterEmail?: string;
  reporterName?: string;
  title: string;
  content: string;
  categoryId?: string;
  imageIds?: string[];
  meta?: Record<string, unknown>;
  emailProof?: string;
}

export interface GlinkCreatedRequest {
  claimUrl?: string;
  claimExpiresAt?: string;
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  public: boolean;
  approved: boolean;
  closed: boolean;
  locked: boolean;
  deletedAt: string | null;
  projectId: string;
  requestCategoryId: string | null;
  roadmapEntryId: string | null;
  category: GlinkCategory | null;
  statusLabel: string;
  claimed: boolean;
}

export interface GlinkCommentAuthor {
  kind: "guest" | "owner" | "user";
  name?: string | null;
  avatarUrl?: string | null;
}

export interface GlinkComment {
  id: string;
  text: string;
  createdAt: string;
  author: GlinkCommentAuthor;
  images: GlinkAttachment[];
}

export interface GlinkThreadEvent {
  id: string;
  event: string;
  createdAt: string;
  byOwner: boolean;
}

export interface GlinkThread {
  locked?: boolean;
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  closed: boolean;
  public: boolean;
  statusLabel: string;
  statusColor: string | null;
  claimed: boolean;
  category: GlinkCategory | null;
  images: GlinkAttachment[];
  events: GlinkThreadEvent[];
  comments: GlinkComment[];
  seen: boolean;
  read: boolean;
  unread: boolean;
  unreadReason: GlinkRequestUnreadReason;
}

export interface GlinkVerifyStart {
  challengeId: string;
  expiresAt: string;
  resendAfterSeconds: number;
}

export interface GlinkVerifyConfirm {
  verified: boolean;
  email: string;
  emailProof: string;
  expiresAt: string;
}

export interface GlinkClaimableRequest {
  id: string;
  title: string;
  createdAt: string;
  category: GlinkCategory | null;
  sourceApp?: string | null;
}

export interface GlinkClaimHandoff {
  handoffToken: string;
  claimUrl: string;
  expiresAt: string;
  email: string;
  claimableCount: number;
  requests: GlinkClaimableRequest[];
}

export interface GlinkClaimPreview {
  email: string;
  sourceApp: string | null;
  projectName: string;
  expiresAt: string;
  requests: GlinkClaimableRequest[];
}

export interface GlinkClaimConfirmResult {
  claimedCount: number;
  dismissedCount: number;
  claimedIds: string[];
  dismissedIds: string[];
}

export type GlinkEmbedKind =
  | "widget"
  | "create-request"
  | "bug"
  | "feedback"
  | "changelog-summary"
  | "version-summary";

/**
 * Values pre-filled into the public request form (`create-request`, `bug`,
 * `feedback` embeds). Sent as query params and sanitized again server-side.
 */
export interface GlinkEmbedPrefill {
  title?: string;
  description?: string;
  /** Category id, name, or slug (e.g. `"bug"`). */
  category?: string;
  /** Single-line environment string appended to the report (e.g. `"Chrome 131 / macOS"`). */
  env?: string;
  guestEmail?: string;
}

export type GlinkEmbedTheme = "light" | "dark" | "system";

export interface GlinkEmbedOptions {
  baseUrl?: string;
  username: string;
  projectSlug: string;
  kind: GlinkEmbedKind;
  slug?: string;
  versionFrom?: string;
  versionTo?: string;
  theme?: GlinkEmbedTheme;
  backgroundColor?: string;
  token?: string;
  activationId?: string;
  /** Release channel slug (used on `widget` embeds). */
  channel?: string;
  /** App/product slug scope (used on `widget` embeds). */
  app?: string;
  /** Release channel visibility mode (`cumulative` | `exact`, used on `widget` embeds). */
  mode?: GlinkVisibilityMode;
  /** Whether to show the channel switcher in `widget` embeds. */
  switcher?: boolean;
  /** Request form prefill (used on `create-request`, `bug`, `feedback` embeds). */
  prefill?: GlinkEmbedPrefill;
}

export interface GlinkEmbedUrlResponse {
  url: string;
  expiresAt?: string | null;
}

export interface GlinkOkResponse {
  ok: true;
}

export interface GlinkOkCountResponse {
  ok: true;
  count: number;
}

export interface GlinkCloseReopenResponse {
  id: string;
  closed: boolean;
}

export interface GlinkOAuthPopupResult {
  ok: boolean;
  error?: string;
  closed?: boolean;
  aborted?: boolean;
  timedOut?: boolean;
  account?: GlinkAccountProfile;
}

export interface GlinkDesktopAuthStartInput {
  email: string;
  deviceName?: string;
}

export interface GlinkDesktopAuthConfirmInput {
  challengeId: string;
  email: string;
  code: string;
  deviceName?: string;
}

export interface GlinkDesktopAuthSession {
  token: string;
  expiresAt: string;
  email: string;
  ownerId: string;
}

export interface GlinkDesktopOAuthStartResponse {
  authorizeUrl: string;
  pollToken: string;
  expiresAt: string;
}

export type GlinkDesktopOAuthPollResponse =
  | { status: "pending" }
  | { status: "completed"; account: GlinkAccountProfile }
  | { status: "failed"; error: string };

export interface GlinkTokenStorage {
  get(): Promise<string | null> | string | null;
  set(token: string): Promise<void> | void;
  clear(): Promise<void> | void;
}

export class GlinkApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "GlinkApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface GlinkPrepareFileContext {
  signal: AbortSignal;
  maxBytes: number;
  allowedMimeTypes: readonly string[];
  intake: boolean;
  onProgress: (progress: number) => void;
}

export type GlinkPrepareFile = (
  file: File,
  context: GlinkPrepareFileContext,
) => Promise<File> | File;

export interface GlinkRawFileLimits {
  image?: number;
  video?: number;
}
