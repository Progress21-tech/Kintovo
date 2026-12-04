import { isProductionDeployment } from "@/server/finance/escrow-provider";

/**
 * Which Stage 5B sandbox features are switched on for this deployment. Always all false in
 * production: the screens then say the feature is not available instead of failing, and the
 * navigation hides their links. Turning a flag on in a non-production deployment needs the
 * matching test keys (docs/finance/24).
 */
export function sandboxFeatures(env: NodeJS.ProcessEnv = process.env) {
  const production = isProductionDeployment(env);
  const paystack = !production && env.PAYSTACK_SANDBOX_ENABLED === "true";
  const prembly = !production && env.PREMBLY_SANDBOX_ENABLED === "true";
  return { paystack, prembly, subaccounts: paystack && env.PAYSTACK_SUBACCOUNTS_ENABLED === "true", any: paystack || prembly };
}

/** "NGN 1,234.56" from minor units (BigInt), without floating point. */
export function formatNaira(minor: bigint) {
  const negative = minor < BigInt(0);
  const abs = negative ? -minor : minor;
  const whole = abs / BigInt(100);
  const kobo = (abs % BigInt(100)).toString().padStart(2, "0");
  return `${negative ? "-" : ""}NGN ${whole.toLocaleString("en-NG")}.${kobo}`;
}
