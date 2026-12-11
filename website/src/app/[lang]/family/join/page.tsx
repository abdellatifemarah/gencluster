import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
import { isDemoMode } from "@/lib/env";
import { acceptInviteAction } from "@/lib/family/actions";
import { getFeatures } from "@/lib/features";
import { getSessionUser } from "@/lib/supabase/server";
import "../family.css";

export async function generateMetadata({ params }: PageProps<"/[lang]/family/join">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.family.joinTitle, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function JoinFamilyPage({ params, searchParams }: PageProps<"/[lang]/family/join">) {
  const { locale, t } = resolveLocale((await params).lang);
  const f = t.family;
  const raw = (await searchParams).token;
  const token = typeof raw === "string" && /^[0-9a-f]{64}$/.test(raw) ? raw : "";
  const off = isDemoMode() || !(await getFeatures()).familySpaces;
  const user = off ? null : await getSessionUser();

  return (
    <div className="page page--narrow">
      <header className="page-head">
        <h1 className="page-title">{f.joinTitle}</h1>
        <p className="page-lead">{f.joinLead}</p>
      </header>
      {off ? (
        <p className="notice" data-testid={isDemoMode() ? "backend-off" : "feature-off"}>
          {isDemoMode() ? t.demo.backendOff : f.disabled}
        </p>
      ) : !token ? (
        <p className="notice notice--error">{f.joinMissing}</p>
      ) : !user ? (
        <p className="notice">
          {f.needSignIn} <Link href={href(locale, "/sign-in")}>{t.nav.signIn}</Link>
        </p>
      ) : (
        <ActionForm action={acceptInviteAction} messages={t.errors} fallbackError={t.errors.generic} className="form">
          <input type="hidden" name="lang" value={locale} />
          <input type="hidden" name="token" value={token} />
          <div className="field">
            <label htmlFor="display-name">{f.yourName}</label>
            <input className="input" id="display-name" name="display_name" maxLength={80} autoComplete="name" />
          </div>
          <div className="form-actions">
            <button className="btn btn--gold" type="submit">
              {f.join}
            </button>
          </div>
        </ActionForm>
      )}
    </div>
  );
}
