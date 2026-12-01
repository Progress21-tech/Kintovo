# System context

Who and what Kintovo talks to today. Dashed lines are planned and not yet built.

```mermaid
flowchart LR
  business([Business users<br/>owners, admins, project managers])
  talent([Independent professionals])
  creators([Creators])
  staff([Kintovo staff<br/>Operations, Finance, Admin])

  subgraph kintovo[Kintovo platform]
    app[Next.js application on Vercel]
  end

  neon[(Neon PostgreSQL)]
  paga[Paga Engine<br/>Sandbox only; Live disabled]
  gemini[Gemini API<br/>OpenAI-compatible endpoint]
  smtp[SMTP provider]
  google[Google OAuth]
  merchant[Merchant attribution source<br/>webhook, disabled by default]
  objstore[(Object storage<br/>Neon Object Storage or R2)]
  n8n[n8n<br/>orchestration]
  monitor[Error monitoring and uptime]

  business --> app
  talent --> app
  creators --> app
  staff --> app
  app --> neon
  app <--> paga
  app --> gemini
  app --> smtp
  app <--> google
  merchant -. signed webhook .-> app
  app -. planned .-> objstore
  app -. planned events .-> n8n
  app -. planned .-> monitor
```

| External system | Direction | Purpose | Status |
|---|---|---|---|
| Neon PostgreSQL | App → DB | All records; file bytes on Vercel | In production |
| Paga Engine | Both ways | Virtual accounts, NGN payouts, USD collections, compensation transfers, webhooks | Sandbox. Live payments are disabled in code (`PAGA_ENVIRONMENT`). |
| Gemini | App → API | Brief scoping, brainstorming, profile enhancement | Optional; the rules engine is the fallback |
| SMTP | App → SMTP | Account and notification email | Needs production credentials |
| Google OAuth | Both ways | Sign-in | Optional (enabled by environment variables) |
| Attribution webhook | Merchant → App | Campaign sales events | Disabled unless `ATTRIBUTION_LIVE_ENABLED` is set |
| Object storage | App → bucket | File bytes | Planned (ADR-001) |
| n8n | App → n8n | Notifications, reporting, AI automations | Planned (ADR-005). There is no integration today. |
| Monitoring | App → service | Alerts | Planned (ADR-008) |
