"use client";

import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export function MarketingSectionLinks({ links }: { links: { href: string; label: string }[] }) {
  const pathname = usePathname();
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "");

  return links.map(({ href, label }) => (
    <a key={href} href={href} aria-current={pathname === "/" && href === "/" + hash ? "location" : undefined}>{label}</a>
  ));
}
