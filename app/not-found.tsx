import Link from "next/link";
import { MarketingHeader } from "@/components/MarketingHeader";
import { SiteFooter } from "@/components/SiteFooter";

export default function NotFound() {
  return <>
    <MarketingHeader />
    <main className="wrap prose-page">
      <h1>Page unavailable</h1>
      <p className="lead">This page may have moved. Return home to explore Kintovo, or sign in to find your projects.</p>
      <div className="hero-actions">
        <Link className="button button-primary" href="/">Go to home</Link>
        <Link className="button button-secondary" href="/sign-in">Sign in</Link>
      </div>
    </main>
    <SiteFooter />
  </>;
}
