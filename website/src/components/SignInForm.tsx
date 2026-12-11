"use client";

import { useActionState, useState } from "react";
import { signInAction, type ActionState } from "@/lib/actions";

export type SignInLabels = {
  email: string;
  password: string;
  passwordHint: string;
  signIn: string;
  signUp: string;
  send: string;
  privacy: string;
};

/** Sign in, create an account, or ask for a sign-in link. The email survives a failed attempt. */
export function SignInForm({
  locale,
  disabled,
  labels,
  messages,
  fallbackError,
}: {
  locale: string;
  disabled: boolean;
  labels: SignInLabels;
  messages: Record<string, string>;
  fallbackError: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(signInAction, null);
  const [email, setEmail] = useState("");
  return (
    <form action={action} className="form" aria-busy={pending}>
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
      <input type="hidden" name="lang" value={locale} />
      <fieldset disabled={disabled}>
        <div className="field">
          <label htmlFor="email">{labels.email}</label>
          <input
            className="input"
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            maxLength={254}
            aria-describedby="email-hint"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <span className="hint" id="email-hint">
            {labels.privacy}
          </span>
        </div>
        <div className="field">
          <label htmlFor="password">{labels.password}</label>
          <input
            className="input"
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            maxLength={72}
            aria-describedby="password-hint"
          />
          <span className="hint" id="password-hint">
            {labels.passwordHint}
          </span>
        </div>
        <div className="form-actions">
          <button className="btn btn--gold" type="submit" name="op" value="signin" disabled={pending}>
            {labels.signIn}
          </button>
          <button className="btn" type="submit" name="op" value="signup" disabled={pending}>
            {labels.signUp}
          </button>
          <button className="btn btn--small" type="submit" name="op" value="link" disabled={pending}>
            {labels.send}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
