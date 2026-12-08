# Wallet dashboards and business withdrawals (8 December 2026)

**Founder request:**
> I cannot find anyplace that shows balance, how much is earned and also option to withdraw to bank, the same with the business no option to fund […] should it be possible for them to withdraw […] get inspiration from established platforms […] and implement it.

**Why nothing showed:** the wallet screens appear only when the Paga sandbox is configured and `payment_model` is `WALLET`. Switching that on needed SQL, and the restored screens were the old technical pages.

## What was built (branch `wallet-dashboards`)

The design follows the common pattern in Upwork's, Fiverr's, Deel's and Payoneer's wallets:
- balance cards at the top;
- one obvious primary action (Withdraw, or Add funds);
- the account details with a Copy button;
- a set-up checklist while something is missing;
- one activity list with statuses.

### Specialist and Creator: Wallet (`/workspace/earnings`)

- **Set-up checklist:** verify identity → open the wallet → add a bank account.
- **Cards:**
  - **Available to withdraw:** Paga's balance minus withdrawals in progress;
  - **On its way:** approved work not yet paid in;
  - **Total earned;**
  - **Withdrawn to bank.**
- **Withdraw:** an amount with a **Max** button, to the linked bank. Finance reviews within 24 hours, and the amount is held until it's paid.
- **Your accounts:** the wallet account number with Copy, "held by Paga", the withdrawal bank and its name at the bank, and Change bank account.
- **Activity:** payments received and withdrawals, with status and amount.

### Business: Wallet (`/workspace/funding`)

- **Set-up checklist:** verify the business → open the business wallet.
- **Cards:**
  - **Wallet balance;**
  - **Due for approved work,** with a warning such as "Add ₦X to cover it" when the balance is short;
  - **Paid to talent;**
  - **Withdrawn to bank.**
- **Add funds:**
  - the account number with Copy, the bank (Paga) and the account name, with "transfer from any Nigerian bank";
  - **Sandbox: add test funds** (a Paga top-up; refused for live);
  - **Fund from a USD bank account,** including recent requests and their instructions.
- **Withdraw unused funds:** new. A business can return money it doesn't need to its own bank account, which must be in the business's name. Finance reviews it in the same way.
- **Activity:** deposits, payments to talent, withdrawals.

### Admin: Platform settings → Payment method

- **One switch:** Wallet (Paga), Direct payment (Paystack) or Off. No more SQL.
- **Readiness lines:** Paga, Paystack, Prembly and the testers-only sandbox each show Ready or Not set up.
- **Production rule:** the method can only be changed while `KINTOVO_PRODUCTION_SANDBOX=true`, where it applies only to payments between named testers. Without it the setting would reach every real user, so the change is refused.
- **Audit:** every change is logged.

The menu labels for both are now **"Wallet"**.

## Rules

- **Own bank only:** business withdrawals go only to the business's own bank account. `approvePagaWithdrawal` refuses a bank that doesn't belong to the wallet, and reservations are counted per wallet, so a business's and a person's withdrawals never mix.
- **Shared rules:** the withdraw, link-bank, refresh and test-funds rules live in `src/server/wallet-actions.ts`, shared by both wallets.
- **Finance's view:** Finance's withdrawal review shows "Business wallet: <name> · requested by <person>" for business withdrawals.

## Database

Migration `20261208090000_business_wallet_withdrawals`, **expand-only**:
- adds a nullable `organisationId`, with an index and a foreign key, to `WithdrawalRequest` and `PagaBankDestination`;
- nothing is dropped or retyped;
- `EXPECTED_LATEST_MIGRATION` is updated;
- it applies to production on merge.

## Not done (follow-ups)

- **Automatic name match:** a bank account's name isn't yet matched automatically against the verified name (for a person) or the CAC name (for a business). Finance sees the bank's account-holder name on every withdrawal. Add the automatic check before live use.
- **Deposit notifications:** deposits rely on Paga's funding notification, or on Refresh. A "deposit received" in-app notification isn't added yet.
