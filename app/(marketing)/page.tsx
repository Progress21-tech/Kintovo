import { DeliveryTimeline } from "@/components/DeliveryTimeline";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Briefcase, FilmSlate, MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";

const faqs = [
  { q: "Do I need to know which roles to hire?", a: "No. Describe the goal, audience, timing and budget. Kintovo drafts workstreams and roles you can edit, remove or replace before anyone is invited." },
  { q: "Does Kintovo hold payments in escrow?", a: "No. Kintovo records agreed fees, milestones and payment status. It is not an escrow provider or a custodian of funds, and any test or sandbox payment is labelled as one." },
  { q: "How are professionals checked?", a: "People on the Kintovo team review each area separately: portfolio and authorship, local-market expertise and, where requested, identity. No single badge stands in for all of them." },
  { q: "Are creators treated as affiliates?", a: "No. A campaign can pay a fixed fee, a fee plus a performance bonus, or commission only. The rules, including how refunds count, are agreed before work starts." },
  { q: "What happens if delivery goes wrong?", a: "Revisions follow the agreed allowance, scope changes need both parties to accept, and disputes go to a named reviewer with the agreement version and evidence attached." },
  { q: "Where does Kintovo operate?", a: "Delivery starts in Nigeria. Businesses can be based anywhere. More markets come later, once the first one works well." },
];

const sampleSteps = [
  { id: "research", title: "Student interviews", owner: "Ada · Market research", date: "6 May", status: "APPROVED" },
  { id: "creative", title: "Launch video edits", owner: "Kemi · Video editing", date: "13 May", status: "IN_REVIEW" },
  { id: "launch", title: "Campus launch", owner: "Tunde · Creator", date: "20 May", status: "IN_PROGRESS" },
];

function Portrait({ person }: { person: number }) {
  return <svg className="sample-portrait" viewBox="0 0 64 64" aria-hidden="true">
    <rect width="64" height="64" fill="var(--accent-soft)" />
    {person === 1 && <path fill="var(--ink)" d="M8 50Q0 35 11 26Q4 12 21 10Q28 -1 41 8Q58 7 55 25Q68 45 49 52Z" />}
    <path fill="var(--teal)" d="M3 68Q6 47 31 47Q58 47 62 68Z"/>
    <g fill="var(--amber)" stroke="var(--ink)" strokeWidth="1.4">
      <path d="M25 39V50Q32 57 39 50V39"/>
      <path d="M17 25Q17 10 32 10T47 25V34Q45 46 32 46T17 34Z"/>
    </g>
    <g fill="var(--ink)">
      {person === 1 ? <path d="M15 29V10H49V30Q39 27 35 16Q30 24 15 29"/> :
        <path d="M16 31Q7 14 17 11Q19 3 28 7Q34 1 42 7Q54 7 48 30L43 20Q25 24 21 18Z"/>}
      <circle cx="26" cy="30" r="1.6"/><circle cx="38" cy="30" r="1.6"/>
    </g>
    <path d="M28 37Q32 41 36 37" stroke="var(--ink)" strokeWidth="1.6" strokeLinecap="round" fill="none"/>
    {person === 2 && <path fill="none" stroke="var(--ink)" strokeWidth="1.6" d="M20 27H30V31Q25 38 20 31ZM34 27H44V31Q39 38 34 31ZM30 29H34"/>}
  </svg>;
}

