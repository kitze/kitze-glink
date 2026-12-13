import type { GlinkCategory } from "../core/types.js";

export function cn(
  ...values: Array<string | false | null | undefined>
): string {
  return values.filter(Boolean).join(" ");
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);

  // Small future clock-skew tolerance (<= 60s); format further-future dates explicitly
  if (diffSec < -60) {
    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  }
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d`;

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function resolveCategoryId(
  categories: readonly GlinkCategory[],
  target?: string | null,
): string | undefined {
  if (!target || categories.length === 0) {
    return categories[0]?.id;
  }
  const normalized = target.trim().toLowerCase();
  const byId = categories.find((c) => c.id === target);
  if (byId) return byId.id;

  const exact = categories.find((c) => c.name.trim().toLowerCase() === normalized);
  if (exact) return exact.id;

  const partial = categories.find((c) =>
    c.name.trim().toLowerCase().includes(normalized),
  );
  if (partial) return partial.id;

  return categories[0]?.id;
}

export function formatUnreadReason(reason: string | null | undefined): string {
  if (reason === "owner_reply") return "New reply";
  if (reason === "status_change") return "Status updated";
  return "Unread";
}
