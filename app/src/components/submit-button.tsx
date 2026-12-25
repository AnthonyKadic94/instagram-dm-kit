"use client";

import { useFormStatus } from "react-dom";

/** Form submit button that reacts the moment it is pressed: spinner + "pending" text while the server works. */
export function SubmitButton({ children, pendingText, className = "btn-primary", confirmMessage, ...rest }: { children: React.ReactNode; pendingText?: string; className?: string; confirmMessage?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button
      {...rest}
      className={className}
      disabled={pending || rest.disabled}
      aria-busy={pending}
      onClick={(e) => {
        if (confirmMessage && !confirm(confirmMessage)) e.preventDefault();
        rest.onClick?.(e);
      }}
    >
      {pending && <span className="spinner" />}
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
