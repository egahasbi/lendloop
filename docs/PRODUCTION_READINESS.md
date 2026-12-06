# Production Readiness Notes — LendLoop

If taking LendLoop from a neighborhood take-home prototype into a production multi-tenant SaaS application, these are the concrete changes I would prioritize first:

1. **Authoritative Identity & Role Lifecycle (Clerk Webhooks)**
   - Add a Svix-verified `POST /api/webhooks/clerk` endpoint in Convex to handle `user.updated`, `user.deleted`, and organization/role changes server-to-server.
   - Revoke `admin` immediately when removed in Clerk (currently `syncCurrentUser` preserves an existing DB `admin` flag defensively; in production, Clerk organization roles/custom claims should be the single source of truth).

2. **Secret Management & Zero-Downtime Rotation**
   - Store `LENDLOOP_WEBHOOK_SECRET` and notification credentials in a dedicated secrets manager (AWS Secrets Manager / HashiCorp Vault) rather than static `.env` files.
   - Support dual-key HMAC verification (`LENDLOOP_WEBHOOK_SECRET` + `LENDLOOP_WEBHOOK_SECRET_PREVIOUS`) so signing keys can be rotated regularly without dropping in-flight webhooks.
   - In n8n, disable `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` and migrate secrets into encrypted n8n Custom Credentials so individual code nodes cannot read arbitrary container environment variables.

3. **Production n8n Reliability & Scaling**
   - Run n8n in `EXECUTIONS_MODE=queue` backed by managed PostgreSQL and Redis workers (instead of single-container SQLite) so scheduled overdue reminders and webhook bursts scale horizontally with zero lost executions.
   - Add a Dead-Letter Queue (DLQ) replay path for permanently failed outbound notifications from Convex so operators can inspect and replay failed events after downstream outages recover.

4. **Rate Limiting, HTTP Security Headers & Abuse Protection**
   - Enforce per-IP and per-user rate limits on `/api/n8n/*` and high-write mutations (`createTool`, `requestBorrow`).
   - Add strict HTTP security headers in Next.js (`Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`).

5. **Auditability, Compliance & Observability**
   - Emit structured JSON logs with correlation IDs (`idempotencyKey`, `requestId`) to Datadog/Sentry across Next.js, Convex, and n8n, with alerting on HMAC verification spikes (potential probing/abuse) and overdue-job failures.
   - Add an immutable `auditLogs` table recording every admin moderation action (`deleteTool`, `setTrustedLender`) with actor ID, target ID, reason, and timestamp.
   - In a regulated domain (such as healthcare/clinician tooling), enforce strict PII encryption at rest, short retention windows for notification logs, Business Associate Agreements (BAAs) with auth/DB/automation sub-processors, and zero clinical/sensitive content inside third-party webhook payloads.

6. **Automated End-to-End & Schema Migration Testing**
   - Add Playwright E2E tests against an ephemeral staging deployment verifying public minimization, cross-user RBAC denial, loan lifecycle transitions, and live n8n callback write-backs before every production release.
