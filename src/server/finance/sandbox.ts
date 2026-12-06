import { isProductionDeployment, sandboxCallsAllowed } from "@/server/finance/escrow-provider";

type Env = NodeJS.ProcessEnv;
type Viewer = { email: string | null } | null | undefined;
type Reader = {
  user: { findUnique(args: { where: { id: string }; select: { email: true } }): Promise<{ email: string | null } | null> };
  organisationMembership: { findMany(args: { where: { organisationId: string }; select: { user: { select: { email: true } } } }): Promise<{ user: { email: string | null } }[]> };
};

/**
 * Which Stage 5B sandbox providers are switched on for this deployment, regardless of who is
 * asking. For background jobs and webhooks only; screens and actions use `sandboxFeatures(user)`.
 * Off in production unless KINTOVO_PRODUCTION_SANDBOX=true (founder decision, 6 December 2026).
 */
export function sandboxProviders(env: Env = process.env) {
  const allowed = sandboxCallsAllowed(env);
  const paystack = allowed && env.PAYSTACK_SANDBOX_ENABLED === "true";
  const prembly = allowed && env.PREMBLY_SANDBOX_ENABLED === "true";
  return { paystack, prembly, subaccounts: paystack && env.PAYSTACK_SUBACCOUNTS_ENABLED === "true", any: paystack || prembly };
}

/** The tester allowlist: SANDBOX_TESTER_EMAILS, comma-separated, compared case-insensitively. */
export function sandboxTesterEmails(env: Env = process.env) {
  return new Set((env.SANDBOX_TESTER_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@")));
}

/**
 * Whether this person may use the sandbox. Outside production everyone may (Preview, local).
 * In production only the named testers may, so real users never see test screens, never send
 * real identity numbers to a sandbox and never take part in test payments.
 */
export function isSandboxTester(viewer: Viewer, env: Env = process.env) {
  if (!sandboxCallsAllowed(env)) return false;
  if (!isProductionDeployment(env)) return true;
  const email = viewer?.email?.trim().toLowerCase();
  return Boolean(email && sandboxTesterEmails(env).has(email));
}

/**
 * Which sandbox features this person sees. All false in production unless the production sandbox
 * is on AND they are a named tester: the screens then say the feature is not available instead
 * of failing, and the navigation hides their links.
 */
export function sandboxFeatures(viewer: Viewer, env: Env = process.env) {
  const providers = sandboxProviders(env);
  if (!isSandboxTester(viewer, env)) return { paystack: false, prembly: false, subaccounts: false, any: false };
  return providers;
}

/**
 * Whether a payment between this business and this professional is a sandbox test that may use
 * the payment model and platform-fee settings. Outside production: always (unchanged behaviour).
 * In production with the production sandbox on: only when the professional AND every member of
 * the business are named testers, so a real person is never pulled into a test payment.
 */
export async function inSandboxPaymentScope(client: Reader, parties: { organisationId: string; professionalUserId: string }, env: Env = process.env) {
  if (!isProductionDeployment(env)) return true;
  if (!sandboxCallsAllowed(env)) return true; // Production without the sandbox: the real settings apply to everyone.
  const [professional, members] = await Promise.all([
    client.user.findUnique({ where: { id: parties.professionalUserId }, select: { email: true } }),
    client.organisationMembership.findMany({ where: { organisationId: parties.organisationId }, select: { user: { select: { email: true } } } }),
  ]);
  return isSandboxTester(professional, env) && members.length > 0 && members.every((m) => isSandboxTester(m.user, env));
}

/** "NGN 1,234.56" from minor units (BigInt), without floating point. */
export function formatNaira(minor: bigint) {
  const negative = minor < BigInt(0);
  const abs = negative ? -minor : minor;
  const whole = abs / BigInt(100);
  const kobo = (abs % BigInt(100)).toString().padStart(2, "0");
  return `${negative ? "-" : ""}NGN ${whole.toLocaleString("en-NG")}.${kobo}`;
}
