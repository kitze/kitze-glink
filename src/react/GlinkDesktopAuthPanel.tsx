import { useEffect, useState, type KeyboardEvent } from "react";
import { useGlinkAccount } from "./context.js";

export interface GlinkDesktopAuthPanelProps {
  initialEmail?: string;
  onAuthenticated?: () => void;
}

export function GlinkDesktopAuthPanel({
  initialEmail = "",
  onAuthenticated,
}: GlinkDesktopAuthPanelProps) {
  const { startDesktopAuth, confirmDesktopAuth } = useGlinkAccount();

  const [email, setEmail] = useState(initialEmail);
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const trimmedEmail = email.trim();
  const canSend = trimmedEmail.length > 3 && trimmedEmail.includes("@");

  const handleSendCode = async () => {
    if (!canSend || sending || resendCooldown > 0) return;
    setSending(true);
    setError(null);
    try {
      const res = await startDesktopAuth(trimmedEmail);
      setChallengeId(res.challengeId);
      setSentEmail(trimmedEmail);
      setResendCooldown(res.resendAfterSeconds || 60);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to send verification code.",
      );
    } finally {
      setSending(false);
    }
  };

  const handleVerifyCode = async () => {
    if (!challengeId || !sentEmail || otpCode.length !== 6 || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      await confirmDesktopAuth({
        challengeId,
        email: sentEmail,
        code: otpCode,
      });
      setChallengeId(null);
      setSentEmail(null);
      setOtpCode("");
      setResendCooldown(0);
      onAuthenticated?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Invalid verification code.",
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleEmailKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void handleSendCode();
    }
  };

  const handleOtpKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void handleVerifyCode();
    }
  };

  return (
    <div
      className="glink-verify-box glink-desktop-auth"
      data-testid="glink-desktop-auth"
    >
      <div className="glink-verify-row">
        <span className="glink-verify-label">
          {challengeId
            ? "Enter the 6-digit code from your email"
            : initialEmail
              ? "Email address"
              : "Verify email"}
        </span>
      </div>

      <div className="glink-verify-input-row">
        <input
          type="email"
          autoComplete="email"
          placeholder="Email"
          aria-label="Email"
          className="glink-input glink-desktop-email-input"
          value={email}
          disabled={sending || verifying}
          onChange={(e) => {
            const next = e.target.value;
            setEmail(next);
            if (sentEmail && next.trim() !== sentEmail) {
              setChallengeId(null);
              setSentEmail(null);
              setOtpCode("");
            }
          }}
          onKeyDown={handleEmailKeyDown}
        />
        <button
          type="button"
          className="glink-btn glink-btn-secondary glink-btn-xs"
          onClick={handleSendCode}
          disabled={!canSend || sending || verifying || resendCooldown > 0}
        >
          {sending
            ? "Sending…"
            : resendCooldown > 0
              ? `Resend (${resendCooldown}s)`
              : challengeId
                ? "Resend code"
                : "Send code"}
        </button>
      </div>

      {challengeId && (
        <div className="glink-verify-input-row">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={6}
            placeholder="6-digit code"
            aria-label="Verification code"
            className="glink-input glink-otp-input"
            value={otpCode}
            disabled={verifying}
            onChange={(e) =>
              setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
            onKeyDown={handleOtpKeyDown}
          />
          <button
            type="button"
            className="glink-btn glink-btn-primary glink-btn-xs"
            onClick={handleVerifyCode}
            disabled={otpCode.length !== 6 || verifying}
          >
            {verifying ? "Verifying…" : "Verify"}
          </button>
        </div>
      )}

      {error && (
        <div className="glink-field-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
