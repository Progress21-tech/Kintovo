"use client";

import { useActionState, type FormEvent } from "react";

type Outcome = { error?: string; success?: string };

/** React resets an uncontrolled form even when the server returns a validation error. */
export function useDraftAction(save: (previous: Outcome, data: FormData) => Promise<Outcome>) {
  const [state, action, pending] = useActionState(save, {});
  function onReset(event: FormEvent<HTMLFormElement>) {
    if (state.error) event.preventDefault();
  }
  return { state, action, pending, onReset };
}
