import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./lib/convexServer";
import {
  assertValidDateRange,
  buildOverdueIdempotencyKey,
  computeOverdueDays,
  dateRangesOverlap,
} from "./lib/dates";
import { recordAutomationEventIdempotent } from "./lib/idempotency";
import {
  assertCanDecideLoan,
  assertCanMarkReturned,
  assertCanRequestBorrow,
} from "./lib/rbac";
import {
  requireAdminUser,
  requireAuthenticatedUser,
  toActor,
} from "./lib/serverAuth";

const dispatchRequestNotificationRef = makeFunctionReference<
  "action",
  {
    eventKey: string;
    loanId: string;
    eventType: "request_created" | "request_approved" | "request_declined" | "loan_returned";
    toolName: string;
    startDate: string;
    endDate: string;
    recipientDisplayName: string;
    actorDisplayName: string;
  },
  void
>("webhooks:dispatchRequestNotification");

async function enrichLoan(
  ctx: { db: { get: (id: any) => Promise<any> } },
  loan: any
) {
  const [tool, owner, borrower] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.ownerId),
    ctx.db.get(loan.borrowerId),
  ]);
  const todayUtc = new Date().toISOString().slice(0, 10);
  const daysOverdue =
    loan.status === "approved" ? computeOverdueDays(loan.endDate, todayUtc) : 0;

  return {
    id: loan._id,
    toolId: loan.toolId,
    toolName: tool?.name ?? "(Removed listing)",
    toolCategory: tool?.category ?? "Other",
    ownerDisplayName: owner?.displayName ?? "Neighbor",
    ownerIsTrustedLender: owner?.isTrustedLender ?? false,
    borrowerDisplayName: borrower?.displayName ?? "Neighbor",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    isOverdue: daysOverdue > 0,
    daysOverdue,
    lastAutomationEvent: loan.lastAutomationEvent ?? null,
    createdAt: loan.createdAt,
    updatedAt: loan.updatedAt,
  };
}

export const listMyRequests = query({
  args: {},
  handler: async (ctx) => {
    const currentUser = await requireAuthenticatedUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", currentUser._id))
      .collect();

    const sorted = loans.sort((a, b) => b.createdAt - a.createdAt);
    return Promise.all(sorted.map((loan) => enrichLoan(ctx, loan)));
  },
});

export const listIncomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const currentUser = await requireAuthenticatedUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", currentUser._id))
      .collect();

    const sorted = loans.sort((a, b) => b.createdAt - a.createdAt);
    return Promise.all(sorted.map((loan) => enrichLoan(ctx, loan)));
  },
});

/**
 * Admin-only: view all loans across all neighbors.
 */
export const listAllLoansForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminUser(ctx);
    const loans = await ctx.db.query("loans").collect();
    const sorted = loans.sort((a, b) => b.createdAt - a.createdAt);
    return Promise.all(sorted.map((loan) => enrichLoan(ctx, loan)));
  },
});

export const requestBorrow = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireAuthenticatedUser(ctx);
    assertValidDateRange(args.startDate, args.endDate);

    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new Error("NOT_FOUND: Tool listing not found.");
    }

    assertCanRequestBorrow(toActor(currentUser), tool.ownerId);

    // Prevent overlapping approved loans for the same tool
    const existingLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .collect();

    const conflicting = existingLoans.find(
      (loan) =>
        loan.status === "approved" &&
        dateRangesOverlap(loan.startDate, loan.endDate, args.startDate, args.endDate)
    );
    if (conflicting) {
      throw new Error(
        `CONFLICT: Tool is already booked between ${conflicting.startDate} and ${conflicting.endDate}.`
      );
    }

    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: currentUser._id,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });

    const owner = await ctx.db.get(tool.ownerId);

    // Schedule outbound HMAC-signed n8n notification asynchronously
    await ctx.scheduler.runAfter(0, dispatchRequestNotificationRef, {
      eventKey: `req-created:${loanId}:${now}`,
      loanId,
      eventType: "request_created",
      toolName: tool.name,
      startDate: args.startDate,
      endDate: args.endDate,
      recipientDisplayName: owner?.displayName ?? "Lender",
      actorDisplayName: currentUser.displayName,
    });

    return { id: loanId };
  },
});

export const approveRequest = mutation({
  args: {
    loanId: v.id("loans"),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireAuthenticatedUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error("NOT_FOUND: Borrow request not found.");
    }

    assertCanDecideLoan(toActor(currentUser), loan.ownerId, loan.status);

    const tool = await ctx.db.get(loan.toolId);
    if (!tool) {
      throw new Error("NOT_FOUND: Associated tool listing no longer exists.");
    }

    // Re-check date overlap atomically inside Convex transaction
    const peerLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", loan.toolId))
      .collect();

    const conflict = peerLoans.find(
      (other) =>
        other._id !== loan._id &&
        other.status === "approved" &&
        dateRangesOverlap(other.startDate, other.endDate, loan.startDate, loan.endDate)
    );
    if (conflict) {
      throw new Error(
        `CONFLICT: Another approved loan overlaps (${conflict.startDate} to ${conflict.endDate}).`
      );
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, { status: "approved", updatedAt: now });
    await ctx.db.patch(tool._id, { status: "on_loan", updatedAt: now });

    const borrower = await ctx.db.get(loan.borrowerId);
    await ctx.scheduler.runAfter(0, dispatchRequestNotificationRef, {
      eventKey: `req-approved:${loan._id}:${now}`,
      loanId: loan._id,
      eventType: "request_approved",
      toolName: tool.name,
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientDisplayName: borrower?.displayName ?? "Borrower",
      actorDisplayName: currentUser.displayName,
    });

    return { id: loan._id, status: "approved" as const };
  },
});

