import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { createSimulatedSettlement, verifyPaymentWebhookSignature } from "./payments";
import { calculateMilestoneCharge } from "./payment-fees";

test("simulated settlement is explicitly marked as mock", () => {
  const time = new Date("2026-01-02T03:04:05.000Z");
  const result = createSimulatedSettlement(time);
  assert.equal(result.status, "SIMULATED_PAID");
  assert.equal(result.provider, "MOCK");
  assert.equal(result.paidAt, time);
  assert.match(result.eventId, /^mock_/);
});

test("webhook signature verification checks the raw-body HMAC", () => {
  const body = '{"eventId":"event-1"}';
  const secret = "test-only-secret";
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(verifyPaymentWebhookSignature(body, `sha256=${signature}`, secret), true);
  assert.equal(verifyPaymentWebhookSignature(`${body} `, `sha256=${signature}`, secret), false);
  assert.equal(verifyPaymentWebhookSignature(body, null, secret), false);
});

test("the corrected fee calculator never reduces the recipient (DR-001 B, audit issue 1)", () => {
  const result = calculateMilestoneCharge({ milestoneMinor: BigInt(10_000_000), assetCode: "NGN", rate: { bps: 1_000, minMinor: null, maxMinor: null }, businessCharges: [{ kind: "ESCROW_FEE", amountMinor: BigInt(150_000) }] });
  assert.equal(result.recipientMinor, BigInt(10_000_000));
  assert.equal(result.platformFeeMinor, BigInt(1_000_000));
  assert.equal(result.totalDueMinor, BigInt(11_150_000));
});
