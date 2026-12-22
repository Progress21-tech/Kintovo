"use client";

import { useRef, useState } from "react";
import { PlayCircle, X } from "@phosphor-icons/react/dist/ssr";
import { DeliveryTimeline } from "@/components/DeliveryTimeline";
import Image from "next/image";

const sampleSteps = [
  { id: "research", title: "Student interviews", owner: "Ada · Market research", date: "6 May", status: "APPROVED" },
  { id: "creative", title: "Launch video edits", owner: "Kemi · Video editing", date: "13 May", status: "IN_REVIEW" },
  { id: "launch", title: "Launch page", owner: "Tunde · Web design", date: "20 May", status: "IN_PROGRESS" },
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

export function ProjectExample() {
  const [view, setView] = useState("People");
  const [selected, setSelected] = useState<string[]>([]);
  return <figure className="hero-peek" aria-labelledby="example-project-title">
    <figcaption className="example-heading">
      <Image src="/app.webp" unoptimized width={840} height={472} alt="" />
      <div>
        <p>Interactive example · Project</p>
        <h2 id="example-project-title">Launch a study app in Nigeria</h2>
      </div>
    </figcaption>
    <div className="example-nav" role="group" aria-label="Explore the example project">
      {["Brief", "People", "Milestones"].map(name =>
        <button type="button" key={name} aria-pressed={view === name} onClick={() => setView(name)}>{name}</button>)}
    </div>
    <div key={view} className="example-view">
      {view === "Brief" ? <div className="example-content">
        <strong>What are you trying to achieve?</strong>
        <p>Introduce our study app to university students in Lagos before the next term starts.</p>
        <strong>Workstreams</strong>
        <p>Interview students, edit a product walkthrough and build the launch page.</p>
        <button className="text-link" onClick={() => setView("People")}>Explore professionals →</button>
      </div> : view === "People" ? <div className="example-content">
        <div className="example-count"><strong>Professionals</strong><span aria-live="polite">{selected.length} shortlisted</span></div>
        {sampleSteps.slice(0,2).map(({id, owner}, index) => {
          const active = selected.includes(id);
          const [name, skill] = owner.split(" · ");
          return <div className="example-person" key={id}>
            <Portrait person={index+1} />
            <div><strong>{name}</strong><small>{skill}</small></div>
            <button type="button" aria-pressed={active} aria-label={`Shortlist ${name}`}
              onClick={() => setSelected(active ? selected.filter(key => key !== id) : [...selected, id])}>
              {active ? "✓ Added" : "+ Shortlist"}
            </button>
          </div>;
        })}
        <small>Try shortlisting here. Only this example changes.</small>
      </div> : <DeliveryTimeline steps={sampleSteps} example />}
    </div>
  </figure>;
}

export function Film() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState(false);
  return <>
    <button className="watch-film" type="button" aria-haspopup="dialog" onClick={() => {
      dialog.current?.showModal();
      setPlaying(true);
    }}>
      <PlayCircle size={26} weight="fill" aria-hidden="true" /> Watch how Kintovo works <small>0:56</small>
    </button>
    <dialog className="intro-film" ref={dialog} aria-labelledby="film-title" onClose={() => setPlaying(false)}>
      <header><strong id="film-title">How Kintovo works</strong>
        <button aria-label="Close film" onClick={() => dialog.current?.close()}><X size={22} /></button>
      </header>
      {playing && <video aria-label="Kintovo introduction" controls playsInline autoPlay poster="/creator.webp" src="/kintovo.mp4" />}
      <details><summary>Film summary</summary>
        <p>An app launch, a new brand identity and a product demonstration start with different goals. A business describes its objective, reviews the work, chooses a specialist or team and follows milestones. In a separate campaign, a business invites creators and agrees on compensation. The examples show how planning works. No payment is shown as proof of a transaction.</p>
      </details>
      <a href="/kintovo.mp4" className="text-link">Open the MP4 separately (12 MB)</a>
    </dialog>
  </>;
}
