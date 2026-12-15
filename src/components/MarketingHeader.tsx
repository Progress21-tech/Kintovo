import Link from "next/link";
import { MarketingSectionLinks } from "./MarketingSectionLinks";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { MobileMarketingMenu } from "./MobileMarketingMenu";
import { Brand } from "@/components/Brand";

const links = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#businesses", label: "For businesses" },
  { href: "/#professionals", label: "For professionals" },
  { href: "/#creators", label: "For creators" },
];

export function MarketingHeader() {
  return <div className="marketing-header-shell">
    <header className="marketing-header wrap">
      <Brand />
      <nav aria-label="Main navigation" className="marketing-nav"><MarketingSectionLinks links={links} /></nav>
      <div className="header-actions">
        <Link className="text-link" href="/sign-in">Sign in</Link>
        <Link className="button button-primary button-small button-icon header-cta" href="/register">Start with a goal <ArrowRight className="icon-slide" size={14} aria-hidden="true" /></Link>
        <MobileMarketingMenu links={links} />
      </div>
    </header>
  </div>;
}
