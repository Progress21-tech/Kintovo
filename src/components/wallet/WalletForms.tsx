"use client";

import { useActionState, useState, useTransition } from "react";
import { FormStatus } from "@/components/FormStatus";

type Result = { error?: string; success?: string };
type Action = (state: Result, formData: FormData) => Promise<Result>;

/** Copies a value (an account number) to the clipboard, with a visible confirmation. */
export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" className="button button-secondary button-small" onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); } }}>{copied ? "Copied" : label}</button>;
}

/** A one-button action (open wallet, refresh balance) with its result shown next to it. */
export function ActionButton({ action, label, pendingLabel, primary = false }: { action: Action; label: string; pendingLabel: string; primary?: boolean }) {
  const [state, run, pending] = useActionState(action, {});
  return <form action={run} className="wallet-inline-action"><button className={`button ${primary ? "button-primary" : "button-secondary button-small"}`} disabled={pending}>{pending ? pendingLabel : label}</button><FormStatus error={state.error} success={state.success} /></form>;
}

/** Withdraw to the linked bank account. "Max" fills the available amount. */
export function WithdrawForm({ action, availableNaira, bankLabel }: { action: Action; availableNaira: number; bankLabel: string }) {
  const [state, run, pending] = useActionState(action, {});
  const [amount, setAmount] = useState("");
  return <form action={run} className="wallet-form">
    <label>Amount (NGN)<div className="wallet-amount-input"><input name="amount" type="number" inputMode="numeric" min={1} max={availableNaira} step={1} required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /><button type="button" className="button button-secondary button-small" onClick={() => setAmount(String(availableNaira))}>Max</button></div></label>
    <p className="field-note">To {bankLabel}. Finance reviews every withdrawal within 24 hours; the amount is held until it&apos;s paid. A bank transfer fee may apply.</p>
    <FormStatus error={state.error} success={state.success} />
    <button className="button button-primary" disabled={pending || availableNaira < 1}>{pending ? "Requesting…" : "Withdraw to bank"}</button>
  </form>;
}

/** Add or change the bank account withdrawals go to. Loads Paga's bank list on demand. */
export function BankForm({ action, loadBanks, hasBank }: { action: Action; loadBanks: () => Promise<{ banks: { uuid: string; name: string }[] } | { error: string }>; hasBank: boolean }) {
  const [state, run, pending] = useActionState(action, {});
  const [open, setOpen] = useState(!hasBank);
  const [banks, setBanks] = useState<{ uuid: string; name: string }[]>([]);
  const [loadError, setLoadError] = useState("");
  const [loading, start] = useTransition();
  const load = () => start(async () => { setLoadError(""); const r = await loadBanks(); if ("error" in r) setLoadError(r.error); else setBanks(r.banks); });
  if (!open) return <button type="button" className="button button-secondary button-small" onClick={() => { setOpen(true); load(); }}>Change bank account</button>;
  return <div className="wallet-form">
    {banks.length === 0 ? <><button type="button" className="button button-secondary button-small" onClick={load} disabled={loading}>{loading ? "Loading banks…" : "Choose your bank"}</button><FormStatus error={loadError} /></>
      : <form action={run} className="wallet-form">
        <label>Bank<select name="bankPublicId" required defaultValue=""><option value="" disabled>Select your bank</option>{banks.map((b) => <option key={b.uuid} value={b.uuid}>{b.name}</option>)}</select></label>
        <label>Account number<input name="accountNumber" inputMode="numeric" autoComplete="off" pattern="[0-9]{10}" minLength={10} maxLength={10} required placeholder="10 digits" /></label>
        <p className="field-note">The bank confirms the account name. Withdrawals only go to an account in your own name.</p>
        <FormStatus error={state.error} success={state.success} />
        <button className="button button-primary" disabled={pending}>{pending ? "Checking with the bank…" : "Save bank account"}</button>
      </form>}
  </div>;
}

/** Sandbox only: add test money to a business wallet. */
export function TestFundsForm({ action }: { action: Action }) {
  const [state, run, pending] = useActionState(action, {});
  return <form action={run} className="wallet-form">
    <label>Test amount (NGN)<input name="amount" type="number" min={100} max={10000000} step={100} defaultValue={100000} required /></label>
    <FormStatus error={state.error} success={state.success} />
    <button className="button button-secondary" disabled={pending}>{pending ? "Adding…" : "Add test funds"}</button>
  </form>;
}
