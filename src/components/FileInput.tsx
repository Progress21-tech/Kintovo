"use client";

import { useFormStatus } from "react-dom";
import { useEffect, useRef, useState } from "react";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.gif,.mp4,.m4v,.mov,.txt,.md,.csv,.docx,.xlsx,.pptx";

type State =
  | { kind: "idle" }
  | { kind: "uploading"; progress: number }
  | { kind: "uploaded"; id: string }
  | { kind: "form" } // object storage is off: the file is sent with the form as before
  | { kind: "error"; message: string };

async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function put(url: string, file: File, contentType: string, onProgress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", contentType);
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(new Error("The file could not be uploaded. Select it again to retry.")));
    request.onerror = () => reject(new Error("The upload was interrupted. Check your connection and try again."));
    request.send(file);
  });
}

/**
 * File field for private attachments. With object storage configured, the file is uploaded
 * straight to the bucket (no 4 MB limit) and the form submits only its upload id
 * (`<name>UploadId`); the server verifies it before saving. Otherwise the file is sent with the
 * form, exactly as before.
 */
export function FileInput({ name = "attachment", label = "Attach a file (optional)" }: { name?: string; label?: string }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const input = useRef<HTMLInputElement>(null);
  const { pending } = useFormStatus();
  const uploading = state.kind === "uploading";

  // Prevent submitting the form while an upload is still running.
  useEffect(() => {
    const form = input.current?.form;
    if (!form || !uploading) return;
    const block = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };
    form.addEventListener("submit", block, true);
    return () => form.removeEventListener("submit", block, true);
  }, [uploading]);

  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    const reset = (event: Event) => queueMicrotask(() => {
      if (!event.defaultPrevented && !input.current?.files?.length) setState({ kind: "idle" });
    });
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, []);

  async function onChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) { setState({ kind: "idle" }); return; }
    setState({ kind: "uploading", progress: 0 });
    try {
      const start = await fetch("/api/uploads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: file.name, type: file.type, size: file.size, sha256: await sha256Hex(file) }) });
      if (start.status === 404) { setState({ kind: "form" }); return; }
      const body = await start.json().catch(() => ({}));
      if (!start.ok) throw new Error(typeof body.error === "string" ? body.error : "The upload could not start.");
      await put(body.url, file, body.contentType, (progress) => setState({ kind: "uploading", progress }));
      setState({ kind: "uploaded", id: body.id });
    } catch (error) {
      if (input.current) input.current.value = "";
      setState({ kind: "error", message: error instanceof Error && error.name === "Error" ? error.message : "Couldn’t attach the file. Check your connection and select it again." });
    }
  }

  return <label>{label}
    {/* Once uploaded directly, the file input loses its name so the bytes are not sent again with the form. */}
    <input ref={input} disabled={uploading || pending} type="file" name={state.kind === "uploaded" || state.kind === "uploading" ? undefined : name} accept={ACCEPT} onChange={onChange} />
    {state.kind === "uploaded" && <input type="hidden" name={`${name}UploadId`} value={state.id} />}
    {state.kind === "uploading" && <span className="upload-progress"><progress max={1} value={state.progress} aria-label="File upload progress" /><small role="status">Uploading… {Math.round(state.progress * 100)}%. Wait before submitting.</small></span>}
    {state.kind === "form" && <small className="field-note" role="status">Ready to attach when you submit.</small>}
    {state.kind === "uploaded" && <small className="field-note" role="status">Uploaded. It is attached when you submit.</small>}
    {state.kind === "error" && <small className="form-alert" role="alert">{state.message}</small>}
    <small className="field-note">Private to authorised participants. Up to {process.env.NEXT_PUBLIC_UPLOAD_MAX_MB ?? 4} MB. PDF, images, MP4/MOV, text, CSV, or Office files.</small>
  </label>;
}
