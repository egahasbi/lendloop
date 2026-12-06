import { v } from "convex/values";
import { mutation, query } from "./lib/convexServer";
import {
  assertCanDeleteTool,
  assertCanEditTool,
  sanitizePublicTool,
} from "./lib/rbac";
import { requireAuthenticatedUser, toActor } from "./lib/serverAuth";

/**
 * PUBLIC READ-ONLY QUERY (unauthenticated).
 * Enforces strict data minimization at the backend query boundary:
 * returns ONLY available tools with `{ id, name, category }` — ZERO owner details.
 */
export const listPublicAvailable = query({
  args: {},
  handler: async (ctx) => {
    const availableTools = await ctx.db
      .query("tools")
      .withIndex("by_status", (q) => q.eq("status", "available"))
      .collect();

    return availableTools
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((tool) => sanitizePublicTool(tool));
  },
});

/**
 * AUTHENTICATED QUERY: all tools with availability status and category filtering.
 * Exposes minimal owner badge info (displayName + isTrustedLender), never email/Clerk ID.
 */
export const listAllForMembers = query({
  args: {
    category: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireAuthenticatedUser(ctx);

    const tools =
      args.category && args.category !== "All"
        ? await ctx.db
            .query("tools")
            .withIndex("by_category", (q) => q.eq("category", args.category!))
            .collect()
        : await ctx.db.query("tools").collect();

    const ownerCache = new Map<
      string,
      { displayName: string; isTrustedLender: boolean }
    >();

    const results = await Promise.all(
      tools
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(async (tool) => {
          let ownerInfo = ownerCache.get(tool.ownerId);
          if (!ownerInfo) {
            const owner = await ctx.db.get(tool.ownerId);
            ownerInfo = {
              displayName: owner?.displayName ?? "Neighbor",
              isTrustedLender: owner?.isTrustedLender ?? false,
            };
            ownerCache.set(tool.ownerId, ownerInfo);
          }

          return {
            id: tool._id,
            name: tool.name,
            category: tool.category,
            condition: tool.condition,
            description: tool.description,
            status: tool.status,
            ownerDisplayName: ownerInfo.displayName,
            ownerIsTrustedLender: ownerInfo.isTrustedLender,
            isMine: tool.ownerId === currentUser._id,
            canDelete:
              currentUser.role === "admin" || tool.ownerId === currentUser._id,
            createdAt: tool.createdAt,
          };
        })
    );

    return results;
  },
});

/**
 * AUTHENTICATED QUERY: listings owned by the signed-in user.
 */
export const listMyListings = query({
  args: {},
  handler: async (ctx) => {
    const currentUser = await requireAuthenticatedUser(ctx);
    const mine = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", currentUser._id))
      .collect();

    return mine
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((tool) => ({
        id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        status: tool.status,
        createdAt: tool.createdAt,
      }));
  },
});

export const createTool = mutation({
  args: {
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireAuthenticatedUser(ctx);

    const name = args.name.trim();
    const category = args.category.trim();
    const condition = args.condition.trim();
    const description = args.description.trim();

    if (name.length < 2 || name.length > 80) {
      throw new Error("BAD_REQUEST: Tool name must be between 2 and 80 characters.");
    }
    if (description.length < 4 || description.length > 400) {
      throw new Error("BAD_REQUEST: Description must be between 4 and 400 characters.");
    }

    const now = Date.now();
    const toolId = await ctx.db.insert("tools", {
      ownerId: currentUser._id,
      name,
      category,
      condition,
      description,
      status: "available",
      createdAt: now,
      updatedAt: now,
    });

    return { id: toolId };
  },
});

export const updateTool = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireAuthenticatedUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new Error("NOT_FOUND: Tool listing not found.");
    }

    assertCanEditTool(toActor(currentUser), tool.ownerId);

    const name = args.name.trim();
    const description = args.description.trim();
    if (name.length < 2 || name.length > 80) {
      throw new Error("BAD_REQUEST: Tool name must be between 2 and 80 characters.");
    }
    if (description.length < 4 || description.length > 400) {
      throw new Error("BAD_REQUEST: Description must be between 4 and 400 characters.");
    }

    await ctx.db.patch(args.toolId, {
      name,
      category: args.category.trim(),
      condition: args.condition.trim(),
      description,
      updatedAt: Date.now(),
    });

    return { id: args.toolId };
  },
});

/**
 * RBAC: owners can delete their own listing; admins can remove ANY listing.
 * Blocks deletion if an active approved loan is currently out unless admin overrides.
 */
export const deleteTool = mutation({
  args: {
    toolId: v.id("tools"),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireAuthenticatedUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new Error("NOT_FOUND: Tool listing not found.");
    }

    assertCanDeleteTool(toActor(currentUser), tool.ownerId);

    const toolLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .collect();

    const activeLoan = toolLoans.find((l) => l.status === "approved");
    if (activeLoan && currentUser.role !== "admin") {
      throw new Error(
        "CONFLICT: Cannot delete a tool while it has an active approved loan. Mark it returned first."
      );
    }

    // Decline any open pending requests cleanly before removing listing
    const now = Date.now();
    for (const loan of toolLoans) {
      if (loan.status === "pending") {
        await ctx.db.patch(loan._id, { status: "declined", updatedAt: now });
      }
    }

    await ctx.db.delete(args.toolId);
    return { deleted: true, id: args.toolId };
  },
});
