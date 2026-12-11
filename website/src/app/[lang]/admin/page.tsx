import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ActionForm } from "@/components/ActionForm";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
import { moderateAction } from "@/lib/actions";
import { isDemoMode } from "@/lib/env";
import { getSessionUser, getSupabase, isModeratorRole } from "@/lib/supabase/server";
import { slugify } from "@/lib/validation";

export async function generateMetadata({ params }: PageProps<"/[lang]/admin">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.admin.title, robots: { index: false } };
}

type Json = Record<string, unknown>;

/** Flattens a submission payload into readable "path: value" rows. */
function flatten(value: unknown, prefix = ""): [string, string][] {
  if (value === null || value === undefined || value === "") return [];
  if (Array.isArray(value)) return value.flatMap((v, i) => flatten(v, `${prefix}[${i + 1}]`));
  if (typeof value === "object") {
    return Object.entries(value as Json).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k));
  }
  return [[prefix, String(value)]];
}

export default async function AdminPage({ params }: PageProps<"/[lang]/admin">) {
  const { locale, t } = resolveLocale((await params).lang);

  const shell = (body: ReactNode) => (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">{t.admin.title}</h1>
        <p className="page-lead">{t.admin.lead}</p>
      </header>
      {body}
    </div>
  );

  if (isDemoMode()) {
    return shell(
      <p className="notice" data-testid="backend-off">
        {t.demo.backendOff}
      </p>,
    );
  }
  const user = await getSessionUser();
  if (!user) redirect(href(locale, "/sign-in"));
  if (!isModeratorRole(user.role)) {
    return shell(
      <p className="notice notice--error" role="alert">
        {t.admin.forbidden}
      </p>,
    );
  }

  // Everything below is still filtered by row level security in the database.
  const supabase = (await getSupabase())!;
  const [queue, notes, profiles, relationships, media, audit] = await Promise.all([
    supabase
      .from("submissions")
      .select("id, author_id, kind, payload, target_profile_id, submitted_at")
      .eq("status", "submitted")
      .order("submitted_at")
      .limit(50),
    supabase.from("submission_notes").select("submission_id, note, created_at").order("created_at").limit(500),
    supabase
      .from("profiles")
      .select("id, slug, category, name_original, status, duplicate_of, is_demo")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("relationships")
      .select("id, from_id, to_id, type, status")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("media")
      .select("id, profile_id, storage_key, alt_uk, rights_statement")
      .eq("status", "pending")
      .limit(50),
    supabase
      .from("audit_log")
      .select("id, actor_id, action, entity_type, entity_id, created_at")
      .order("id", { ascending: false })
      .limit(40),
  ]);
  const profileRows = (profiles.data ?? []) as {
    id: string;
    slug: string;
    category: string;
    name_original: string;
    status: "draft" | "published" | "unpublished";
    duplicate_of: string | null;
    is_demo: boolean;
  }[];
  const nameOf = new Map(profileRows.map((p) => [p.id, p.name_original]));
  const slugOf = new Map(profileRows.map((p) => [p.id, p.slug]));
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });

  const form = (op: string, id: string, label: string, extra?: ReactNode, cls = "btn btn--small") => (
    <ActionForm action={moderateAction} messages={t.errors} fallbackError={t.errors.generic} className="inline-form">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="id" value={id} />
      {extra}
      <button className={cls} type="submit">
        {label}
      </button>
    </ActionForm>
  );

  return shell(
    <>
      <h2 className="section-title" style={{ marginTop: 0 }}>
        {t.admin.queue}
      </h2>
      <div className="stack">
        {(queue.data ?? []).length === 0 && <p className="hint">{t.admin.queueEmpty}</p>}
        {(queue.data ?? []).map((sub) => {
          const payload = sub.payload as Json;
          const { evidence_note: evidence, ...rest } = payload;
          const subNotes = (notes.data ?? []).filter((n) => n.submission_id === sub.id);
          return (
            <section className="panel" key={sub.id as string}>
              <div className="panel-row">
                <h3>
                  {t.submit.kinds[sub.kind as "profile"]}
                  {sub.target_profile_id ? ` — ${nameOf.get(sub.target_profile_id as string) ?? ""}` : ""}
                </h3>
                <span className="meta">
                  {t.admin.author}: {(sub.author_id as string).slice(0, 8)} ·{" "}
                  {sub.submitted_at ? dateFmt.format(new Date(sub.submitted_at as string)) : ""}
                </span>
              </div>
              <dl className="kv" aria-label={t.admin.payload}>
                {flatten(rest).map(([k, v]) => (
                  <div key={k} style={{ display: "contents" }}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              {typeof evidence === "string" && evidence && (
                <p className="notice">
                  <strong>{t.admin.private}:</strong> {evidence}
                </p>
              )}
              {subNotes.length > 0 && (
                <ul className="plain-list" aria-label={t.admin.notes}>
                  {subNotes.map((n, i) => (
                    <li key={i}>{n.note as string}</li>
                  ))}
                </ul>
              )}
              {sub.kind === "profile" &&
                form(
                  "approve_profile",
                  sub.id as string,
                  t.admin.approve,
                  <input
                    className="input"
                    name="slug"
                    required
                    aria-label={t.admin.slug}
                    placeholder={t.admin.slug}
                    defaultValue={slugify(String(payload.name_original ?? ""))}
                  />,
                  "btn btn--small btn--gold",
                )}
              {sub.kind === "correction" &&
                form(
                  "approve_correction",
                  sub.id as string,
                  t.admin.approveCorrection,
                  undefined,
                  "btn btn--small btn--gold",
                )}
              {sub.kind === "relationship" &&
                form(
                  "approve_relationship",
                  sub.id as string,
                  t.admin.approveRelation,
                  undefined,
                  "btn btn--small btn--gold",
                )}
              {form(
                "revise",
                sub.id as string,
                t.admin.revise,
                <input
                  className="input"
                  name="message"
                  required
                  aria-label={t.admin.message}
                  placeholder={t.admin.message}
                />,
              )}
              {form(
                "reject",
                sub.id as string,
                t.admin.reject,
                <input
                  className="input"
                  name="message"
                  required
                  aria-label={t.admin.message}
                  placeholder={t.admin.message}
                />,
                "btn btn--small btn--danger",
              )}
              {form(
                "note",
                sub.id as string,
                t.admin.addNote,
                <input
                  className="input"
                  name="message"
                  required
                  aria-label={t.admin.note}
                  placeholder={t.admin.note}
                />,
              )}
            </section>
          );
        })}
      </div>

      {(media.data ?? []).length > 0 && (
        <>
          <h2 className="section-title">{t.admin.media}</h2>
          <div className="stack">
            {(media.data ?? []).map((m) => (
              <section className="panel" key={m.id as string}>
                <p>
                  {nameOf.get(m.profile_id as string) ?? ""} — {m.alt_uk as string}
                </p>
                <p className="meta">
                  {t.profile.rights}: {m.rights_statement as string}
                </p>
                <div className="panel-row" style={{ justifyContent: "flex-start" }}>
                  {form("media_approve", m.id as string, t.admin.approveMedia, undefined, "btn btn--small btn--gold")}
                  {form("media_reject", m.id as string, t.admin.rejectMedia, undefined, "btn btn--small btn--danger")}
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      <h2 className="section-title">{t.admin.profiles}</h2>
      <div className="stack">
        {profileRows.map((p) => (
          <section className="panel" key={p.id}>
            <div className="panel-row">
              <h3>
                {p.name_original} {p.is_demo && <span className="badge">{t.demo.badge}</span>}
              </h3>
              <span className="badge badge--plain">{t.admin.statusLabel[p.status]}</span>
            </div>
            <p className="meta">
              {p.slug} · {p.category === "heritage" ? t.directory.heritage : t.directory.memorial}
              {p.duplicate_of ? ` · ${t.admin.duplicateOf}: ${slugOf.get(p.duplicate_of) ?? p.duplicate_of}` : ""}
            </p>
            <div className="panel-row" style={{ justifyContent: "flex-start" }}>
              {p.status === "published" && (
                <Link className="btn btn--small" href={href(locale, `/people/${p.slug}`)}>
                  {t.admin.open}
                </Link>
              )}
              {p.status === "published"
                ? form("unpublish", p.id, t.admin.unpublish, undefined, "btn btn--small btn--danger")
                : form("publish", p.id, t.admin.publish)}
              {form(
                "duplicate",
                p.id,
                t.admin.flagDuplicate,
                <input
                  className="input"
                  name="duplicate_slug"
                  aria-label={t.admin.duplicateOf}
                  placeholder={t.admin.duplicateOf}
                />,
              )}
            </div>
          </section>
        ))}
      </div>

      <h2 className="section-title">{t.admin.relationships}</h2>
      <div className="stack">
        {(relationships.data ?? []).map((r) => (
          <section className="panel" key={r.id as string}>
            <div className="panel-row">
              <span>
                {nameOf.get(r.from_id as string) ?? r.from_id} ↔ {nameOf.get(r.to_id as string) ?? r.to_id} —{" "}
                {t.profile.relationType[r.type as "family"]}
              </span>
              {r.status === "approved"
                ? form("relationship_revoke", r.id as string, t.admin.revoke, undefined, "btn btn--small btn--danger")
                : form("relationship_restore", r.id as string, t.admin.restore)}
            </div>
          </section>
        ))}
      </div>

      <h2 className="section-title">{t.admin.audit}</h2>
      <div className="table-wrap" tabIndex={0} role="region" aria-label={t.admin.audit}>
        <table className="data">
          <tbody>
            {(audit.data ?? []).map((a) => (
              <tr key={a.id as number}>
                <td>{dateFmt.format(new Date(a.created_at as string))}</td>
                <td>{a.action as string}</td>
                <td>{a.entity_type as string}</td>
                <td>{((a.entity_id as string | null) ?? "").slice(0, 8)}</td>
                <td>{((a.actor_id as string | null) ?? "").slice(0, 8)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>,
  );
}
