import type { GenericId } from "convex/values";
import type { MutationCtx, QueryCtx } from "./convexServer";
import { assertAdmin, resolveRole, type AuthActor, type UserRole } from "./rbac";

export interface AuthenticatedUser {
  _id: GenericId<"users">;
  clerkId: string;
  displayName: string;
  role: UserRole;
  isTrustedLender: boolean;
}

/**
 * Resolve the currently authenticated Clerk identity into a Convex user document.
 * Throws UNAUTHENTICATED if no valid Clerk JWT is attached.
 */
export async function requireAuthenticatedUser(
  ctx: QueryCtx | MutationCtx
): Promise<AuthenticatedUser> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new Error("UNAUTHENTICATED: Sign in with Clerk to access this resource.");
  }

  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .unique();

  if (!user) {
    throw new Error("USER_NOT_SYNCED: Call users.syncCurrentUser before performing actions.");
  }

  // Re-evaluate admin privilege defensively from both stored role and JWT/bootstrap allowlist
  const effectiveRole: UserRole =
    user.role === "admin"
      ? "admin"
      : resolveRole({
          clerkId: identity.subject,
          jwtRole: (identity as Record<string, unknown>).role,
          adminClerkIdsEnv: process.env.ADMIN_CLERK_IDS,
        });

  return {
    _id: user._id,
    clerkId: user.clerkId,
    displayName: user.displayName,
    role: effectiveRole,
    isTrustedLender: user.isTrustedLender,
  };
}

export function toActor(user: AuthenticatedUser): AuthActor {
  return { userId: user._id, role: user.role };
}

export async function requireAdminUser(
  ctx: QueryCtx | MutationCtx
): Promise<AuthenticatedUser> {
  const user = await requireAuthenticatedUser(ctx);
  assertAdmin(toActor(user));
  return user;
}
