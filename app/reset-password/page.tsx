import Link from "next/link";
import { Brand } from "@/components/Brand";
import { ResetForm } from "./ResetForm";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  return <main className="auth-page auth-recovery"><aside className="auth-aside"><div><Brand href="/" inverse /><div className="auth-recovery-intro"><span className="auth-kicker">Account access</span><h1>Choose a new password.</h1></div></div></aside><section className="auth-main"><div className="auth-card"><h2>Reset your password</h2>{token.length >= 20 ? <>
      <p>Choose a password with at least 12 characters.</p><ResetForm token={token} />
    </> : <>
      <p>Open the link from your reset email, or request a new one to continue.</p>
      <Link className="button button-primary" href="/forgot-password">Request a reset link</Link>
    </>}<p className="auth-bottom"><Link href="/sign-in">Return to sign in</Link></p></div></section></main>;
}
