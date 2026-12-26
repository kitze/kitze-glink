import type { GlinkCategory } from "../core/types.js";

export function cn(
  ...values: Array<string | false | null | undefined>
): string {
  return values.filter(Boolean).join(" ");
}

const monthName = new Intl.DateTimeFormat("en-US", { month: "long" });

function ordinalDay(day: number): string {
  if (day >= 11 && day <= 13) return `${day}th`;
  const suffix = ["th", "st", "nd", "rd"][day % 10] ?? "th";
  return `${day}${suffix}`;
}

export function formatRelativeDate(
  value: string | Date | null | undefined,
): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const now = Date.now();
  const elapsed = now - date.getTime();
  if (elapsed < -60_000 || elapsed >= 7 * 86_400_000) {
    const year = date.getFullYear();
    const label = `${monthName.format(date)} ${ordinalDay(date.getDate())}`;
    return year === new Date(now).getFullYear() ? label : `${label}, ${year}`;
  }

  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) {
    return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "Yesterday" : `${days} days ago`;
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

export function formatChangeTag(tag: string): string {
  const label = tag.trim();
  return /^bug[ _-]?fix$/i.test(label) ? "Bug fix" : label;
}

export function formatUnreadReason(reason: string | null | undefined): string {
  if (reason === "owner_reply") return "New reply";
  if (reason === "status_change") return "Status updated";
  return "Unread";
}
