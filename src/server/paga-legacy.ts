/**
 * The Paga wallet flow (user wallets, withdrawals, "Add funds") was retired by DR-002; milestone
 * payments now go through the pay-after-approval model (Paystack sandbox). Its screens are hidden
 * unless PAGA_LEGACY_WALLET_FLOW=true, the same flag that re-enables its background transfers
 * (outbox-handlers.ts). Records already created stay in the database and in Finance's views.
 */
export function pagaWalletVisible(env: NodeJS.ProcessEnv = process.env) {
  return env.PAGA_LEGACY_WALLET_FLOW === "true";
}
