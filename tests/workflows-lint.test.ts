import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const WORKFLOW_DIR = path.resolve(__dirname, "../n8n/workflows");
const EXPECTED_FILES = [
  "01-request-notification.json",
  "02-overdue-reminders.json",
  "03-error-handler.json",
];

describe("Exported n8n workflow JSON integrity & secret hygiene", () => {
  it("contains all three exported workflows with valid JSON structure", () => {
    for (const file of EXPECTED_FILES) {
      const fullPath = path.join(WORKFLOW_DIR, file);
      expect(fs.existsSync(fullPath), `${file} should exist`).toBe(true);
      const raw = fs.readFileSync(fullPath, "utf8");
      const parsed = JSON.parse(raw);

      expect(typeof parsed.name).toBe("string");
      expect(Array.isArray(parsed.nodes)).toBe(true);
      expect(parsed.nodes.length).toBeGreaterThanOrEqual(3);
      expect(typeof parsed.connections).toBe("object");

      // Secret hygiene: no hardcoded Clerk keys, real URLs, or high-entropy bearer tokens
      expect(raw).not.toMatch(/sk_(live|test)_[a-zA-Z0-9]{10,}/);
      expect(raw).not.toMatch(/pk_(live|test)_[a-zA-Z0-9]{10,}/);
      expect(raw).not.toMatch(/https:\/\/hooks\.slack\.com\/services\//);
      expect(raw).not.toMatch(/https:\/\/discord\.com\/api\/webhooks\//);
    }
  });

  it("wires errorWorkflow and HTTP retries on operational workflows", () => {
    for (const file of ["01-request-notification.json", "02-overdue-reminders.json"]) {
      const parsed = JSON.parse(
        fs.readFileSync(path.join(WORKFLOW_DIR, file), "utf8")
      );
      expect(parsed.settings?.errorWorkflow).toBe("lendloop-error-handler");

      const httpNodes = parsed.nodes.filter(
        (n: { type?: string }) => n.type === "n8n-nodes-base.httpRequest"
      );
      expect(httpNodes.length).toBeGreaterThanOrEqual(1);
      for (const node of httpNodes) {
        expect(node.retryOnFail).toBe(true);
        expect(node.maxTries).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("verifies HMAC signing/checking uses $env.LENDLOOP_WEBHOOK_SECRET", () => {
    const wf1 = fs.readFileSync(
      path.join(WORKFLOW_DIR, "01-request-notification.json"),
      "utf8"
    );
    const wf2 = fs.readFileSync(
      path.join(WORKFLOW_DIR, "02-overdue-reminders.json"),
      "utf8"
    );

    expect(wf1).toContain("$env.LENDLOOP_WEBHOOK_SECRET");
    expect(wf1).toContain("timingSafeEqual");
    expect(wf2).toContain("$env.LENDLOOP_WEBHOOK_SECRET");
    expect(wf2).toContain("idempotencyKey");
  });
});
