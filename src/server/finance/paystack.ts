import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { assertSandboxCredentials, minorToNumber, providerCall, readMinor, ProviderRejectedError, type CallInput } from "@/server/finance/provider-http";
import type { ParsedProcessorWebhook, PaymentProcessorAdapter, PaymentStatus, ProcessorPaymentState, ProcessorRefundState, RefundStatus } from "@/server/finance/payment-processor";

/**
 * Paystack sandbox client (Stage 5B). Test keys only; refused in production (provider-http).
 *
 * Request and response shapes follow Paystack's published OpenAPI specification
 * (github.com/PaystackOSS/openapi, dist/paystack.yaml, read 3 December 2026): base URL
 * https://api.paystack.co, `Authorization: Bearer <secret key>`, envelope {status, message, data}.
 * Paystack's documentation site refused automated access, so the points below are NOT confirmed
 * from it and are listed for confirmation in docs/finance/24 §6:
 * - the webhook signature (`x-paystack-signature` = hex HMAC-SHA512 of the raw body keyed with the
 *   secret key, per consistent secondary sources; a newer `Paystack-Signature` scheme may exist);
 * - the transaction and refund status values mapped below.
 * Kintovo never trusts a webhook body: every event is confirmed with a verify or fetch call.
 */
const BASE_URL = "https://api.paystack.co";
const PROVIDER = "PAYSTACK";

const paymentState = (status: string): ProcessorPaymentState => {
  switch (status) {
    case "success": return "SUCCEEDED";
    case "failed": return "FAILED";
    case "abandoned": return "ABANDONED";
    case "reversed": return "REVERSED";
    default: return "PENDING"; // ongoing, pending, processing, queued, or anything unrecognised
  }
};

const refundState = (status: string): ProcessorRefundState => {
  switch (status) {
    case "processed": return "PROCESSED";
    case "failed": return "FAILED";
    case "needs-attention": return "NEEDS_ATTENTION";
    case "processing": return "PROCESSING";
    default: return "PENDING";
  }
};

const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : null);
const asRecord = (value: unknown) => (value && typeof value === "object" ? value as Record<string, unknown> : {});
const date = (value: unknown) => { const t = text(value); const d = t ? new Date(t) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };

function toPaymentStatus(data: Record<string, unknown>): PaymentStatus {
  const providerStatus = text(data.status) ?? "unknown";
  const subaccount = asRecord(data.subaccount);
  return {
    reference: text(data.reference) ?? "",
    state: paymentState(providerStatus),
    providerStatus,
    amountMinor: readMinor(data.amount),
    assetCode: text(data.currency),
    feesMinor: readMinor(data.fees),
    paidAt: date(data.paid_at ?? data.paidAt),
    providerTransactionId: text(data.id),
    subaccountCode: text(subaccount.subaccount_code),
  };
}

function toRefundStatus(data: Record<string, unknown>): RefundStatus {
  const providerStatus = text(data.status) ?? "unknown";
  const transaction = asRecord(data.transaction);
  return {
    providerRefundId: text(data.id) ?? "",
    state: refundState(providerStatus),
    providerStatus,
    amountMinor: readMinor(data.amount),
    transactionReference: text(data.transaction_reference) ?? text(transaction.reference),
    createdAt: date(data.createdAt ?? data.created_at),
  };
}

