// Local configuration checks only. Never print secrets or contact a provider.
const env = process.env;
const mode = process.argv[2];
const issues = [];
const requireValue = (key, valid = value => Boolean(value.trim())) => {
  if (!valid(env[key] ?? "")) issues.push(key);
};
const https = value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && url.origin === value;
  } catch { return false; }
};

if (!["paystack", "paga"].includes(mode)) {
  console.error("Use node scripts/check-payment-sandbox.mjs paystack or paga");
  process.exit(2);
}
if (env.VERCEL_ENV === "production" || env.KINTOVO_PRODUCTION_SANDBOX === "true") {
  console.error("Use isolated local or preview settings only.");
  process.exit(2);
}
requireValue("AUTH_URL", https);
requireValue("KYC_REQUEST_KEY_SECRET", key => key.trim().length >= 32);
requireValue("PREMBLY_SANDBOX_ENABLED", value => value === "true");
requireValue("PREMBLY_SECRET_KEY", key => /^test_sk_\S+$/.test(key));
requireValue("PREMBLY_PUBLIC_KEY", key => !!key.trim() && !key.startsWith("live_"));
requireValue("PREMBLY_ORGANISATION_ID");
if (mode === "paystack") {
  requireValue("PAYSTACK_SANDBOX_ENABLED", value => value === "true");
  requireValue("PAYSTACK_SUBACCOUNTS_ENABLED", value => value === "true");
  requireValue("PAYSTACK_SECRET_KEY", key => /^sk_test_\S+$/.test(key));
} else {
  requireValue("PAGA_ENVIRONMENT", value => value === "sandbox");
  requireValue("PAGA_ENABLE_SANDBOX", value => value === "true");
  for (const part of ["PUBLIC", "SECRET", "HASH"]) requireValue(`PAGA_SANDBOX_${part}_KEY`);
  requireValue("PAGA_BANK_ENCRYPTION_KEY", value => /^[A-Za-z0-9+/]{43}=$/.test(value) && Buffer.from(value, "base64").length === 32);
  requireValue("PAGA_ACCOUNT_CALLBACK_URL", value => value === `${env.AUTH_URL}/api/webhooks/paga/accounts`);
  requireValue("PAGA_PAYOUT_CALLBACK_URL", value => value === `${env.AUTH_URL}/api/webhooks/paga/payouts`);
}
if (issues.length) {
  console.error("Missing or incompatible settings", issues.join(", "));
  process.exitCode = 1;
} else {
  console.log("Local settings passed format checks. Verify sandbox credentials, database isolation, provider permissions and callback reachability separately.");
}
