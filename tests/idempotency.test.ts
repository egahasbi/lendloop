import { describe, expect, it } from "vitest";
import {
  assertValidDateRange,
  buildOverdueIdempotencyKey,
  computeOverdueDays,
  dateRangesOverlap,
  formatRelativeActivity,
} from "@convex/lib/dates";
import {
  recordAutomationEventIdempotent,
  type AutomationEventInput,
} from "@convex/lib/idempotency";

describe("Idempotent automation write-backs & loan date rules", () => {
  it("deduplicates repeated callbacks sharing the same idempotencyKey", async () => {
    const events = new Map<string, AutomationEventInput & { _id: string }>();
    const loanActivityUpdates: Array<{ loanId: string; summary: string }> = [];

    const store = {
      findByKey: async (key: string) => events.get(key) ?? null,
      insertEvent: async (event: AutomationEventInput) => {
        const id = `evt_${events.size + 1}`;
        events.set(event.idempotencyKey, { ...event, _id: id });
        return id;
      },
      updateLoanLastActivity: async (
        loanId: string,
        activity: { summary: string }
      ) => {
        loanActivityUpdates.push({ loanId, summary: activity.summary });
      },
    };

    const key = buildOverdueIdempotencyKey("loan_42", "2026-12-06");

    const first = await recordAutomationEventIdempotent(store, {
      idempotencyKey: key,
      loanId: "loan_42",
      eventType: "overdue_reminder",
      status: "sent",
      summary: "Reminder sent",
      sentAt: 1_765_000_000_000,
    });

    const retry = await recordAutomationEventIdempotent(store, {
      idempotencyKey: key,
      loanId: "loan_42",
      eventType: "overdue_reminder",
      status: "sent",
      summary: "Reminder sent",
      sentAt: 1_765_000_005_000,
    });

    expect(first).toEqual({ deduplicated: false, eventId: "evt_1" });
    expect(retry).toEqual({ deduplicated: true, eventId: "evt_1" });
    expect(events.size).toBe(1);
    expect(loanActivityUpdates).toHaveLength(1);
  });

  it("validates date ranges, detects overlaps, computes overdue days, and formats activity", () => {
    expect(() => assertValidDateRange("2026-12-01", "2026-12-05")).not.toThrow();
    expect(() => assertValidDateRange("2026-12-05", "2026-12-01")).toThrow(/BAD_REQUEST/);
    expect(() => assertValidDateRange("2026-02-30", "2026-03-02")).toThrow(/BAD_REQUEST/);

    expect(dateRangesOverlap("2026-12-01", "2026-12-05", "2026-12-05", "2026-12-08")).toBe(true);
    expect(dateRangesOverlap("2026-12-01", "2026-12-05", "2026-12-06", "2026-12-08")).toBe(false);

    expect(computeOverdueDays("2026-12-04", "2026-12-06")).toBe(2);
    expect(computeOverdueDays("2026-12-06", "2026-12-06")).toBe(0);

    const now = 1_765_000_000_000;
    expect(formatRelativeActivity("Reminder sent", now - 2 * 86_400_000, now)).toBe(
      "Reminder sent 2 days ago"
    );
    expect(formatRelativeActivity("Reminder sent", now - 3 * 3_600_000, now)).toBe(
      "Reminder sent 3h ago"
    );
  });
});
