# Infrastructure cost model

**Known** prices were read from official pages on 1 December 2026. **Estimate** means an assumption that must be checked. Kintovo's actual plans and usage were not visible from this audit, so read the Vercel and Neon billing pages to replace the assumptions.

## 1. Price sources (known)

| Service | Price | Source |
|---|---|---|
| Vercel Hobby / Pro | $0 / $20 per developer seat per month, including a $20 usage credit; Pro includes 1 TB fast data transfer and 10M CDN requests | vercel.com/pricing |
| Vercel Cron | Hobby: once per day minimum interval; Pro: once per minute | vercel.com/docs/cron-jobs/usage-and-pricing |
| Vercel Skew Protection | Pro and Enterprise only | vercel.com/docs/skew-protection |
| Neon compute | Launch $0.106 per CU-hour; Scale $0.222 per CU-hour; Free 100 CU-hours per project | neon.com/pricing |
| Neon storage | $0.35/GB-month (Launch, Scale) | neon.com/pricing |
| Neon instant restore | $0.20/GB-month; history up to 7 days (Launch) or 30 days (Scale) | neon.com/pricing |
| Neon egress | 500 GB per project included, then $0.10/GB (shared by Postgres and Object Storage) | neon.com/pricing |
| Neon Object Storage | $0.023/GB-month, no per-operation charge | neon.com/pricing |
| Cloudflare R2 | $0.015/GB-month; Class A $4.50/M; Class B $0.36/M; egress free; free tier of 10 GB, 1M Class A and 10M Class B | developers.cloudflare.com/r2/pricing |
| Vercel Blob | Example rates for iad1: $0.023/GB-month, simple ops $0.40/M, advanced ops $5.00/M, transfer $0.05/GB | vercel.com/docs/vercel-blob/usage-and-pricing |

## 2. File storage at each scenario

Assumptions (estimates): stored volume of 2 GB, 30 GB and 400 GB; monthly downloads of 1×, 1× and 3× the stored volume; uploads of 200, 2,000 and 40,000 a month; reads of 10× uploads.

| Option | 100 users | 1,000 users | 10,000 users |
|---|---|---|---|
| Keep in Neon Postgres | $0.70 + restore history | $10.50 + restore history + function time for every download | $140 + restore history; not practical |
| Neon Object Storage | about $0.05 | about $0.70 | $9.20 + egress beyond the shared 500 GB (1.2 TB − 0.5 TB ≈ 700 GB × $0.10 ≈ $70) ≈ **$79** |
| Cloudflare R2 | $0 (free tier) | $0.30 | (400 − 10 free) GB × $0.015 = $5.85; 40k Class A and 400k Class B are within the free tier; egress free = **≈ $6** |
| Vercel Blob (private) | Within the Hobby allowance | $0.70 + 30 GB × $0.05 = $1.50 + ops ≈ **$2.25** | $9.20 + 1.2 TB × $0.05 = $60 + ops $0.20 ≈ **$70** |

The outcome: at 100 and 1,000 users the provider barely affects cost, so the decision rests on branching, region and security (ADR-001). At high media volume R2 is clearly cheapest, which is why the adapter must keep a switch cheap.

## 3. Monthly platform estimate

| Item | 100 users | 1,000 users | 10,000 users | Basis |
|---|---|---|---|---|
| Vercel | $20 (Pro, 1 seat; needed for Skew Protection and frequent cron) | $20–40 | $60–150 (more function time and seats) | Known price; usage is an estimate |
| Neon compute | $10–20 (0.25 CU most hours, scale-to-zero at night) | $40–80 (0.5–1 CU) | $150–300 (1–2 CU, Launch or Scale) | Known price; hours are an estimate |
| Neon storage and history | $1–3 | $3–10 | $20–40 | Known price; size is an estimate |
| Object storage | $0 | $0–1 | $6–80 (see §2) | As above |
| n8n self-hosted | $5–25 (VM) + $0 (Neon Free for n8n's database) | same | $25–50 (larger VM or queue mode) | **Estimate**; VM prices not verified |
| Queue / Redis | $0 (Postgres outbox) | $0 | $0–10 | Design choice |
| AI | Depends on tokens: about 5k, 50k or 500k calls with 5–10k tokens each | | | **Estimate.** Check current Gemini and Claude per-token prices; record actual spend in `AiRequest` (ADR-006) |
| Monitoring | $0 (free tiers) | $0–30 | $30–100 | **Estimate**; check Sentry and uptime vendor pricing |
| Email | $0–15 | $15–30 | $30–100 | **Estimate**; depends on the SMTP vendor |
| Payment provider fees | Paga per-transaction fees | | | **Not known**; confirm with Paga's commercial terms. Fees are recorded per transaction (`estimatedFeeMinor`). |

**Fixed baseline once production-ready:** about $40–90 a month excluding AI, email volume and payment fees. That is Vercel Pro, Neon Launch with modest compute, and an n8n VM.

## 4. Paid items that need a purpose

| Item | Why it is needed |
|---|---|
| Vercel Pro | Skew Protection (stops open pages breaking on every deploy) and cron runs more often than daily (outbox and reconciliation). Hobby's terms also restrict commercial use; check Vercel's fair-use terms. |
| Neon Launch or higher | Point-in-time restore of at least 7 days, and no compute suspension when the free allowance runs out |
| n8n VM | Durable automation outside a trial |
| Sentry or an uptime tool | Being told about failures before users report them |
