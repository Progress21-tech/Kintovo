import { db } from "@/server/db";
import { nameTokenHashes, registeredNameHash } from "@/server/finance/kyc";
import { effectiveStatus } from "@/server/finance/verification";
import type { WalletOwner } from "@/server/wallet";

export const beneficiaryError = "The bank holder must match the current verified legal name. Contact Finance if your verification needs updating.";

export async function verifiedBeneficiary(owner: WalletOwner, name: string) {
  if (!name.trim() || name.length > 200) return false;
  const record = await db.financialVerification.findUnique({
    where: owner.kind === "user"
      ? { userId_kind: { userId: owner.id, kind: "INDIVIDUAL_KYC" } }
      : { organisationId_kind: { organisationId: owner.id, kind: "BUSINESS_KYB" } },
  });
  if (!record || effectiveStatus(record) !== "VERIFIED") return false;
  const hashes = record.verifiedNameTokens;
  if (owner.kind === "organisation") return hashes.length === 1 && hashes[0] === registeredNameHash(name);
  // Personal names may be reordered. Do not accept partial matches or extra account holders.
  const candidate = nameTokenHashes(name);
  return hashes.length >= 2 && hashes.length === candidate.length && candidate.every(token => hashes.includes(token));
}
