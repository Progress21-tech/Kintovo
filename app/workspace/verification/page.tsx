import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { effectiveStatus, financialPermission } from "@/server/finance/verification";
import { sandboxFeatures } from "@/server/finance/sandbox";
import { paystackSandbox } from "@/server/finance/paystack";
import { confirmLivenessAction, registerPayoutAction, submitIdentityAction, verifyBusinessAction } from "./actions";

/** Plain-language explanations for the reason codes in src/server/finance/kyc.ts. */
const REASONS: Record<string, string> = {
  LIVENESS_REQUIRED: "Your ID number matched. One step left: a short face check.",
  LIVENESS_FAILED: "The face check didn't pass. Please try it again in good light.",
  LIVENESS_BORDERLINE: "Your face check needs a quick look from our team.",
  AML_REQUIRED: "One more automatic check is needed before you're verified.",
  ID_NOT_FOUND: "We couldn't confirm that number. Check it and try again.",
  INVALID_REQUEST: "That number wasn't accepted. Check it and try again.",
  BVN_FORMAT: "A BVN has 11 digits.",
  NIN_FORMAT: "A NIN has 11 digits.",
  NAME_MISMATCH: "The name on your ID doesn't match your account name. Our team will review it.",
  NO_NAME_RETURNED: "We need our team to confirm your details.",
  TOO_MANY_ATTEMPTS: "Too many attempts. Our team will review your verification.",
  ID_BLOCKED: "This verification needs a manual review.",
  SCREENING_MATCH: "Your verification needs a manual review.",
  RECENTLY_VERIFIED_ELSEWHERE: "Our team needs to confirm this verification.",
  UNRECOGNISED_RESPONSE: "Our team needs to confirm this verification.",
  SOURCE_UNAVAILABLE: "The ID registry didn't respond. Please try again later.",
  PROVIDER_UNAVAILABLE: "The verification service didn't respond. Please try again later.",
  PROVIDER_ERROR: "The verification service had a problem. Please try again later.",
  PROVIDER_RATE_LIMITED: "Too many checks right now. Please try again in a minute.",
  PROVIDER_BALANCE_LOW: "Verification is paused for a moment. Please try again later.",
  PROVIDER_WALLET: "Verification is paused for a moment. Please try again later.",
  PROVIDER_AUTH: "Verification is paused for a moment. Please try again later.",
  CHECK_IN_PROGRESS: "A check is in progress.",
  COMPANY_NAME_MISMATCH: "The registered company name doesn't match this business's name. Our team will review it.",
  COMPANY_NOT_ACTIVE: "The registry doesn't show this company as active. Our team will review it.",
  CAC_FORMAT: "Check the registration number and type.",
  MANUAL_REVIEW: "Confirmed by our review team.",
  FACE_MATCH_REQUIRED: "Your ID and face check passed. Our team will confirm the photo on your ID matches you, then you're verified.",
  ID_ALREADY_USED: "This ID is already linked to another Kintovo account. Our team will review it.",
  SUBMITTER_NOT_LISTED_DIRECTOR: "We couldn't match you to the company's registered directors. Our team will review it.",
  NO_DIRECTORS_RETURNED: "The registry didn't list the company's directors. Our team will review it.",
  NAME_CHANGED_AFTER_VERIFICATION: "The business name changed after verification, so our team will check it again.",
};

