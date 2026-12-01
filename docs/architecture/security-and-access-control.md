# Security and access control

## 1. Access model (verified in code)

| Layer | Implementation |
|---|---|
| Authentication | next-auth JWT, 8-hour maximum age. Session fingerprint checked by `requireUser()`. Disabled or banned accounts are rejected on every request (`access.ts`). |
| Platform roles | `USER`, `OPERATIONS`, `FINANCE`, `ADMIN`; checked server-side in each staff action (for example `requireFinance()` and `assertReviewer()`) |
| Organisation roles | `OWNER`, `ADMIN`, `PROJECT_MANAGER`, `MEMBER`, plus a per-member `canApproveSpend` flag. Spend approval is separate from project management. |
| Project access | `getProjectAccess(projectId, userId)` combines organisation membership and active engagements into `canView` / `canManage` |
| File access | `canAccessFile()`: one policy for all downloads; identity evidence is Admin-only |
| Financial visibility | Earnings and withdrawals are scoped to `userId`; finance screens need the `FINANCE` or `ADMIN` role |
| Rate limiting | `RateLimitBucket` in Postgres for sign-in, registration and reset |
| Transport and headers | CSP (no third-party scripts or frames), HSTS, `nosniff`, `frame-ancestors 'none'` (`next.config.ts`) |
| Secrets | Paga bank details encrypted with `PAGA_BANK_ENCRYPTION_KEY`; webhook secrets compared in constant time |

## 2. Row-level security or application-level authorisation

The application connects as a single database role. Every query is authorised in TypeScript before it runs.

**Keep application-level authorisation as the primary control.**

- Access rules depend on relationships: engagement status, campaign participation, spend authority, staff role. These are clearer and better tested as code (`permissions.test.ts`, `security-audit.test.ts`) than as Postgres policies.
- Prisma with a pooled connection does not carry a per-request user into Postgres unless every query is wrapped in a transaction that sets a session variable. That costs a round trip per request and is easy to get wrong.

**Add defence in depth instead:**

1. Separate database roles (database doc §2). The app role cannot alter the schema.
2. A lint test that fails if a new Server Action module does not call `requireUser()`; the same pattern as the silent-return test added in this change.
3. Organisation scoping helpers, for example `projectsForOrganisation(orgId, userId)`, so that list queries cannot forget the `organisationId` filter.
4. Consider RLS later for one narrow case: tables read by external tools, such as reporting or n8n with a read-only role, where application code is not in the path.

## 3. Cross-organisation leakage review

| Surface | Control | Status |
|---|---|---|
| Project pages and actions | `getProjectAccess` or a membership look-up on the project's `organisationId` | In place |
| Campaign actions | `campaignManager()` checks membership of the campaign's organisation | In place |
| Talent discovery | Only published profiles with an approved portfolio review | In place |
| File downloads | `canAccessFile` with relationship facts | In place |
| Notifications | Scoped by `userId` | In place |
| Reports | Staff-only, or scoped by membership | Review when reports are extended |
| Future n8n and AI tools | Scoped service tokens; permission check before context loading | Designed (automation doc) |

## 4. Sensitive data

| Data | Where | Protection | Gap |
|---|---|---|---|
| Passwords | `User.passwordHash` | bcrypt | — |
| Identity evidence files | `StoredObject` (Postgres) | Admin-only policy | Copied into every Neon branch; no malware scan; no retention policy |
| Bank destinations | `PagaBankDestination` | Application-level encryption | Key rotation procedure not written |
| Audit logs | `AuditLog` | Append-only by convention | No retention policy |
| AI inputs | Sent to Gemini | — | No data-processing review; no request log |

## 5. Environment separation

| | Development | Preview / staging | Production |
|---|---|---|---|
| Database | Local `prisma dev` | **Neon branch per preview**, created from a seeded staging branch, never from production | Neon main branch |
| Storage | `local` driver | Separate bucket, or the Neon branch's objects | Production bucket |
| Paga | Sandbox | Sandbox | Sandbox until Live is approved |
| AI key | Developer key | Staging key with a low quota | Production key |
| SMTP | Console or a test inbox | Test inbox | Production SMTP |
| Secrets | `.env` (git-ignored) | Vercel Preview variables | Vercel Production variables |

Vercel Preview and Production environment variables must never share the database URL, storage credentials or the Paga key set. This should be checked in the Vercel dashboard (not verifiable from the repository).