export default function HomePage() {
  return <main className="home">
    <section className="home-hero">
      <div className="wrap hero-layout">
      <div className="home-hero-inner">
        <h1>Build a team for <span className="goal-annotation">your goal.</span></h1>
        <p className="home-hero-copy">Describe a business goal. Kintovo turns it into an editable plan, suggests reviewed specialists and creators in Nigeria, and keeps agreements and milestones in one place.</p>
        <div className="home-hero-actions">
          <Link className="button button-primary button-icon" href="/register">Start with a business goal <ArrowRight className="icon-slide" size={16} aria-hidden="true" /></Link>
          <Link className="button button-secondary" href="/register?as=specialist">Join as a professional</Link>
        </div>
      </div>
      <figure className="hero-peek" aria-labelledby="example-project-title">
        <figcaption className="peek-header">
          <Briefcase size={24} aria-hidden="true" />
          <div>
            <p>Example project · Team assembly</p>
            <h2 id="example-project-title">Launch a study app in Nigeria</h2>
          </div>
        </figcaption>
        <DeliveryTimeline steps={sampleSteps} example />
        <div className="sample-team">
          <Portrait person={1} /><Portrait person={2} />
          <span>Research, video and creator team</span>
        </div>
      </figure>
      </div>
    </section>

    <section className="wrap home-section home-problem">
      <div className="home-heading">
        <h2>The hard part is turning a goal into work.</h2>
      </div>
      <div className="problem-grid">
        <article><h3>Job titles come first</h3><p>Hiring starts with roles you have to guess, before anyone has looked at the goal.</p></article>
        <article><h3>Work lives in chats</h3><p>Scope, files and approvals end up scattered across messages nobody can find later.</p></article>
        <article><h3>Terms drift</h3><p>Without a signed version, every revision and payment becomes a negotiation.</p></article>
      </div>
    </section>

    <section className="home-band" id="how-it-works">
      <div className="wrap">
        <div className="home-heading home-heading-inverse">
          <h2>From goal to delivered work.<br /><span>People stay in charge.</span></h2>
        </div>
        <div className="bento">
          <article className="bento-card bento-wide">
            <div className="bento-visual">
              <div className="mini-row"><span className="chip">Audience research</span><span className="chip">Localised creative</span><span className="chip chip-dashed">+ Add workstream</span></div>
              <div className="mini-tag">Review the draft before submitting</div>
            </div>
            <h3>Plan</h3><p>Describe the goal and get workstreams, roles, deliverables and open questions. Accept, edit or remove any of them.</p>
          </article>
          <article className="bento-card">
            <div className="bento-visual"><ul className="mini-list"><li>Skill overlap: video editing</li><li>Market experience mentions Nigeria</li><li className="muted">Rate not stated</li></ul></div>
            <h3>Match</h3><p>See why someone may fit, and what they have not confirmed. No single score.</p>
          </article>
          <article className="bento-card">
            <div className="bento-visual"><div className="mini-versions"><span>Version 1: ₦420,000</span><span>Version 2: ₦380,000</span><span className="accepted">Accepted</span></div></div>
            <h3>Agree</h3><p>Offers and counteroffers keep their history. Accepted terms become a versioned agreement.</p>
          </article>
          <article className="bento-card">
            <div className="bento-visual"><ol className="mini-steps"><li className="done">Submitted</li><li className="done">Revision 1 of 2</li><li>Approved</li></ol></div>
            <h3>Deliver</h3><p>Tasks, messages, files and milestones with review windows and revision limits.</p>
          </article>
          <article className="bento-card">
            <div className="bento-visual"><div className="mini-ledger"><span>Research synthesis</span><span>₦600,000</span><span className="simulated-badge">Simulated</span></div><div className="mini-ledger"><span>Launch video set</span><span>₦350,000</span><span className="mini-state">Awaiting review</span></div></div>
            <h3>Keep records</h3><p>Every fee, approval and payment state is recorded and labelled. Kintovo records obligations; it does not hold funds.</p>
          </article>
        </div>
      </div>
    </section>

    <section className="wrap home-section">
      <div className="home-heading">
        <h2>Hire one specialist,<br />or build a team.</h2>
      </div>
      <div className="path-grid">
        <article className="path-card primary-path"><h3>Build a team around the goal</h3><p>Start with the outcome, review the suggested workstreams, and choose the mix of local expertise the work needs.</p></article>
        <article className="path-card"><h3>Hire for a defined need</h3><p>Pick a role, browse reviewed profiles, compare evidence side by side, and agree scope and terms directly.</p></article>
      </div>
    </section>

    <section className="wrap home-section">
      <div className="home-heading">
        <h2>Built for both sides<br />of the work.</h2>
      </div>
      <div className="audience-grid">
        <article id="businesses" className="audience-section"><div className="audience-sample" aria-hidden="true"><MagnifyingGlass size={28} /><span>Suggested roles<strong>Researcher + video editor</strong></span></div><h3>For businesses</h3><p>For global and African businesses that want to understand, enter or grow in Nigeria without building a local team first.</p><Link className="text-link link-arrow" href="/register">Plan a project <ArrowUpRight size={14} aria-hidden="true" /></Link></article>
        <article id="professionals" className="audience-section"><div className="audience-sample" aria-hidden="true"><Portrait person={1} /><span>Portfolio<strong>Ada · Market research</strong></span></div><h3>For professionals</h3><p>Present work samples and your own contribution, propose rates and deliverables, and keep every accepted version.</p><Link className="text-link link-arrow" href="/register?as=specialist">Create a professional account <ArrowUpRight size={14} aria-hidden="true" /></Link></article>
        <article id="creators" className="audience-section"><div className="audience-sample" aria-hidden="true"><Portrait person={2} /><span>Campaign terms<strong>Fixed fee + bonus</strong></span><FilmSlate size={22} /></div><h3>For creators</h3><p>Fixed fee, fee plus bonus, or commission only. Usage rights, attribution and refunds are agreed before you publish.</p><Link className="text-link link-arrow" href="/register?as=creator">Create a creator account <ArrowUpRight size={14} aria-hidden="true" /></Link></article>
      </div>
    </section>

    <section className="wrap home-section home-faq" aria-labelledby="faq-title">
      <div className="home-heading">
        <h2 id="faq-title">Before you start</h2>
      </div>
      <div className="faq-list">{faqs.map((item, index) => <details key={item.q} open={index === 0}><summary>{item.q}</summary><p>{item.a}</p></details>)}</div>
    </section>

    <section className="home-cta">
      <div className="wrap home-cta-inner">
        <h2>What are you trying to get done?</h2>
        <Link className="button button-primary button-icon" href="/register">Start with a business goal <ArrowRight className="icon-slide" size={16} aria-hidden="true" /></Link>
      </div>
    </section>
  </main>;
}
