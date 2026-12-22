import Link from "next/link";
import { Bell } from "@phosphor-icons/react/dist/ssr";
import { Suspense } from "react";
import { signOut } from "@/auth";
import { redirect } from "next/navigation";
import { ActionNotice } from "@/components/ActionNotice";
import { Brand } from "@/components/Brand";
import { WorkspaceNav } from "@/components/WorkspaceNav";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { sandboxFeatures } from "@/server/finance/sandbox";
import { walletFeatures } from "@/server/wallet";

export default async function WorkspaceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await requireUser();
  const [membership, fundingMembership, specialist, creator] = await Promise.all([
    db.organisationMembership.findFirst({ where: { userId: user.id }, include: { organisation: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
    db.organisationMembership.findFirst({ where: { userId: user.id, role: { in: ["OWNER", "ADMIN"] } }, select: { id: true } }),
    db.professionalProfile.findUnique({ where: { userId: user.id }, select: { id: true } }),
    db.creatorProfile.findUnique({ where: { userId: user.id }, select: { id: true } }),
  ]);
  const workspaceLabel = membership?.organisation.name ?? (creator && !specialist ? "Creator workspace" : specialist ? "Professional workspace" : "Kintovo workspace");
  return <div className="workspace">
    <a className="skip-link" href="#workspace-content">Skip to workspace content</a>
    <header className="app-topbar"><div className="app-top-left"><Brand /><span className="org-label">{workspaceLabel}</span></div><div className="app-top-right"><Link href="/workspace/notifications" className="notice-link" aria-label="View notifications"><Bell size={20} aria-hidden="true" /></Link><span className="app-user">{user.name}</span><form action={async () => { "use server"; await signOut({ redirect: false }); redirect("/"); }}><button className="signout-button">Sign out</button></form></div></header>
    <div className="app-frame"><WorkspaceNav business={!!membership} businessFunding={!!fundingMembership} specialist={!!specialist} creator={!!creator} operations={user.platformRole === "ADMIN" || user.platformRole === "OPERATIONS"} finance={user.platformRole === "ADMIN" || user.platformRole === "FINANCE"} admin={user.platformRole === "ADMIN"} sandbox={sandboxFeatures(user)} pagaWallet={await walletFeatures(user)} /><div id="workspace-content" tabIndex={-1}><Suspense fallback={null}><ActionNotice /></Suspense>{children}</div></div>
  </div>;
}
