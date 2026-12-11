"use client";

import { useActionState, type ReactNode } from "react";
import type { ActionState } from "@/lib/actions";

/**
 * Form wired to a Server Action. Shows the translated error or success message the
 * action returns; `messages` holds only the strings this form can produce.
 */
export function ActionForm({
  action,
  messages,
  fallbackError,
  className,
  children,
  encType,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  messages: Record<string, string>;
  fallbackError: string;
  className?: string;
  children: ReactNode;
  encType?: "multipart/form-data";
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className={className} encType={encType} aria-busy={pending}>
      {state && !state.ok && (
        <p className="notice notice--error" role="alert">
          {messages[state.error ?? ""] ?? fallbackError}
        </p>
      )}
      {state?.ok && state.message && (
        <p className="notice notice--ok" role="status">
          {messages[state.message] ?? state.message}
        </p>
      )}
      {children}
    </form>
  );
}
