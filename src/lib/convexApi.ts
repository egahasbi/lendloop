import { makeFunctionReference } from "convex/server";

export interface PublicTool {
  id: string;
  name: string;
  category: string;
}

export interface MemberTool {
  id: string;
  name: string;
  category: string;
  condition: string;
  description: string;
  status: "available" | "on_loan";
  ownerDisplayName: string;
  ownerIsTrustedLender: boolean;
  isMine: boolean;
  canDelete: boolean;
  createdAt: number;
}

export interface MyListing {
  id: string;
  name: string;
  category: string;
  condition: string;
  description: string;
  status: "available" | "on_loan";
  createdAt: number;
}

export interface AutomationActivity {
  eventType: "request_notification" | "overdue_reminder";
  summary: string;
  sentAt: number;
}

export interface LoanItem {
  id: string;
  toolId: string;
  toolName: string;
  toolCategory: string;
  ownerDisplayName: string;
  ownerIsTrustedLender: boolean;
  borrowerDisplayName: string;
  startDate: string;
  endDate: string;
  status: "pending" | "approved" | "declined" | "returned";
  isOverdue: boolean;
  daysOverdue: number;
  lastAutomationEvent: AutomationActivity | null;
  createdAt: number;
  updatedAt: number;
}

export interface CurrentUser {
  id: string;
  displayName: string;
  role: "user" | "admin";
  isTrustedLender: boolean;
}

export interface AdminUserItem {
  id: string;
  displayName: string;
  role: "user" | "admin";
  isTrustedLender: boolean;
  createdAt: number;
}

export const convexApi = {
  users: {
    syncCurrentUser: makeFunctionReference<
      "mutation",
      Record<string, never>,
      {
        userId: string;
        displayName: string;
        role: "user" | "admin";
        isTrustedLender: boolean;
      }
    >("users:syncCurrentUser"),
    getCurrentUser: makeFunctionReference<
      "query",
      Record<string, never>,
      CurrentUser | null
    >("users:getCurrentUser"),
    listUsersForAdmin: makeFunctionReference<
      "query",
      Record<string, never>,
      AdminUserItem[]
    >("users:listUsersForAdmin"),
    setTrustedLender: makeFunctionReference<
      "mutation",
      { targetUserId: string; isTrustedLender: boolean },
      { id: string; displayName: string; isTrustedLender: boolean }
    >("users:setTrustedLender"),
  },
  tools: {
    listPublicAvailable: makeFunctionReference<
      "query",
      Record<string, never>,
      PublicTool[]
    >("tools:listPublicAvailable"),
    listAllForMembers: makeFunctionReference<
      "query",
      { category?: string },
      MemberTool[]
    >("tools:listAllForMembers"),
    listMyListings: makeFunctionReference<
      "query",
      Record<string, never>,
      MyListing[]
    >("tools:listMyListings"),
    createTool: makeFunctionReference<
      "mutation",
      { name: string; category: string; condition: string; description: string },
      { id: string }
    >("tools:createTool"),
    updateTool: makeFunctionReference<
      "mutation",
      {
        toolId: string;
        name: string;
        category: string;
        condition: string;
        description: string;
      },
      { id: string }
    >("tools:updateTool"),
    deleteTool: makeFunctionReference<
      "mutation",
      { toolId: string },
      { deleted: boolean; id: string }
    >("tools:deleteTool"),
  },
  loans: {
    listMyRequests: makeFunctionReference<
      "query",
      Record<string, never>,
      LoanItem[]
    >("loans:listMyRequests"),
    listIncomingRequests: makeFunctionReference<
      "query",
      Record<string, never>,
      LoanItem[]
    >("loans:listIncomingRequests"),
    listAllLoansForAdmin: makeFunctionReference<
      "query",
      Record<string, never>,
      LoanItem[]
    >("loans:listAllLoansForAdmin"),
    requestBorrow: makeFunctionReference<
      "mutation",
      { toolId: string; startDate: string; endDate: string },
      { id: string }
    >("loans:requestBorrow"),
    approveRequest: makeFunctionReference<
      "mutation",
      { loanId: string },
      { id: string; status: "approved" }
    >("loans:approveRequest"),
    declineRequest: makeFunctionReference<
      "mutation",
      { loanId: string },
      { id: string; status: "declined" }
    >("loans:declineRequest"),
    markReturned: makeFunctionReference<
      "mutation",
      { loanId: string },
      { id: string; status: "returned" }
    >("loans:markReturned"),
  },
};
