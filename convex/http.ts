import { httpRouter, makeFunctionReference } from "convex/server";
import { httpAction } from "./lib/convexServer";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifySignedRequest,
} from "./lib/hmac";

const getOverdueLoansRef = makeFunctionReference<
  "query",
  { todayUtc: string },
  Array<{
    loanId: string;
    idempotencyKey: string;
    toolName: string;
    borrowerDisplayName: string;
    dueDate: string;
    daysOverdue: number;
  }>
>("loans:getOverdueLoansInternal");

const recordAutomationEventRef = makeFunctionReference<
  "mutation",
  {
    idempotencyKey: string;
    loanId: any;
    eventType: "request_notification" | "overdue_reminder";
    status: "sent" | "failed" | "skipped";
    summary: string;
    sentAt: number;
    httpStatus?: number;
    errorDetail?: string;
  },
  { deduplicated: boolean; eventId: string }
>("loans:recordAutomationEventInternal");

const http = httpRouter();

function jsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
}

/**
 * GET /api/n8n/overdue-loans
 * Called daily by the n8n Overdue Reminders workflow.
 * Verifies inbound HMAC-SHA256 signature over `${timestamp}.GET:/api/n8n/overdue-loans`.
 */
http.route({
  path: "/api/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.LENDLOOP_WEBHOOK_SECRET ?? "";
    const verify = await verifySignedRequest({
      secret,
      timestampHeader: request.headers.get(TIMESTAMP_HEADER),
      signatureHeader: request.headers.get(SIGNATURE_HEADER),
      rawBody: "GET:/api/n8n/overdue-loans",
    });

    if (!verify.ok) {
      return jsonResponse({ error: "Unauthorized", reason: verify.reason }, 401);
    }

    const todayUtc = new Date().toISOString().slice(0, 10);
    const loans = await ctx.runQuery(getOverdueLoansRef, { todayUtc });

    return jsonResponse({
      date: todayUtc,
      count: loans.length,
      loans,
    });
  }),
});

/**
 * POST /api/n8n/reminder-callback
 * Called by n8n after sending an overdue reminder.
 * Verifies inbound HMAC-SHA256 signature over raw JSON body and persists idempotently.
 */
http.route({
  path: "/api/n8n/reminder-callback",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.LENDLOOP_WEBHOOK_SECRET ?? "";
    const rawBody = await request.text();

    const verify = await verifySignedRequest({
      secret,
      timestampHeader: request.headers.get(TIMESTAMP_HEADER),
      signatureHeader: request.headers.get(SIGNATURE_HEADER),
      rawBody,
    });

    if (!verify.ok) {
      return jsonResponse({ error: "Unauthorized", reason: verify.reason }, 401);
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    const idempotencyKey =
      typeof parsed.idempotencyKey === "string" ? parsed.idempotencyKey.trim() : "";
    const loanId = typeof parsed.loanId === "string" ? parsed.loanId.trim() : "";
    const status =
      parsed.status === "sent" || parsed.status === "failed" || parsed.status === "skipped"
        ? parsed.status
        : "sent";
    const summary =
      typeof parsed.summary === "string" && parsed.summary.trim().length > 0
        ? parsed.summary.trim().slice(0, 140)
        : "Reminder sent";

    if (!idempotencyKey || !loanId) {
      return jsonResponse(
        { error: "Missing required fields: idempotencyKey and loanId" },
        400
      );
    }

    try {
      const result = await ctx.runMutation(recordAutomationEventRef, {
        idempotencyKey,
        loanId,
        eventType: "overdue_reminder",
        status,
        summary,
        sentAt:
          typeof parsed.sentAt === "number" && Number.isFinite(parsed.sentAt)
            ? parsed.sentAt
            : Date.now(),
        errorDetail:
          typeof parsed.errorDetail === "string"
            ? parsed.errorDetail.slice(0, 300)
            : undefined,
      });

      return jsonResponse({
        ok: true,
        deduplicated: result.deduplicated,
        eventId: result.eventId,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to record callback";
      const code = msg.startsWith("NOT_FOUND") ? 404 : 500;
      return jsonResponse({ error: msg }, code);
    }
  }),
});

export default http;
