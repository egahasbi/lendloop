# Security & Data-Minimization Design — LendLoop

This document explains the concrete security and privacy controls implemented in LendLoop.

## 1. Data Minimization by Surface

| Surface | Exposed Fields | Deliberately Excluded |
|---|---|---|
| Public board (`GET /` → `tools:listPublicAvailable`) | `id`, `name`, `category` | `ownerId`, owner display name, email, phone, address, loan history |
| Member board (`tools:listAllForMembers`) | Tool metadata + `ownerDisplayName`, `ownerIsTrustedLender` | Clerk IDs, email addresses, physical addresses, internal role flags |
| Outbound n8n webhook (`webhooks:dispatchRequestNotification`) | `idempotencyKey`, `eventType`, `loanId`, `toolName`, `dateRange`, `recipientDisplayName`, `actorDisplayName` | User emails, Clerk tokens, tool descriptions, unrelated loan data |
| Inbound n8n overdue endpoint (`GET /api/n8n/overdue-loans`) | `loanId`, `idempotencyKey`, `toolName`, `borrowerDisplayName`, `dueDate`, `daysOverdue` | Borrower PII, owner details, historical returned loans |
| n8n Error Handler (`03-error-handler.json`) | Workflow name, node name, execution ID, sanitized error snippet | Signature headers (`sha256=...`) and `Bearer` tokens (regex-redacted) |

## 2. Server-Enforced RBAC (Convex Boundary)

All access control decisions are implemented in `convex/lib/rbac.ts` and invoked inside Convex queries and mutations (`convex/tools.ts`, `convex/loans.ts`, `convex/users.ts`):

- **Unauthenticated callers** can only read `tools:listPublicAvailable`. Every other query/mutation throws `UNAUTHENTICATED`.
- **Standard `user` role:**
  - `createTool`: always binds `ownerId = currentUser._id` (client cannot spoof `ownerId`).
  - `updateTool`: fails with `FORBIDDEN` unless `tool.ownerId === currentUser._id`.
  - `deleteTool`: fails with `FORBIDDEN` unless `tool.ownerId === currentUser._id` (or `role === "admin"`). Non-admins cannot delete a tool while an approved loan is active.
  - `requestBorrow`: rejects self-borrowing (`tool.ownerId === currentUser._id`) and rejects overlapping date ranges against existing approved loans atomically inside Convex's serializable transaction.
  - `approveRequest`, `declineRequest`, `markReturned`: restricted exclusively to `loan.ownerId === currentUser._id` with strict state-machine transitions (`pending -> approved | declined`, `approved -> returned`).
- **`admin` role:**
  - Granted strictly via Clerk JWT `role === "admin"` claim or server-side `ADMIN_CLERK_IDS` env allowlist (never writable from client mutations).
  - Authorized to call `deleteTool` on any listing, `loans:listAllLoansForAdmin`, `users:listUsersForAdmin`, and `users:setTrustedLender`.

## 3. Bidirectional Webhook Authentication & Replay Protection

Implemented in `convex/lib/hmac.ts` and mirrored in `n8n/workflows/01-request-notification.json` and `02-overdue-reminders.json`:

- **Signing input:** `${unixTimestampSeconds}.${rawBody}` (for `GET /api/n8n/overdue-loans`, canonical body is `"GET:/api/n8n/overdue-loans"`).
- **Algorithm:** `HMAC-SHA256` with shared secret `LENDLOOP_WEBHOOK_SECRET` (minimum 16 chars enforced at runtime).
- **Constant-time verification:** Prevents timing side-channel attacks (`timingSafeEqualStrings` in Web Crypto / `crypto.timingSafeEqual` in Node.js).
- **Replay window:** Requests whose `X-LendLoop-Timestamp` skews more than `±300 seconds` from server time are rejected with `401 Unauthorized`.
- **Raw-body hashing:** Signatures are computed over the exact raw wire body prior to JSON parsing to avoid serialization mismatch bypasses.

## 4. Idempotent Automation Write-Backs & Failure Visibility

- Daily overdue reminders construct a deterministic key: `overdue:{loanId}:{YYYY-MM-DD}`.
- `loans:recordAutomationEventInternal` checks the indexed `automationEvents.by_idempotency_key` table before writing. Duplicate callbacks return `{ ok: true, deduplicated: true }` without creating duplicate records or re-notifying borrowers.
- Outbound Convex webhooks retry transient `5xx`/`429`/network errors up to 3 attempts and persist failed outcomes (`status: "failed"`) in `automationEvents`.
- Both operational n8n workflows bind `errorWorkflow: "lendloop-error-handler"` and configure HTTP node retries (`retryOnFail: true`, `maxTries: 3`) so failures are surfaced rather than swallowed.
