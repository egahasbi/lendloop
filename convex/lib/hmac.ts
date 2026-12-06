/**
 * Bidirectional HMAC-SHA256 signing and verification using Web Crypto API.
 * Compatible with both Convex's V8/Node runtimes and Vitest (Node 22+).
 *
 * Wire format:
 *   Header `X-LendLoop-Timestamp`: Unix epoch seconds (string)
 *   Header `X-LendLoop-Signature`: `sha256=<64-char-lowercase-hex>`
 *   Signed message: `${timestamp}.${rawBody}`
 */

export const SIGNATURE_HEADER = "x-lendloop-signature";
export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const DEFAULT_REPLAY_WINDOW_SECONDS = 300; // 5 minutes

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Constant-time string comparison to prevent timing side-channel leaks.
 */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signPayload(
  secret: string,
  timestampSeconds: number,
  rawBody: string
): Promise<string> {
  if (!secret || secret.trim().length < 16) {
    throw new Error("Webhook secret must be configured and at least 16 characters.");
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const message = `${timestampSeconds}.${rawBody}`;
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return `sha256=${toHex(mac)}`;
}

export interface VerifyResult {
  ok: boolean;
  reason?: string;
}

export async function verifySignedRequest(params: {
  secret: string;
  timestampHeader: string | null;
  signatureHeader: string | null;
  rawBody: string;
  nowSeconds?: number;
  replayWindowSeconds?: number;
}): Promise<VerifyResult> {
  const {
    secret,
    timestampHeader,
    signatureHeader,
    rawBody,
    nowSeconds = Math.floor(Date.now() / 1000),
    replayWindowSeconds = DEFAULT_REPLAY_WINDOW_SECONDS,
  } = params;

  if (!secret || secret.trim().length < 16) {
    return { ok: false, reason: "server_secret_unconfigured" };
  }
  if (!timestampHeader || !signatureHeader) {
    return { ok: false, reason: "missing_signature_headers" };
  }
  if (!/^\d+$/.test(timestampHeader.trim())) {
    return { ok: false, reason: "invalid_timestamp_format" };
  }

  const ts = Number(timestampHeader.trim());
  const skew = Math.abs(nowSeconds - ts);
  if (skew > replayWindowSeconds) {
    return { ok: false, reason: "timestamp_outside_replay_window" };
  }

  const normalizedSig = signatureHeader.trim().toLowerCase();
  if (!/^sha256=[0-9a-f]{64}$/.test(normalizedSig)) {
    return { ok: false, reason: "malformed_signature_format" };
  }

  const expected = await signPayload(secret, ts, rawBody);
  if (!timingSafeEqualStrings(expected, normalizedSig)) {
    return { ok: false, reason: "signature_mismatch" };
  }

  return { ok: true };
}
