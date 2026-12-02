# Connecting n8n (automation events, no AI)

Kintovo can tell n8n when something happens, so n8n can run notification and reporting workflows (ADR-005). Kintovo stays in charge: n8n receives events and cannot change anything in Kintovo. It's **off** until the two settings below are added.

## Events Kintovo sends

| Event | When | Data included |
|---|---|---|
| `user.registered` | A new account is created | user ID, account type |
| `milestone.approved` | A business approves a milestone | project ID, milestone ID, amount, currency |
| `dispute.opened` | A project dispute is opened | project ID, dispute ID, issue type |
| `project.completed` | A project is marked complete | project ID |
| `campaign.content.published` | A creator publishes approved content | campaign ID, content ID |

Events carry IDs and statuses only: never email addresses, bank details, identity documents or message text. Each one is sent once, through the same retry queue as Paga tasks. If n8n is down, delivery is retried for about 15 hours, then shows up on **System health → Background tasks**.

Body sent (JSON):
```json
{ "id": "project.completed:cm…", "type": "project.completed", "aggregateId": "cm…", "occurredAt": "2026-12-02T10:00:00.000Z", "data": { "projectId": "cm…" } }
```
Headers: `X-Kintovo-Event`, `X-Kintovo-Timestamp` (Unix seconds), and `X-Kintovo-Signature: sha256=<hex>`.

## 1. Host n8n (not a trial)

A self-hosted **Community Edition** on a small server is enough. See automation-and-ai.md §2 for the reasoning.
- Docker Compose on a VM with 2 vCPU and 4 GB RAM (Hetzner or DigitalOcean), behind HTTPS.
- n8n's own data in PostgreSQL. Use a separate database, never Kintovo's.
- Turn on 2FA for the owner account and turn off public sign-up.
- Back up `N8N_ENCRYPTION_KEY` and the n8n database.
- Before relying on n8n, check that its licence (the Sustainable Use License) covers your use.

## 2. Create the receiving workflow in n8n

1. **Add a Webhook node:**
   - **Method:** POST
   - **Path:** for example `kintovo-events`
   - **Respond:** *Immediately*
   - **Raw body:** turn it on; the signature is checked against the exact bytes.

   Copy its **production URL**.
2. **Add a Code node** straight after it, to reject anything not signed by Kintovo:
   ```js
   const crypto = require('crypto');
   const secret = $env.KINTOVO_WEBHOOK_SECRET;            // the same value as N8N_WEBHOOK_SECRET in Vercel
   const item = $input.first();
   const headers = item.json.headers;
   const raw = Buffer.from(item.binary.data.data, 'base64').toString('utf8');
   const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(`${headers['x-kintovo-timestamp']}.${raw}`).digest('hex');
   const fresh = Math.abs(Date.now() / 1000 - Number(headers['x-kintovo-timestamp'])) < 300;
   if (!fresh || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(headers['x-kintovo-signature'])))) {
     throw new Error('Rejected: not signed by Kintovo');
   }
   return [{ json: JSON.parse(raw) }];
   ```
   Allow the `crypto` module in n8n with `NODE_FUNCTION_ALLOW_BUILTIN=crypto`, and set `KINTOVO_WEBHOOK_SECRET` in n8n's environment.
3. Continue with a **Switch** node on `type`, for example sending a Slack or email digest when `dispute.opened` arrives.

## 3. Turn it on in Kintovo (Vercel, Production)

| Name | Value | Type |
|---|---|---|
| `N8N_WEBHOOK_URL` | the Webhook node's production URL (https) | Config |
| `N8N_WEBHOOK_SECRET` | a random string of at least 32 characters, the same as in n8n | Secret |

Redeploy. Events start from that point; earlier activity isn't replayed.

## Limits by design
- Nothing in n8n can create, approve or pay anything in Kintovo.
- If a future workflow needs to send something back into Kintovo, for example posting a digest as a notification, it gets its own narrowly scoped, authenticated endpoint at that time.
