"use client";

import { useActionState, useId, useState } from "react";
import { unstable_rethrow } from "next/navigation";
import { FormStatus } from "@/components/FormStatus";
import { SubmitButton } from "@/components/SubmitButton";
import { saveCeilingSetting, saveFeatureSetting } from "../actions";

type Feedback = { error?: string; success?: string };

async function confirmWrite(save: (data: FormData) => Promise<Feedback>, data: FormData) {
  try {
    return await save(data);
  } catch (error) {
    unstable_rethrow(error);
    return { error: "The save could not be confirmed. Check your connection and try again." };
  }
}

export function CeilingForm({ currency, level, amount }: { currency: string; level: string; amount: number | null }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [edited, setEdited] = useState(false);
  const id = useId();
  const [feedback, action, pending] = useActionState<Feedback, FormData>(async (_: Feedback, data: FormData) => {
    setEdited(false);
    const result = await confirmWrite(saveCeilingSetting, data);
    if (result.success) setDraft(null);
    return result;
  }, {});
  const label = `Level ${level.slice(-1)}`;
  return <form action={action} className="ceiling-card form-stack" aria-label={`${currency} · ${label}`}>
    <input type="hidden" name="currency" value={currency} />
    <input type="hidden" name="level" value={level} />
    <div><h4>{label}</h4>
      <p id={id} className={amount === null ? "ceiling-missing" : "ceiling-saved"}>
        {amount === null ? "Not configured" : `Saved · ${currency} ${amount.toLocaleString("en-NG")}`}
      </p>
    </div>
    <label>Maximum fee ({currency})<input name="amount" type="number" inputMode="numeric" required min="1" max="2147483647" step="1"
      aria-describedby={id} readOnly={pending} value={draft ?? amount ?? ""} onChange={(event) => { setDraft(event.target.value); setEdited(true); }} /></label>
    <SubmitButton className="button button-secondary button-small" pendingLabel="Saving…">Save ceiling</SubmitButton>
    {!edited && !pending && <FormStatus {...feedback} />}
  </form>;
}

export function FeatureForm({ settingKey, enabled }: { settingKey: string; enabled: boolean }) {
  const [result, action, pending] = useActionState<Feedback, FormData>((_: Feedback, data: FormData) => confirmWrite(saveFeatureSetting, data), {});
  return <form action={action} className="feature-action">
    <input type="hidden" name="key" value={settingKey} />
    <input type="hidden" name="enabled" value={String(!enabled)} />
    <SubmitButton pendingLabel={enabled ? "Pausing…" : "Enabling…"} className="button button-secondary button-small">{enabled ? "Pause feature" : "Enable feature"}</SubmitButton>
    {!pending && <FormStatus {...result} />}
  </form>;
}
