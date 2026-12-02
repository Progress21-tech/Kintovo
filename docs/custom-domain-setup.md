# Moving production to https://kintovo.xyz

Kintovo stays a single-domain app:
- the website is `https://kintovo.xyz`;
- the workspace is `https://kintovo.xyz/workspace`;
- admin and sign-in pages keep their paths.

No subdomains (`app.` or `admin.`) are used. The code builds every link from `AUTH_URL`, so the move is configuration. Do the steps **in order**, and don't remove `kintovo.vercel.app`: provider webhooks, cron jobs and monitors keep using it until step 7.

## What was found (2 December 2026)

- `www.kintovo.xyz` already reaches Vercel.
- `kintovo.xyz` (no www) has **two** A records:
  - `216.198.79.1` is Vercel's;
  - `2.57.91.91` is the registrar's default hosting.
- Neither answers HTTPS for `kintovo.xyz`. The Vercel address presents a certificate that doesn't cover the name, so the bare domain isn't yet added or verified in Vercel.
- Production still uses `AUTH_URL=https://kintovo.vercel.app`: `/api/auth/providers` lists `https://kintovo.vercel.app/api/auth/callback/google`.
- DNS is hosted by the registrar (`hermes.dns-parking.com` / `artemis.dns-parking.com`).

## 1. DNS at the registrar (5 minutes, then wait for DNS)

In the registrar's DNS editor for `kintovo.xyz`:
1. **Delete** the A record for `@` pointing to `2.57.91.91`, and any AAAA record for `@` that isn't from Vercel.
2. Keep or add the A record for `@` with the value Vercel shows for the domain (currently `216.198.79.1`; use Vercel's value if it differs).
3. `www`: keep the record Vercel shows (CNAME to Vercel's target, or the A record it lists).
4. If the registrar has a "parking" or "website builder" feature on the domain, turn it off; it re-adds its own records.

Check: `nslookup kintovo.xyz 1.1.1.1` returns only Vercel's address.

## 2. Vercel → Project → Settings → Domains

1. **Add `kintovo.xyz`**, and make it the primary production domain.
2. Set `www.kintovo.xyz` to **Redirect to `kintovo.xyz`** (308).
3. Keep `kintovo.vercel.app`. Don't remove it.
4. Wait until both show "Valid Configuration" and the certificate is issued.

Check: `https://kintovo.xyz/api/health` returns `{"status":"ok",…}` in a browser with no warning.

## 3. Google Cloud Console → APIs & Services

**Credentials** → the OAuth 2.0 Client used by `GOOGLE_CLIENT_ID`:
- **Authorised JavaScript origins:** add `https://kintovo.xyz`.
- **Authorised redirect URIs:** add `https://kintovo.xyz/api/auth/callback/google`, exactly; this is Auth.js v5's path.
- **Keep** the existing `https://kintovo.vercel.app/...` entries until step 7.

**OAuth consent screen** (Branding):
- add `kintovo.xyz` to **Authorised domains**;
- set the home page to `https://kintovo.xyz`;
- set the privacy policy to `https://kintovo.xyz/privacy`;
- set the terms to `https://kintovo.xyz/terms`.

If the app is in "Production" publishing status, changing branding may trigger Google's verification review. Sign-in keeps working while it's reviewed.

Google changes can take a few minutes to apply.

## 4. Vercel → Settings → Environment Variables (Production only)

| Name | New value |
|---|---|
| `AUTH_URL` | `https://kintovo.xyz` (no trailing slash, no path) |

Leave `AUTH_SECRET`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` unchanged. Then **redeploy Production**.

Check: `https://kintovo.xyz/api/auth/providers` shows `"callbackUrl":"https://kintovo.xyz/api/auth/callback/google"`.

## 5. Test on https://kintovo.xyz (about 15 minutes)

| Test | Expected |
|---|---|
| Sign up with Google (new Google account) | Google consent → back on `kintovo.xyz` → `/google-onboarding` → `/workspace` |
| Sign in with Google (existing account) | Lands on `/workspace` with the same account and role |
| Sign in with email and password | `/workspace` |
| Role routing | An Admin opens `/workspace/admin`; a normal user is refused as before |
| Refresh and open a new tab | Still signed in |
| Sign out | Back to the public site; `/workspace` asks for sign-in |
| Register with email (if `REQUIRE_EMAIL_VERIFICATION=true`) | The email link starts with `https://kintovo.xyz/verify-email` |
| Forgot password | The email link starts with `https://kintovo.xyz/reset-password` and works |
| Invite a member (Organisations) | The invitation link starts with `https://kintovo.xyz/invitations/accept` |

**Existing sessions:** browser cookies belong to the address they were set on. People signed in on `kintovo.vercel.app` must sign in **once** on `kintovo.xyz`. Accounts, roles and data are unchanged.

## 6. Send old addresses to the new domain

Do this only after step 5 passes. In Vercel Production environment variables, add `CANONICAL_HOST_REDIRECT` = `true`, then redeploy.

Page visits on `kintovo.vercel.app` (and any other host) are then redirected to the same path on `kintovo.xyz`, with a temporary 307. This matters because Google sign-in started on the old address would fail: its security cookies stay on the old address while Google returns to the new one.

`/api/*` is **not** redirected, so webhooks, cron and monitors keep working. To undo, remove the variable and redeploy.

## 7. Move integrations, then (optionally) retire the old address

1. **UptimeRobot:** change the monitors to `https://kintovo.xyz/api/health` and `https://kintovo.xyz/api/health/jobs`.
2. **Paga:** update `PAGA_ACCOUNT_CALLBACK_URL`, `PAGA_USD_COLLECTION_CALLBACK_URL` and `PAGA_PAYOUT_CALLBACK_URL` to `https://kintovo.xyz/api/webhooks/paga/...`, and the callback settings in Paga's portal.
3. **Campaign attribution:** update partners using `/api/webhooks/attribution`.
4. **Sentry:** add `kintovo.xyz` to allowed domains, if you restricted them.
5. **Google:** after a week with no sign-ins on the old address, remove the `kintovo.vercel.app` redirect URI.

The `kintovo.vercel.app` domain can't be deleted from a Vercel project anyway; with step 6 it only redirects.

## Security notes

- Production sends HSTS with `includeSubDomains`. Every future subdomain of `kintovo.xyz` must also use HTTPS, which fits the single-domain design.
- Auth.js only redirects to relative paths or to `AUTH_URL`'s origin (its default redirect rule; Kintovo doesn't override it). All Kintovo sign-in redirects are relative (`/workspace`, `/google-onboarding`).
- Links in emails are built only from `AUTH_URL`. In production a missing, non-HTTPS or localhost value is refused, so an email can never contain a localhost link.
