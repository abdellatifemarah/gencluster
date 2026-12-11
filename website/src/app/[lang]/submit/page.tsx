import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
import { saveSubmissionAction } from "@/lib/actions";
import { RELATIONSHIP_TYPES } from "@/lib/data";
import { isDemoMode } from "@/lib/env";
import { REGIONS } from "@/lib/regions";
import { getSessionUser, getSupabase } from "@/lib/supabase/server";
import { isSlug, isUuid, SUBMISSION_KINDS, type SubmissionKind } from "@/lib/validation";

export async function generateMetadata({ params }: PageProps<"/[lang]/submit">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.submit.title, description: t.submit.lead };
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const s = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

export default async function SubmitPage({ params, searchParams }: PageProps<"/[lang]/submit">) {
  const { locale, t } = resolveLocale((await params).lang);
  const query = await searchParams;
  const one = (k: string) => (Array.isArray(query[k]) ? query[k][0] : query[k]) ?? "";

  const demo = isDemoMode();
  const user = demo ? null : await getSessionUser();
  const disabled = demo || !user;

  // Editing an existing draft: row level security returns it only to its author.
  type Draft = {
    id: string;
    kind: SubmissionKind;
    payload: Json;
    rights_declared: boolean;
    moderator_message: string | null;
  };
  let draft = null as Draft | null;
  const editId = one("id");
  if (user && isUuid(editId)) {
    const supabase = await getSupabase();
    const { data } = await supabase!
      .from("submissions")
      .select("id, kind, payload, rights_declared, moderator_message, status")
      .eq("id", editId)
      .in("status", ["draft", "needs_revision"])
      .maybeSingle();
    if (data) draft = data as Draft;
  }

  const requested = one("kind") as SubmissionKind;
  const kind: SubmissionKind = draft?.kind ?? (SUBMISSION_KINDS.includes(requested) ? requested : "profile");
  const p = draft?.payload ?? {};
  const src = kind === "correction" ? obj(p.changes) : p;
  const uk = obj(obj(src.translations).uk);
  const ru = obj(obj(src.translations).ru);
  const birth = obj(src.birth);
  const death = obj(src.death);
  const sources = (Array.isArray(src.sources) ? (src.sources as Json[]) : [])
    .map((x) => [s(x.title), s(x.url)].filter(Boolean).join(" | "))
    .join("\n");
  const media = Array.isArray(p.media) ? obj(p.media[0]) : {};
  const targetSlug = s(p.target_slug) || (isSlug(one("profile")) ? one("profile") : "");

  const dateFields = (prefix: "birth" | "death", legend: string, v: Json) => (
    <div className="field" role="group" aria-labelledby={`${prefix}-l`}>
      <span className="label" id={`${prefix}-l`}>
        {legend}
      </span>
      <div className="field-row">
        <input
          className="input"
          name={`${prefix}_day`}
          inputMode="numeric"
          maxLength={2}
          placeholder={t.submit.day}
          aria-label={`${legend}: ${t.submit.day}`}
          defaultValue={s(v.day)}
        />
        <input
          className="input"
          name={`${prefix}_month`}
          inputMode="numeric"
          maxLength={2}
          placeholder={t.submit.month}
          aria-label={`${legend}: ${t.submit.month}`}
          defaultValue={s(v.month)}
        />
        <input
          className="input"
          name={`${prefix}_year`}
          inputMode="numeric"
          maxLength={4}
          placeholder={t.submit.year}
          aria-label={`${legend}: ${t.submit.year}`}
          defaultValue={s(v.year)}
        />
      </div>
    </div>
  );

  const personFields = (required: boolean) => (
    <>
      <div className="field">
        <label htmlFor="name_original">{t.submit.nameOriginal}</label>
        <input
          className="input"
          id="name_original"
          name="name_original"
          maxLength={200}
          required={required}
          defaultValue={s(src.name_original)}
        />
      </div>
      <div className="field">
        <label htmlFor="display_name_uk">{t.submit.displayNameUk}</label>
        <input
          className="input"
          id="display_name_uk"
          name="display_name_uk"
          maxLength={200}
          required={required}
          lang="uk"
          defaultValue={s(uk.display_name)}
        />
      </div>
      {kind === "profile" && (
        <div className="field">
          <label htmlFor="display_name_ru">{t.submit.displayNameRu}</label>
          <input
            className="input"
            id="display_name_ru"
            name="display_name_ru"
            maxLength={200}
            lang="ru"
            defaultValue={s(ru.display_name)}
          />
        </div>
      )}
      {dateFields("birth", t.submit.birth, birth)}
      {dateFields("death", t.submit.death, death)}
      <p className="hint">{t.submit.dateHint}</p>
      <div className="field">
        <label htmlFor="region_code">{t.directory.region}</label>
        <select id="region_code" name="region_code" defaultValue={s(src.region_code)}>
          <option value="">—</option>
          {REGIONS.map((r) => (
            <option key={r.code} value={r.code}>
              {r[locale]}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="city_uk">{t.submit.city}</label>
        <input className="input" id="city_uk" name="city_uk" maxLength={200} defaultValue={s(uk.city_label)} />
      </div>
      <div className="field">
        <label htmlFor="summary_uk">{t.submit.summary}</label>
        <input className="input" id="summary_uk" name="summary_uk" maxLength={500} defaultValue={s(uk.summary)} />
      </div>
      <div className="field">
        <label htmlFor="biography_uk">{t.submit.biography}</label>
        <textarea id="biography_uk" name="biography_uk" maxLength={20000} rows={8} defaultValue={s(uk.biography)} />
      </div>
    </>
  );

  return (
    <div className="page page--narrow">
      <header className="page-head">
        <span className="eyebrow">{t.brand.tagline}</span>
        <h1 className="page-title">{t.submit.title}</h1>
        <p className="page-lead">{t.submit.lead}</p>
      </header>

      <div className="stack" style={{ marginBottom: 28 }}>
        {demo && (
          <p className="notice" data-testid="backend-off">
            {t.demo.backendOff}
          </p>
        )}
        {!demo && !user && (
          <p className="notice">
            {t.submit.needSignIn} <Link href={href(locale, "/sign-in")}>{t.nav.signIn}</Link>
          </p>
        )}
        {draft?.moderator_message && (
          <p className="notice">
            <strong>{t.account.message}:</strong> {draft.moderator_message}
          </p>
        )}
        <p className="hint">{t.submit.doNotInclude}</p>
      </div>

      {!draft && (
        <nav className="radio-tabs" aria-label={t.submit.kind} style={{ marginBottom: 28 }}>
          {SUBMISSION_KINDS.map((k) => (
            <Link
              key={k}
              href={href(locale, `/submit?kind=${k}${targetSlug && k !== "profile" ? `&profile=${targetSlug}` : ""}`)}
              aria-current={k === kind ? "true" : undefined}
            >
              {t.submit.kinds[k]}
            </Link>
          ))}
        </nav>
      )}

      <ActionForm
        action={saveSubmissionAction}
        messages={t.errors}
        fallbackError={t.errors.generic}
        className="form"
        encType="multipart/form-data"
      >
        <input type="hidden" name="lang" value={locale} />
        <input type="hidden" name="kind" value={kind} />
        {draft && <input type="hidden" name="id" value={draft.id} />}
        <fieldset disabled={disabled}>
          <legend>{t.submit.kinds[kind]}</legend>

          {kind !== "profile" && (
            <div className="field">
              <label htmlFor="target_slug">{t.submit.target}</label>
              <input
                className="input"
                id="target_slug"
                name="target_slug"
                required
                maxLength={120}
                defaultValue={targetSlug}
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="target-hint"
              />
              <span className="hint" id="target-hint">
                {t.submit.targetHint}
              </span>
            </div>
          )}

          {kind === "profile" && personFields(true)}

          {kind === "correction" && (
            <>
              <div className="field">
                <label htmlFor="description">{t.submit.description}</label>
                <textarea
                  id="description"
                  name="description"
                  required
                  maxLength={4000}
                  rows={5}
                  defaultValue={s(p.description)}
                />
              </div>
              {personFields(false)}
            </>
          )}

          {kind === "relationship" && (
            <>
              <div className="field">
                <label htmlFor="other_slug">{t.submit.otherProfile}</label>
                <input
                  className="input"
                  id="other_slug"
                  name="other_slug"
                  required
                  maxLength={120}
                  defaultValue={s(p.other_slug)}
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </div>
              <div className="field">
                <label htmlFor="relation_type">{t.submit.relationType}</label>
                <select id="relation_type" name="relation_type" defaultValue={s(p.type) || "family"}>
                  {RELATIONSHIP_TYPES.map((r) => (
                    <option key={r} value={r}>
                      {t.profile.relationType[r]}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {kind !== "relationship" && (
            <div className="field">
              <label htmlFor="sources">{t.submit.sources}</label>
              <textarea
                id="sources"
                name="sources"
                rows={3}
                maxLength={8000}
                defaultValue={sources}
                aria-describedby="sources-hint"
              />
              <span className="hint" id="sources-hint">
                {t.submit.sourcesHint}
              </span>
            </div>
          )}

          <div className="field">
            <label htmlFor="evidence_note">{t.submit.evidence}</label>
            <textarea
              id="evidence_note"
              name="evidence_note"
              rows={4}
              maxLength={4000}
              defaultValue={s(p.evidence_note)}
              aria-describedby="evidence-hint"
            />
            <span className="hint" id="evidence-hint">
              {t.submit.evidenceHint}
            </span>
          </div>

          {kind === "profile" && (
            <>
              <div className="field">
                <label htmlFor="photo">{t.submit.photo}</label>
                <input
                  className="input"
                  id="photo"
                  name="photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-describedby="photo-hint"
                />
                <span className="hint" id="photo-hint">
                  {t.submit.photoHint}
                </span>
                {s(media.key) && <input type="hidden" name="photo_key" value={s(media.key)} />}
              </div>
              <div className="field">
                <label htmlFor="photo_alt">{t.submit.photoAlt}</label>
                <input className="input" id="photo_alt" name="photo_alt" maxLength={500} defaultValue={s(media.alt)} />
              </div>
            </>
          )}

          <label className="check">
            <input type="checkbox" name="rights" defaultChecked={draft?.rights_declared ?? false} />
            <span>{t.submit.rights}</span>
          </label>

          <div className="form-actions">
            <button className="btn" type="submit" name="intent" value="save">
              {t.submit.save}
            </button>
            <button className="btn btn--gold" type="submit" name="intent" value="submit">
              {t.submit.send}
            </button>
          </div>
        </fieldset>
      </ActionForm>
    </div>
  );
}
