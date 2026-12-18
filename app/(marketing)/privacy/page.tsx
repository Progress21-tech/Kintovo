import { privacyVersion } from "@/server/policies";

export default function PrivacyPage() {
  return <main className="wrap prose-page">
    <h1>Privacy Notice</h1>
    <p className="document-version">Version {privacyVersion}</p>
    <p className="lead">This notice explains what personal information Kintovo uses, why, who it is shared with, how long it is kept and the rights you have. It is written to meet the Nigeria Data Protection Act 2023. Kintovo is the data controller for the information described here.</p>

    <nav className="policy-nav" aria-label="Common topics">
      <strong>Jump to a topic</strong>
      <ul>
        <li><a href="#information">Information we use</a></li>
        <li><a href="#providers">Service providers</a></li>
        <li><a href="#retention">Data retention</a></li>
        <li><a href="#rights">Your rights</a></li>
      </ul>
    </nav>

    <h2 id="information" tabIndex={-1}>1. Information we use</h2>
    <ul>
      <li><strong>Account and contact information:</strong> name, email, optional phone number, email-verification state, the way you sign in (password or Google), and records of the policy versions you accepted.</li>
      <li><strong>Workspace information:</strong> organisation name and business details, membership roles, project goals, briefs, proposals, counter-offers, agreements, messages, tasks, submissions, disputes and completion records.</li>
      <li><strong>Specialist and Creator information:</strong> profile descriptions, categories, skills, experience, level, indicative rates, portfolio and evidence links and files, audience information, assessment results, review decisions and publication status.</li>
      <li><strong>Trust and service records:</strong> complaints and Operations responses, appeals, ratings, campaign participation and content, referral clicks, submitted conversion claims, compensation records and ledger entries.</li>
      <li><strong>Identity verification:</strong> when you verify, you give your BVN or NIN (Specialists) or your company&apos;s CAC registration number (businesses), and you may complete a live photo check. These are sent to Prembly to be checked against official records. Kintovo does <strong>not</strong> store your BVN, NIN, photos or documents. We keep only the result of each check, the reason for any review and the reviewer&apos;s decision, a one-way coded fingerprint of the ID number (so the same ID cannot verify two accounts), and coded fragments of the name on the ID (so payout account names can be compared without storing the name).</li>
      <li><strong>Payment information:</strong> payment amounts, references, status, refunds and settlement records. Card details are entered on Paystack&apos;s page and never reach Kintovo. If you use a Kintovo wallet, we keep your Paga account reference and account number, balances Paga reports, transfers between wallets, withdrawal requests and their review, and the bank account you withdraw to (its number encrypted). For payout accounts we keep the bank, the last four digits and, only when it matches your verified name, the account name; the full account number is sent to Paystack and not stored by Kintovo. If a payout account is reviewed, we keep the reviewer&apos;s decision and reason.</li>
      <li><strong>Security and technical data:</strong> sign-in records, activity timestamps, error reports and short-lived rate-limit records. Sign-in and registration limits use one-way coded keys rather than your raw email or IP address.</li>
    </ul>

    <h2>2. Why we use it, and on what basis</h2>
    <ul>
      <li><strong>To provide the service you signed up for</strong> (contract): accounts, workspaces, reviews and publication, proposals and agreements, project and campaign delivery, payments, refunds, disputes, ratings, complaints and support.</li>
      <li><strong>To meet legal obligations</strong>: identity and business verification before payments, anti-money-laundering and fraud checks, financial record-keeping and responding to lawful requests.</li>
      <li><strong>For our legitimate interests</strong> in running a safe and reliable marketplace: preventing fraud and abuse, securing accounts, keeping audit records, fixing errors and producing reports. We balance these against your rights.</li>
      <li><strong>With your consent</strong>: before each identity check, and before any optional AI-assisted feature. You can withdraw consent at any time; this does not affect what was done before.</li>
    </ul>

    <h2>3. Automated checks and human review</h2>
    <p>Some verification and payment checks are automated: for example, matching the name on your ID with your bank account, or flagging an ID already used by another account. An automated result never permanently refuses you on its own: anything that does not pass is sent to a Kintovo reviewer, who records the decision and the reason. You can ask for a review of any decision through Settings and Support.</p>

    <h2>4. Sharing and visibility</h2>
    <p>Business details and project information are visible to authorised members of the organisation and, after review, to the relevant Specialists. Published Specialist profiles may appear in business talent discovery, and published Creator profiles may be shown to campaign managers. Project counterparties see what they need to negotiate and perform the work. Ratings may be shown as reputation summaries. Kintovo staff can access records needed for their duties, and every access to identity evidence is logged. Verification results are visible to you and to authorised Kintovo staff; your ID number is never shown to anyone. We may share information where the law requires it, or to protect people from fraud or harm. We do not sell personal information.</p>

    <h2 id="providers" tabIndex={-1}>5. Service providers</h2>
    <p>We share information with providers only as needed to run the service, under contracts that require them to protect it:</p>
    <ul>
      <li><strong>Paga</strong>: Kintovo wallets (NGN accounts in your name), transfers between wallets, bank account checks and withdrawals.</li>
      <li><strong>Paystack</strong>: payment collection, refunds, bank account checks and settlement to Specialists.</li>
      <li><strong>Prembly</strong>: identity and business verification, live photo checks and screening.</li>
      <li><strong>Vercel</strong> (hosting) and <strong>Neon</strong> (database), which store and process data in the United States.</li>
      <li><strong>Sentry</strong> (error monitoring), our email delivery provider, <strong>Google</strong> if you choose to sign in with Google.</li>
      <li><strong>Google Gemini</strong> (optional AI suggestions): when you consent, Kintovo sends selected brief, clarification, project plan or profile text to Gemini. Test access is limited to approved accounts until Kintovo verifies the billing and data terms for its Google Cloud project. Keep personal and confidential information out of AI requests. Kintovo records account and workspace identifiers, request metadata and token counts where provided. Usage records exclude prompts and responses.</li>
    </ul>
    <p>Where information is processed outside Nigeria, we rely on the safeguards the Nigeria Data Protection Act allows, such as contractual protections with the provider.</p>

    <h2>6. Cookies</h2>
    <p>Kintovo uses only the cookies needed to keep you signed in and to protect sign-in. It does not use advertising or analytics cookies, and it does not track you across other websites.</p>

    <h2 id="retention" tabIndex={-1}>7. How long we keep it</h2>
    <p>We keep account, project, review, complaint, rating and audit records while your account is open and for as long as needed afterwards to resolve disputes, prevent abuse and meet legal obligations. Payment and verification records are kept for the period financial and anti-money-laundering laws require, even after an account is closed. Short-lived security records, such as rate-limit keys and expired sign-in tokens, are deleted automatically. Records of permanently closed accounts are kept with their audit history for the same periods.</p>

    <h2>8. Security</h2>
    <p>We use encrypted connections, hashed passwords, role-based access, audit logging, rate limiting and regular backups with tested restores. We keep the minimum identity information needed: ID numbers, photos and full bank account numbers are not stored. If a personal data breach is likely to put you at risk, we will notify the Nigeria Data Protection Commission and you as the law requires.</p>

    <h2 id="rights" tabIndex={-1}>9. Your rights</h2>
    <p>You can ask to access, correct or delete your information; to object to or restrict its use; to receive a copy in a portable form; to not be subject to a decision based only on automated processing; and to withdraw consent at any time. You can edit your name and phone number in Settings, and make any other request through Settings and Support; we will reply within the time the law allows. Some records must be kept even after a deletion request, for example payment and verification records we are required to keep. You can also complain to the Nigeria Data Protection Commission.</p>

    <h2>10. Children</h2>
    <p>Kintovo is for people aged 18 and over. We do not knowingly collect information from children. If you believe a child has created an account, tell us through Settings and Support and we will close it.</p>

    <h2>11. Updates and acceptance</h2>
    <p>This notice is version {privacyVersion}. When it changes, the version number changes and you will be asked to acknowledge the new version before continuing to use the workspace.</p>
  </main>;
}
