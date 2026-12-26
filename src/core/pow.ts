import type { IntakeChallenge } from "./intake-types.js";

type Challenge = Pick<IntakeChallenge, "difficultyBits" | "nonce"> &
  Partial<IntakeChallenge>;

/** Intake v1 checks the decimal solution, including zero, against the server nonce. */
export async function solveGlinkPow(
  challenge: Challenge,
  signal?: AbortSignal,
): Promise<string> {
  const { nonce, difficultyBits, algorithm, inputFormat } = challenge;
  if (
    !nonce ||
    !Number.isInteger(difficultyBits) ||
    difficultyBits < 0 ||
    difficultyBits > 18 ||
    (algorithm && algorithm !== "sha256-leading-zero-bits") ||
    (inputFormat && inputFormat !== "<nonce>:<solution>")
  ) {
    throw new Error("Unsupported Intake challenge.");
  }
  // Server timestamps cannot be compared to a potentially skewed device clock.
  const deadline = performance.now() + 300_000;
  const encoder = new TextEncoder();
  const batch = 256;
  const whole = Math.floor(difficultyBits / 8);
  const remaining = difficultyBits % 8;
  for (let start = 0; performance.now() < deadline; start += batch) {
    signal?.throwIfAborted();
    const hashes = await Promise.all(
      Array.from({ length: batch }, (_, i) =>
        crypto.subtle.digest(
          "SHA-256",
          encoder.encode(`${nonce}:${start + i}`),
        ),
      ),
    );
    signal?.throwIfAborted();
    if (performance.now() >= deadline) break;
    const index = hashes.findIndex((hash) => {
      const bytes = new Uint8Array(hash);
      for (let i = 0; i < whole; i++) if (bytes[i] !== 0) return false;
      return !remaining || bytes[whole]! >> (8 - remaining) === 0;
    });
    if (index >= 0) return String(start + index);
  }
  throw new Error("Intake challenge expired. Try again.");
}