const PILL: Record<string, string> = { VERIFIED: "green", PENDING: "blue", NOT_STARTED: "", REQUIRES_REVIEW: "amber", RESTRICTED: "amber", REJECTED: "amber", EXPIRED: "amber" };
const label = (status: string) => status.replaceAll("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

export default async function VerificationPage() {
  const user = await requireUser();
  const features = sandboxFeatures(user);
  const header = <PageHeader eyebrow="Account" title="Financial verification" description="Needed only before you send or receive payments. Browsing, profiles and proposals never need it." action={features.any ? <span className="status-pill amber">Sandbox · test data only</span> : undefined} />;
  if (!features.any) {
    return <main className="app-main">{header}<section className="panel empty-state"><div><span className="empty-icon">◉</span><h3>Not available yet</h3><p>Financial verification will open when payments launch. You don&apos;t need to do anything now.</p></div></section></main>;
  }

  const [kyc, profile, creator, adminOf, payoutAccounts] = await Promise.all([
    db.financialVerification.findUnique({ where: { userId_kind: { userId: user.id, kind: "INDIVIDUAL_KYC" } }, include: { checks: { orderBy: { createdAt: "desc" }, take: 8 } } }),
    db.professionalProfile.findUnique({ where: { userId: user.id }, select: { id: true } }),
    db.creatorProfile.findUnique({ where: { userId: user.id }, select: { id: true } }),
    db.organisationMembership.findMany({ where: { userId: user.id, role: { in: ["OWNER", "ADMIN"] } }, include: { organisation: { select: { id: true, name: true, financialVerifications: { where: { kind: "BUSINESS_KYB" }, include: { checks: { orderBy: { createdAt: "desc" }, take: 5 } } } } } } }),
    db.payoutAccount.findMany({ where: { userId: user.id, status: { not: "DISABLED" } }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  const status = effectiveStatus(kyc);
  const canSubmitId = features.prembly && ["NOT_STARTED", "PENDING", "EXPIRED"].includes(status) && kyc?.reasonCode !== "LIVENESS_REQUIRED" && kyc?.reasonCode !== "LIVENESS_FAILED" && kyc?.reasonCode !== "AML_REQUIRED";
  const needsLiveness = features.prembly && status === "PENDING" && (kyc?.reasonCode === "LIVENESS_REQUIRED" || kyc?.reasonCode === "LIVENESS_FAILED");
  const receivesPayments = Boolean(profile || creator);
  const canAddBank = financialPermission("CHANGE_BANK_DETAILS", kyc) === "ALLOWED";
  let banks: { name: string; code: string }[] = [];
  let bankListError = false;
  if (features.paystack && receivesPayments && canAddBank) {
    try { banks = await paystackSandbox().listBanks(); } catch { bankListError = true; }
  }
  const bankName = (code: string) => banks.find((b) => b.code === code)?.name ?? `Bank ${code}`;

  return <main className="app-main">{header}
    <section className="panel">
      <div className="panel-header"><div><h2>Your identity</h2><span className="field-note">{kyc?.level ? `Verified so far: ${kyc.level.replaceAll("+", ", ").toLowerCase()}` : "BVN or NIN, then a short face check"}</span></div><span className={`status-pill ${PILL[status] ?? ""}`}>{label(status)}</span></div>
      <div className="panel-content">
        {kyc?.reasonCode && REASONS[kyc.reasonCode] && <p className={status === "VERIFIED" ? "form-success" : "notice"}>{REASONS[kyc.reasonCode]}</p>}
        {status === "VERIFIED" && <p>You&apos;re verified{kyc?.verifiedAt ? ` since ${kyc.verifiedAt.toLocaleDateString("en-NG")}` : ""}{kyc?.expiresAt ? `, until ${kyc.expiresAt.toLocaleDateString("en-NG")}` : ""}.</p>}
        {canSubmitId && <form action={submitIdentityAction} className="review-decision-form">
          <label>ID type<select name="idType" defaultValue="BVN"><option value="BVN">BVN (Bank Verification Number)</option><option value="NIN">NIN (National Identification Number)</option></select></label>
          <label>Number<input name="idNumber" inputMode="numeric" pattern="\d{11}" maxLength={11} autoComplete="off" required placeholder="11 digits" /></label>
          <label className="legal-consent"><input type="checkbox" name="consent" required /><span>I agree that Kintovo sends this number to its verification provider, Prembly, to confirm my identity. Kintovo doesn&apos;t store the number.</span></label>
          <button className="button button-primary">Check my ID</button>
        </form>}
        {needsLiveness && <div className="notice">
          <p><strong>Face check.</strong> It runs in Prembly&apos;s secure window, so Kintovo never receives your photo. When it finishes, it shows a session ID.</p>
          <p className="field-note">Sandbox testing: launching the window from this page is waiting on Prembly&apos;s widget set-up (docs/finance/24 §6). Testers can enter the session ID from a sandbox session started with reference <code>{kyc!.id}</code>.</p>
          <form action={confirmLivenessAction} className="inline-form"><label>Session ID<input name="sessionId" required minLength={6} maxLength={100} autoComplete="off" /></label><button className="button button-secondary">Confirm face check</button></form>
        </div>}
        {(status === "REQUIRES_REVIEW" || status === "RESTRICTED") && <p className="field-note">Our team will review it. Check back here for the outcome.</p>}
        {status === "REJECTED" && <p className="field-note">Contact support from Settings if you think this is a mistake.</p>}
        {kyc && kyc.checks.length > 0 && <ul className="review-history">{kyc.checks.map((check) => <li key={check.id}><div><strong>{check.checkType.replaceAll("_", " ")}</strong><small>{check.createdAt.toLocaleString("en-NG")}</small></div><span>{label(check.outcome)}</span></li>)}</ul>}
      </div>
    </section>

    {receivesPayments && <section className="panel">
      <div className="panel-header"><div><h2>Payout bank account</h2><span className="field-note">Where your approved milestone payments are sent</span></div><span className={`status-pill ${payoutAccounts.some((a) => a.status === "ACTIVE") ? "green" : ""}`}>{payoutAccounts.some((a) => a.status === "ACTIVE") ? "Active" : "Not set"}</span></div>
      <div className="panel-content">
        {payoutAccounts.length > 0 && <ul className="review-history">{payoutAccounts.map((account) => <li key={account.id}><div><strong>{bankName(account.bankCode)} ···· {account.accountLast4}</strong><small>{account.nameMatched ? account.accountName : "Name didn't match your verified ID"} · added {account.createdAt.toLocaleDateString("en-NG")}</small></div><span>{account.status === "REQUIRES_REVIEW" ? "Name check: in review" : account.status === "PENDING" ? "Waiting for payment set-up" : label(account.status)}</span></li>)}</ul>}
        {!features.paystack ? <p className="field-note">Payout accounts open when payments launch.</p>
          : !canAddBank ? <p className="field-note">Finish identity verification first. The account name must match your verified name.</p>
          : bankListError ? <p className="form-alert">The bank list couldn&apos;t be loaded. Please refresh in a minute.</p>
          : <form action={registerPayoutAction} className="review-decision-form">
            <label>Bank<select name="bankCode" required defaultValue=""><option value="" disabled>Choose your bank</option>{banks.map((bank) => <option key={bank.code} value={bank.code}>{bank.name}</option>)}</select></label>
            <label>Account number<input name="accountNumber" inputMode="numeric" pattern="\d{10}" maxLength={10} autoComplete="off" required placeholder="10 digits (NUBAN)" /></label>
            <button className="button button-primary">{payoutAccounts.length ? "Replace payout account" : "Add payout account"}</button>
            <span className="field-note">We confirm the account name with your bank. Kintovo keeps only the last four digits.</span>
          </form>}
      </div>
    </section>}

    {adminOf.map(({ organisation }) => {
      const kyb = organisation.financialVerifications[0] ?? null;
      const kybStatus = effectiveStatus(kyb);
      const canSubmit = features.prembly && ["NOT_STARTED", "PENDING", "EXPIRED"].includes(kybStatus);
      return <section className="panel" key={organisation.id}>
        <div className="panel-header"><div><h2>{organisation.name}</h2><span className="field-note">Business verification (CAC). Needed before this business pays for milestones.</span></div><span className={`status-pill ${PILL[kybStatus] ?? ""}`}>{label(kybStatus)}</span></div>
        <div className="panel-content">
          {kyb?.reasonCode && REASONS[kyb.reasonCode] && <p className="notice">{REASONS[kyb.reasonCode]}</p>}
          {canSubmit && <form action={verifyBusinessAction} className="review-decision-form">
            <input type="hidden" name="organisationId" value={organisation.id} />
            <label>Registration type<select name="companyType" defaultValue="RC"><option value="RC">Company (RC)</option><option value="BN">Business name (BN)</option><option value="IT">Incorporated trustees (IT)</option><option value="LP">Limited partnership (LP)</option><option value="LLP">Limited liability partnership (LLP)</option></select></label>
            <label>Registration number<input name="rcNumber" required maxLength={20} autoComplete="off" placeholder="For example 1234567" /></label>
            <button className="button button-primary">Verify business</button>
          </form>}
          {kyb && kyb.checks.length > 0 && <ul className="review-history">{kyb.checks.map((check) => <li key={check.id}><div><strong>{check.checkType.replaceAll("_", " ")}</strong><small>{check.createdAt.toLocaleString("en-NG")}</small></div><span>{label(check.outcome)}</span></li>)}</ul>}
        </div>
      </section>;
    })}

    <p className="legal-note">Sandbox: checks use the provider&apos;s test environment and test data. Kintovo stores the result of each check (outcome, date and the provider&apos;s reference), never your ID number, documents, photos or full bank account number.</p>
  </main>;
}
