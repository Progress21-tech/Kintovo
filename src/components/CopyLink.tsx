"use client";

import { useState } from "react";

export function CopyLink({ url }: { url: string }) {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  async function copy() {
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }
  return <div className="copy-link">
    <code>{url}</code>
    <button type="button" className="button button-secondary button-small" disabled={status === "copying"} onClick={copy}>
      {status === "copying" ? "Copying…" : "Copy link"}
    </button>
    <span role="status">{status === "copied" ? "Link copied." : status === "failed" ? "Select the link and copy it manually." : ""}</span>
  </div>;
}
