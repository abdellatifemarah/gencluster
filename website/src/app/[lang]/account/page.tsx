import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
import { deleteDraftAction, signOutAction } from "@/lib/actions";
import { isDemoMode } from "@/lib/env";
import { getSessionUser, getSupabase } from "@/lib/supabase/server";

export async function generateMetadata({ params }: PageProps<"/[lang]/account">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.account.title, robots: { index: false } };
}

type Submission = {
  id: string;
  kind: "profile" | "correction" | "relationship";
  status: "draft" | "submitted" | "needs_revision" | "approved" | "rejected";
  payload: Record<string, unknown>;
  moderator_message: string | null;
  result_profile_id: string | null;
  updated_at: string;
};

export default async function AccountPage({ params, searchParams }: PageProps<"/[lang]/account">) {
  const { locale, t } = resolveLocale((await params).lang);

  if (isDemoMode()) {
    return (
      <div className="page page--narrow">
        <header className="page-head">
          <h1 className="page-title">{t.account.title}</h1>
          <p className="page-lead">{t.account.lead}</p>
        </header>
        <p className="notice" data-testid="backend-off">
          {t.demo.backendOff}
        </p>
      </div>
    );
  }

  const user = await getSessionUser();
  if (!user) redirect(href(locale, "/sign-in"));
  const supabase = (await getSupabase())!;
  const { data } = await supabase
    .from("submissions")
    .select("id, kind, status, payload, moderator_message, result_profile_id, updated_at")
    .eq("author_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(100);
  const submissions = (data ?? []) as Submission[];

  const resultIds = submissions.map((x) => x.result_profile_id).filter((x): x is string => Boolean(x));
  const slugs = new Map<string, string>();
  if (resultIds.length) {
    const { data: rows } = await supabase.from("profiles").select("id, slug").in("id", resultIds);
    for (const r of rows ?? []) slugs.set(r.id as string, r.slug as string);
  }

  const notice = (await searchParams).notice;
  const title = (x: Submission) =>
    (x.payload.name_original as string) || (x.payload.target_slug as string) || t.submit.kinds[x.kind];
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="page page--narrow">
      <header className="page-head">
        <h1 className="page-title">{t.account.title}</h1>
        <p className="page-lead">{t.account.lead}</p>
      </header>
      <div className="stack">
        {(notice === "saved" || notice === "sent") && (
          <p className="notice notice--ok" role="status">
            {notice === "saved" ? t.submit.saved : t.submit.sent}
          </p>
        )}
        <div className="panel">
          <div className="panel-row">
            <span>
              {t.account.signedInAs} <strong>{user.email}</strong>
            </span>
            <form action={signOutAction}>
              <input type="hidden" name="lang" value={locale} />
              <button className="btn btn--small" type="submit">
                {t.account.signOut}
              </button>
            </form>
          </div>
        </div>
        <p>
          <Link className="btn btn--gold" href={href(locale, "/submit")}>
            {t.account.new}
          </Link>
        </p>
        {submissions.length === 0 && <p className="hint">{t.account.empty}</p>}
        {submissions.map((x) => (
          <section className="panel" key={x.id} aria-label={title(x)}>
            <div className="panel-row">
              <h2>{title(x)}</h2>
              <span className="badge">{t.account.status[x.status]}</span>
            </div>
            <p className="meta">
              {t.submit.kinds[x.kind]} · {t.account.updated}: {dateFmt.format(new Date(x.updated_at))}
            </p>
            {x.moderator_message && (
              <p className="notice">
                <strong>{t.account.message}:</strong> {x.moderator_message}
              </p>
            )}
            <div className="panel-row" style={{ justifyContent: "flex-start" }}>
              {(x.status === "draft" || x.status === "needs_revision") && (
                <Link className="btn btn--small" href={href(locale, `/submit?id=${x.id}`)}>
                  {t.account.edit}
                </Link>
              )}
              {x.status === "draft" && (
                <ActionForm action={deleteDraftAction} messages={t.errors} fallbackError={t.errors.generic}>
                  <input type="hidden" name="lang" value={locale} />
                  <input type="hidden" name="id" value={x.id} />
                  <button className="btn btn--small btn--danger" type="submit">
                    {t.submit.remove}
                  </button>
                </ActionForm>
              )}
              {x.result_profile_id && slugs.has(x.result_profile_id) && (
                <Link className="btn btn--small" href={href(locale, `/people/${slugs.get(x.result_profile_id)}`)}>
                  {t.account.published}
                </Link>
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
