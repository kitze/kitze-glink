import type { GlinkDesktopClient } from "../desktop.js";

/**
 * Strictly verifies that a client implements the full `GlinkDesktopClient`
 * runtime surface rather than trusting a marker property or partial subset.
 */
export function isDesktopClient(client: unknown): client is GlinkDesktopClient {
  if (!client || typeof client !== "object") return false;
  const candidate = client as Partial<GlinkDesktopClient>;
  return (
    typeof candidate.startDesktopAuth === "function" &&
    typeof candidate.confirmDesktopAuth === "function" &&
    typeof candidate.signOutDesktop === "function" &&
    typeof candidate.startDesktopOAuth === "function" &&
    typeof candidate.pollDesktopOAuth === "function" &&
    typeof candidate.connectAccountDesktop === "function" &&
    typeof candidate.hasDesktopSession === "function" &&
    typeof candidate.openExternalUrl === "function"
  );
}
