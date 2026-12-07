"use client";

import type { ButtonHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  pendingLabel: string;
  confirmMessage?: string;
};

/** Scope feedback to the submitted form, including forms with several named decisions. */
export function SubmitButton({ pendingLabel, confirmMessage, children, disabled, ...props }: Props) {
  const { pending, data } = useFormStatus();
  const active = pending && (!props.name || data?.get(props.name) === props.value);
  return <button {...props} type="submit" disabled={disabled || pending} aria-busy={active || undefined}
    onClick={confirmMessage ? (event) => {
      if (!window.confirm(confirmMessage)) event.preventDefault();
    } : props.onClick}>
    {active ? pendingLabel : children}
  </button>;
}
