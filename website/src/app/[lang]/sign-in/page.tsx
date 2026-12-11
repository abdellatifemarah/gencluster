import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
import { signInAction } from "@/lib/actions";
import { isDemoMode } from "@/lib/env";
import { getSessionUser } from "@/lib/supabase/server";

export async function generateMetadata({ params }: PageProps<"/[lang]/sign-in">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.signIn.title };
}

export default async function SignInPage({ params, searchParams }: PageProps<"/[lang]/sign-in">) {
  const { locale, t } = resolveLocale((await params).lang);
  const demo = isDemoMode();
  if (!demo && (await getSessionUser())) redirect(href(locale, "/account"));
  const failed = Boolean((await searchParams).error);
  return (
    <div className="page page--narrow">
      <header className="page-head">
        <h1 className="page-title">{t.signIn.title}</h1>
        <p className="page-lead">{t.signIn.lead}</p>
      </header>
      <div className="stack" style={{ marginBottom: 24 }}>
        {demo && (
          <p className="notice" data-testid="backend-off">
            {t.demo.backendOff}
          </p>
        )}
        {failed && (
          <p className="notice notice--error" role="alert">
            {t.errors.generic}
          </p>
        )}
      </div>
      <ActionForm
        action={signInAction}
        messages={{ ...t.errors, sent: t.signIn.sent }}
        fallbackError={t.errors.generic}
        className="form"
      >
        <input type="hidden" name="lang" value={locale} />
        <fieldset disabled={demo}>
          <div className="field">
            <label htmlFor="email">{t.signIn.email}</label>
            <input
              className="input"
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              maxLength={254}
              aria-describedby="email-hint"
            />
            <span className="hint" id="email-hint">
              {t.signIn.privacy}
            </span>
          </div>
          <div className="form-actions">
            <button className="btn btn--gold" type="submit">
              {t.signIn.send}
            </button>
          </div>
        </fieldset>
      </ActionForm>
    </div>
  );
}
