# AGENTS.md — `@kitze/glink`

Reusable zero-dependency TypeScript core + React 19 UI package for Glink host app BFFs (`/api/glink/*`).

## Layout

- `src/core/` — Framework-agnostic wire types, typed BFF client + direct presigned upload, embed URL builder, and `useSyncExternalStore`-compatible `GlinkStore`. Zero React imports allowed in `src/core*` or `src/desktop.ts`.
- `src/desktop.ts` — Framework-agnostic Electron/desktop client (`@kitze/glink/desktop`) with `credentials: "omit"`, host auth header resolution, `glk_desk_` OTP session storage, and RFC 8252 system-browser OAuth + polling.
- `src/react/` — `GlinkProvider`, hooks, `GlinkNotificationBell`, `GlinkReportDialog`, `GlinkThreadView`, `GlinkAttachmentPicker`, `GlinkClaimModal`, `GlinkEmbed`, `GlinkBugReporter` (zero-BFF, no provider), and `createGlinkSpotlightCommands`.
- `src/styles.css` — Self-contained CSS with `--glink-*` custom properties supporting light & dark themes.

## Commands

```bash
pnpm typecheck
pnpm test
pnpm build
```

## Guardrails

- Keep `@kitze/glink/core` and `@kitze/glink/desktop` 100% React-free and zero-dependency.
- Never auto-mark changelogs as `read` on Bell open — only mark `seen` (`POST /changelogs/seen`). Unread counts clear only via explicit user action (`markChangelogsRead`).
- Never send host-app headers, cookies, or API keys to presigned object-storage `PUT` URLs.
- Always enforce strict origin validation on `postMessage` handlers (OAuth popup: `window.location.origin` + `type === "glink:oauth"`; embed resize: expected embed origin + iframe `contentWindow`).
- Keep UI labels concise and tool-grade — no narrative copy or slogans.
