import { termsVersion } from "@/server/policies";

export default function TermsPage() {
  return <main className="wrap prose-page">
    <span className="eyebrow">Version {termsVersion}</span>
    <h1>Terms of Service</h1>
    <p className="lead">These terms describe how the Kintovo service works and what you agree to when you use it.</p>
    <div className="legal-note">Kintovo is a marketplace. It does not hold your money, it is not an escrow service, and it does not claim any regulatory licence or approval.</div>

    <h2>1. The service and accounts</h2>
    <p>Kintovo provides business, Specialist and Creator workspaces for project discovery, talent review, proposals, agreements, campaign coordination, delivery records, payments, support and reporting. You must give accurate account and profile information, keep your sign-in details safe, and use only the workspaces and permissions assigned to you.</p>

    <h2>2. Review, publication and identity verification</h2>
    <p>Business project goals may be reviewed before matching. Specialist and Creator profiles and evidence may be reviewed before publication. A review or published profile is not a guarantee of identity, skill, suitability, future performance or business results.</p>
    <p>Before you accept an agreement that includes payment, Kintovo asks you to verify your identity. Professionals verify with a Bank Verification Number (BVN) or National Identification Number (NIN) and a live photo check. Businesses are verified against the Corporate Affairs Commission (CAC) register, and the person verifying must be one of the listed directors. These checks are carried out through our identity verification provider, Prembly. A check may be sent to Kintovo staff for review, and Kintovo may refuse, restrict or withdraw verification where the information does not match or the checks are not passed. Verification is a check of the information supplied; it is not an endorsement of any person or business.</p>

    <h2>3. Projects, campaigns and feedback</h2>
    <p>Each project engagement uses a versioned agreement accepted by both sides, recording the scope, deliverables, amount, deadlines, acceptance criteria, revisions and applicable rights. Disputes and support complaints are recorded for review. After completed work, each participant may submit one rating for the other party; ratings must be accurate, relevant and based on the recorded work.</p>
    <p>Creator referral clicks are tracked by Kintovo. Conversion entries may be submitted manually and reviewed; manual attribution is not provider-verified sales data. A campaign bonus is recorded only when the attribution review approves it.</p>

    <h2>4. Payments</h2>
    <p><strong>How a milestone is paid.</strong> A business pays for a milestone after it approves the delivered work. Payment is collected by our payment processor, Paystack. The professional receives the full agreed milestone amount. Kintovo&apos;s fee, any VAT on that fee, and a disclosed payment processing charge are added on top and paid by the business. Every amount is shown before you pay. The fee rate that applies is the one shown in the agreement when both parties accepted it.</p>
    <p><strong>Settlement.</strong> The professional&apos;s share is paid to the bank account they registered, on Paystack&apos;s settlement schedule. A payout bank account must be in the name of the verified professional; an account whose name does not match is reviewed by Kintovo before it can be used.</p>
    <p><strong>Not escrow.</strong> Kintovo does not hold funds on your behalf, does not provide escrow or conditional release, and does not pay interest. Money is collected only after work is approved.</p>
    <p><strong>Card and bank details.</strong> Card details are entered on Paystack&apos;s payment page and are never received or stored by Kintovo. Kintovo does not store full bank account numbers.</p>
    <p><strong>Refunds, disputes and chargebacks.</strong> If a milestone is disputed, payment is held until the dispute is resolved. Refunds are decided by Kintovo&apos;s finance team under the agreement and are returned to the original payment method through Paystack. If a payment is reversed by a card issuer or bank, Kintovo may hold related payments and recover amounts owed.</p>
    <p><strong>Current availability.</strong> Payments currently run in test mode for a limited group of test accounts while the service is prepared for launch. Test payments use test cards and do not move real money. Live payments will be enabled only after the provider and regulatory arrangements are in place, and these terms will be updated before then.</p>
    <p><strong>Fee ceilings.</strong> Proposal amounts are subject to the fee ceiling set for a Specialist&apos;s level and currency. Assessment decisions may raise a Specialist&apos;s level. Negotiation remains available within the applicable ceiling.</p>

    <h2>5. Complaints, restrictions and account records</h2>
    <p>You can contact Operations through Settings and Support, or report a delivery issue from the project workspace. Kintovo may suspend access while a matter is reviewed and may permanently ban an account for serious or repeated abuse. A ban blocks the account from signing in. Records and audit history of banned accounts are kept.</p>

    <h2>6. Content and acceptable use</h2>
    <p>You are responsible for the content and links you submit, for having permission to share them, and for respecting confidentiality, intellectual-property, privacy and advertising obligations that apply to your work. Do not submit unlawful, deceptive, abusive or harmful material, try to get around account restrictions or verification, or use another person&apos;s account, identity or data.</p>

    <h2>7. Service limits and changes</h2>
    <p>Kintovo does not guarantee a match, engagement, campaign result, payment or business outcome. Features may change as the service develops. Where the law gives you rights that cannot be excluded, nothing in these terms limits them.</p>

    <h2>8. Acceptance and versioning</h2>
    <p>Creating an account and continuing to use the workspace require acceptance of the current Terms of Service and acknowledgement of the current Privacy Notice. Kintovo records the versions you accepted and when. When a version changes, you will be asked to accept the new version before continuing.</p>
  </main>;
}
