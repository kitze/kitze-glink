import type { GlinkClient } from "./client.js";
import {
  createGlinkIntakeClient,
  intakeChannel,
  type GlinkIntakeOptions,
} from "./intake.js";
import type { IntakeComment, IntakeReport } from "./intake-types.js";
import type {
  GlinkComment,
  GlinkListChangelogsOptions,
  GlinkRequestListItem,
} from "./types.js";

function comment(item: IntakeComment): GlinkComment {
  return {
    id: item.id,
    text: item.text,
    createdAt: item.createdAt,
    author: {
      ...item.author,
      kind: item.author.kind === "reporter" ? "guest" : item.author.kind,
    },
    images: item.attachments,
  };
}

function request(item: IntakeReport, since?: string): GlinkRequestListItem {
  const unread = Boolean(
    since &&
    item.lastOwnerReplyAt &&
    Date.parse(item.lastOwnerReplyAt) > Date.parse(since),
  );
  return {
    id: item.id,
    title: item.title,
    contentPreview: item.contentPreview ?? item.content?.slice(0, 280) ?? "",
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    closed: item.closed,
    public: item.public,
    statusLabel: item.status,
    statusColor: item.statusColor,
    category: item.category,
    commentCount: item.commentCount,
    lastCommentAt: item.comments?.at(-1)?.createdAt ?? null,
    lastCommentByOwner: item.comments?.at(-1)?.author.kind === "owner",
    lastStatusChangeAt: null,
    lastOwnerActivityAt: item.lastOwnerReplyAt,
    lastOwnerActivityKind: item.lastOwnerReplyAt ? "owner_reply" : null,
    claimed: Boolean(item.claimed),
    seen: !unread,
    seenAt: null,
    read: !unread,
    readAt: null,
    unread,
    unreadReason: unread ? "owner_reply" : null,
  };
}

function unsupported(): never {
  throw new Error("This operation requires a Glink BFF.");
}

