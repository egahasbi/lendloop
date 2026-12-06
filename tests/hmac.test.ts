import { describe, expect, it } from "vitest";
import {
  signPayload,
  timingSafeEqualStrings,
  verifySignedRequest,
} from "@convex/lib/hmac";

const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("HMAC-SHA256 webhook signing & verification", () => {
  it("verifies a valid signed request within the 300s replay window", async () => {
    const now = 1_765_000_000;
    const body = JSON.stringify({ loanId: "loan_123", status: "sent" });
    const sig = await signPayload(TEST_SECRET, now - 45, body);

    const res = await verifySignedRequest({
      secret: TEST_SECRET,
      timestampHeader: String(now - 45),
      signatureHeader: sig,
      rawBody: body,
      nowSeconds: now,
    });

    expect(res).toEqual({ ok: true });
  });

  it("rejects tampered payloads even when timestamp is valid", async () => {
    const now = 1_765_000_000;
    const originalBody = JSON.stringify({ loanId: "loan_123", status: "sent" });
    const tamperedBody = JSON.stringify({ loanId: "loan_123", status: "failed" });
    const sig = await signPayload(TEST_SECRET, now, originalBody);

    const res = await verifySignedRequest({
      secret: TEST_SECRET,
      timestampHeader: String(now),
      signatureHeader: sig,
      rawBody: tamperedBody,
      nowSeconds: now,
    });

    expect(res.ok).toBe(false);
    expect(res.reason).toBe("signature_mismatch");
  });

  it("rejects replayed requests older than 300 seconds", async () => {
    const now = 1_765_000_000;
    const staleTs = now - 301;
    const body = "GET:/api/n8n/overdue-loans";
    const sig = await signPayload(TEST_SECRET, staleTs, body);

    const res = await verifySignedRequest({
      secret: TEST_SECRET,
      timestampHeader: String(staleTs),
      signatureHeader: sig,
      rawBody: body,
      nowSeconds: now,
    });

    expect(res.ok).toBe(false);
    expect(res.reason).toBe("timestamp_outside_replay_window");
  });

  it("rejects signatures signed with a different secret", async () => {
    const now = 1_765_000_000;
    const body = '{"ok":true}';
    const sig = await signPayload("ffffffffffffffffffffffffffffffff", now, body);

    const res = await verifySignedRequest({
      secret: TEST_SECRET,
      timestampHeader: String(now),
      signatureHeader: sig,
      rawBody: body,
      nowSeconds: now,
    });

    expect(res.ok).toBe(false);
    expect(res.reason).toBe("signature_mismatch");
  });

  it("rejects missing headers and malformed signatures", async () => {
    const res1 = await verifySignedRequest({
      secret: TEST_SECRET,
      timestampHeader: null,
      signatureHeader: null,
      rawBody: "{}",
    });
    expect(res1.reason).toBe("missing_signature_headers");

    const res2 = await verifySignedRequest({
      secret: TEST_SECRET,
      timestampHeader: String(Math.floor(Date.now() / 1000)),
      signatureHeader: "md5=deadbeef",
      rawBody: "{}",
    });
    expect(res2.reason).toBe("malformed_signature_format");
  });

  it("compares equal and unequal strings accurately", () => {
    expect(timingSafeEqualStrings("abc123", "abc123")).toBe(true);
    expect(timingSafeEqualStrings("abc123", "abc124")).toBe(false);
    expect(timingSafeEqualStrings("abc", "abcd")).toBe(false);
  });
});
