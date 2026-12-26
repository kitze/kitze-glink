export interface IntakeTokenStore {
  get(): string | null | undefined | Promise<string | null | undefined>;
  set(token: string): void | Promise<void>;
}

export interface IntakeAttachment {
  id: string;
  url: string;
  mimeType: string;
  fileSize: number;
  requiresAuth: boolean;
}

export interface IntakeComment {
  id: string;
  text: string;
  createdAt: string;
  mine: boolean;
  author: {
    kind: "reporter" | "owner" | "user" | "guest";
    name?: string;
    avatarUrl?: string;
  };
  attachments: IntakeAttachment[];
}

export interface IntakeReport {
  id: string;
  title: string;
  content?: string;
  contentPreview?: string;
  public: boolean;
  closed: boolean;
  locked: boolean;
  status: string;
  statusColor: string | null;
  category: { id: string; name: string } | null;
  mine: boolean;
  claimed?: boolean;
  commentCount: number;
  lastOwnerReplyAt: string | null;
  createdAt: string;
  updatedAt: string;
  attachments?: IntakeAttachment[];
  comments?: IntakeComment[];
}

export interface IntakeNewReport {
  title: string;
  content: string;
  public?: boolean;
  categoryId?: string;
  reporterEmail?: string;
  reporterName?: string;
  attachmentIds?: string[];
  meta?: Record<string, string | number | boolean | null>;
}

/** A release channel, public alias or project-defined channel slug. */
export type IntakeChannel = string;

export interface IntakeChangelog {
  id: string;
  title: string;
  slug: string;
  version: string | null;
  channel: IntakeChannel;
  publishedAt: string;
  url: string;
  changes: { id: string; title: string; tag: string }[];
  entries: {
    id: string;
    emoji: string | null;
    content: string;
    media: { url: string; mimeType: string }[];
  }[];
}

export interface IntakeDigestChange {
  id: string;
  title: string;
  tag: string;
  changelogId: string;
  version: string;
  publishedAt: string;
  url: string;
}

export interface IntakeDigest {
  direction: "initial" | "current" | "downgrade" | "upgrade";
  fromVersion: string;
  toVersion: string | null;
  channel: IntakeChannel | null;
  releaseCount: number;
  title: string;
  groups: Record<
    "features" | "improvements" | "bugFixes" | "other",
    IntakeDigestChange[]
  >;
  releases: IntakeChangelog[];
}

export interface IntakeStatus {
  channel: IntakeChannel | null;
  since: string | null;
  checkedAt: string;
  unreadCount: number;
  unreadChangelogs: number;
  unreadReplies: number | null;
  latest: Pick<
    IntakeChangelog,
    "id" | "title" | "version" | "channel" | "publishedAt" | "url"
  > | null;
}

export interface IntakeClaimLink {
  claimUrl: string;
  claimExpiresAt: string;
}

export interface IntakeChallenge {
  challengeId: string;
  nonce: string;
  difficultyBits: number;
  algorithm: "sha256-leading-zero-bits";
  inputFormat: "<nonce>:<solution>";
  expiresAt: string;
}
