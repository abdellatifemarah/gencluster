import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
import { isDemoMode } from "@/lib/env";
import { createSpaceAction } from "@/lib/family/actions";
import { getFeatures } from "@/lib/features";
import { getSessionUser, getSupabase } from "@/lib/supabase/server";
import "./family.css";

export async function generateMetadata({ params }: PageProps<"/[lang]/family">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.family.title, robots: { index: false, follow: false } };
}

export default async function FamilyPage({ params }: PageProps<"/[lang]/family">) {
  const { locale, t } = resolveLocale((await params).lang);
  const f = t.family;
  const head = (
    <header className="page-head">
      <h1 className="page-title">{f.title}</h1>
      <p className="page-lead">{f.lead}</p>
    </header>
  );
  const privacy = (
    <section className="family-section" aria-labelledby="family-privacy">
      <h2 id="family-privacy">{f.privacyTitle}</h2>
      <ul className="prose">
        {f.privacy.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );

  if (isDemoMode() || !(await getFeatures()).familySpaces) {
    return (
      <div className="page page--narrow">
        {head}
        <p className="notice" data-testid={isDemoMode() ? "backend-off" : "feature-off"}>
          {isDemoMode() ? t.demo.backendOff : f.disabled}
        </p>
        {privacy}
      </div>
    );
  }

  const user = await getSessionUser();
  if (!user) {
    return (
      <div className="page page--narrow">
        {head}
        <p className="notice">
          {f.needSignIn} <Link href={href(locale, "/sign-in")}>{t.nav.signIn}</Link>
        </p>
        {privacy}
      </div>
    );
  }

  const supabase = (await getSupabase())!;
  const { data: memberships } = await supabase.from("family_members").select("space_id, role").eq("user_id", user.id);
  const ids = (memberships ?? []).map((m) => m.space_id as string);
  const { data: spaces } = ids.length
    ? await supabase.from("family_spaces").select("id, name").in("id", ids).order("name")
    : { data: [] };
  const roleOf = new Map(
    (memberships ?? []).map((m) => [m.space_id as string, m.role as "owner" | "editor" | "viewer"]),
  );

  return (
    <div className="page page--narrow">
      {head}
      <section className="family-section" aria-labelledby="family-spaces">
        <h2 id="family-spaces">{f.yourSpaces}</h2>
        {(spaces ?? []).length === 0 ? (
          <p className="hint" data-testid="family-none">
            {f.none}
          </p>
        ) : (
          <ul className="family-list">
            {(spaces ?? []).map((s) => (
              <li key={s.id as string}>
                <div className="row">
                  <strong>{s.name as string}</strong>
                  <span className="actions">
                    <span className="badge badge--plain">{f.role[roleOf.get(s.id as string) ?? "viewer"]}</span>
                    <Link className="btn btn--small" href={href(locale, `/family/${s.id}`)}>
                      {f.open}
                    </Link>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <details className="family-form" open={(spaces ?? []).length === 0}>
          <summary>{f.create}</summary>
          <ActionForm action={createSpaceAction} messages={t.errors} fallbackError={t.errors.generic} className="form">
            <input type="hidden" name="lang" value={locale} />
            <div className="field">
              <label htmlFor="space-name">{f.spaceName}</label>
              <input
                className="input"
                id="space-name"
                name="name"
                maxLength={120}
                required
                placeholder={f.spaceNamePlaceholder}
              />
            </div>
            <div className="form-actions">
              <button className="btn btn--gold" type="submit">
                {f.create}
              </button>
            </div>
          </ActionForm>
        </details>
      </section>
      {privacy}
    </div>
  );
}