// The API has one since parameter. Keep independent cursors so reading news
// cannot silently acknowledge private replies, or vice versa.
export function createIntakeAdapter(options: GlinkIntakeOptions): GlinkClient {
  const intake = createGlinkIntakeClient(options);
  const memory = new Map<string, string>();
  const prefix = `glink:news:${intake.baseUrl}:${options.intakeKey.slice(-16)}:`;
  let active = scope().key;
  const dismissed = new Set<string>();
  let statusSequence = 0;
  let checkedAt: string | undefined;
  let repliesCheckedAt: string | undefined;
  let unreadCount = 0;
  let replies = 0;
  // Intake only exposes a shared reply cursor. Track individual reads locally
  // until the last outstanding report is read, keeping other replies visible.
  type ReplyBatch = { timestamp: string; count: number };
  const openedReplies = new Map<string, ReplyBatch>();
  const readReplies = new Map<string, ReplyBatch>();
  function replyCursor(id: string) {
    return readReplies.get(id)?.timestamp ?? read("replies");
  }

  function advanceReplyCursor() {
    if (replies || !repliesCheckedAt || !readReplies.size) return;
    // Keep subtracting individual reads until a poll covers every opened reply.
    const cursor = Date.parse(repliesCheckedAt);
    for (const batch of readReplies.values()) {
      if (Date.parse(batch.timestamp) > cursor) return;
    }
    save("replies", repliesCheckedAt);
    readReplies.clear();
    // A poll already in flight still uses the previous cursor.
    statusSequence++;
  }

  function read(key: string) {
    try {
      return localStorage.getItem(prefix + key) ?? memory.get(key);
    } catch {
      return memory.get(key);
    }
  }
  function save(key: string, value: string) {
    memory.set(key, value);
    try {
      localStorage.setItem(prefix + key, value);
    } catch {
      /* Custom reporter storage also works without browser storage. */
    }
  }
  function scope(opts?: GlinkListChangelogsOptions) {
    const channel = intakeChannel(opts?.channel ?? options.channel);
    const app = opts?.app ?? options.appSlug;
    return { channel, app, key: channel + ":" + (app ?? "") };
  }
  function seedVersion(key: string) {
    const { currentVersion, lastSeenVersion } = options;
    if (
      currentVersion &&
      lastSeenVersion === undefined &&
      !read(key + ":version")
    ) {
      save(key + ":version", currentVersion);
    }
  }

  // Capture the first installed build even if the user never opens the bell.
  seedVersion(active);

  async function list(opts?: GlinkListChangelogsOptions) {
    const { channel, app, key } = scope(opts);
    const counts = () => ({
      unseenCount: 0,
      unreadCount: key === active ? unreadCount : 0,
    });
    if (
      !dismissed.has(key) &&
      (options.currentVersion || options.lastSeenVersion)
    ) {
      const from = options.lastSeenVersion ?? read(key + ":version");
      const digest = await intake.getDigest(
        from,
        options.currentVersion,
        channel,
        app,
        opts?.signal,
      );
      if (
        digest.direction === "upgrade" &&
        digest.releaseCount > 0 &&
        (Object.values(digest.groups).some((items) => items.length > 0) ||
          digest.releases.some((release) => release.entries.length > 0))
      ) {
        return { ...counts(), changelogs: [], digest };
      }
      // The badge can include releases newer than the running build.
    }
    const { changelogs } = await intake.getChangelogs({
      channel,
      app,
      limit: opts?.limit,
      signal: opts?.signal,
    });
    const since = read(key);
    return {
      ...counts(),
      changelogs: changelogs.map((entry) => ({
        ...entry,
        seen: true,
        seenAt: null,
        readAt: null,
        read: !since || Date.parse(entry.publishedAt) <= Date.parse(since),
      })),
    };
  }

  return {
    intake,
    baseUrl: intake.baseUrl,
    async getStatus(signal, opts) {
      const { channel, app, key } = scope(opts);
      const sequence = ++statusSequence;
      if (key !== active) {
        checkedAt = undefined;
        unreadCount = 0;
        active = key;
        seedVersion(active);
      }
      const since = read(key);
      const replySince = read("replies");
      const [news, inbox] = await Promise.all([
        intake.getStatus({ channel, app, since, signal }),
        replySince && replySince !== since
          ? intake.getStatus({ channel, app, since: replySince, signal })
          : undefined,
      ]);
      // Another tab may have marked all replies read since our last poll.
      // The server already excludes replies through the shared cursor.
      const cutoff = replySince ? Date.parse(replySince) : -Infinity;
      let acknowledged = 0;
      for (const [id, batch] of readReplies) {
        if (Date.parse(batch.timestamp) <= cutoff) readReplies.delete(id);
        else acknowledged += batch.count;
      }
      const unreadReplies = Math.max(
        0,
        ((inbox ?? news).unreadReplies ?? 0) - acknowledged,
      );
      if (sequence === statusSequence && !signal?.aborted) {
        repliesCheckedAt = (inbox ?? news).checkedAt;
        checkedAt = news.checkedAt;
        unreadCount = news.unreadChangelogs;
        replies = unreadReplies;
        if (!since) save(key, news.checkedAt);
        if (!replySince) save("replies", news.checkedAt);
        advanceReplyCursor();
      }
      return {
        enabled: true,
        canReport: true,
        emailVerified: false,
        reportingEmail: null,
        glinkAccount: null,
        categories: [],
        unreadChangelogs: news.unreadChangelogs,
        unseenChangelogs: 0,
        unreadRequests: unreadReplies,
        totalUnread: news.unreadChangelogs + unreadReplies,
      };
    },
    getChangelogs: list,
    listChangelogs: list,
    async markChangelogsRead(ids) {
      if (ids) return unsupported();
      if (checkedAt) save(active, checkedAt);
      if (options.currentVersion && options.lastSeenVersion === undefined) {
        save(active + ":version", options.currentVersion);
      }
      dismissed.add(active);
      const count = unreadCount;
      unreadCount = 0;
      return { ok: true, count };
    },
    markRepliesRead() {
      if (repliesCheckedAt) save("replies", repliesCheckedAt);
      openedReplies.clear();
      readReplies.clear();
      replies = 0;
    },
    async getRequests({ signal, status, cursor } = {}) {
      const { reports, nextCursor } = await intake.getReports({
        signal,
        cursor,
      });
      const requests = reports
        .filter(
          (r) =>
            !status || status === "all" || r.closed === (status === "closed"),
        )
        .map((report) => request(report, replyCursor(report.id)));
      return { requests, nextCursor, unreadCount: replies };
    },
    async getRequest(id, opts) {
      const { report } = await intake.getReport(id, opts?.signal);
      const since = replyCursor(id);
      const item = request(report, since);
      if (
        !opts?.signal?.aborted &&
        item.unread &&
        report.lastOwnerReplyAt &&
        since
      ) {
        const cutoff = Date.parse(since);
        const count = report.comments?.filter(
          (entry) =>
            entry.author.kind === "owner" &&
            Date.parse(entry.createdAt) > cutoff,
        ).length;
        // lastOwnerReplyAt proves at least one reply even without comment details.
        openedReplies.set(id, {
          timestamp: report.lastOwnerReplyAt,
          count: count || 1,
        });
      }
      return {
        ...item,
        locked: report.locked,
        content: report.content ?? "",
        images: report.attachments ?? [],
        comments: (report.comments ?? []).map(comment),
        events: [],
      };
    },
    async createRequest(input) {
      const { report, claimUrl, claimExpiresAt } = await intake.createReport({
        title: input.title,
        content: input.content,
        categoryId: input.categoryId,
        reporterEmail: input.reporterEmail,
        reporterName: input.reporterName,
        attachmentIds: input.imageIds,
        meta: input.meta,
      });
      return {
        ...report,
        content: report.content ?? input.content,
        statusLabel: report.status,
        claimed: Boolean(report.claimed),
        approved: false,
        deletedAt: null,
        projectId: "",
        requestCategoryId: report.category?.id ?? null,
        roadmapEntryId: null,
        claimUrl,
        claimExpiresAt,
      };
    },
    async addComment(id, input) {
      return comment(
        (await intake.addComment(id, input.text, input.imageIds)).comment,
      );
    },
    async uploadFile(file, opts) {
      const item = await intake.uploadAttachment(file, opts?.signal);
      return {
        imageId: item.id,
        publicUrl: item.requiresAuth ? "" : item.url,
        fileName: file.name,
        fileType: item.mimeType,
      };
    },
    markChangelogsSeen: async () => ({ ok: true, count: 0 }),
    markChangelogsUnread: unsupported,
    getUnreadReplyCount(id) {
      return openedReplies.get(id)?.count ?? 1;
    },
    async markRequestRead(id) {
      const batch = openedReplies.get(id);
      if (batch) {
        openedReplies.delete(id);
        const previous = readReplies.get(id)?.count ?? 0;
        readReplies.set(id, { ...batch, count: previous + batch.count });
        replies = Math.max(0, replies - batch.count);
        advanceReplyCursor();
      }
      return { ok: true };
    },
    markRequestUnread: unsupported,
    closeRequest: unsupported,
    reopenRequest: unsupported,
    createUpload: unsupported,
    startVerify: unsupported,
    confirmVerify: unsupported,
    getAccountConnectUrl: unsupported,
    disconnectAccount: unsupported,
    startClaimHandoff: unsupported,
    previewClaim: unsupported,
    confirmClaim: unsupported,
    getEmbedUrl: unsupported,
  };
}
