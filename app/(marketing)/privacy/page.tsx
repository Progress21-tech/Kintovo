import { privacyVersion } from "@/server/policies";

export default function PrivacyPage() {
  return <main className="wrap prose-page">
    <span className="eyebrow">Version {privacyVersion}</span>
    <h1>Privacy Notice</h1>
    <p className="lead">This notice explains what personal information Kintovo uses, why, who it is shared with, and the choices you have. It is written to meet the Nigeria Data Protection Act 2023.</p>

    <h2>1. Information we use</h2>
    <ul>
      <li><strong>Account and contact information:</strong> name, email, optional phone number, email-verification state, and records of sign-in and of the policy versions you accepted.</li>
      <li><strong>Workspace information:</strong> organisation name and business details, membership roles, project goals, briefs, proposals, agreements, messages, tasks, submissions, disputes and completion records.</li>
      <li><strong>Professional and Creator information:</strong> profile descriptions, categories, skills, experience, indicative rates, portfolio and evidence links, audience information, assessment results, review decisions and publication status.</li>
      <li><strong>Trust and service records:</strong> complaints and Operations responses, ratings, campaign participation and content, referral clicks, submitted conversion claims, compensation records and ledger entries.</li>
      <li><strong>Identity verification:</strong> when you verify, you give your BVN or NIN (professionals) or your company&apos;s CAC registration number (businesses), and you may complete a live photo check. These are sent to Prembly to be checked against official records. Kintovo does <strong>not</strong> store your BVN, NIN, photos or documents. We keep only the result of each check, the reason for any review, a one-way coded fingerprint of the ID number (so the same ID cannot verify two accounts), and coded fragments of the name on the ID (so payout account names can be compared without storing the name).</li>
      <li><strong>Payment information:</strong> payment amounts, references, status, refunds and settlement records. Card details are entered on Paystack&apos;s page and never reach Kintovo. For payout accounts we keep the bank, the last four digits and, when it matches your verified name, the account name; the full account number is sent to Paystack and not stored by Kintovo.</li>
      <li><strong>Security and activity data:</strong> activity timestamps and short-lived rate-limit records. Sign-in and registration limits use one-way coded keys rather than your raw email or IP address. Expired keys are removed regularly.</li>
    </ul>

    <h2>2. Why we use it</h2>
    <p>We use this information to create and secure accounts, provide role-based workspaces, review and publish profiles and project goals, support project and campaign delivery, verify identities before payments, collect and settle milestone payments, handle refunds and disputes, record ratings and complaints, calculate campaign bonuses, prevent fraud and abuse, keep audit records and produce reports. We rely on the performance of our contract with you, our legal obligations (including anti-money-laundering and record-keeping duties), our legitimate interests in running a safe marketplace, and your consent where we ask for it (for example, before an identity check or an optional AI-assisted feature).</p>

    <h2>3. Sharing and visibility</h2>
    <p>Business details and project information are visible to authorised members of the organisation and, after review, to the relevant participants. Published Specialist profiles may appear in business talent discovery, and published Creator profiles may be shown to campaign managers. Project counterparties see what they need to negotiate and perform the work. Ratings may be shown as reputation summaries. Kintovo staff can access records needed for their duties. Verification results are visible to you and to authorised Kintovo staff; your ID number is never shown to anyone.</p>

    <h2>4. Service providers</h2>
    <p>We share information with providers only as needed to run the service:</p>
    <ul>
      <li><strong>Paystack</strong>: payment collection, refunds, bank account checks and settlement to professionals.</li>
      <li><strong>Prembly</strong>: identity and business verification, live photo checks and screening.</li>
      <li><strong>Vercel</strong> (hosting) and <strong>Neon</strong> (database), which store and process data in the United States.</li>
      <li>Our email delivery provider, and error-monitoring and AI providers when those features are used (AI features only after your consent, using only the details you select).</li>
    </ul>
    <p>Where information is processed outside Nigeria, we rely on the safeguards the Nigeria Data Protection Act allows, such as contractual protections with the provider.</p>

    <h2>5. How long we keep it</h2>
    <p>We keep account, project, review, complaint, rating, financial, verification and audit records for as long as needed to provide the service, resolve disputes, prevent abuse and meet legal and record-keeping obligations. Financial and verification records are kept for the period the law requires. Records of permanently banned accounts are kept with their audit history.</p>

    <h2>6. Security</h2>
    <p>We use encrypted connections, hashed passwords, role-based access, audit logging, rate limiting and regular backups with tested restores. We store the minimum identity information needed: ID numbers, photos and full bank account numbers are not kept. If a personal data breach is likely to put you at risk, we will notify the Nigeria Data Protection Commission and you as the law requires.</p>

    <h2>7. Your rights</h2>
    <p>You can ask to access, correct or delete your information, to object to or restrict its use, to receive a copy in a portable form, and to withdraw consent at any time (this does not affect processing already carried out). You can edit your name and phone number in Settings, and make any other request through Settings and Support. Some records must be kept even after a deletion request, for example payment and verification records we are required to keep. You may also complain to the Nigeria Data Protection Commission.</p>

    <h2>8. Updates and acceptance</h2>
    <p>This notice is version {privacyVersion}. Kintovo records your acknowledgement of the current version and asks you to acknowledge any new version before continuing to use the workspace.</p>
  </main>;
}
