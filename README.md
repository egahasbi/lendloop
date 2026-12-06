# LendLoop — Neighborhood Tool-Lending Board

> *"Borrow what you need. Lend what you don't."*

LendLoop is a neighborhood tool-lending web application built with **Next.js (App Router)**, **Clerk**, **Convex**, **TypeScript**, and **n8n** workflow automation. It is designed around server-enforced Role-Based Access Control (RBAC), strict public data minimization, bidirectional HMAC-SHA256 webhook verification, and idempotent automation write-backs.

---

## Architecture

```mermaid
flowchart LR
  U[Browser / Neighbor] -->|Public Read: name + category only| NEXT[Next.js App Router]
  U -->|Auth / Session| CLERK[Clerk Auth]
  NEXT -->|Clerk JWT| CONVEX[Convex Functions + DB]
  CLERK -.->|JWT Verification| CONVEX

  CONVEX -->|Outbound POST + HMAC-SHA256 + Timestamp| N8N1[n8n Workflow 01: Request Notifications]
  N8N2[n8n Workflow 02: Daily Overdue Reminders] -->|Signed GET /api/n8n/overdue-loans| CONVEX
  N8N2 -->|Signed POST /api/n8n/reminder-callback + idempotencyKey| CONVEX
  N8N1 -.->|On Error| N8N3[n8n Workflow 03: Error Handler]
  N8N2 -.->|On Error| N8N3
```

### Key Capabilities
- **Public Board (`/`):** Read-only list of available tools pulled from Convex (`tools:listPublicAvailable`), projecting **only** `id`, `name`, and `category` (zero owner details exposed at the API layer) with a `"Sign in to lend or borrow"` CTA wired to Clerk.
- **Authenticated Member Board (`/dashboard`):**
  - **All Tools:** Browse all tools with availability status (`Available` / `On Loan`), category filter chips, Trusted Lender badge, and borrow date-range requests.
  - **My Listings:** Create, edit, and delete only your own tools (`name`, `category`, `condition`, `description`).
  - **My Requests & Incoming Requests:** Track borrow requests, approve/decline requests on your own tools, mark loans returned, and view **recent automation activity** per loan (e.g., `"Reminder sent 2 days ago"`).
- **Server-Enforced RBAC (`convex/lib/rbac.ts` & `convex/lib/serverAuth.ts`):**
  - `admin`: Can remove any listing, view all loans across all neighbors, and mark/unmark any lender as `"Trusted Lender"`.
  - `user`: Can create/edit/delete only their own listings, cannot borrow their own tools, and can act only on requests involving their own tools.
  - Every rule is enforced inside Convex queries and mutations — never only in the UI.
- **Secured n8n Workflows (`n8n/workflows/`):**
  - `01-request-notification.json`: Verifies raw-body `HMAC-SHA256` signature + 300s timestamp replay window, strips extra fields, delivers notifications (Slack/Discord/email webhook or local mock log) with retries (`maxTries: 3`).
  - `02-overdue-reminders.json`: Daily 09:00 UTC schedule signs `GET /api/n8n/overdue-loans`, sends overdue reminders, and posts signed idempotent write-backs (`overdue:{loanId}:{YYYY-MM-DD}`) to `POST /api/n8n/reminder-callback`.
  - `03-error-handler.json`: Error Trigger workflow sanitizes failure metadata (redacting signature/bearer tokens) and emits visible alerts so automation failures never fail silently.

---

## Local Setup

