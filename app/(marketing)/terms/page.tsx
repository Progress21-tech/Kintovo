import { termsVersion } from "@/server/policies";

export default function TermsPage() {
  return <main className="wrap prose-page">
    <h1>Terms of Service</h1>
    <p className="document-version">Version {termsVersion}</p>
    <p className="lead">These terms describe how the Kintovo service works and what you agree to when you create an account or use it. Please read them with the <a className="text-link" href="/privacy">Privacy Notice</a>.</p>
    <div className="legal-note">Kintovo is a marketplace that connects businesses with Specialists and Creators. It does not hold your money, it is not an escrow service, and it does not claim any regulatory licence or approval.</div>

    <nav className="policy-nav" aria-label="Common topics">
      <strong>Jump to a topic</strong>
      <ul>
        <li><a href="#agreements">Agreements</a></li>
        <li><a href="#verification">Verification</a></li>
        <li><a href="#payments">Payments</a></li>
        <li><a href="#support">Support and complaints</a></li>
      </ul>
    </nav>

    <h2>1. Who can use Kintovo</h2>
    <p>You must be at least 18 years old and able to enter a binding contract. If you use Kintovo for a business, you confirm that you are authorised to act for it, and the business is bound by these terms. You must give accurate account and profile information, keep it up to date, and keep your sign-in details safe. You are responsible for activity on your account. Tell us promptly through Settings and Support if you think your account has been misused.</p>

    <h2>2. Account types and roles</h2>
    <p>Kintovo has business, Specialist and Creator workspaces. Within a business, members have roles: owners and admins manage the organisation, and only members allowed to approve spending can accept agreements and pay. Use only the workspaces and permissions assigned to you.</p>

    <h2>3. Review and publication</h2>
    <p>Business project goals are reviewed by Kintovo before they are opened to Specialists. Specialist and Creator profiles are published only after their portfolio and authorship evidence has been reviewed. A review or a published profile is not a guarantee of identity, skill, suitability, future performance or business results. Kintovo may decline or withdraw a brief or profile that is inaccurate, incomplete or breaks these terms, and will tell you why.</p>

    <h2>4. Finding work and making proposals</h2>
    <p>A business can find published Specialists, shortlist them and invite them to a project. A published Specialist can also see approved project goals and express interest. In both cases the Specialist makes a proposal setting out the scope, deliverables, amount, deadline and acceptance criteria. The business can accept it, make a counter-offer or decline it.</p>
    <p>Each Specialist has a level, set and raised through Kintovo&apos;s assessments. Each level has a maximum fee per project for each currency (a fee ceiling). Proposals and counter-offers must stay within the ceiling for the Specialist&apos;s level. Negotiation is allowed within it.</p>

    <h2 id="agreements" tabIndex={-1}>5. Agreements</h2>
    <p>When a proposal is accepted, Kintovo creates a versioned agreement recording the scope, deliverables, amount, deadlines, acceptance criteria, revisions and the rights in the work. It becomes binding between the business and the Specialist when both accept it in Kintovo. Changes need a new version accepted by both. Kintovo is not a party to the agreement between the business and the Specialist and does not guarantee either side&apos;s performance; it provides the tools, the records and the review process described here.</p>
    <p>Unless the agreement says otherwise, rights in the delivered work pass to the business once the milestone for that work has been paid, and the Specialist may show the work in their portfolio unless the agreement makes it confidential.</p>

    <h2 id="verification" tabIndex={-1}>6. Identity and business verification</h2>
    <p>Before you accept an agreement that includes payment, Kintovo asks you to verify your identity:</p>
    <ul>
      <li><strong>Specialists</strong> verify with a Bank Verification Number (BVN) or National Identification Number (NIN), and a check that the person is the holder of that ID. An ID can verify only one Kintovo account.</li>
      <li><strong>Businesses</strong> are verified against the Corporate Affairs Commission (CAC) register. The person verifying must have verified their own identity and be listed as a director. If a verified business changes its name, it is reviewed again.</li>
    </ul>
    <p>These checks are carried out through our verification provider, Prembly. Some results are decided automatically and others are sent to a Kintovo reviewer, who records a reason for each decision. Kintovo may refuse, restrict or withdraw verification where the information does not match, the checks are not passed, or there are signs of fraud. Verification is a check of the information supplied, not an endorsement. You can ask for a review of a verification decision through Settings and Support.</p>

    <h2 id="payments" tabIndex={-1}>7. Payments</h2>
    <p>Kintovo offers two ways to pay for a milestone. Only one is switched on for a given business and Specialist at a time, so a milestone is never paid twice.</p>
    <p><strong>Kintovo wallet (Paga).</strong> Each verified business, Specialist and Creator can open a wallet: an NGN account in their own name, provided and held by our payment partner Paga under its licence, not by Kintovo. A business funds its wallet by bank transfer to its account number and sees its balance in Kintovo. When the business approves a milestone, Kintovo instructs Paga to move the agreed amount from the business&apos;s wallet to the Specialist&apos;s or Creator&apos;s wallet. They see their balance in Kintovo and can withdraw it to their own verified bank account; Kintovo&apos;s finance team reviews each withdrawal after a 24-hour hold. Paga&apos;s own terms also apply to your wallet, and Paga verifies wallet holders as its licence requires.</p>
    <p><strong>Direct payment (Paystack).</strong> Where the wallet isn&apos;t used, the business pays for a milestone after it approves the work, by card or bank transfer through our payment processor Paystack. The Specialist&apos;s share is paid to their registered bank account on Paystack&apos;s settlement schedule, and the milestone shows as paid out once Kintovo&apos;s finance team has confirmed the settlement.</p>
    <p><strong>Amounts and fees.</strong> Either way, the Specialist receives the full agreed milestone amount. Kintovo&apos;s fee, any VAT on that fee, and disclosed payment or transfer charges are added on top and paid by the business, and every amount is shown before you pay. The fee rate that applies is the one shown in the agreement when both parties accepted it.</p>
    <p><strong>Payout and bank accounts.</strong> Money is only ever paid out to a bank account in the name of the verified Specialist or Creator. If the bank&apos;s name for an account does not match, a Kintovo reviewer must approve it before it can be used, and may ask for evidence such as a recent bank statement.</p>
    <p><strong>Not escrow.</strong> Kintovo does not hold funds for you, does not provide escrow or conditional release, and does not pay interest. Wallet balances are held by Paga, not Kintovo.</p>
    <p><strong>Card and bank details.</strong> Card details are entered on Paystack&apos;s payment page and are never received or stored by Kintovo. Kintovo does not store full bank account numbers.</p>
    <p><strong>Refunds, disputes and chargebacks.</strong> Either party can open a dispute about a milestone from the project workspace. While a dispute is open, payment for that milestone is held. Refunds are decided by Kintovo&apos;s finance team under the agreement and are returned to the original payment method through Paystack. If a payment is reversed by a card issuer or bank, Kintovo may hold related payments and recover amounts owed. A duplicate payment is refunded in full.</p>
    <p><strong>Taxes.</strong> Each party is responsible for its own taxes on amounts it pays or receives, except VAT that Kintovo charges on its own fee.</p>
    <p><strong>Current availability.</strong> Payments and wallets currently run in test mode for a limited group of test accounts while the service is prepared for launch. Test payments and wallet balances use test funds and do not move real money. Live payments will be enabled only after the provider and regulatory arrangements are in place, and these terms will be updated before then.</p>

    <h2>8. Campaigns</h2>
    <p>Creator referral clicks are tracked by Kintovo. Conversion entries may be submitted manually and reviewed; manual attribution is not provider-verified sales data. A campaign bonus is recorded only when the attribution review approves it.</p>

    <h2 id="support" tabIndex={-1}>9. Ratings, complaints and support</h2>
    <p>After completed work, each participant may submit one rating for the other party. Ratings must be accurate, relevant and based on the recorded work. You can contact Operations through Settings and Support, or report a delivery issue from the project workspace. Complaints are recorded and answered by a person.</p>

    <h2>10. Acceptable use</h2>
    <p>You are responsible for the content and links you submit, for having permission to share them, and for respecting confidentiality, intellectual-property, privacy and advertising obligations that apply to your work. You must not:</p>
    <ul>
      <li>submit unlawful, deceptive, abusive or harmful material;</li>
      <li>use another person&apos;s account, identity, ID number or bank account, or verify on someone else&apos;s behalf;</li>
      <li>arrange to take payment for work found through Kintovo outside Kintovo to avoid its fees;</li>
      <li>try to get around account restrictions, verification, fee ceilings or security controls; or</li>
      <li>use Kintovo for money laundering, fraud or any other unlawful purpose.</li>
    </ul>

    <h2>11. Suspension and ending your account</h2>
    <p>Kintovo may suspend access while a matter is reviewed, and may permanently close an account for serious or repeated breaches of these terms, fraud, or where the law requires. We will tell you the reason unless the law prevents it. You can stop using Kintovo at any time and ask us to close your account through Settings and Support. Closing an account does not cancel agreements or payments already in progress, and records we must keep by law are kept as described in the Privacy Notice.</p>

    <h2>12. Liability</h2>
    <p>Kintovo provides the service with reasonable care and skill, but does not guarantee a match, engagement, campaign result, payment or business outcome, or that the service will be uninterrupted. Kintovo is not responsible for the work, conduct or payments of businesses, Specialists or Creators. To the extent the law allows, Kintovo is not liable for indirect or consequential losses, or for loss of profit or data. Its total liability to you for any claim is limited to the fees you paid Kintovo in the 12 months before the claim. Nothing in these terms limits liability for fraud, for death or personal injury caused by negligence, or any other liability, or any right you have, that cannot be limited or excluded by law.</p>

    <h2>13. Governing law and disputes</h2>
    <p>These terms are governed by the laws of the Federal Republic of Nigeria. If you have a dispute with Kintovo, please raise it through Settings and Support first so we can try to resolve it. If it cannot be resolved, the courts of Nigeria have jurisdiction.</p>

    <h2>14. Changes to these terms</h2>
    <p>Features may change as the service develops. When these terms change, the version number changes and you will be asked to accept the new version before you continue. Kintovo records the versions you accepted and when.</p>
  </main>;
}
