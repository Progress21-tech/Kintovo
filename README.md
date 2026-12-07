# Kintovo

Kintovo is a Nigeria-first project-execution platform. It connects businesses with vetted professionals (Specialists) and Creators to deliver structured work.

A business starts from an objective. Kintovo helps turn it into a reviewed project brief, find and agree terms with the right people, run the work through tasks and milestones, and pay for approved milestones, with identity verification, audit records and operational review throughout.

Live at **[kintovo.xyz](https://kintovo.xyz)**. Payments, identity verification and wallets run in **sandbox (test) mode** for named test accounts only.

---

## What it does

**For businesses**
- Describe an objective. The scope planner suggests workstreams, roles and deliverables: rules-based by default, or Gemini-assisted with explicit consent.
- Submit the brief for human review; once approved, it opens to Specialists.
- Find talent by skills, language, industry, rate, level and assessments. Shortlist, compare and invite.
- Receive proposals, counter-offer and accept. Each acceptance creates a versioned agreement.
- Run the project: tasks, threaded messages, private files, milestones, revision requests, partial settlements, disputes, completion and ratings.
- Pay for approved milestones (see [Payments](#payments)).

**For Specialists and Creators**
- Build a profile and portfolio; request a portfolio review; once approved, the profile is published.
- Find approved projects in **Opportunities**, express interest and submit a proposal (a bid), within the **fee ceiling** for their level.
- Deliver milestones, get paid, and withdraw to their own verified bank account.
- Creators join campaigns with fixed, hybrid or commission-only terms and attribution windows.

**For Kintovo staff (Operations, Finance, Admin)**
- Review queues for briefs, trust and portfolio evidence, assessments, campaigns, disputes and complaints.
- Verification review, payout-account review, milestone collections, withdrawal review and reconciliation.
- Platform settings (fee ceilings, feature flags), system health, webhooks, audit log, and people and accounts.

## Payments

Kintovo has **two ways to pay**. Only **one** is active for a given business and Specialist at a time (the `payment_model` setting), so a milestone can never be paid twice.

| | **Wallet (Paga)**: DR-004 | **Direct payment (Paystack)**: DR-002 |
|---|---|---|
| Setting | `{"model":"WALLET"}` | `{"model":"PAY_AFTER_APPROVAL"}` |
| Business | Gets a Paga virtual account (an NGN account in its own name), funds it by bank transfer, sees its balance | Pays each approved milestone by card or transfer through Paystack checkout |
| On milestone approval | Kintovo instructs Paga to move the amount from the business wallet to the Specialist's wallet | Paystack splits the payment: the Specialist's share goes to their Paystack subaccount |
| Specialist or Creator | Sees their balance and withdraws to their verified bank; Finance reviews after a 24-hour hold | Paid to their verified bank on Paystack's schedule; Finance confirms settlement |
| Who holds the money | **Paga**, under its licence, never Kintovo | Nobody: it goes straight through Paystack |

**In both modes:**
- the Specialist receives the full agreed amount;
- Kintovo's fee, any VAT on it, and disclosed processing or transfer charges are added on top and paid by the business;
- the fee rate is snapshotted when an agreement is accepted;
- money is held during a dispute;
- refunds go back to the original method.

Kintovo is **not escrow** and never holds customer funds.

**Status:**
- **Sandbox only.** Live keys are refused in code.
- **Production runs the sandbox for named testers only:** `KINTOVO_PRODUCTION_SANDBOX=true` plus `SANDBOX_TESTER_EMAILS`. Real users see none of it.
- **No commission rate is decided yet** (DR-003). Test rates only.

Records: `docs/finance/` (the decision register, DR-001 to DR-004, audits and implementation reports).

## Identity and business verification

Verification is required before anyone accepts an agreement with payment, opens a wallet, or receives money.

- **People: BVN or NIN plus a selfie,** in one step through **Prembly**:
  - the ID number is looked up and the name compared;
  - the selfie is face-matched against the photo on the BVN/NIN record (`bvn_w_face` / `nin_w_face`);
  - a liveness check confirms a real face.

  If all pass, the person is verified with no admin step. A mismatch lets them retry, and anything unclear goes to admin review.
- **One ID, one account:** an ID already used by another account goes to review, without a billed provider call.
- **Businesses:** a CAC registry check, and the person verifying must be a verified, CAC-listed director. Renaming a verified business sends it back to review.
- **Payout accounts:** the bank's account name must match the verified ID name. A mismatch goes to **Payout account review** for Finance or Admin.
- **What Kintovo never stores:** ID numbers, selfies, ID photos or full bank account numbers. It keeps only outcomes, keyed hashes and the last four digits.

## AI

The scope planner and the profile writing coach use **Google Gemini**, through its OpenAI-compatible endpoint, server-side only.
- **Consent:** AI runs only after the user opts in.
- **Validation:** every response is checked against a strict schema.
- **Fallback:** a rules-based planner is always available.
- **No decisions:** AI never approves verification, payments, agreements or publication.

Configuration: `AI_PROVIDER`, `AI_API_BASE_URL`, `AI_MODEL`, `AI_API_KEY`.

**Audit:** see [`docs/ai/01-ai-integration-audit-2026-12-07.md`](docs/ai/01-ai-integration-audit-2026-12-07.md). Next is Phase A (paid key, never lose a brief on AI failure, usage tracking), then Phase B (structured project plans).

**Paid key first:** the free Gemini tier may use submitted content to improve Google's products, so use a **paid** key before real business data goes to it.

## Technology

| Area | Choice |
|---|---|
| App | Next.js 16 (App Router, Server Actions), React 19, TypeScript, Tailwind CSS |
| Auth | Auth.js: email and password (bcrypt), Google OAuth, email verification, session fingerprinting |
| Data | PostgreSQL on **Neon** (region us-east-2), Prisma 7 with migrations; money as BigInt minor units; a double-entry shadow ledger |
| Hosting | **Vercel** (Production; Preview deployments can use Neon branch databases) |
| Background work | Transactional outbox, run by Vercel Cron: provider retries, reconciliation, notifications, housekeeping |
| Providers (sandbox) | **Paystack** (payments), **Prembly** (KYC/KYB, face match), **Paga** (wallets), Google **Gemini** (AI) |
| Storage | Private uploads in Postgres, or S3-compatible object storage when configured |
| Monitoring | Sentry (inert until a DSN is set), system health checks, admin alert digest |
| Automation | Signed outbound events to n8n (optional) |

## Run locally

**Requirements:** Node.js 22.18+, npm, and PostgreSQL 15+ (or Prisma's local database, below).

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env` and set at least `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET` and `AUTH_URL`.
3. Generate the client and apply migrations: `npm run db:generate`, then `npm run db:deploy`
4. Optional demo data: `ENABLE_DEMO_SEED=1 npm run db:seed`
   - PowerShell: `$env:ENABLE_DEMO_SEED="1"; npm run db:seed`
   - It creates fictional accounts for every role (`@example.test`, password `Kintovo-demo-only!2026`) and refuses to run in production.
5. Start: `npm run dev`, or for speed, `npm run build` then `npm run start`. Visit `http://localhost:3000`.

**No local PostgreSQL?**
- Run `npx prisma dev -n kintovo --detach`; it prints a `postgres://…` URL.
- Use it for `DATABASE_URL` (append `&connection_limit=1`) and `DIRECT_URL`.
- This local database allows one connection, so never run two test suites at once.

**Sandbox providers locally:** set `KINTOVO_ENVIRONMENT=sandbox` with the Paystack, Prembly or Paga **test** keys from `.env.example`.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Generate the Prisma client, apply Preview migrations if enabled, build |
| `npm run start` | Production server |
| `npm run lint` | ESLint |
| `npm test` | Unit and database integration tests (database tests skip without `DATABASE_URL`); provider tests use in-test fake servers |
| `npm run db:deploy` | Apply committed migrations |
| `node scripts/check-migrations.mjs main` | Refuse destructive migrations |
| `node scripts/smoke-e2e.mjs` | HTTP journey smoke test against a running, seeded server |
| `node scripts/e2e-browser-*.mjs` | Browser checks (Playwright, using installed Chrome) |

**Migrations apply to production automatically** when a change under `prisma/migrations/` is merged to `main`. Ship schema changes as an expand-only migration first, then the code that uses it.

## Verification (7 December 2026)

| Check | Result |
|---|---|
| `npm test` | **175 tests, all passing:** 174 in the full run, plus one new test fixed and re-run in its file. This includes database tests, and Paystack, Prembly and Paga flows against in-test fake servers. |
| `tsc --noEmit` | 0 errors |
| ESLint | 0 errors |
| `next build` | Succeeds |
| Backup restore drills | Passed (2 December 2026) |

**Fake servers aren't the real providers.** They follow each provider's documentation, so passing tests prove Kintovo's logic, not provider compatibility. The first **end-to-end sandbox run** against the real test systems is the current task.

## Before going live

Needed before real money:
- **An end-to-end sandbox run** of each payment mode on kintovo.xyz.
- **Paga's written confirmation:** that marketplace use is allowed under its licence (DR-004 §3).
- **Paystack's and Prembly's written answers** to `docs/finance/24` §6.
- **Counsel's review:** the Terms and Privacy (version 2026-12-08), the KYC policy, record retention, and the licensing position.
- **DR-003:** the commission rate.
- **The remaining Medium and Low findings** of the Stage 5B code audit (`docs/finance/26`).
- **A separate founder approval** to enable live keys.

## Roles

Two separate permission layers:
- **Platform role** (`platformRole`), for staff abilities across the platform: `USER`, `OPERATIONS`, `FINANCE`, `ADMIN`.
- **Organisation role** (`OrganisationMembership.role`), inside one business: `OWNER`, `ADMIN`, `PROJECT_MANAGER`, `MEMBER`. Paying and accepting agreements also need spend approval.

Organisation roles never grant platform administration. There is no self-promotion to Admin, and every staff decision is recorded in the audit log.

## Documentation

| Topic | Where |
|---|---|
| Payments, decisions (DR-001 to DR-004), audits | [`docs/finance/`](docs/finance/README.md) |
| AI audit and plan | [`docs/ai/`](docs/ai/01-ai-integration-audit-2026-12-07.md) |
| Architecture, decisions and status | [`docs/architecture/`](docs/architecture/README.md) |
| Environments (Production, Preview, local) | [`docs/environments-setup.md`](docs/environments-setup.md), [`docs/production-environment.md`](docs/production-environment.md) |
| Deployment and operations | [`docs/deployment-runbook.md`](docs/deployment-runbook.md), [`docs/operations-runbook.md`](docs/operations-runbook.md) |
| Paga Sandbox | [`docs/paga-sandbox.md`](docs/paga-sandbox.md) |
| Monitoring, storage, automation | [`docs/monitoring-setup.md`](docs/monitoring-setup.md), [`docs/object-storage-setup.md`](docs/object-storage-setup.md), [`docs/n8n-setup.md`](docs/n8n-setup.md) |
| Backups and restore | [`docs/restore-tests.md`](docs/restore-tests.md) |

No customer, revenue or traction is claimed. All payment and verification activity is test data.
