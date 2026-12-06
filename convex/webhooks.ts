import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { internalAction } from "./lib/convexServer";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  signPayload,
} from "./lib/hmac";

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

const EVENT_LABELS: Record<string, string> = {
  request_created: "Borrow request notification sent",
  request_approved: "Approval notification sent",
  request_declined: "Decline notification sent",
  loan_returned: "Return confirmation sent",
};

/**
 * Outbound HMAC-signed webhook dispatcher from Convex to n8n.
 * - Sends ONLY minimal fields needed for notification (no owner/borrower PII or Clerk IDs).
 * - Signs `${timestamp}.${rawBody}` with HMAC-SHA256 using LENDLOOP_WEBHOOK_SECRET.
 * - Retries up to 3 times with exponential backoff on transient 5xx/network failures.
 * - Persists delivery/failure outcome idempotently so failures are always visible.
 */
export const dispatchRequestNotification = internalAction({
  args: {
    eventKey: v.string(),
    loanId: v.string(),
    eventType: v.union(
      v.literal("request_created"),
      v.literal("request_approved"),
      v.literal("request_declined"),
      v.literal("loan_returned")
    ),
    toolName: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    recipientDisplayName: v.string(),
    actorDisplayName: v.string(),
  },
  handler: async (ctx, args) => {
    const webhookUrl = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.LENDLOOP_WEBHOOK_SECRET;
    const now = Date.now();

    if (!webhookUrl || !secret) {
      await ctx.runMutation(recordAutomationEventRef, {
        idempotencyKey: args.eventKey,
        loanId: args.loanId,
        eventType: "request_notification",
        status: "skipped",
        summary: "Notification skipped (n8n webhook env not configured)",
        sentAt: now,
      });
      return;
    }

    // Minimal payload — data minimization: no email, phone, address, or auth tokens
    const payload = {
      idempotencyKey: args.eventKey,
      eventType: args.eventType,
      loanId: args.loanId,
      toolName: args.toolName,
      dateRange: `${args.startDate} to ${args.endDate}`,
      recipientDisplayName: args.recipientDisplayName,
      actorDisplayName: args.actorDisplayName,
      emittedAt: new Date(now).toISOString(),
    };
    const rawBody = JSON.stringify(payload);

    let lastStatus: number | undefined;
    let lastError: string | undefined;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const tsSeconds = Math.floor(Date.now() / 1000);
        const signature = await signPayload(secret, tsSeconds, rawBody);

        const response = await fetch(webhookUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            [TIMESTAMP_HEADER]: String(tsSeconds),
            [SIGNATURE_HEADER]: signature,
            "x-idempotency-key": args.eventKey,
          },
          body: rawBody,
        });

        lastStatus = response.status;
        if (response.ok) {
          await ctx.runMutation(recordAutomationEventRef, {
            idempotencyKey: args.eventKey,
            loanId: args.loanId,
            eventType: "request_notification",
            status: "sent",
            summary: EVENT_LABELS[args.eventType] ?? "Notification sent",
            sentAt: Date.now(),
            httpStatus: response.status,
          });
          return;
        }

        lastError = `HTTP ${response.status}`;
        // Do not retry permanent 4xx client/signature errors
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          break;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : "Network error";
      }

      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, attempt * 500));
      }
    }

    await ctx.runMutation(recordAutomationEventRef, {
      idempotencyKey: args.eventKey,
      loanId: args.loanId,
      eventType: "request_notification",
      status: "failed",
      summary: "Notification delivery failed",
      sentAt: Date.now(),
      httpStatus: lastStatus,
      errorDetail: lastError ?? "Unknown delivery error",
    });
  },
});