export class PaystackSandbox implements PaymentProcessorAdapter {
  readonly name = PROVIDER;
  readonly environment = "SANDBOX" as const;
  private readonly secretKey: string;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.secretKey = assertSandboxCredentials({ provider: PROVIDER, enabled: env.PAYSTACK_SANDBOX_ENABLED === "true", key: env.PAYSTACK_SECRET_KEY, testPrefix: "sk_test_", livePrefixes: ["sk_live_"] });
  }

  private call(operation: string, method: "GET" | "POST", path: string, extra: Partial<CallInput> = {}, acceptStatuses?: number[]) {
    return providerCall({ provider: PROVIDER, environment: "SANDBOX", operation, method, baseUrl: BASE_URL, path, headers: { Authorization: `Bearer ${this.secretKey}` }, ...extra }, { acceptStatuses });
  }

  async initializePayment(input: Parameters<PaymentProcessorAdapter["initializePayment"]>[0]) {
    if (input.assetCode !== "NGN") throw new ProviderRejectedError("Only NGN is enabled for the pilot.", 0, "currency");
    if (input.platformShareMinor < BigInt(0) || input.platformShareMinor >= input.amountMinor) throw new ProviderRejectedError("The platform share must be less than the amount.", 0, "split");
    const result = await this.call("transaction.initialize", "POST", "/transaction/initialize", {
      reference: input.reference,
      body: {
        email: input.email, amount: minorToNumber(input.amountMinor), currency: input.assetCode, reference: input.reference,
        callback_url: input.callbackUrl, metadata: input.metadata,
        // Split: the subaccount receives amount − transaction_charge; Kintovo's main account bears
        // Paystack's fee (bearer "account"), funded by the disclosed charges the business pays.
        subaccount: input.subaccountCode, transaction_charge: minorToNumber(input.platformShareMinor), bearer: "account",
      },
    }, [400]);
    const data = asRecord(result.json.data);
    if (result.httpStatus === 400) {
      if (result.json.code === "duplicate_reference" || /duplicate/i.test(String(result.json.message ?? ""))) return { authorizationUrl: "", reference: input.reference, alreadyInitialized: true };
      throw new ProviderRejectedError(`Paystack rejected the payment: ${String(result.json.message ?? "").slice(0, 200)}`, 400, text(result.json.code));
    }
    const url = text(data.authorization_url);
    if (!url || !url.startsWith("https://")) throw new ProviderRejectedError("Paystack returned no checkout link.", result.httpStatus, "no_authorization_url");
    return { authorizationUrl: url, reference: text(data.reference) ?? input.reference, alreadyInitialized: false };
  }

  async verifyPayment(reference: string) {
    const result = await this.call("transaction.verify", "GET", `/transaction/verify/${encodeURIComponent(reference)}`, { reference });
    return toPaymentStatus(asRecord(result.json.data));
  }

  async refund(input: Parameters<PaymentProcessorAdapter["refund"]>[0]) {
    const result = await this.call("refund.create", "POST", "/refund", {
      reference: input.reference,
      body: { transaction: input.transactionReference, amount: minorToNumber(input.amountMinor), currency: input.assetCode, merchant_note: input.note.slice(0, 200) },
    });
    const refund = toRefundStatus(asRecord(result.json.data));
    if (!refund.providerRefundId) throw new ProviderRejectedError("Paystack returned no refund id.", result.httpStatus, "no_refund_id");
    return { ...refund, transactionReference: refund.transactionReference ?? input.transactionReference };
  }

  async getRefund(providerRefundId: string) {
    const result = await this.call("refund.fetch", "GET", `/refund/${encodeURIComponent(providerRefundId)}`, { reference: providerRefundId });
    return toRefundStatus(asRecord(result.json.data));
  }

  private async paged<T>(operation: string, path: string, from: Date, to: Date, map: (row: Record<string, unknown>) => T) {
    const out: T[] = [];
    // Audit H7: the OpenAPI spec names the page size `per_page` for GET /transaction and
    // `perPage` for GET /refund; both are sent. Paging continues until the reported page count
    // (not until a short page), so a smaller default page size can't end it early.
    for (let page = 1; page <= 50; page += 1) {
      const result = await this.call(operation, "GET", path, { query: { from: from.toISOString(), to: to.toISOString(), per_page: 100, perPage: 100, page } });
      const rows = Array.isArray(result.json.data) ? result.json.data : [];
      out.push(...rows.map((row) => map(asRecord(row))));
      const meta = asRecord(result.json.meta);
      const pageCount = Number(meta.pageCount ?? meta.page_count ?? meta.total_pages);
      if (rows.length === 0) break;
      if (Number.isFinite(pageCount) && pageCount > 0 ? page >= pageCount : rows.length < 50) break;
    }
    return out;
  }

  listTransactions(input: { from: Date; to: Date }) { return this.paged("transaction.list", "/transaction", input.from, input.to, toPaymentStatus); }
  listRefunds(input: { from: Date; to: Date }) { return this.paged("refund.list", "/refund", input.from, input.to, toRefundStatus); }

  private banks: { at: number; list: { name: string; code: string }[] } | null = null;
  /** Nigerian banks for the payout form (GET /bank, S). Cached for six hours. */
  async listBanks() {
    if (this.banks && Date.now() - this.banks.at < 6 * 60 * 60 * 1000) return this.banks.list;
    const seen = new Map<string, string>();
    for (let page = 1; page <= 5; page += 1) {
      const result = await this.call("bank.list", "GET", "/bank", { query: { country: "nigeria", currency: "NGN", perPage: 100, page } });
      const rows = Array.isArray(result.json.data) ? result.json.data : [];
      for (const row of rows) {
        const r = asRecord(row);
        const code = text(r.code), name = text(r.name);
        if (code && name && /^\d{3,6}$/.test(code) && r.active !== false && r.is_deleted !== true) seen.set(code, name.slice(0, 80));
      }
      if (rows.length < 100) break;
    }
    const list = [...seen.entries()].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
    this.banks = { at: Date.now(), list };
    return list;
  }

  async resolveBankAccount(input: { accountNumber: string; bankCode: string }) {
    if (!/^\d{10}$/.test(input.accountNumber) || !/^\d{3,6}$/.test(input.bankCode)) throw new ProviderRejectedError("Enter a 10-digit account number and a valid bank.", 0, "invalid_account");
    // Sent as strings so a leading zero is never lost; the path (not the query) is logged.
    const result = await this.call("bank.resolve", "GET", "/bank/resolve", { query: { account_number: input.accountNumber, bank_code: input.bankCode } });
    const name = text(asRecord(result.json.data).account_name);
    if (!name) throw new ProviderRejectedError("The bank did not return an account name.", result.httpStatus, "no_account_name");
    return { accountName: name };
  }

  async createSubaccount(input: { businessName: string; bankCode: string; accountNumber: string; description: string }) {
    const result = await this.call("subaccount.create", "POST", "/subaccount", {
      body: { business_name: input.businessName.slice(0, 100), settlement_bank: input.bankCode, account_number: input.accountNumber, percentage_charge: 0, description: input.description.slice(0, 200) },
    });
    const code = text(asRecord(result.json.data).subaccount_code);
    if (!code) throw new ProviderRejectedError("Paystack returned no subaccount code.", result.httpStatus, "no_subaccount_code");
    return { subaccountCode: code };
  }

  /** x-paystack-signature: hex HMAC-SHA512 of the raw body, keyed with the secret key (to be confirmed, see above). */
  verifyWebhook(rawBody: string, headers: Headers) {
    const supplied = headers.get("x-paystack-signature") ?? "";
    if (!/^[0-9a-f]{128}$/i.test(supplied)) return false;
    const expected = createHmac("sha512", this.secretKey).update(rawBody).digest();
    const given = Buffer.from(supplied, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  parseWebhook(rawBody: string): ParsedProcessorWebhook {
    const value = asRecord(JSON.parse(rawBody));
    const type = text(value.event) ?? "";
    const data = asRecord(value.data);
    if (!type) throw new ProviderRejectedError("Malformed Paystack webhook.", 400, "malformed");
    const kind = type.startsWith("charge.") ? "charge" : type.startsWith("refund.") ? "refund" : "other";
    const transaction = asRecord(data.transaction);
    const transactionReference = type.startsWith("charge.dispute.")
      ? text(transaction.reference) ?? text(data.transaction_reference)
      : kind === "charge" ? text(data.reference) : text(data.transaction_reference) ?? text(transaction.reference);
    // Paystack events carry no event id; the body hash identifies an exact redelivery.
    const eventId = `sha256:${createHash("sha256").update(rawBody).digest("hex")}`;
    return { eventId, type: type.slice(0, 100), kind, transactionReference, providerRefundId: kind === "refund" ? text(data.id) : null };
  }
}

let instance: PaystackSandbox | null = null;
/** The Paystack sandbox client; throws unless sandbox use is enabled with a test key, outside production. */
export function paystackSandbox(env: NodeJS.ProcessEnv = process.env) {
  if (env !== process.env) return new PaystackSandbox(env);
  instance ??= new PaystackSandbox(env);
  return instance;
}
export function resetPaystackSandbox() { instance = null; }
