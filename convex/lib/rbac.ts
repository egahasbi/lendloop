/**
 * Pure, server-enforced Role-Based Access Control (RBAC) & data-minimization rules.
 * Every Convex query and mutation delegates authorization checks to these functions
 * so rules are never enforced only in the UI and can be exhaustively unit-tested.
 */

export type UserRole = "user" | "admin";

export interface AuthActor {
  userId: string;
  role: UserRole;
}

export interface PublicToolProjection {
  id: string;
  name: string;
  category: string;
}

/**
 * Strict public data minimization: public listing responses expose ONLY
 * tool id, name, and category — never ownerId, owner displayName, or contact info.
 */
export function sanitizePublicTool(tool: {
  _id: string;
  name: string;
  category: string;
  ownerId?: string;
  description?: string;
  condition?: string;
}): PublicToolProjection {
  return {
    id: tool._id,
    name: tool.name,
    category: tool.category,
  };
}

export function assertAdmin(actor: AuthActor): void {
  if (actor.role !== "admin") {
    throw new Error("FORBIDDEN: Admin role required.");
  }
}

/**
 * Only the listing owner may edit their own tool.
 */
export function assertCanEditTool(actor: AuthActor, toolOwnerId: string): void {
  if (actor.userId !== toolOwnerId) {
    throw new Error("FORBIDDEN: Users can only edit their own listings.");
  }
}

/**
 * Owners may delete their own listings; admins may remove ANY listing.
 */
export function assertCanDeleteTool(actor: AuthActor, toolOwnerId: string): void {
  if (actor.role === "admin") {
    return;
  }
  if (actor.userId !== toolOwnerId) {
    throw new Error("FORBIDDEN: Only the listing owner or an admin can delete this listing.");
  }
}

/**
 * Borrowers cannot borrow their own tools.
 */
export function assertCanRequestBorrow(actor: AuthActor, toolOwnerId: string): void {
  if (actor.userId === toolOwnerId) {
    throw new Error("BAD_REQUEST: You cannot request to borrow your own tool.");
  }
}

/**
 * Only the tool owner can approve or decline an incoming borrow request.
 */
export function assertCanDecideLoan(
  actor: AuthActor,
  loanOwnerId: string,
  currentStatus: string
): void {
  if (actor.userId !== loanOwnerId) {
    throw new Error("FORBIDDEN: Only the tool owner can approve or decline this request.");
  }
  if (currentStatus !== "pending") {
    throw new Error(`CONFLICT: Cannot decide a request in '${currentStatus}' status.`);
  }
}

/**
 * Only the tool owner can mark an approved loan as returned.
 */
export function assertCanMarkReturned(
  actor: AuthActor,
  loanOwnerId: string,
  currentStatus: string
): void {
  if (actor.userId !== loanOwnerId) {
    throw new Error("FORBIDDEN: Only the tool owner can mark this loan as returned.");
  }
  if (currentStatus !== "approved") {
    throw new Error(`CONFLICT: Only approved loans can be marked returned (got '${currentStatus}').`);
  }
}

/**
 * Resolve role deterministically from Clerk JWT claims + optional bootstrap ADMIN_CLERK_IDS env var.
 */
export function resolveRole(params: {
  clerkId: string;
  jwtRole?: unknown;
  adminClerkIdsEnv?: string;
}): UserRole {
  if (params.jwtRole === "admin") {
    return "admin";
  }
  const allowlist = (params.adminClerkIdsEnv ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowlist.includes(params.clerkId)) {
    return "admin";
  }
  return "user";
}
