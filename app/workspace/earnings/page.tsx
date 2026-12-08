import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { ActionButton, BankForm, CopyButton, WithdrawForm } from "@/components/wallet/WalletForms";
import { ActivityList, naira, SetupChecklist, StatCard, VerifyLink } from "@/components/wallet/WalletParts";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { walletFeatures, walletSetup, walletSummary } from "@/server/wallet";
import { linkTalentBank, openTalentWallet, refreshTalentBalance, requestTalentWithdrawal, talentBankOptions } from "./actions";

/**
 * Specialist and Creator wallet (DR-004): what's available to withdraw, what's on its way, what
 * has been earned, one Withdraw action and a single activity list.
 */
export default async function TalentWalletPage() {
  const user = await requireUser();
  const [specialist, creator] = await Promise.all([
    db.professionalProfile.findUnique({ where: { userId: user.id }, select: { id: true } }),
    db.creatorProfile.findUnique({ where: { userId: user.id }, select: { id: true } }),
  ]);
  if (!specialist && !creator) redirect("/workspace");
  if (!(await walletFeatures(user))) return <main className="app-main"><PageHeader eyebrow="Payments" title="Wallet" description="Your earnings, balance and withdrawals." /><section className="panel empty-state"><div><span className="empty-icon">◉</span><h3>Not available yet</h3><p>Your wallet opens when wallet payments are switched on for your account. Meanwhile, see <a className="text-link" href="/workspace/payments">Payments</a> for your payment records.</p></div></section></main>;

  const owner = { kind: "user" as const, id: user.id };
  const [setup, w] = await Promise.all([walletSetup(owner), walletSummary(owner)]);
  const availableNaira = w.availableMinor === null ? 0 : Number(w.availableMinor / BigInt(100));
  const bankLabel = w.bank ? `${w.bank.bankName} ···· ${w.bank.accountNumberLast4}` : "your bank";

  return <main className="app-main wallet-page">
    <PageHeader eyebrow={creator && !specialist ? "Creator" : "Specialist"} title="Wallet" description="Your earnings, balance and withdrawals." action={<span className="status-pill amber">Sandbox · test money</span>} />

    <SetupChecklist steps={[
      { done: setup.verified, title: "Verify your identity", body: <VerifyLink /> },
      { done: setup.walletOpen, title: "Open your wallet", body: <><p className="field-note">Your wallet is an NGN account in your name, held by our payment partner Paga.</p>{setup.walletError && <p className="field-note">Last attempt: {setup.walletError}</p>}<ActionButton action={openTalentWallet} label="Open my wallet" pendingLabel="Opening…" primary /></> },
      { done: setup.bankLinked, title: "Add the bank account you'll withdraw to", body: <BankForm action={linkTalentBank} loadBanks={talentBankOptions} hasBank={false} /> },
    ]} />

    <section className="metric-grid wallet-stats" aria-label="Wallet summary">
      <StatCard tone="primary" label="Available to withdraw" value={naira(w.availableMinor ?? (setup.walletOpen ? BigInt(0) : null))} note={w.account?.lastBalanceSyncedAt ? `Updated ${w.account.lastBalanceSyncedAt.toLocaleString("en-NG")}` : "Refresh to see your latest balance"} />
      <StatCard label="On its way" value={naira(w.pendingMinor)} note="Approved work Paga hasn't paid in yet" />
      <StatCard label="Total earned" value={naira(w.totalInMinor)} note="All payments received in your wallet" />
      <StatCard label="Withdrawn to bank" value={naira(w.paidOutMinor)} note={w.reservedMinor > BigInt(0) ? `${naira(w.reservedMinor)} withdrawal in progress` : "Paid to your bank account"} />
    </section>

    {setup.walletOpen && <div className="wallet-grid">
      <section className="panel" aria-label="Withdraw">
        <div className="panel-header"><div><h2>Withdraw</h2><span className="field-note">Move money from your wallet to your bank</span></div><ActionButton action={refreshTalentBalance} label="Refresh balance" pendingLabel="Checking…" /></div>
        <div className="panel-content">{setup.bankLinked
          ? <WithdrawForm action={requestTalentWithdrawal} availableNaira={availableNaira} bankLabel={bankLabel} />
          : <p className="field-note">Add a bank account to withdraw.</p>}</div>
      </section>
      <section className="panel" aria-label="Accounts">
        <div className="panel-header"><div><h2>Your accounts</h2><span className="field-note">Where your money is held and where it goes</span></div></div>
        <div className="panel-content">
          <dl className="wallet-details">
            <div><dt>Wallet account number</dt><dd><code>{w.account?.accountNumber}</code> <CopyButton value={w.account?.accountNumber ?? ""} /></dd></div>
            <div><dt>Held by</dt><dd>Paga (licensed payment provider)</dd></div>
            <div><dt>Withdrawals go to</dt><dd>{w.bank ? <>{bankLabel}<small>{w.bank.accountHolderName}</small></> : "No bank account yet"}</dd></div>
          </dl>
          {setup.bankLinked && <BankForm action={linkTalentBank} loadBanks={talentBankOptions} hasBank />}
        </div>
      </section>
    </div>}

    <ActivityList items={w.activity} empty="No activity yet. Payments for approved work appear here as soon as they arrive." />
  </main>;
}
