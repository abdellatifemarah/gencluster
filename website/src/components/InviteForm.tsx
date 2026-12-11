"use client";

import { useActionState } from "react";
import type { ActionState } from "@/lib/actions";
import { createInviteAction } from "@/lib/family/actions";

/** Creates an invitation and shows its link once. Only a hash of the token is stored. */
export function InviteForm({
  space,
  locale,
  labels,
  errors,
}: {
  space: string;
  locale: string;
  labels: { role: string; editor: string; viewer: string; create: string; ready: string };
  errors: Record<string, string>;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createInviteAction, null);
  const link =
    state?.ok && state.data && typeof window !== "undefined"
      ? `${window.location.origin}/${locale}/family/join?token=${state.data}`
      : "";
  return (
    <form action={action} className="inline-form" aria-busy={pending}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="space" value={space} />
      <label htmlFor="invite-role">{labels.role}</label>
      <select id="invite-role" name="role" defaultValue="viewer" className="input">
        <option value="viewer">{labels.viewer}</option>
        <option value="editor">{labels.editor}</option>
      </select>
      <button className="btn btn--small btn--gold" type="submit" disabled={pending}>
        {labels.create}
      </button>
      {state && !state.ok && (
        <p className="notice notice--error" role="alert">
          {errors[state.error ?? ""] ?? errors.generic}
        </p>
      )}
      {link && (
        <p className="notice notice--ok invite-link" role="status">
          {labels.ready}
          <input
            className="input"
            readOnly
            value={link}
            aria-label={labels.ready}
            data-testid="invite-link"
            onFocus={(e) => e.currentTarget.select()}
          />
        </p>
      )}
    </form>
  );
}
