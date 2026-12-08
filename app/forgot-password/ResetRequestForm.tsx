"use client";

import { useActionState, useState } from "react";
import { requestPasswordReset } from "./actions";

export function ResetRequestForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, {});
  const [email, setEmail] = useState("");
  return <form action={action} className="form-stack">
    <label>Email address<input type="email" name="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
    {state.error && <p className="form-alert" role="alert">{state.error}</p>}
    {state.message && <p className="form-success" role="status">{state.message}</p>}
    <button className="button button-primary button-wide" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</button>
  </form>;
}