export const declineRequest = mutation({
  args: {
    loanId: v.id("loans"),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireAuthenticatedUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error("NOT_FOUND: Borrow request not found.");
    }

    assertCanDecideLoan(toActor(currentUser), loan.ownerId, loan.status);

    const now = Date.now();
    await ctx.db.patch(loan._id, { status: "declined", updatedAt: now });

    const [tool, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.borrowerId),
    ]);

    await ctx.scheduler.runAfter(0, dispatchRequestNotificationRef, {
      eventKey: `req-declined:${loan._id}:${now}`,
      loanId: loan._id,
      eventType: "request_declined",
      toolName: tool?.name ?? "Tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientDisplayName: borrower?.displayName ?? "Borrower",
      actorDisplayName: currentUser.displayName,
    });

    return { id: loan._id, status: "declined" as const };
  },
});

export const markReturned = mutation({
  args: {
    loanId: v.id("loans"),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireAuthenticatedUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error("NOT_FOUND: Loan not found.");
    }

    assertCanMarkReturned(toActor(currentUser), loan.ownerId, loan.status);

    const now = Date.now();
    await ctx.db.patch(loan._id, { status: "returned", updatedAt: now });

    // Only flip tool back to available if no other approved loans remain on it
    const tool = await ctx.db.get(loan.toolId);
    if (tool) {
      const siblingLoans = await ctx.db
        .query("loans")
        .withIndex("by_tool", (q) => q.eq("toolId", loan.toolId))
        .collect();
      const hasOtherApproved = siblingLoans.some(
        (other) => other._id !== loan._id && other.status === "approved"
      );
      if (!hasOtherApproved) {
        await ctx.db.patch(tool._id, { status: "available", updatedAt: now });
      }
    }

    const borrower = await ctx.db.get(loan.borrowerId);
    await ctx.scheduler.runAfter(0, dispatchRequestNotificationRef, {
      eventKey: `loan-returned:${loan._id}:${now}`,
      loanId: loan._id,
      eventType: "loan_returned",
      toolName: tool?.name ?? "Tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientDisplayName: borrower?.displayName ?? "Borrower",
      actorDisplayName: currentUser.displayName,
    });

    return { id: loan._id, status: "returned" as const };
  },
});

/**
 * Internal query invoked by HMAC-authenticated HTTP endpoint GET /api/n8n/overdue-loans.
 * Returns ONLY the minimal fields n8n needs to dispatch an overdue reminder (data minimization).
 */
export const getOverdueLoansInternal = internalQuery({
  args: {
    todayUtc: v.string(),
  },
  handler: async (ctx, args) => {
    const approvedLoans = await ctx.db
      .query("loans")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();

    const overdue = approvedLoans.filter(
      (loan) => computeOverdueDays(loan.endDate, args.todayUtc) > 0
    );

    const results = [];
    for (const loan of overdue) {
      const idempotencyKey = buildOverdueIdempotencyKey(loan._id, args.todayUtc);
      const alreadySentToday = await ctx.db
        .query("automationEvents")
        .withIndex("by_idempotency_key", (q) =>
          q.eq("idempotencyKey", idempotencyKey)
        )
        .unique();

      if (alreadySentToday) {
        continue;
      }

      const [tool, borrower] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.borrowerId),
      ]);

      results.push({
        loanId: loan._id,
        idempotencyKey,
        toolName: tool?.name ?? "Borrowed tool",
        borrowerDisplayName: borrower?.displayName ?? "Neighbor",
        dueDate: loan.endDate,
        daysOverdue: computeOverdueDays(loan.endDate, args.todayUtc),
      });
    }

    return results;
  },
});

/**
 * Internal idempotent write-back used by both outbound webhook dispatchers
 * and inbound n8n reminder callbacks (POST /api/n8n/reminder-callback).
 */
export const recordAutomationEventInternal = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.id("loans"),
    eventType: v.union(
      v.literal("request_notification"),
      v.literal("overdue_reminder")
    ),
    status: v.union(
      v.literal("sent"),
      v.literal("failed"),
      v.literal("skipped")
    ),
    summary: v.string(),
    sentAt: v.number(),
    httpStatus: v.optional(v.number()),
    errorDetail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error("NOT_FOUND: Loan does not exist.");
    }

    return recordAutomationEventIdempotent(
      {
        findByKey: async (key) =>
          ctx.db
            .query("automationEvents")
            .withIndex("by_idempotency_key", (q) => q.eq("idempotencyKey", key))
            .unique(),
        insertEvent: async (event) =>
          ctx.db.insert("automationEvents", {
            idempotencyKey: event.idempotencyKey,
            loanId: args.loanId,
            eventType: event.eventType,
            status: event.status,
            summary: event.summary,
            sentAt: event.sentAt,
            httpStatus: event.httpStatus,
            errorDetail: event.errorDetail,
          }),
        updateLoanLastActivity: async (_loanId, activity) => {
          await ctx.db.patch(args.loanId, {
            lastAutomationEvent: activity,
            updatedAt: Date.now(),
          });
        },
      },
      {
        ...args,
        loanId: args.loanId,
      }
    );
  },
});
