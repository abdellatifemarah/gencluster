import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { FamilyConstellation } from "@/components/FamilyConstellation";
import { InviteForm } from "@/components/InviteForm";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
import { formatPartialDate, toPartialDate } from "@/lib/dates";
import { isDemoMode } from "@/lib/env";
import {
  deleteMediaAction,
  deleteSpaceAction,
  deleteStoryAction,
  memberAction,
  personAction,
  relationAction,
  renameSpaceAction,
  revokeInviteAction,
  savePersonAction,
  saveStoryAction,
  uploadMediaAction,
} from "@/lib/family/actions";
import { familyLayout, memoryCalendar } from "@/lib/family/layout";
import { getFeatures } from "@/lib/features";
import { getSessionUser, getSupabase } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation";
import "../family.css";

export async function generateMetadata({ params }: PageProps<"/[lang]/family/[id]">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.family.title, robots: { index: false, follow: false } };
}

type Role = "owner" | "editor" | "viewer";
type Person = {
  id: string;
  full_name: string;
  is_living: boolean;
  birth_year: number | null;
  birth_month: number | null;
  birth_day: number | null;
  death_year: number | null;
  death_month: number | null;
  death_day: number | null;
  note: string | null;
  consent_note: string | null;
  linked_profile_id: string | null;
  star_x: number;
  star_y: number;
  star_z: number;
  layout_x: number | null;
  layout_y: number | null;
};
type Relation = {
  id: string;
  from_person: string;
  to_person: string;
  type: "parent" | "partner" | "sibling" | "other";
  note: string | null;
};
type Story = {
  id: string;
  kind: "story" | "letter" | "event";
  title: string;
  body: string | null;
  event_year: number | null;
  event_month: number | null;
  event_day: number | null;
};
type Media = {
  id: string;
  story_id: string | null;
  storage_key: string;
  kind: "image" | "audio";
  caption: string | null;
};

