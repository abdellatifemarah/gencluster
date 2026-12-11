import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Constellation } from "@/components/StarMap";
import { resolveLocale } from "@/i18n";
import { href, type Locale } from "@/i18n/config";
import { getRepository } from "@/lib/data";
import { formatPartialDate } from "@/lib/dates";
import { regionName } from "@/lib/regions";
import { isSlug } from "@/lib/validation";

const load = cache(async (slug: string, locale: Locale) =>
  isSlug(slug) ? getRepository().getBySlug(slug, locale) : null,
);

export async function generateMetadata({ params }: PageProps<"/[lang]/people/[slug]">): Promise<Metadata> {
  const { lang, slug } = await params;
  const { locale } = resolveLocale(lang);
  const person = await load(slug, locale);
  if (!person) return {};
  return { title: person.displayName, description: person.summary ?? undefined };
}

export default async function ProfilePage({ params }: PageProps<"/[lang]/people/[slug]">) {
  const { lang, slug } = await params;
  const { locale, t } = resolveLocale(lang);
  const person = await load(slug, locale);
  if (!person) notFound();

  const heritage = person.category === "heritage";
  const region = regionName(person.regionCode, locale);
  const place = [person.cityLabel, person.cityLabel?.includes(region ?? "\u0000") ? null : region]
    .filter(Boolean)
    .join(", ");
  const art = person.media[0] ?? null;
  const fmt = (n: number) => n.toFixed(4);

  return (
    <article className="page">
      <p className="eyebrow">
        <Link href={href(locale, heritage ? "/heritage" : "/memorial")}>
          ← {heritage ? t.directory.heritageTitle : t.directory.memorialTitle}
        </Link>
      </p>
      {person.textLocale && person.textLocale !== locale && (
        <p className="notice" style={{ marginBottom: 24 }} data-testid="fallback-notice">
          {t.profile.fallback}
        </p>
      )}
      <div className="profile-top">
        {art && (
          <figure className="profile-art" style={{ margin: 0 }}>
            <Image
              src={art.src}
              alt={art.alt}
              width={800}
              height={600}
              sizes="(max-width: 900px) 100vw, 360px"
              priority
              unoptimized
            />
            <figcaption>
              {art.artistic && <>{t.demo.artwork} </>}
              {t.profile.rights}: {art.rights}
            </figcaption>
          </figure>
        )}
        <div>
          <h1 className="profile-name" lang={person.textLocale ?? undefined}>
            {person.displayName} {person.isDemo && <span className="badge">{t.demo.badge}</span>}
          </h1>
          {person.nameOriginal !== person.displayName && (
            <p className="profile-original" lang="uk">
              {person.nameOriginal}
            </p>
          )}
          {person.summary && (
            <p className="profile-summary" lang={person.textLocale ?? undefined}>
              {person.summary}
            </p>
          )}
          <dl className="facts">
            <dt>{t.profile.born}</dt>
            <dd data-testid="born">{formatPartialDate(person.birth, t)}</dd>
            <dt>{t.profile.died}</dt>
            <dd data-testid="died">{formatPartialDate(person.death, t)}</dd>
            {place && (
              <>
                <dt>{t.profile.place}</dt>
                <dd>{place}</dd>
              </>
            )}
            <dt>{t.profile.star}</dt>
            <dd>
              <span data-testid="star" style={{ fontVariantNumeric: "tabular-nums" }}>
                {fmt(person.star.x)} · {fmt(person.star.y)} · {fmt(person.star.z)}
              </span>
              <br />
              <span className="hint">{t.profile.starNote}</span>
            </dd>
          </dl>
          <div className="profile-actions">
            <Link className="btn btn--small" href={href(locale, `/submit?kind=correction&profile=${person.slug}`)}>
              {t.profile.correction}
            </Link>
            <Link className="btn btn--small" href={href(locale, `/submit?kind=relationship&profile=${person.slug}`)}>
              {t.profile.relation}
            </Link>
          </div>
        </div>
      </div>

      {person.biography && (
        <section className="profile-section" aria-labelledby="bio-h">
          <h2 id="bio-h">{t.profile.biography}</h2>
          <div className="bio" lang={person.textLocale ?? undefined}>
            {person.biography.split(/\n{2,}/).map((para, i) => (
              <p key={i}>{para}</p>
            ))}
          </div>
        </section>
      )}

      <section className="profile-section" aria-labelledby="rel-h">
        <h2 id="rel-h">{t.profile.relations}</h2>
        {person.relations.length > 0 ? (
          <>
            <Constellation
              center={{ id: person.id, displayName: person.displayName, star: person.star }}
              relations={person.relations}
              locale={locale}
              label={`${t.profile.constellation}: ${person.displayName} — ${person.relations.map((r) => r.displayName).join(", ")}`}
            />
            <p className="hint" style={{ marginBottom: 12 }}>
              {t.profile.relationsLead}
            </p>
            <ul className="plain-list" data-testid="relations">
              {person.relations.map((r) => (
                <li key={`${r.id}-${r.type}`}>
                  <Link href={href(locale, `/people/${r.slug}`)}>{r.displayName}</Link>
                  <span className="meta"> — {t.profile.relationType[r.type]}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="hint">{t.profile.noRelations}</p>
        )}
      </section>

      <section className="profile-section" aria-labelledby="src-h">
        <h2 id="src-h">{t.profile.sources}</h2>
        {person.sources.length > 0 ? (
          <ul className="plain-list">
            {person.sources.map((s, i) => (
              <li key={i}>
                {s.url ? (
                  <a href={s.url} rel="noopener noreferrer nofollow" target="_blank">
                    {s.title}
                  </a>
                ) : (
                  s.title
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">{t.profile.noSources}</p>
        )}
      </section>
    </article>
  );
}
