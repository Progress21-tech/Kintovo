import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { ActionButton, BankForm, CopyButton, TestFundsForm, WithdrawForm } from "@/components/wallet/WalletForms";
import { ActivityList, naira, SetupChecklist, StatCard, VerifyLink } from "@/components/wallet/WalletParts";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { walletFeatures, walletSetup, walletSummary } from "@/server/wallet";
import { addBusinessTestFunds, businessBankOptions, linkBusinessBank, openBusinessWallet, refreshBusinessBalance, requestBusinessWithdrawal } from "./actions";
import { UsdFundingVerificationForm } from "./UsdFundingVerificationForm";

/**
 * Business wallet (DR-004): the balance, what approved work still needs, how to add money (the
 * account number to transfer to), withdrawals of unused funds to the business's own bank, and
 * one activity list. Money is held by Paga, never by Kintovo.
 */
export default async function BusinessWalletPage() {
  const user = await requireUser();
  const membership = await db.organisationMembership.findFirst({ where: { userId: user.id, role: { in: ["OWNER", "ADMIN"] } }, include: { organisation: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } });
  if (!membership) redirect("/workspace");
  if (!(await walletFeatures(user))) return <main className="app-main"><PageHeader eyebrow="Payments" title="Wallet" description="Fund your business wallet and pay for approved work." /><section className="panel empty-state"><div><span className="empty-icon">◉</span><h3>Not available yet</h3><p>The business wallet opens when wallet payments are switched on for your account. Meanwhile, see <a className="text-link" href="/workspace/payments">Payments</a>.</p></div></section></main>;

  const org = membership.organisation;
  const owner = { kind: "organisation" as const, id: org.id };
  const [setup, w] = await Promise.all([walletSetup(owner), walletSummary(owner)]);
  const availableNaira = w.availableMinor === null ? 0 : Number(w.availableMinor / BigInt(100));
  const shortfall = w.availableMinor !== null && w.pendingMinor > w.availableMinor ? w.pendingMinor - w.availableMinor : null;
  const bankLabel = w.bank ? `${w.bank.bankName} ···· ${w.bank.accountNumberLast4}` : "your business bank";
  const sandbox = process.env.PAGA_ENVIRONMENT === "sandbox";
  const usdCollections = w.account ? await db.pagaUsdCollection.findMany({ where: { accountId: w.account.id }, select: { referenceNumber: true, requestedNgnMinor: true, status: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 5 }) : [];

  return <main className="app-main wallet-page">
    <PageHeader eyebrow={org.name} title="Wallet" description="Fund your business wallet and pay for approved work. Unused money can be withdrawn to your business bank." action={<span className="status-pill amber">Sandbox · test money</span>} />

    <SetupChecklist steps={[
      { done: setup.verified, title: "Verify your business", body: <VerifyLink business /> },
      { done: setup.walletOpen, title: "Open your business wallet", body: <><p className="field-note">An NGN account in {org.name}&apos;s name, held by our payment partner Paga. You fund it by bank transfer.</p>{setup.walletError && <p className="field-note">Last attempt: {setup.walletError}</p>}<ActionButton action={openBusinessWallet} label="Open business wallet" pendingLabel="Opening…" primary /></> },
    ]} />

    <section className="metric-grid wallet-stats" aria-label="Wallet summary">
      <StatCard tone="primary" label="Wallet balance" value={naira(w.availableMinor ?? (setup.walletOpen ? BigInt(0) : null))} note={w.account?.lastBalanceSyncedAt ? `Updated ${w.account.lastBalanceSyncedAt.toLocaleString("en-NG")}` : "Refresh to see your latest balance"} />
      <StatCard tone={shortfall ? "warn" : undefined} label="Due for approved work" value={naira(w.pendingMinor)} note={shortfall ? `Add ${naira(shortfall)} to cover it` : "Paid from your wallet automatically"} />
      <StatCard label="Paid to talent" value={naira(w.totalOutMinor)} note="Completed payments for approved work" />
      <StatCard label="Withdrawn to bank" value={naira(w.paidOutMinor)} note={w.reservedMinor > BigInt(0) ? `${naira(w.reservedMinor)} withdrawal in progress` : "Unused funds returned to your bank"} />
    </section>

    {setup.walletOpen && <div className="wallet-grid">
      <section className="panel wallet-fund" aria-label="Add funds">
        <div className="panel-header"><div><h2>Add funds</h2><span className="field-note">Transfer from any Nigerian bank account</span></div><ActionButton action={refreshBusinessBalance} label="Refresh balance" pendingLabel="Checking…" /></div>
        <div className="panel-content">
          <dl className="wallet-details">
            <div><dt>Account number</dt><dd><code className="wallet-account-number">{w.account?.accountNumber}</code> <CopyButton value={w.account?.accountNumber ?? ""} /></dd></div>
            <div><dt>Bank</dt><dd>Paga</dd></div>
            <div><dt>Account name</dt><dd>{org.name}</dd></div>
          </dl>
          <p className="field-note">Send any amount by bank transfer or USSD. It usually arrives within minutes; refresh the balance to see it.</p>
          {sandbox && <details className="wallet-more"><summary>Sandbox: add test funds instead</summary><TestFundsForm action={addBusinessTestFunds} /></details>}
          <p className="notice">USD wallet funding is paused. If you already sent a transfer, contact Finance with your funding reference.</p>
          {usdCollections.length > 0 && <section className="earnings-list">
            <h3>Recent USD funding requests</h3>
            {usdCollections.map((item) => {
              const completed = item.status === "COMPLETED";
              const failed = item.status === "FAILED" || item.status === "FUNDING_FAILED";
              return <article className="panel earnings-row" key={item.referenceNumber}>
                <div>
                  <strong>Requested {naira(item.requestedNgnMinor)}</strong>
                  <small>{item.referenceNumber} · {item.createdAt.toLocaleString("en-NG")}</small>
                  {!completed && <UsdFundingVerificationForm referenceNumber={item.referenceNumber} />}
                </div>
                <span className={`status-pill ${completed ? "green" : "amber"}`}>{completed ? "Previously recorded as complete" : failed ? "Failed" : "Finance review required"}</span>
              </article>;
            })}
          </section>}
        </div>
      </section>
      <section className="panel" aria-label="Withdraw">
        <div className="panel-header"><div><h2>Withdraw unused funds</h2><span className="field-note">To your business bank account</span></div></div>
        <div className="panel-content">
          {setup.bankLinked
            ? <><WithdrawForm action={requestBusinessWithdrawal} availableNaira={availableNaira} bankLabel={bankLabel} /><p className="field-note">Withdrawals go to <strong>{bankLabel}</strong>{w.bank?.accountHolderName ? ` (${w.bank.accountHolderName})` : ""}.</p><BankForm action={linkBusinessBank} loadBanks={businessBankOptions} hasBank /></>
            : <><p className="field-note">Add your business bank account to withdraw money you don&apos;t need. It must be in the business&apos;s name.</p><BankForm action={linkBusinessBank} loadBanks={businessBankOptions} hasBank={false} /></>}
        </div>
      </section>
    </div>}

    <ActivityList items={w.activity} empty="No activity yet. Deposits and payments for approved work appear here." />
  </main>;
}
