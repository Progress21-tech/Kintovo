# Automation (n8n) and AI architecture

## 1. Findings

- **n8n is not integrated with Kintovo.** There is no n8n URL, webhook or client in the code. The n8n instance connected to Claude through MCP (read on 1 December 2026) has 16 workflows, all for an unrelated project, and none for Kintovo. The Stage 2 brief's "existing n8n investment" is the owner's tooling and experience, not part of the running product.
- **AI** is one OpenAI-compatible call in `src/server/scope-service.ts`:
  - provider default `gemini`, model `gemini-3.8-flash`, with fallbacks to `gemini-3.6-flash` and `gemini-3.1-flash-lite`;
  - structured output validated with Zod (`scopePlanSchema`);
  - a deterministic rules engine (`RULES_V1`) when AI is not configured or fails;
  - prompt version `kintovo-scope-v2`.
- Capabilities in use: brief scoping, scope brainstorming, and specialist and creator profile enhancement.
- AI requests are not logged and their cost is not tracked. That is release gate item 11 in the gap audit.
- No AI agent has access to the database or to payment providers. That should stay the default.

## 2. n8n: role and limits

| Kintovo application (authoritative) | n8n (orchestration) |
|---|---|
| Business rules, state machines, permissions | Notification fan-out (email, WhatsApp or Slack later) |
| Authentication and sessions | Scheduled reports and digests |
| Agreements, obligations, ledger, payment status | AI automations that *propose* outputs, such as summaries and portfolio extraction |
| Provider calls that move money | Integrations with third-party tools (CRM, sheets) |
| Database consistency | Backup trigger for the job runner |

How they connect:

- **Kintovo → n8n:** the outbox delivers selected events (`project.completed`, `milestone.approved`, `campaign.content.published` and similar) to one n8n webhook. Each payload carries an HMAC-SHA256 signature over the body and a timestamp. Payloads carry IDs and summary fields, not identity documents or bank details.
- **n8n → Kintovo:** only through explicit route handlers under `/api/automation/*`, using a per-workflow service token. Each token names its allowed scopes, for example `notifications:create` or `ai-results:submit`. n8n never receives a database credential or a Paga key.
- **Never in n8n:** creating or approving obligations, payouts, refunds, agreement acceptance, permission changes.

### Hosting

n8n Cloud trials must not become a production dependency. Self-host the **Community Edition**, which n8n describes as free and usable indefinitely:

- Docker Compose on a small VM: 2 vCPU and 4 GB RAM is a common starting size, though n8n's pages read did not state figures. Examples: Hetzner, DigitalOcean.
- **PostgreSQL** for n8n's own data; n8n recommends Postgres for production and does not recommend SQLite for multi-user production. Use a separate Neon project or database, never Kintovo's.
- Queue mode with Redis only when one instance is no longer enough.
- TLS with a reverse proxy. Turn off public sign-up and require 2FA for the owner account.
- Encryption-key backup: losing `N8N_ENCRYPTION_KEY` makes stored credentials unreadable.
- Nightly database backup and workflow export to Git.

**Licence.** n8n's Sustainable Use License page could not be retrieved during this audit. Using n8n for Kintovo's own internal automation is the typical permitted case. Embedding n8n so that Kintovo's customers build or run their own workflows is the typical restricted case. The owner should confirm this against the current licence text before relying on n8n.

## Implementation status (2 December 2026)

- **n8n bridge: built, switched off until configured** (`docs/n8n-setup.md`). Five events (`user.registered`, `milestone.approved`, `dispute.opened`, `project.completed`, `campaign.content.published`) are queued in the same transaction as the change and delivered through the outbox with HMAC-SHA256 signatures. Payloads contain IDs and statuses only. Outbound only: no inbound endpoint until a workflow needs one.
- **AI gateway: deferred by the owner** (1 December 2026). The design below stands for later.

## 3. AI gateway

One module, `src/server/ai/`, that every product feature calls by **capability**, never by provider:

```ts
type Capability = "brief.analyse" | "workstreams.generate" | "talent.explain" | "portfolio.extract" | "campaign.report" | "project.summarise";
runCapability<C extends Capability>(capability: C, input: Input<C>, ctx: { userId: string; organisationId?: string }): Promise<Result<C>>
```

| Concern | Design |
|---|---|
| Providers | Adapters for Gemini (existing OpenAI-compatible endpoint) and Claude (Anthropic Messages API). Optional others behind the same interface. |
| Model selection | Per-capability configuration, for example `{ primary: "gemini-3.8-flash", fallback: ["claude-haiku-5-5"] }`, in `PlatformSetting` so staff can switch without a deploy |
| Prompts | Versioned files per capability (`prompts/brief.analyse.v3.md`). The version is stored with every result. |
| Structured output | Zod schema per capability. Retry once on a validation failure, then fall back to the rules or a "needs human input" result. |
| Context retrieval | Capability-specific loaders that pass only the fields that capability needs, after a permission check for `ctx.userId` |
| Tool permissions | Agents get named, read-only tools by default, such as `getProjectSummary(projectId)`. Write tools create **drafts** that a human must accept. No tool for payments, permissions or raw SQL. |
| Usage and cost | An `AiRequest` row per call: capability, provider, model, prompt version, input and output tokens, estimated cost, latency, outcome and user. No prompt text for sensitive capabilities. |
| Limits | Per-user and per-organisation daily caps through the existing `RateLimitBucket`; a global monthly budget alert |
| Fallback | Next provider in the list. Otherwise the deterministic rules, where they exist. |
| Evaluation | 20–50 anonymised briefs per capability with expected properties, run in CI when a prompt or model changes |
| Human approval | AI output is always a draft: plans, profile text and summaries require a human to accept them, as the current scoping flow already does. Nothing AI-generated changes agreements, money or verification decisions. |

Claude connected to n8n through MCP stays a tool for the team's own automation. Product features use the gateway, so the same controls apply to both providers.
