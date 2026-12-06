/**
 * Pure idempotency handler for automation event write-backs.
 * Shared between Convex internal mutations and unit tests so duplicate
 * n8n retries never insert duplicate reminder records.
 */

export interface AutomationEventInput {
  idempotencyKey: string;
  loanId: string;
  eventType: "request_notification" | "overdue_reminder";
  status: "sent" | "failed" | "skipped";
  summary: string;
  sentAt: number;
  httpStatus?: number;
  errorDetail?: string;
}

export interface IdempotentStore {
  findByKey(key: string): Promise<{ _id: string } | null>;
  insertEvent(event: AutomationEventInput): Promise<string>;
  updateLoanLastActivity(
    loanId: string,
    activity: {
      eventType: "request_notification" | "overdue_reminder";
      summary: string;
      sentAt: number;
    }
  ): Promise<void>;
}

export async function recordAutomationEventIdempotent(
  store: IdempotentStore,
  input: AutomationEventInput
): Promise<{ deduplicated: boolean; eventId: string }> {
  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 4) {
    throw new Error("BAD_REQUEST: idempotencyKey is required.");
  }

  const existing = await store.findByKey(input.idempotencyKey);
  if (existing) {
    return { deduplicated: true, eventId: existing._id };
  }

  const eventId = await store.insertEvent(input);

  // Only surface successful notifications/reminders on the loan card UI
  if (input.status === "sent") {
    await store.updateLoanLastActivity(input.loanId, {
      eventType: input.eventType,
      summary: input.summary,
      sentAt: input.sentAt,
    });
  }

  return { deduplicated: false, eventId };
}
