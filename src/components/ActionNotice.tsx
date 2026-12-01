"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

const PARAM = "actionError";
const ID_PARAM = "actionErrorId";

/** Removes the parameters from the address bar so a reload or shared link does not repeat the message. */
function stripParams() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(PARAM) && !url.searchParams.has(ID_PARAM)) return;
  url.searchParams.delete(PARAM);
  url.searchParams.delete(ID_PARAM);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

/**
 * Shows the message a server action reported with `actionError()` (src/server/action-feedback.ts).
 * It is hidden when dismissed or when the user submits another form, so a later successful
 * action does not leave an old error on screen. Every failure carries its own `actionErrorId`,
 * so a repeated identical failure is shown again.
 */
export function ActionNotice() {
  const params = useSearchParams();
  const message = params.get(PARAM);
  const id = params.get(ID_PARAM) ?? message;
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const visible = Boolean(message) && dismissedId !== id;
  useEffect(() => {
    if (!visible) return;
    const hide = () => { setDismissedId(id); stripParams(); };
    document.addEventListener("submit", hide, true);
    return () => document.removeEventListener("submit", hide, true);
  }, [visible, id]);
  if (!visible) return null;
  return <div className="form-alert action-notice" role="alert">
    <span>{message}</span>
    <button type="button" className="action-notice-dismiss" onClick={() => { setDismissedId(id); stripParams(); }} aria-label="Dismiss message">×</button>
  </div>;
}
