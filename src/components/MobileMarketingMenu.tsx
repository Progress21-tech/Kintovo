"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { List } from "@phosphor-icons/react";

export function MobileMarketingMenu({ links }: { links: { href: string; label: string }[] }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false;
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  return <details className="mobile-menu" ref={menu} onKeyDown={(event) => {
    if (event.key === "Escape" && menu.current?.open) {
      menu.current.open = false;
      menu.current.querySelector("summary")?.focus();
    }
  }}>
    <summary aria-label="Main menu"><List size={20} aria-hidden="true" /></summary>
    <nav aria-label="Mobile navigation" onClick={() => { if (menu.current) menu.current.open = false; }}>
      {links.map((link) => <Link key={link.href} href={link.href}>{link.label}</Link>)}
      <Link href="/about">About</Link><Link href="/sign-in">Sign in</Link><Link href="/register">Start with a goal</Link>
    </nav>
  </details>;
}
