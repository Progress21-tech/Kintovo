import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { sandboxCallsAllowed } from "@/server/finance/escrow-provider";
import { isSandboxTester } from "@/server/finance/sandbox";
import { paymentMode, PAYMENT_MODEL_SETTING } from "@/server/finance/funding";
import { effectiveStatus } from "@/server/finance/verification";

type Env = NodeJS.ProcessEnv;
type Viewer = { email: string | null } | null | undefined;

/**
 * The Paga wallet model (DR-004, docs/finance/30): every business, Specialist and Creator has a
 * Paga virtual account; a business funds its account, milestone approval moves money Paga →
 * Paga, and Specialists withdraw to their own bank after Finance review. Paga holds the money
 * under its licence; Kintovo never does. Sandbox only.
 *
 * Active when the `payment_model` setting is `WALLET` and Paga Sandbox is enabled. Only one
 * payment model runs at a time, so a milestone is never paid both through Paga and Paystack.
 * In production, only named testers (the same rule as Paystack and Prembly).
 */
export function pagaSandboxEnabled(env: Env = process.env) {
  return env.PAGA_ENABLE_SANDBOX === "true" && sandboxCallsAllowed(env);
}

async function walletSettingOn(client: { platformSetting: typeof db.platformSetting } = db) {
  const row = await client.platformSetting.findUnique({ where: { key: PAYMENT_MODEL_SETTING } });
  return (row?.value as Record<string, unknown> | null)?.model === "WALLET";
}

/** Whether this person sees the wallet screens (Wallet & payouts, Add funds). */
export async function walletFeatures(viewer: Viewer, env: Env = process.env) {
  if (!pagaSandboxEnabled(env) || !isSandboxTester(viewer, env)) return false;
  return walletSettingOn();
}

/** Whether a payment between these parties runs through Paga wallets. */
export async function walletModeFor(client: Parameters<typeof paymentMode>[0], parties: { organisationId: string; professionalUserId: string }, env: Env = process.env) {
  if (!pagaSandboxEnabled(env)) return false;
  return (await paymentMode(client, parties)) === "WALLET";
}

/** The parties of a compensation obligation (milestone, campaign fee or campaign bonus). */
type Client = Prisma.TransactionClient | typeof db;

export async function obligationParties(obligationId: string, client: Client = db) {
  const o = await client.compensationObligation.findUnique({
    where: { id: obligationId },
    select: { recipientId: true, milestoneId: true, project: { select: { organisationId: true } }, campaignCreator: { select: { campaign: { select: { organisationId: true } } } }, attribution: { select: { campaignCreator: { select: { campaign: { select: { organisationId: true } } } } } } },
  });
  const organisationId = o?.project?.organisationId ?? o?.campaignCreator?.campaign.organisationId ?? o?.attribution?.campaignCreator.campaign.organisationId ?? null;
  if (!o?.recipientId || !organisationId) return null;
  return { organisationId, professionalUserId: o.recipientId, milestoneId: o.milestoneId };
}

/**
 * Whether this obligation should be paid by a Paga transfer: wallet mode for its parties, and no
 * Paystack payment record for the same milestone (never both).
 */
export async function obligationPaidByWallet(obligationId: string, client: Client = db) {
  const parties = await obligationParties(obligationId, client);
  if (!parties || !(await walletModeFor(client, parties))) return false;
  if (parties.milestoneId && await client.milestoneFunding.findUnique({ where: { milestoneId: parties.milestoneId }, select: { id: true } })) return false;
  return true;
}

/** KYC first (DR-004): a Paga account is opened only for a verified person or business. */
export async function walletOwnerVerified(owner: { kind: "user" | "organisation"; id: string }, client = db) {
  const v = owner.kind === "user"
    ? await client.financialVerification.findUnique({ where: { userId_kind: { userId: owner.id, kind: "INDIVIDUAL_KYC" } } })
    : await client.financialVerification.findUnique({ where: { organisationId_kind: { organisationId: owner.id, kind: "BUSINESS_KYB" } } });
  return effectiveStatus(v) === "VERIFIED";
}
