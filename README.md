# @kitze/glink

Zero-dependency TypeScript core client, `useSyncExternalStore` state store, and React 19 UI components for integrating Glink changelogs, Spotlight bug reporting, media uploads, OAuth 2.0 + PKCE account linking, 2-way claim handshakes, and themed embeds against a host app BFF (`/api/glink/*`).

## Install

```bash
pnpm add @kitze/glink
```

Import the self-contained stylesheet once in your app entry (supports light, dark, `.dark`, `[data-theme="dark"]`, and `--glink-*` custom properties):

```ts
import "@kitze/glink/styles.css";
```

## Quick Start: Notification Bell + Spotlight Reporter

```tsx
import { useState } from "react";
import {
  GlinkProvider,
  GlinkNotificationBell,
  GlinkReportDialog,
  createGlinkSpotlightCommands,
  useGlinkBell,
} from "@kitze/glink";
import "@kitze/glink/styles.css";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <GlinkProvider baseUrl="/api/glink" pollIntervalMs={60_000}>
      <Header />
      {children}
    </GlinkProvider>
  );
}

function Header() {
  const [reportOpen, setReportOpen] = useState(false);
  const [reportCategory, setReportCategory] = useState<string>("bug");
  const [bellOpen, setBellOpen] = useState(false);
  const [bellTab, setBellTab] = useState<"changelogs" | "requests">("changelogs");
  const { unreadChangelogs, unreadRequests } = useGlinkBell();

  // Drop straight into @kitze/command-palette
  const glinkCommands = createGlinkSpotlightCommands({
    onOpenReport: (cat) => {
      setReportCategory(cat ?? "bug");
      setReportOpen(true);
    },
    onOpenChangelog: () => {
      setBellTab("changelogs");
      setBellOpen(true);
    },
    onOpenRequests: () => {
      setBellTab("requests");
      setBellOpen(true);
    },
    unreadChangelogs,
    unreadRequests,
  });

  return (
    <>
      <GlinkNotificationBell
        open={bellOpen}
        onOpenChange={setBellOpen}
        activeTab={bellTab}
        onTabChange={setBellTab}
        onOpenReport={(cat) => {
          setReportCategory(cat ?? "bug");
          setReportOpen(true);
        }}
      />

      <GlinkReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        defaultCategory={reportCategory}
        collectMeta={() => ({
          url: window.location.pathname,
          viewport: `${window.innerWidth}x${window.innerHeight}`,
        })}
      />
    </>
  );
}
```

### Seen vs Manual Read Semantics

Opening the **What's new** tab calls `POST /api/glink/changelogs/seen` only (`seen_at`). The red unread count on `<GlinkNotificationBell />` stays visible until the user explicitly clicks **Mark read** (per item) or **Mark all read**. Items can be toggled back with **Mark unread** (`DELETE /api/glink/changelogs/read`).

### Inline 6-Digit Email Verification

If `status.emailVerified` is `false` and no Glink account is linked, `<GlinkReportDialog />` automatically renders an inline 6-digit OTP verification step (`POST /verify/start` → `POST /verify/confirm`) and attaches `emailProof` to upload and submission requests. Verified app users never see this step.

### 2-Way Claim Handshake & OAuth 2.0 + PKCE

- Clicking **Sign in with Glink** opens `${baseUrl}/account/connect?popup=1` and strictly validates `event.origin === window.location.origin` and `event.data.type === "glink:oauth"` before refreshing status.
- Clicking **Claim requests** opens `<GlinkClaimModal />`, which runs `POST /account/claim-handoff` → `POST /account/claim/preview`, displays only verified-provenance requests with checkboxes and **Not mine** dismiss toggles, and confirms atomically via `POST /account/claim/confirm`.

## Themed Embeds

```tsx
import { GlinkEmbed } from "@kitze/glink/react";

// Public changelog widget
<GlinkEmbed
  kind="widget"
  username="kitze"
  projectSlug="artisto"
  theme="dark"
  backgroundColor="#141414"
/>

// Authenticated create-request embed (mints short-lived reporter session via BFF)
<GlinkEmbed
  kind="create-request"
  theme="dark"
  backgroundColor="#141414"
  authenticated
/>
```

## Framework-Agnostic Core (`@kitze/glink/core`)

React is optional when importing `@kitze/glink/core`:

```ts
import {
  createGlinkClient,
  createGlinkStore,
  buildGlinkEmbedUrl,
} from "@kitze/glink/core";

const client = createGlinkClient({ baseUrl: "/api/glink" });
const status = await client.getStatus();

const uploaded = await client.uploadFile(file, {
  onProgress: (p) => console.log(Math.round(p * 100)),
});

const embedUrl = buildGlinkEmbedUrl({
  username: "kitze",
  projectSlug: "artisto",
  kind: "version-summary",
  versionFrom: "2.0.0",
  versionTo: "2.4.0",
  theme: "dark",
  backgroundColor: "#141414",
});
```

## Exports

- `@kitze/glink` — Core + React re-exports
- `@kitze/glink/core` — `createGlinkClient`, `GlinkStore`, `createGlinkStore`, `buildGlinkEmbedUrl`, `validateGlinkUploadFile`, `GlinkApiError`, and full wire types (zero React dependency)
- `@kitze/glink/react` — `GlinkProvider`, hooks (`useGlink`, `useGlinkStatus`, `useGlinkBell`, `useGlinkChangelogs`, `useGlinkRequests`, `useGlinkThread`, `useGlinkUpload`, `useGlinkAccount`), components (`GlinkNotificationBell`, `GlinkReportDialog`, `GlinkThreadView`, `GlinkAttachmentPicker`, `GlinkClaimModal`, `GlinkEmbed`), and `createGlinkSpotlightCommands`
- `@kitze/glink/styles.css` — Themeable stylesheet using `--glink-*` CSS custom properties

## License

MIT
