import { v } from "convex/values";
import { mutation, query } from "./lib/convexServer";
import { resolveRole } from "./lib/rbac";
import { requireAdminUser, requireAuthenticatedUser } from "./lib/serverAuth";

/**
 * Upserts the signed-in Clerk user into Convex using minimal non-sensitive fields
 * (displayName only — never persists raw email/phone unless required).
 */
export const syncCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("UNAUTHENTICATED: Sign in required.");
    }

    const now = Date.now();
    const displayName =
      identity.name?.trim() ||
      identity.nickname?.trim() ||
      identity.givenName?.trim() ||
      "Neighbor";

    const resolvedRole = resolveRole({
      clerkId: identity.subject,
      jwtRole: (identity as Record<string, unknown>).role,
      adminClerkIdsEnv: process.env.ADMIN_CLERK_IDS,
    });

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (existing) {
      const nextRole = existing.role === "admin" ? "admin" : resolvedRole;
      if (existing.displayName !== displayName || existing.role !== nextRole) {
        await ctx.db.patch(existing._id, {
          displayName,
          role: nextRole,
          updatedAt: now,
        });
      }
      return {
        userId: existing._id,
        displayName,
        role: nextRole,
        isTrustedLender: existing.isTrustedLender,
      };
    }

    const userId = await ctx.db.insert("users", {
      clerkId: identity.subject,
      displayName,
      role: resolvedRole,
      isTrustedLender: false,
      createdAt: now,
      updatedAt: now,
    });

    return {
      userId,
      displayName,
      role: resolvedRole,
      isTrustedLender: false,
    };
  },
});

export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) return null;

    return {
      id: user._id,
      displayName: user.displayName,
      role: user.role,
      isTrustedLender: user.isTrustedLender,
    };
  },
});

/**
 * Admin-only: list all users to manage Trusted Lender status.
 */
export const listUsersForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminUser(ctx);
    const users = await ctx.db.query("users").collect();
    return users.map((u) => ({
      id: u._id,
      displayName: u.displayName,
      role: u.role,
      isTrustedLender: u.isTrustedLender,
      createdAt: u.createdAt,
    }));
  },
});

/**
 * Admin-only: mark or unmark a lender as "Trusted Lender".
 * Strictly enforced server-side inside Convex.
 */
export const setTrustedLender = mutation({
  args: {
    targetUserId: v.id("users"),
    isTrustedLender: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requireAdminUser(ctx);
    const target = await ctx.db.get(args.targetUserId);
    if (!target) {
      throw new Error("NOT_FOUND: User does not exist.");
    }
    await ctx.db.patch(args.targetUserId, {
      isTrustedLender: args.isTrustedLender,
      updatedAt: Date.now(),
    });
    return {
      id: target._id,
      displayName: target.displayName,
      isTrustedLender: args.isTrustedLender,
    };
  },
});

/**
 * Authenticated profile check helper.
 */
export const getMyProfile = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireAuthenticatedUser(ctx);
    return {
      id: user._id,
      displayName: user.displayName,
      role: user.role,
      isTrustedLender: user.isTrustedLender,
    };
  },
});
