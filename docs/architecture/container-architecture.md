# Container architecture

## Current (verified 1 December 2026)

```mermaid
flowchart TB
  browser[Browser]
  subgraph vercel[Vercel: functions in iad1, edge in front]
    rsc[Server Components<br/>50 pages]
    actions[Server Actions<br/>90 actions in 28 modules]
    routes[Route handlers<br/>files, health, jobs, webhooks, auth]
    after[after callbacks<br/>emails, Paga provisioning]
    cron[Vercel Cron<br/>daily 07:00 UTC]
  end
  subgraph server[src/server domain modules]
    access[access, permissions,<br/>project-access, file-access]
    domain[workflow, scoping, matching,<br/>campaigns, attribution, disputes]
    pay[payment-providers, paga*, payments]
    storage[storage adapter:<br/>database or local driver]
    notify[notifications, email]
    ai[scope-service]
  end
  neon[(Neon PostgreSQL<br/>records and file bytes)]
  ext[Paga, Gemini, SMTP, Google]

  browser --> rsc & actions & routes
  rsc & actions & routes --> server
  cron --> routes
  actions --> after
  server --> neon
  pay & ai & notify --> ext
```

Everything runs as one Next.js deployment. There is no separate worker, queue, cache or object store.

## Target

```mermaid
flowchart TB
  browser[Browser]
  subgraph vercel[Vercel: one Next.js app, unchanged]
    web[Pages, Server Actions, route handlers]
    jobs[Job runner route<br/>Vercel Cron every 5 min on Pro]
  end
  subgraph modules[Modular monolith: src/server]
    domains[Domain modules]
    outbox[Outbox writer<br/>inside each transaction]
    gw[AI gateway]
    payads[Payment adapters]
    store[Storage adapters:<br/>S3-compatible, database, local]
  end
  neon[(Neon PostgreSQL<br/>records, outbox, jobs)]
  bucket[(Object storage)]
  n8n[n8n, self-hosted<br/>notifications, reports, AI automations]
  mon[Error monitoring and uptime]
  ext[Paga and other providers, AI models, SMTP]

  browser --> web
  browser -- presigned upload and download --> bucket
  web --> modules
  jobs --> modules
  domains --> outbox --> neon
  store --> bucket
  jobs -- signed event delivery --> n8n
  n8n -- scoped API with service token --> web
  gw & payads --> ext
  web & jobs --> mon
```

What changes:

1. File bytes move to object storage (ADR-001).
2. Side effects become outbox rows processed by a scheduled job runner with retries (ADR-004).
3. n8n receives events and calls back only through explicit, scoped endpoints (ADR-005).
4. AI calls go through one gateway module (ADR-006).
5. Monitoring is added (ADR-008).

The application stays one deployable (ADR-002).
