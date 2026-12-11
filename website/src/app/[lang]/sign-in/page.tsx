import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/SignInForm";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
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
      <SignInForm
        locale={locale}
        disabled={demo}
        labels={t.signIn}
        messages={{ ...t.errors, sent: t.signIn.sent, confirm: t.signIn.confirm }}
        fallbackError={t.errors.generic}
      />
    </div>
  );
}
