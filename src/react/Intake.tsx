import { useEffect, useState } from "react";
import { isGlinkVideoMime } from "../core/client.js";
import { isAllowedRemoteUrl } from "../core/embed.js";
import type { IntakeClaimLink, IntakeDigest } from "../core/intake-types.js";
import type { GlinkAttachment } from "../core/types.js";
import { useGlink } from "./context.js";

export function PrivateMedia({ attachment }: { attachment: GlinkAttachment }) {
  const {
    client: { intake },
  } = useGlink();
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!intake) return;
    const controller = new AbortController();
    let url: string | undefined;
    setSrc(undefined);
    setFailed(false);
    // Always reconstruct the authenticated endpoint from the ID, never trust a returned URL.
    void intake
      .getAttachment(attachment.id, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [intake, attachment.id]);

  if (!intake || failed) return <span>Attachment unavailable</span>;
  if (!src) return <span>Loading…</span>;
  return isGlinkVideoMime(attachment.mimeType) ? (
    <video src={src} controls playsInline className="glink-media-video" />
  ) : (
    <a
      href={src}
      download={attachment.fileName ?? "attachment"}
      className="glink-media-link"
    >
      <img
        src={src}
        alt={attachment.fileName ?? "Attachment"}
        className="glink-media-img"
      />
    </a>
  );
}

export function ClaimLink({
  id,
  initial,
}: {
  id: string;
  initial?: IntakeClaimLink;
}) {
  const {
    client: { intake },
    openExternalUrl,
  } = useGlink();
  const [link, setLink] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const remaining = link ? Date.parse(link.claimExpiresAt) - now : 0;
  useEffect(() => {
    if (!link) return;
    const delay = Date.parse(link.claimExpiresAt) - Date.now();
    if (!(delay > 0)) return;
    const update = () => setNow(Date.now());
    const clock = setInterval(update, 60_000);
    const expiry = setTimeout(() => {
      clearInterval(clock);
      update();
    }, delay);
    return () => {
      clearTimeout(expiry);
      clearInterval(clock);
    };
  }, [link]);

  if (!intake) return null;
  const valid =
    link &&
    remaining > 0 &&
    isAllowedRemoteUrl(link.claimUrl) &&
    new URL(link.claimUrl).origin === new URL(intake.baseUrl).origin;
  async function renew() {
    if (!intake) return;
    setBusy(true);
    setError("");
    try {
      setLink(await intake.createClaimLink(id));
      setNow(Date.now());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create claim link.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glink-claim-link">
      {valid ? (
        <>
          <a
            href={link.claimUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="glink-link-btn"
            onClick={
              openExternalUrl
                ? async (event) => {
                    event.preventDefault();
                    try {
                      await openExternalUrl(link.claimUrl);
                    } catch {
                      setError("Could not open claim link.");
                    }
                  }
                : undefined
            }
          >
            Claim on Glink
          </a>
          <span>
            {remaining > 59 * 60_000
              ? "Valid for 1 hour"
              : `Expires in ${Math.ceil(remaining / 60_000)} min`}
          </span>
        </>
      ) : (
        <button
          type="button"
          className="glink-link-btn"
          disabled={busy}
          onClick={renew}
        >
          {busy ? "Creating…" : link ? "Get new claim link" : "Get claim link"}
        </button>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

const groupNames = {
  features: "Features",
  improvements: "Improvements",
  bugFixes: "Bug fixes",
  other: "Other",
};

export function GlinkDigestView({ digest }: { digest: IntakeDigest }) {
  if (digest.direction !== "upgrade" || !digest.releaseCount) {
    return (
      <div className="glink-empty">
        {digest.direction === "current"
          ? "You’re up to date."
          : "No new updates."}
      </div>
    );
  }
  return (
    <article className="glink-digest">
      <h3>{digest.title}</h3>
      {(Object.keys(groupNames) as (keyof typeof groupNames)[]).map((key) => {
        const items = digest.groups[key];
        return (
          items.length > 0 && (
            <section key={key}>
              <h4>{groupNames[key]}</h4>
              <ul>
                {items.map((item) => (
                  <li key={item.id}>{item.title}</li>
                ))}
              </ul>
            </section>
          )
        );
      })}
      {digest.releases.flatMap((release) =>
        release.entries.map((entry) => (
          <p className="glink-entry-text" key={entry.id}>
            {entry.emoji && `${entry.emoji} `}
            {entry.content}
          </p>
        )),
      )}
    </article>
  );
}