### Prerequisites
- Node.js `>= 22`
- A free [Clerk](https://clerk.com) application (with a JWT Template named `convex`)
- A free [Convex](https://convex.dev) project
- Docker + Docker Compose (for self-hosted n8n), or an [n8n Cloud](https://n8n.io) workspace

### 1. Install Dependencies & Configure Environment
```bash
npm install
cp .env.example .env.local
```

Generate strong random secrets (never commit `.env` or `.env.local`):
```bash
openssl rand -hex 32   # use for LENDLOOP_WEBHOOK_SECRET
openssl rand -hex 16   # use for N8N_ENCRYPTION_KEY
```

Fill in `.env.local`:
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` & `CLERK_SECRET_KEY` (from Clerk Dashboard)
- `NEXT_PUBLIC_CONVEX_URL` & `CONVEX_SITE_URL` (printed by `npx convex dev`)

### 2. Start Convex & Configure Deployment Secrets
```bash
npx convex dev
```

In a second terminal, set the Convex server-side environment variables:
```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN "https://<your-clerk-domain>.clerk.accounts.dev"
npx convex env set ADMIN_CLERK_IDS "user_<your-admin-clerk-id>"
npx convex env set LENDLOOP_WEBHOOK_SECRET "<same-64-hex-secret-as-n8n>"
npx convex env set N8N_REQUEST_WEBHOOK_URL "http://localhost:5678/webhook/lendloop-request-event"
```

> **Tip for testing Admin role:** Add your Clerk User ID to `ADMIN_CLERK_IDS` (comma-separated) or set `publicMetadata: { "role": "admin" }` in Clerk and include `"role": "{{user.public_metadata.role}}"` in your Clerk `convex` JWT template claims.

### 3. Start Self-Hosted n8n via Docker Compose
Create a `.env` file alongside `docker-compose.yml` (using `.env.example` as reference) containing `N8N_ENCRYPTION_KEY`, `LENDLOOP_WEBHOOK_SECRET`, `CONVEX_SITE_URL`, and optional `NOTIFICATION_WEBHOOK_URL` / `ERROR_ALERT_WEBHOOK_URL`:

```bash
docker compose up -d
```

Open `http://localhost:5678`, complete initial n8n owner setup, and import the three workflows from `n8n/workflows/`:
1. `03-error-handler.json` (import & activate first, then note its workflow ID)
2. `01-request-notification.json` (attach `03-error-handler` under *Workflow Settings -> Error Workflow* and activate)
3. `02-overdue-reminders.json` (attach `03-error-handler` under *Workflow Settings -> Error Workflow* and activate)

> **Local tunnel note:** Because Convex Cloud actions invoke `N8N_REQUEST_WEBHOOK_URL` over the public internet, expose local `localhost:5678` via `cloudflared tunnel --url http://localhost:5678` or `ngrok http 5678` when testing outbound webhooks against a cloud Convex deployment (or point directly at n8n Cloud).

### 4. Run Next.js Locally
```bash
npm run dev
```

Visit `http://localhost:3000` (public read-only board) and sign in via Clerk to access `/dashboard`.

---

## Verification & Automated Tests

```bash
npm run typecheck   # Strict TypeScript check across Next.js, Convex, and tests
npm run lint        # ESLint Next.js + TypeScript checks
npm test            # Vitest suite: HMAC, RBAC, idempotency, and n8n workflow secret lint
npm run build       # Production Next.js build
```

---

## Security & Data-Minimization Decisions

Full details are documented in [docs/SECURITY_AND_PRIVACY.md](./docs/SECURITY_AND_PRIVACY.md). Key highlights:
1. **Strict public projection:** `tools:listPublicAvailable` passes every record through `sanitizePublicTool`, returning only `{ id, name, category }` — no `ownerId`, names, or contact details ever leave the server on unauthenticated routes.
2. **Defense-in-depth RBAC:** Every query and mutation calls `requireAuthenticatedUser` / `requireAdminUser` and pure policy guards in `convex/lib/rbac.ts`. Even a direct Convex API call bypassing the React UI is rejected with `FORBIDDEN` or `CONFLICT`.
3. **Bidirectional HMAC-SHA256 + 300s replay window:** Both Convex → n8n and n8n → Convex sign `${unixTimestamp}.${rawBody}` using `LENDLOOP_WEBHOOK_SECRET` and verify signatures with constant-time comparison (`timingSafeEqual` / `timingSafeEqualStrings`), rejecting tampered payloads and stale/replayed requests.
4. **Idempotent automation write-backs:** `automationEvents` enforces deduplication by `idempotencyKey` (e.g., `overdue:{loanId}:{YYYY-MM-DD}`). Safe retries never create duplicate reminder logs or spam borrowers twice in the same day.
5. **Secrets hygiene:** Exported n8n workflows reference `$env.*` exclusively — zero hardcoded secrets, URLs, or API keys are committed to the repository (enforced automatically by `tests/workflows-lint.test.ts`).

---

## What I Would Change to Run This in Production

Full engineering checklist in [docs/PRODUCTION_READINESS.md](./docs/PRODUCTION_READINESS.md):
- **Managed secrets & zero-downtime secret rotation:** Move `LENDLOOP_WEBHOOK_SECRET` into a secret manager (AWS Secrets Manager / Vault) and support dual-key verification (`CURRENT` + `PREVIOUS` secret) during key rotation windows.
- **Authoritative Clerk → Convex user sync via Clerk Webhooks (Svix-verified):** Sync user deletion, role revocation, and profile changes server-to-server rather than relying solely on client-side `syncCurrentUser` on login.
- **Rate limiting, CSP & security headers:** Add edge rate limiting on `/api/n8n/*` and borrow-request mutations, strict `Content-Security-Policy` headers, and abuse controls.
- **Production n8n topology:** Run n8n in queue mode (`EXECUTIONS_MODE=queue`) backed by managed PostgreSQL + Redis workers, enable n8n credentials vault instead of broad `$env` exposure, and persist dead-lettered webhook deliveries for replay.
- **Observability & auditability:** Forward structured logs and error telemetry to Sentry/Datadog with correlation IDs (`idempotencyKey`), track webhook failure rates, and maintain immutable append-only audit logs for admin moderation actions.
- **End-to-end tests:** Add Playwright E2E coverage with ephemeral Clerk test users and an isolated Convex staging deployment in CI.
