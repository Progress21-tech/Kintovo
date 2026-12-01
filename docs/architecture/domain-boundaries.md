# Domain boundaries

Kintovo stays a **modular monolith** (ADR-002): one Next.js deployment and one database, organised into domains with explicit module boundaries. The mapping below is from the current code. The rule for each domain: pages and Server Actions call that domain's `src/server` module. They do not reach into another domain's tables except through that domain's functions.

| # | Domain | Current location | Owns (tables) | Notes and gaps |
|---|---|---|---|---|
| 1 | Identity and access | `auth.ts`, `src/server/access.ts`, `session-fingerprint.ts`, `rate-limit.ts`, `policies.ts`, `app/register`, `app/consent` | User, VerificationToken, RateLimitBucket | Sound. Keep next-auth (ADR not required). |
| 2 | Organisations | `app/workspace/organisations`, `permissions.ts` | Organisation, OrganisationMembership, OrganisationInvitation | Membership roles: OWNER, ADMIN, PROJECT_MANAGER, MEMBER, plus a separate spend-approval flag |
| 3 | Business discovery | `app/workspace/opportunities` | — (reads Project) | — |
| 4 | Talent profiles and verification | `app/workspace/profile`, `operations/trust`, `operations/assessments`, `file-access.ts` | ProfessionalProfile, CreatorProfile, PortfolioItem, TrustReview, TrustAppeal, SkillsAssessment | Identity evidence restricted to Admins |
| 5 | Talent search and matching | `matching.ts`, `app/workspace/talent` | TalentShortlist | Search runs in Postgres; enough below about 50k profiles (see scalability) |
| 6 | Team assembly | `engagements/actions.ts` | Engagement | — |
| 7 | Proposals and negotiation | `engagements/actions.ts` | Proposal | — |
| 8 | Agreements | `engagements`, `delivery-actions.ts` (change requests) | Agreement, AgreementVersion, ChangeRequest | Versioned; both parties accept |
| 9 | Projects and workspaces | `app/workspace/actions.ts`, `scoping.ts`, `project-access.ts` | Project, ProjectBrief, Workstream, ProjectMessage | — |
| 10 | Tasks and milestones | `delivery-actions.ts`, `workflow.ts` | ProjectTask, Milestone, Submission, MilestoneEvent, MilestoneSettlementProposal | State machines in `workflow.ts` are unit-tested |
| 11 | Creator campaigns | `campaigns/actions.ts`, `campaigns.ts`, `attribution.ts` | Campaign, CampaignCreator, CampaignContent, CampaignAttribution, CampaignClick, CampaignRating | — |
| 12 | Financial operations | `payments.ts`, `paga-compensation.ts`, `paga-payouts.ts`, `payment-fees.ts`, `operations/finance` | CompensationObligation, LedgerEntry, WithdrawalRequest | Needs a provider-neutral ledger (ADR-007) |
| 13 | Payment providers | `payment-providers.ts`, `paga.ts`, `paga-accounts.ts`, `paga-bank-vault.ts`, webhooks | Paga*, PaymentWebhookEvent | Paga-specific tables are acceptable as provider records, kept separate from the ledger |
| 14 | File storage | `storage.ts`, `file-access.ts`, `/api/files` | FileAsset, StoredObject | Extend the adapter (ADR-001) |
| 15 | AI services | `scope-service.ts` | — | Becomes the AI gateway (ADR-006) |
| 16 | Automation | — | — | New: outbox and n8n bridge (ADR-004, ADR-005) |
| 17 | Notifications | `notifications.ts`, `notification-rules.ts`, `email.ts` | Notification, NotificationPreference | Notification rows already act as an email outbox |
| 18 | Administration | `app/workspace/admin`, `operations`, `settings.ts` | PlatformSetting, RateCeiling, Complaint, AuditLog | — |
| 19 | Reporting and analytics | `app/workspace/reports` (reads across domains) | — | Read-only queries. Move heavy reports to scheduled snapshots when volume requires. |

## Rules for new code

- Business rules (state transitions, money, permissions) live in `src/server/<domain>`, never in client components.
- Every Server Action starts with `requireUser()` and a domain permission check. A failed check returns a message (`actionError` or form state), never a silent `return`.
- Cross-domain side effects such as notifications, provider calls and automations are written as outbox events in the same transaction, not called inline (ADR-004).
- Extracting a domain into a separate service needs a measured reason: an independent scaling need, a separate team, or a compliance boundary. None exists today.
