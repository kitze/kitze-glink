export interface GlinkSpotlightCommandItem {
  readonly id: string;
  readonly label: string;
  readonly keywords?: readonly string[];
  readonly badge?: string;
  readonly onSelect: () => void;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface CreateGlinkSpotlightCommandsOptions {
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
export function createGlinkSpotlightCommands(
  options: CreateGlinkSpotlightCommandsOptions,
): GlinkSpotlightCommandItem[] {
  const {
    onOpenReport,
    onOpenChangelog,
    onOpenRequests,
    unreadChangelogs = 0,
    unreadRequests = 0,
  } = options;

  const commands: GlinkSpotlightCommandItem[] = [];

  if (onOpenReport) {
    commands.push(
      {
        id: "glink:report-bug",
        label: "Report bug",
        keywords: ["bug", "issue", "problem", "error", "broken", "report", "glink"],
        onSelect: () => onOpenReport("bug"),
        meta: { glinkAction: "report", category: "bug" },
      },
      {
        id: "glink:request-feature",
        label: "Request feature",
        keywords: ["feature", "idea", "request", "feedback", "glink"],
        onSelect: () => onOpenReport("feature"),
        meta: { glinkAction: "report", category: "feature" },
      },
      {
        id: "glink:suggest-improvement",
        label: "Suggest improvement",
        keywords: ["improvement", "improve", "polish", "ux", "suggest", "glink"],
        onSelect: () => onOpenReport("improvement"),
        meta: { glinkAction: "report", category: "improvement" },
      },
    );
  }

  if (onOpenChangelog) {
    commands.push({
      id: "glink:whats-new",
      label: "What's new",
      keywords: ["changelog", "updates", "releases", "whats new", "news", "glink"],
      badge: unreadChangelogs > 0 ? String(unreadChangelogs) : undefined,
      onSelect: () => onOpenChangelog(),
      meta: { glinkAction: "changelog" },
    });
  }

  if (onOpenRequests) {
    commands.push({
      id: "glink:my-requests",
      label: "My requests",
      keywords: ["requests", "tickets", "threads", "status", "my bugs", "glink"],
      badge: unreadRequests > 0 ? String(unreadRequests) : undefined,
      onSelect: () => onOpenRequests(),
      meta: { glinkAction: "requests" },
    });
  }

  return commands;
}
