import Link from "next/link";

export default function ContactPage() {
  return <main className="wrap prose-page">
    <span className="eyebrow">Contact</span>
    <h1>How can we help?</h1>
    <h2>Plan a business project</h2>
    <p>Describe your goal, timing and budget in a project brief. Sign in to your business workspace to save it.</p>
    <Link className="text-link" href="/workspace/projects/new">Open the brief form</Link>
    <h2>Get help with your account</h2>
    <p>Send a request to Operations from your workspace. You can follow their response in Settings and support.</p>
    <Link className="text-link" href="/workspace/settings#support">Contact Operations</Link>
    <h2>Trouble signing in?</h2>
    <Link className="text-link" href="/forgot-password">Request a password reset</Link>
  </main>;
}
