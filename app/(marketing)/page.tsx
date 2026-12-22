import { Film, ProjectExample } from "./Introduction";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr";

const faqs = [
  { q: "Do I need to know which roles to hire?", a: "No. Describe the goal, audience, timing and budget. Kintovo drafts workstreams and roles you can edit, remove or replace before anyone is invited." },
  { q: "Does Kintovo hold payments in escrow?", a: "No. Kintovo records agreed fees, milestones and payment status. It is not an escrow provider or a custodian of funds, and any test or sandbox payment is labelled as one." },
  { q: "How are professionals checked?", a: "People on the Kintovo team review each area separately: portfolio and authorship, local-market expertise and, where requested, identity. No single badge stands in for all of them." },
  { q: "Are creators treated as affiliates?", a: "No. A campaign can pay a fixed fee, a fee plus a performance bonus, or commission only. The rules, including how refunds count, are agreed before work starts." },
  { q: "What happens if delivery goes wrong?", a: "Revisions follow the agreed allowance, scope changes need both parties to accept, and disputes go to a named reviewer with the agreement version and evidence attached." },
  { q: "Where does Kintovo operate?", a: "Delivery starts in Nigeria. Businesses can be based anywhere. More markets come later, once the first one works well." },
];

export default function HomePage() {
  return <main className="home">
    <section className="home-hero">
      <div className="wrap hero-layout">
      <div className="home-hero-inner">
        <h1>Build a team for <span className="goal-annotation">your goal.</span></h1>
        <p className="home-hero-copy">Turn a business goal into a project plan, find reviewed professionals in Nigeria and track delivery together. For audience growth, run a creator campaign.</p>
        <div className="home-hero-actions">
          <Link className="button button-primary button-icon" href="/register">Start with a business goal <ArrowRight className="icon-slide" size={16} aria-hidden="true" /></Link>
          <Link className="button button-secondary" href="/register?as=specialist">Join as a professional</Link>
        </div>
        <Film />
      </div>
      <ProjectExample />
      </div>
    </section>

    <section className="wrap outcome" aria-labelledby="campaign-intro">
      <Image unoptimized loading="lazy" src="/creator.webp" width={840} height={472} alt="A creator filming a skincare demonstration in the Kintovo film" />
      <div>
        <h2 id="campaign-intro">Want to reach a new audience?</h2>
        <p>Start a creator campaign separately from a project. Define the audience, invite eligible creators and agree on content, usage rights and compensation before publishing.</p>
        <details>
          <summary>Explore an example campaign</summary>
          <p><strong>Objective</strong> · Introduce a daily skincare routine to first-time customers in Lagos.</p>
          <p><strong>Creator brief</strong> · Invite a beauty creator to film a short demonstration for Instagram and share a draft for review.</p>
        </details>
        <Link className="text-link" href="/register">Start as a business →</Link>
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
            <h3>Keep records</h3><p>Follow agreed fees, approvals and payment status in one place. Kintovo does not hold funds.</p>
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
        <article id="businesses" className="audience-section"><Image className="sample-photo" unoptimized src="/audience-business.webp" width={840} height={472} alt="Two colleagues reviewing a product campaign together on a laptop" /><h3>For businesses</h3><p>For global and African businesses that want to understand, enter or grow in Nigeria without building a local team first.</p><Link className="text-link link-arrow" href="/register">Plan a project <ArrowUpRight size={14} aria-hidden="true" /></Link></article>
        <article id="professionals" className="audience-section"><Image className="sample-photo" unoptimized src="/audience-professional.webp" width={840} height={472} alt="A graphic designer using a pen tablet to refine coffee packaging" /><h3>For professionals</h3><p>Present work samples and your own contribution, propose rates and deliverables, and keep every accepted version.</p><Link className="text-link link-arrow" href="/register?as=specialist">Create a professional account <ArrowUpRight size={14} aria-hidden="true" /></Link></article>
        <article id="creators" className="audience-section"><Image className="sample-photo" unoptimized src="/creator.webp" width={840} height={472} alt="Creator filming product content illustration from the film" /><h3>For creators</h3><p>Fixed fee, fee plus bonus, or commission only. Usage rights, attribution and refunds are agreed before you publish.</p><Link className="text-link link-arrow" href="/register?as=creator">Create a creator account <ArrowUpRight size={14} aria-hidden="true" /></Link></article>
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
