"use client";

import { useState } from "react";

/**
 * Selfie for the identity face check. Opens the front camera on phones (a file picker on
 * desktop), shrinks the photo in the browser to at most 800 px as a JPEG, and puts it in a
 * hidden field. The photo goes only to Kintovo's server, which passes it to Prembly; it is never
 * stored.
 */
export function SelfieCapture() {
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    setError("");
    setImage("");
    if (!file) return;
    if (!/^image\/(jpeg|png|heic|heif|webp)$/i.test(file.type) && file.type !== "") { setError("Choose a photo (JPEG or PNG)."); return; }
    setBusy(true);
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
      const scale = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const data = canvas.toDataURL("image/jpeg", 0.85);
      if (data.length < 2_000) throw new Error("too small");
      setImage(data);
    } catch {
      setError("That photo couldn't be read. Take another one.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="selfie-capture">
    <label>Selfie<input type="file" accept="image/*" capture="user" onChange={(event) => void onFile(event.target.files?.[0])} /></label>
    <span className="field-note">Face the camera in good light, with nothing covering your face. It&apos;s compared with the photo on your ID.</span>
    {busy && <span className="field-note">Preparing your photo…</span>}
    {/* eslint-disable-next-line @next/next/no-img-element -- a local data-URL preview, not a remote image */}
    {image && <img src={image} alt="Your selfie" className="selfie-preview" />}
    {error && <p className="form-alert" role="alert">{error}</p>}
    <input type="hidden" name="selfie" value={image} />
  </div>;
}
