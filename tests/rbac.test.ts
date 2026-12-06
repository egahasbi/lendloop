import { describe, expect, it } from "vitest";
import {
  assertAdmin,
  assertCanDecideLoan,
  assertCanDeleteTool,
  assertCanEditTool,
  assertCanMarkReturned,
  assertCanRequestBorrow,
  resolveRole,
  sanitizePublicTool,
  type AuthActor,
} from "@convex/lib/rbac";

const alice: AuthActor = { userId: "user_alice", role: "user" };
const bob: AuthActor = { userId: "user_bob", role: "user" };
const admin: AuthActor = { userId: "user_admin", role: "admin" };

describe("RBAC & public data minimization", () => {
  it("strips all owner and internal fields on public tool projections", () => {
    const projected = sanitizePublicTool({
      _id: "tool_1",
      name: "Cordless Drill",
      category: "Power Tools",
      ownerId: "user_alice",
      description: "Private owner notes",
      condition: "Like New",
    });

    expect(projected).toEqual({
      id: "tool_1",
      name: "Cordless Drill",
      category: "Power Tools",
    });
    expect("ownerId" in projected).toBe(false);
    expect("description" in projected).toBe(false);
  });

  it("allows users to edit/delete only their own listings", () => {
    expect(() => assertCanEditTool(alice, "user_alice")).not.toThrow();
    expect(() => assertCanEditTool(bob, "user_alice")).toThrow(/FORBIDDEN/);

    expect(() => assertCanDeleteTool(alice, "user_alice")).not.toThrow();
    expect(() => assertCanDeleteTool(bob, "user_alice")).toThrow(/FORBIDDEN/);
  });

  it("allows admin to delete any listing and access admin actions, but denies standard users", () => {
    expect(() => assertCanDeleteTool(admin, "user_alice")).not.toThrow();
    expect(() => assertAdmin(admin)).not.toThrow();
    expect(() => assertAdmin(alice)).toThrow(/FORBIDDEN/);
  });

  it("prevents borrowing own tool and restricts loan decisions strictly to tool owner", () => {
    expect(() => assertCanRequestBorrow(alice, "user_alice")).toThrow(/BAD_REQUEST/);
    expect(() => assertCanRequestBorrow(bob, "user_alice")).not.toThrow();

    expect(() => assertCanDecideLoan(alice, "user_alice", "pending")).not.toThrow();
    expect(() => assertCanDecideLoan(bob, "user_alice", "pending")).toThrow(/FORBIDDEN/);
    expect(() => assertCanDecideLoan(alice, "user_alice", "approved")).toThrow(/CONFLICT/);

    expect(() => assertCanMarkReturned(alice, "user_alice", "approved")).not.toThrow();
    expect(() => assertCanMarkReturned(bob, "user_alice", "approved")).toThrow(/FORBIDDEN/);
    expect(() => assertCanMarkReturned(alice, "user_alice", "pending")).toThrow(/CONFLICT/);
  });

  it("resolves admin role from JWT claim or ADMIN_CLERK_IDS allowlist", () => {
    expect(resolveRole({ clerkId: "u1", jwtRole: "admin" })).toBe("admin");
    expect(
      resolveRole({ clerkId: "u2", jwtRole: "user", adminClerkIdsEnv: "u9, u2, u5" })
    ).toBe("admin");
    expect(
      resolveRole({ clerkId: "u3", jwtRole: undefined, adminClerkIdsEnv: "u9, u2" })
    ).toBe("user");
  });
});
