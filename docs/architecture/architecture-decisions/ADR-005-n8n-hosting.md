# ADR-005: n8n role and hosting

**Status:** Proposed.

- **Current situation.** There is no n8n integration in Kintovo. The owner's connected n8n instance has no Kintovo workflows.
- **Problem.** The owner wants to use n8n and Claude via MCP for automation without making them a critical dependency or a second source of truth.
- **Options considered.**
  - n8n Cloud.
  - Self-hosted Community Edition on a VM.
  - No n8n; everything in the app.
- **Evidence.**
  - n8n documents the Community Edition as free and usable indefinitely.
  - It recommends PostgreSQL for production and Redis only for queue mode.
  - The licence page could not be retrieved during the audit.
- **Recommendation.**
  - Self-hosted Community Edition (Docker Compose, its own Postgres, TLS, 2FA, backups).
  - It receives signed outbox events.
  - It calls back only through scoped `/api/automation/*` endpoints.
  - It is never given database or payment credentials.
- **Reason.**
  - It preserves the owner's tooling.
  - It keeps business rules and money in validated application code.
  - It avoids trial lock-in.
- **Trade-offs.** A VM to operate and patch, and n8n's own backups.
- **Cost.** About $5–25 a month for the VM (estimate).
- **Security.**
  - HMAC-signed webhooks with timestamps.
  - Per-workflow tokens with scopes.
  - Minimal payloads with no identity or bank data.
  - The encryption key is backed up offline.
- **Migration.** New; nothing to move.
- **Reversal.** Disable event delivery. The application works without n8n.
- **Open item.** The owner should confirm the licence terms for the intended use.
