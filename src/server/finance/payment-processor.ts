/**
 * Ordinary payment-processor boundary (Stage 5B, sandbox only).
 *
 * This is NOT escrow. A processor collects a payment and settles it on its own schedule: to the
 * professional's subaccount (their share) and to Kintovo (the platform share). It is used only
 * for the pay-after-approval model (DR-002 decision 1 fallback). Escrow fundings never go
 * through this boundary; see `assertNotEscrow` in collections.ts.
 */
export type ProcessorPaymentState = "PENDING" | "SUCCEEDED" | "FAILED" | "ABANDONED" | "REVERSED";
export type ProcessorRefundState = "PENDING" | "PROCESSING" | "PROCESSED" | "FAILED" | "NEEDS_ATTENTION";

export type InitializePaymentInput = {
  reference: string;
  email: string;
  amountMinor: bigint;
  assetCode: string;
  /** Settlement destination for the professional's share. */
  subaccountCode: string;
  /** Flat amount Kintovo keeps from the split; the subaccount gets amount − platformShare. */
  platformShareMinor: bigint;
  callbackUrl?: string;
  metadata: Record<string, string>;
};

export type PaymentStatus = {
  reference: string;
  state: ProcessorPaymentState;
  /** The provider's raw status, kept for the audit trail. */
  providerStatus: string;
  amountMinor: bigint | null;
  assetCode: string | null;
  feesMinor: bigint | null;
  paidAt: Date | null;
  providerTransactionId: string | null;
  subaccountCode: string | null;
};

export type RefundStatus = { providerRefundId: string; state: ProcessorRefundState; providerStatus: string; amountMinor: bigint | null; transactionReference: string | null; createdAt: Date | null };

export type ParsedProcessorWebhook = { eventId: string; type: string; kind: "charge" | "refund" | "other"; transactionReference: string | null; providerRefundId: string | null };

export interface PaymentProcessorAdapter {
  readonly name: string;
  readonly environment: "SANDBOX";
  initializePayment(input: InitializePaymentInput): Promise<{ authorizationUrl: string; reference: string; alreadyInitialized: boolean }>;
  verifyPayment(reference: string): Promise<PaymentStatus>;
  refund(input: { transactionReference: string; amountMinor: bigint; assetCode: string; note: string; reference: string }): Promise<RefundStatus>;
  getRefund(providerRefundId: string): Promise<RefundStatus>;
  listRefunds(input: { from: Date; to: Date }): Promise<RefundStatus[]>;
  listTransactions(input: { from: Date; to: Date }): Promise<PaymentStatus[]>;
  listBanks(): Promise<{ name: string; code: string }[]>;
  resolveBankAccount(input: { accountNumber: string; bankCode: string }): Promise<{ accountName: string }>;
  createSubaccount(input: { businessName: string; bankCode: string; accountNumber: string; description: string }): Promise<{ subaccountCode: string }>;
  verifyWebhook(rawBody: string, headers: Headers): boolean;
  parseWebhook(rawBody: string): ParsedProcessorWebhook;
}