export default async function FamilySpacePage({ params, searchParams }: PageProps<"/[lang]/family/[id]">) {
  const { lang, id } = await params;
  const { locale, t } = resolveLocale(lang);
  const f = t.family;
  if (!isUuid(id)) notFound();
  const features = isDemoMode() ? null : await getFeatures();
  if (!features?.familySpaces) redirect(href(locale, "/family"));
  const user = await getSessionUser();
  if (!user) redirect(href(locale, "/sign-in"));
  const supabase = (await getSupabase())!;

  // Row level security returns nothing for a space the visitor does not belong to.
  const { data: space } = await supabase.from("family_spaces").select("id, name").eq("id", id).maybeSingle();
  if (!space) notFound();

  const [members, invitations, persons, relations, stories, storyPersons, media, audit] = await Promise.all([
    supabase
      .from("family_members")
      .select("user_id, role, display_name, notify_opt_in, joined_at")
      .eq("space_id", id)
      .order("joined_at"),
    supabase
      .from("family_invitations")
      .select("id, role, expires_at, accepted_at, revoked_at")
      .eq("space_id", id)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase.from("family_persons").select("*").eq("space_id", id).order("full_name"),
    supabase.from("family_relations").select("id, from_person, to_person, type, note").eq("space_id", id),
    supabase
      .from("family_stories")
      .select("id, kind, title, body, event_year, event_month, event_day")
      .eq("space_id", id)
      .order("created_at", { ascending: false }),
    supabase.from("family_story_persons").select("story_id, person_id").eq("space_id", id),
    supabase
      .from("family_media")
      .select("id, story_id, storage_key, kind, caption")
      .eq("space_id", id)
      .order("created_at"),
    supabase
      .from("family_audit")
      .select("id, action, created_at")
      .eq("space_id", id)
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  const me = (members.data ?? []).find((m) => m.user_id === user.id);
  if (!me) notFound();
  const role = me.role as Role;
  const isOwner = role === "owner";
  const canEdit = role !== "viewer";
  const people = (persons.data ?? []) as Person[];
  const rels = (relations.data ?? []) as Relation[];
  const storyList = (features.threadsOfLife ? (stories.data ?? []) : []) as Story[];
  const mediaList = (features.threadsOfLife ? (media.data ?? []) : []) as Media[];
  const nameOf = new Map(people.map((p) => [p.id, p.full_name]));

  const query = await searchParams;
  const editing = typeof query.edit === "string" ? people.find((p) => p.id === query.edit) : undefined;
  const editingStory = typeof query.story === "string" ? storyList.find((s) => s.id === query.story) : undefined;
  const editingStoryPeople = new Set(
    (storyPersons.data ?? []).filter((x) => x.story_id === editingStory?.id).map((x) => x.person_id as string),
  );

  // Public pages this family linked to (published only: RLS hides anything else).
  const linkedIds = people.map((p) => p.linked_profile_id).filter((x): x is string => Boolean(x));
  const slugOf = new Map<string, string>();
  if (linkedIds.length) {
    const { data } = await supabase.from("profiles").select("id, slug").in("id", linkedIds);
    for (const r of data ?? []) slugOf.set(r.id as string, r.slug as string);
  }

  // Short-lived signed links: the bucket is private and never publicly readable.
  const signed = new Map<string, string>();
  if (mediaList.length) {
    const { data } = await supabase.storage.from("family-media").createSignedUrls(
      mediaList.map((m) => m.storage_key),
      3600,
    );
    for (const s of data ?? []) if (s.signedUrl && s.path) signed.set(s.path, s.signedUrl);
  }

  const positions = familyLayout(
    people.map((p) => ({ id: p.id, layoutX: p.layout_x, layoutY: p.layout_y })),
    rels.map((r) => ({ from: r.from_person, to: r.to_person, type: r.type })),
  );
  const date = (y: number | null, m: number | null, d: number | null) => formatPartialDate(toPartialDate(y, m, d), t);
  const lifespan = (p: Person) =>
    [
      p.birth_year ? date(p.birth_year, p.birth_month, p.birth_day) : null,
      p.death_year ? date(p.death_year, p.death_month, p.death_day) : null,
    ]
      .map((x) => x ?? "…")
      .join(" — ");
  const hasDates = (p: Person) => Boolean(p.birth_year || p.death_year);

  const timeline = [
    ...people.flatMap((p) => [
      p.birth_year
        ? {
            key: `b${p.id}`,
            sort: [p.birth_year, p.birth_month ?? 0, p.birth_day ?? 0],
            when: date(p.birth_year, p.birth_month, p.birth_day),
            text: `${f.born}: ${p.full_name}`,
          }
        : null,
      p.death_year
        ? {
            key: `d${p.id}`,
            sort: [p.death_year, p.death_month ?? 0, p.death_day ?? 0],
            when: date(p.death_year, p.death_month, p.death_day),
            text: `${f.died}: ${p.full_name}`,
          }
        : null,
    ]),
    ...storyList.map((s) =>
      s.event_year
        ? {
            key: `s${s.id}`,
            sort: [s.event_year, s.event_month ?? 0, s.event_day ?? 0],
            when: date(s.event_year, s.event_month, s.event_day),
            text: `${f.storyKind[s.kind]}: ${s.title}`,
          }
        : null,
    ),
  ]
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort(
      (a, b) => a.sort[0] - b.sort[0] || a.sort[1] - b.sort[1] || a.sort[2] - b.sort[2] || a.key.localeCompare(b.key),
    );

  const today = new Date();
  const calendar = memoryCalendar(
    people.map((p) => ({
      id: p.id,
      birth: [p.birth_year, p.birth_month, p.birth_day],
      death: [p.death_year, p.death_month, p.death_day],
    })),
    today,
  );
  const dayFmt = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" });
  const stampFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const now = today.getTime();

  const hidden = (extra: Record<string, string> = {}) => (
    <>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="space" value={id} />
      {Object.entries(extra).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
  const form = { messages: { ...t.errors, saved: f.saved }, fallbackError: t.errors.generic };
  const dateInputs = (prefix: string, legend: string, v: [number | null, number | null, number | null]) => (
    <div className="field" role="group" aria-labelledby={`${prefix}-l`}>
      <span className="label" id={`${prefix}-l`}>
        {legend}
      </span>
      <div className="field-row">
        {(["day", "month", "year"] as const).map((part, i) => (
          <input
            key={part}
            className="input"
            name={`${prefix}_${part}`}
            inputMode="numeric"
            maxLength={part === "year" ? 4 : 2}
            placeholder={t.submit[part]}
            aria-label={`${legend}: ${t.submit[part]}`}
            defaultValue={v[2 - i] ?? ""}
          />
        ))}
      </div>
    </div>
  );

  return (
    <div className="page">
      <header className="page-head">
        <p className="meta">
          <Link href={href(locale, "/family")}>← {f.back}</Link>
        </p>
        <h1 className="page-title">{space.name as string}</h1>
        <p className="page-lead">
          {f.lead}{" "}
          <span className="badge badge--plain">
            {f.yourRole}: {f.role[role]}
          </span>
        </p>
      </header>
      {query.notice === "saved" && (
        <p className="notice notice--ok" role="status">
          {f.saved}
        </p>
      )}

      <section className="family-section" id="constellation" aria-labelledby="h-constellation">
        <h2 id="h-constellation">{f.constellation}</h2>
        <p className="hint">{canEdit ? f.constellationLead : f.relationsLead}</p>
        {people.length > 0 ? (
          <FamilyConstellation
            space={id}
            canEdit={canEdit}
            people={people.map((p) => ({
              id: p.id,
              name: p.full_name,
              living: p.is_living,
              x: positions.get(p.id)!.x,
              y: positions.get(p.id)!.y,
              star: [p.star_x, p.star_y, p.star_z],
            }))}
            relations={rels.map((r) => ({ id: r.id, from: r.from_person, to: r.to_person, type: r.type }))}
            labels={{
              label: f.constellationLabel,
              save: f.saveLayout,
              reset: f.resetLayout,
              saved: f.layoutSaved,
              error: t.errors.generic,
              view2d: f.view2d,
              view3d: f.view3d,
              view3dLabel: f.view3dLabel,
              moveHint: f.moveHint,
            }}
          />
        ) : (
          <p className="hint">{f.peopleNone}</p>
        )}
      </section>

      <section className="family-section" id="people" aria-labelledby="h-people">
        <h2 id="h-people">{f.people}</h2>
        {people.length === 0 && <p className="hint">{f.peopleNone}</p>}
        <ul className="family-list" data-testid="family-people">
          {people.map((p) => (
            <li key={p.id}>
              <div className="row">
                <strong>{p.full_name}</strong>
                <span className="actions">
                  {p.is_living && <span className="badge">{f.consentBadge}</span>}
                  {hasDates(p) && <span className="meta">{lifespan(p)}</span>}
                  {p.linked_profile_id && slugOf.has(p.linked_profile_id) && (
                    <Link href={href(locale, `/people/${slugOf.get(p.linked_profile_id)}`)}>{f.linkedPage}</Link>
                  )}
                  {canEdit && (
                    <Link className="btn btn--small" href={`${href(locale, `/family/${id}`)}?edit=${p.id}#person-form`}>
                      {f.editPerson}
                    </Link>
                  )}
                </span>
              </div>
              {p.note && <p>{p.note}</p>}
              {canEdit && (
                <ActionForm action={personAction} {...form} className="inline-form">
                  {hidden({ id: p.id, op: p.is_living ? "withdraw" : "delete" })}
                  <button className="btn btn--small btn--danger" type="submit">
                    {p.is_living ? f.withdraw : f.deletePerson}
                  </button>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
        {canEdit && (
          <details className="family-form" id="person-form" open={Boolean(editing) || people.length === 0}>
            <summary>{editing ? `${f.editPerson}: ${editing.full_name}` : f.addPerson}</summary>
            <ActionForm key={editing?.id ?? "new"} action={savePersonAction} {...form} className="form">
              {hidden(editing ? { id: editing.id } : {})}
              <div className="field">
                <label htmlFor="full_name">{f.fullName}</label>
                <input
                  className="input"
                  id="full_name"
                  name="full_name"
                  maxLength={200}
                  required
                  defaultValue={editing?.full_name ?? ""}
                />
              </div>
              {dateInputs("birth", t.submit.birth, [
                editing?.birth_year ?? null,
                editing?.birth_month ?? null,
                editing?.birth_day ?? null,
              ])}
              {dateInputs("death", t.submit.death, [
                editing?.death_year ?? null,
                editing?.death_month ?? null,
                editing?.death_day ?? null,
              ])}
              <p className="hint">{t.submit.dateHint}</p>
              <fieldset>
                <legend>{f.living}</legend>
                <label className="check">
                  <input type="checkbox" name="is_living" defaultChecked={editing?.is_living ?? false} />
                  <span>
                    {f.living}. {f.livingHint}
                  </span>
                </label>
                <label className="check">
                  <input type="checkbox" name="consent_given" defaultChecked={editing?.is_living ?? false} />
                  <span>{f.consentGiven}</span>
                </label>
                <div className="field">
                  <label htmlFor="consent_note">{f.consentNote}</label>
                  <input
                    className="input"
                    id="consent_note"
                    name="consent_note"
                    maxLength={1000}
                    defaultValue={editing?.consent_note ?? ""}
                  />
                </div>
              </fieldset>
              <div className="field">
                <label htmlFor="person_note">{f.note}</label>
                <textarea id="person_note" name="note" rows={3} maxLength={4000} defaultValue={editing?.note ?? ""} />
              </div>
              <div className="field">
                <label htmlFor="linked_slug">{f.linkedSlug}</label>
                <input
                  className="input"
                  id="linked_slug"
                  name="linked_slug"
                  maxLength={120}
                  defaultValue={editing?.linked_profile_id ? (slugOf.get(editing.linked_profile_id) ?? "") : ""}
                />
                <p className="hint">{f.linkedHint}</p>
              </div>
              <div className="form-actions">
                <button className="btn btn--gold" type="submit">
                  {f.savePerson}
                </button>
              </div>
            </ActionForm>
          </details>
        )}
      </section>

      <section className="family-section" id="relations" aria-labelledby="h-relations">
        <h2 id="h-relations">{f.relations}</h2>
        <p className="hint">{f.relationsLead}</p>
        {rels.length === 0 && <p className="hint">{f.relationsNone}</p>}
        <ul className="family-list" data-testid="family-relations">
          {rels.map((r) => (
            <li key={r.id}>
              <div className="row">
                <span>
                  <strong>{nameOf.get(r.from_person)}</strong> {f.relType[r.type]}{" "}
                  <strong>{nameOf.get(r.to_person)}</strong>
                </span>
                {canEdit && (
                  <ActionForm action={relationAction} {...form} className="inline-form">
                    {hidden({ id: r.id, op: "delete" })}
                    <button className="btn btn--small btn--danger" type="submit">
                      {f.deleteRelation}
                    </button>
                  </ActionForm>
                )}
              </div>
              {r.note && <p>{r.note}</p>}
            </li>
          ))}
        </ul>
        {canEdit && people.length >= 2 && (
          <details className="family-form">
            <summary>{f.addRelation}</summary>
            <ActionForm action={relationAction} {...form} className="form">
              {hidden()}
              <div className="field">
                <label htmlFor="rel-from">{f.relFrom}</label>
                <select id="rel-from" name="from" required defaultValue="">
                  <option value="" disabled>
                    —
                  </option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="rel-type">{t.submit.relationType}</label>
                <select id="rel-type" name="type" defaultValue="parent">
                  {(["parent", "partner", "sibling", "other"] as const).map((k) => (
                    <option key={k} value={k}>
                      {f.relType[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="rel-to">{f.relTo}</label>
                <select id="rel-to" name="to" required defaultValue="">
                  <option value="" disabled>
                    —
                  </option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="rel-note">{f.relNote}</label>
                <input className="input" id="rel-note" name="note" maxLength={500} />
              </div>
              <div className="form-actions">
                <button className="btn btn--gold" type="submit">
                  {f.addRelation}
                </button>
              </div>
            </ActionForm>
          </details>
        )}
      </section>

      <section className="family-section" id="threads" aria-labelledby="h-threads">
        <h2 id="h-threads">{f.threads}</h2>
        {!features.threadsOfLife ? (
          <p className="notice" data-testid="threads-off">
            {f.threadsDisabled}
          </p>
        ) : (
          <>
            <p className="hint">{f.threadsLead}</p>
            {storyList.length === 0 && <p className="hint">{f.storiesNone}</p>}
            <ul className="family-list" data-testid="family-stories">
              {storyList.map((s) => {
                const about = (storyPersons.data ?? [])
                  .filter((x) => x.story_id === s.id)
                  .map((x) => nameOf.get(x.person_id as string));
                return (
                  <li key={s.id}>
                    <div className="row">
                      <strong>{s.title}</strong>
                      <span className="actions">
                        <span className="badge badge--plain">{f.storyKind[s.kind]}</span>
                        {s.event_year && <span className="meta">{date(s.event_year, s.event_month, s.event_day)}</span>}
                        {canEdit && (
                          <Link
                            className="btn btn--small"
                            href={`${href(locale, `/family/${id}`)}?story=${s.id}#story-form`}
                          >
                            {f.editPerson}
                          </Link>
                        )}
                      </span>
                    </div>
                    {about.length > 0 && (
                      <p className="meta">
                        {f.storyPeople}: {about.filter(Boolean).join(", ")}
                      </p>
                    )}
                    {s.body && <p>{s.body}</p>}
                    {mediaList
                      .filter((m) => m.story_id === s.id && signed.has(m.storage_key))
                      .map((m) => (
                        <figure key={m.id}>
                          {m.kind === "audio" ? (
                            <audio
                              controls
                              preload="none"
                              src={signed.get(m.storage_key)}
                              aria-label={m.caption ?? s.title}
                            />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element -- private, signed, short-lived URL
                            <img src={signed.get(m.storage_key)} alt={m.caption ?? s.title} loading="lazy" />
                          )}
                          {m.caption && <figcaption className="meta">{m.caption}</figcaption>}
                          {canEdit && (
                            <ActionForm action={deleteMediaAction} {...form} className="inline-form">
                              {hidden({ id: m.id })}
                              <button className="btn btn--small btn--danger" type="submit">
                                {f.deleteMedia}
                              </button>
                            </ActionForm>
                          )}
                        </figure>
                      ))}
                    {canEdit && (
                      <>
                        <details className="family-form">
                          <summary>{f.media}</summary>
                          <ActionForm
                            action={uploadMediaAction}
                            {...form}
                            className="form"
                            encType="multipart/form-data"
                          >
                            {hidden({ story: s.id })}
                            <div className="field">
                              <label htmlFor={`file-${s.id}`}>{f.mediaFile}</label>
                              <input
                                id={`file-${s.id}`}
                                name="file"
                                type="file"
                                required
                                accept="image/jpeg,image/png,image/webp,audio/mpeg,audio/mp4,audio/ogg,audio/wav,audio/webm"
                              />
                            </div>
                            <div className="field">
                              <label htmlFor={`cap-${s.id}`}>{f.mediaCaption}</label>
                              <input className="input" id={`cap-${s.id}`} name="caption" maxLength={500} />
                            </div>
                            <label className="check">
                              <input type="checkbox" name="original" required />
                              <span>{f.mediaOriginal}</span>
                            </label>
                            <div className="form-actions">
                              <button className="btn" type="submit">
                                {f.upload}
                              </button>
                            </div>
                          </ActionForm>
                        </details>
                        <ActionForm action={deleteStoryAction} {...form} className="inline-form">
                          {hidden({ id: s.id })}
                          <button className="btn btn--small btn--danger" type="submit">
                            {f.deleteStory}
                          </button>
                        </ActionForm>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            {canEdit && (
              <details className="family-form" id="story-form" open={Boolean(editingStory)}>
                <summary>{editingStory ? `${f.editPerson}: ${editingStory.title}` : f.addStory}</summary>
                <ActionForm key={editingStory?.id ?? "new"} action={saveStoryAction} {...form} className="form">
                  {hidden(editingStory ? { id: editingStory.id } : {})}
                  <div className="field">
                    <label htmlFor="story-kind">{f.storyKindLabel}</label>
                    <select id="story-kind" name="kind" defaultValue={editingStory?.kind ?? "story"}>
                      {(["story", "letter", "event"] as const).map((k) => (
                        <option key={k} value={k}>
                          {f.storyKind[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="story-title">{f.storyTitle}</label>
                    <input
                      className="input"
                      id="story-title"
                      name="title"
                      maxLength={200}
                      required
                      defaultValue={editingStory?.title ?? ""}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="story-body">{f.storyBody}</label>
                    <textarea
                      id="story-body"
                      name="body"
                      rows={7}
                      maxLength={20000}
                      defaultValue={editingStory?.body ?? ""}
                    />
                  </div>
                  {dateInputs("event", f.storyDate, [
                    editingStory?.event_year ?? null,
                    editingStory?.event_month ?? null,
                    editingStory?.event_day ?? null,
                  ])}
                  {people.length > 0 && (
                    <fieldset>
                      <legend>{f.storyPeople}</legend>
                      <div className="check-grid">
                        {people.map((p) => (
                          <label className="check" key={p.id}>
                            <input
                              type="checkbox"
                              name="person_ids"
                              value={p.id}
                              defaultChecked={editingStoryPeople.has(p.id)}
                            />
                            <span>{p.full_name}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  <div className="form-actions">
                    <button className="btn btn--gold" type="submit">
                      {f.saveStory}
                    </button>
                  </div>
                </ActionForm>
              </details>
            )}

            <h3 className="section-title">{f.timeline}</h3>
            {timeline.length === 0 ? (
              <p className="hint">{f.timelineNone}</p>
            ) : (
              <ol className="timeline" data-testid="family-timeline">
                {timeline.map((e) => (
                  <li key={e.key}>
                    <time>{e.when}</time>
                    {e.text}
                  </li>
                ))}
              </ol>
            )}

            <h3 className="section-title">{f.calendar}</h3>
            <p className="hint">{f.calendarLead}</p>
            {calendar.length === 0 ? (
              <p className="hint">{f.calendarNone}</p>
            ) : (
              <ul className="family-list" data-testid="family-calendar">
                {calendar.slice(0, 40).map((c) => (
                  <li key={`${c.personId}${c.kind}`}>
                    <div className="row">
                      <span>
                        <strong>{dayFmt.format(new Date(`${c.next}T00:00:00Z`))}</strong> —{" "}
                        {c.kind === "born" ? f.born : f.died}: {nameOf.get(c.personId)}
                      </span>
                      <span className="meta">{c.year}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className="family-section" id="members" aria-labelledby="h-members">
        <h2 id="h-members">{f.members}</h2>
        <ul className="family-list" data-testid="family-members">
          {(members.data ?? []).map((m, i) => {
            const mine = m.user_id === user.id;
            return (
              <li key={m.user_id as string}>
                <div className="row">
                  <strong>
                    {(m.display_name as string | null) || `${f.member} ${i + 1}`}
                    {mine && ` (${f.you})`}
                  </strong>
                  <span className="actions">
                    <span className="badge badge--plain">{f.role[m.role as Role]}</span>
                    {isOwner && !mine && (
                      <ActionForm action={memberAction} {...form} className="inline-form">
                        {hidden({ user: m.user_id as string, op: "role" })}
                        <select name="role" defaultValue={m.role as string} aria-label={f.changeRole} className="input">
                          {(["owner", "editor", "viewer"] as const).map((r) => (
                            <option key={r} value={r}>
                              {f.role[r]}
                            </option>
                          ))}
                        </select>
                        <button className="btn btn--small" type="submit">
                          {f.changeRole}
                        </button>
                      </ActionForm>
                    )}
                    {(isOwner || mine) && (
                      <ActionForm action={memberAction} {...form} className="inline-form">
                        {hidden({ user: m.user_id as string, op: "remove" })}
                        <button className="btn btn--small btn--danger" type="submit">
                          {mine ? f.leave : f.remove}
                        </button>
                      </ActionForm>
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        <details className="family-form">
          <summary>{f.yourName}</summary>
          <ActionForm action={memberAction} {...form} className="form">
            {hidden({ op: "profile" })}
            <div className="field">
              <label htmlFor="my-name">{f.yourName}</label>
              <input
                className="input"
                id="my-name"
                name="display_name"
                maxLength={80}
                defaultValue={(me.display_name as string | null) ?? ""}
              />
            </div>
            <label className="check">
              <input type="checkbox" name="notify" defaultChecked={Boolean(me.notify_opt_in)} />
              <span>{f.notify}</span>
            </label>
            <p className="hint">{f.notifyHint}</p>
            <div className="form-actions">
              <button className="btn" type="submit">
                {f.saveNotify}
              </button>
            </div>
          </ActionForm>
        </details>
      </section>

      {isOwner && (
        <>
          <section className="family-section" id="invitations" aria-labelledby="h-invitations">
            <h2 id="h-invitations">{f.invitations}</h2>
            <p className="hint">{f.inviteLead}</p>
            <InviteForm
              space={id}
              locale={locale}
              labels={{
                role: f.inviteRole,
                editor: f.role.editor,
                viewer: f.role.viewer,
                create: f.createInvite,
                ready: f.inviteReady,
              }}
              errors={t.errors}
            />
            {(invitations.data ?? []).length === 0 ? (
              <p className="hint">{f.inviteNone}</p>
            ) : (
              <ul className="family-list" data-testid="family-invitations">
                {(invitations.data ?? []).map((inv) => {
                  const open =
                    !inv.accepted_at && !inv.revoked_at && new Date(inv.expires_at as string).getTime() > now;
                  const state = inv.accepted_at
                    ? f.inviteUsed
                    : inv.revoked_at
                      ? f.inviteRevoked
                      : open
                        ? f.inviteActive
                        : f.inviteExpired;
                  return (
                    <li key={inv.id as string}>
                      <div className="row">
                        <span>
                          <span className="badge badge--plain">{f.role[inv.role as Role]}</span> {state} ·{" "}
                          {f.inviteExpires} {stampFmt.format(new Date(inv.expires_at as string))}
                        </span>
                        {open && (
                          <ActionForm action={revokeInviteAction} {...form} className="inline-form">
                            {hidden({ id: inv.id as string })}
                            <button className="btn btn--small btn--danger" type="submit">
                              {f.revoke}
                            </button>
                          </ActionForm>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="family-section" id="log" aria-labelledby="h-log">
            <h2 id="h-log">{f.log}</h2>
            <p className="hint">{f.logLead}</p>
            <div className="table-wrap" tabIndex={0} role="region" aria-labelledby="h-log">
              <table className="data">
                <tbody>
                  {(audit.data ?? []).map((a) => (
                    <tr key={a.id as number}>
                      <td>{stampFmt.format(new Date(a.created_at as string))}</td>
                      <td>{a.action as string}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="family-section" id="settings" aria-labelledby="h-danger">
            <h2 id="h-danger">{f.danger}</h2>
            <ActionForm action={renameSpaceAction} {...form} className="inline-form">
              {hidden()}
              <input
                className="input"
                name="name"
                maxLength={120}
                required
                defaultValue={space.name as string}
                aria-label={f.spaceName}
              />
              <button className="btn btn--small" type="submit">
                {f.rename}
              </button>
            </ActionForm>
            <div className="danger-zone">
              <p className="hint">{f.dangerLead}</p>
              <ActionForm action={deleteSpaceAction} {...form} className="inline-form">
                {hidden()}
                <input
                  className="input"
                  name="confirm"
                  maxLength={120}
                  required
                  aria-label={f.confirmDelete}
                  placeholder={f.confirmDelete}
                  autoComplete="off"
                />
                <button className="btn btn--small btn--danger" type="submit">
                  {f.deleteSpace}
                </button>
              </ActionForm>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
