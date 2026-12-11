import type { Metadata } from "next";
import Link from "next/link";
import { Filters, PersonCard, readFilters } from "@/components/Directory";
import { StarMap } from "@/components/StarMap";
import { UniverseView } from "@/components/UniverseView";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
import { getRepository } from "@/lib/data";
import { getFeatures } from "@/lib/features";
import { regionName } from "@/lib/regions";

export async function generateMetadata({ params }: PageProps<"/[lang]/memory">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.directory.memoryTitle, description: t.directory.memoryLead };
}

export default async function MemoryPage({ params, searchParams }: PageProps<"/[lang]/memory">) {
  const { locale, t } = resolveLocale((await params).lang);
  const values = readFilters(await searchParams);
  const { items, total } = await getRepository().search({ ...values, region: null, limit: 300 }, locale);
  const { universe3d } = await getFeatures();
  return (
    <div className="page">
      <header className="page-head">
        <span className="eyebrow">{t.brand.tagline}</span>
        <h1 className="page-title">{t.directory.memoryTitle}</h1>
        <p className="page-lead">{t.directory.memoryLead}</p>
      </header>
      <Filters locale={locale} t={t} path="/memory" values={values} showCategory />
      {items.length > 0 ? (
        <>
          {universe3d ? (
            // Optional 3D navigation (Phase 2, feature flag). The flat map stays its default and fallback.
            <UniverseView
              stars={items.map((p) => ({
                id: p.id,
                slug: p.slug,
                name: p.displayName,
                x: p.star.x,
                y: p.star.y,
                z: p.star.z,
                region: p.regionCode,
                category: p.category,
              }))}
              profileBase={href(locale, "/people")}
              regions={Object.fromEntries(
                items.flatMap((p) => {
                  const name = regionName(p.regionCode, locale);
                  return p.regionCode && name ? [[p.regionCode, name]] : [];
                }),
              )}
              labels={t.universe}
            >
              <StarMap people={items} locale={locale} label={t.directory.mapLabel} />
            </UniverseView>
          ) : (
            <StarMap people={items} locale={locale} label={t.directory.mapLabel} />
          )}
          <p className="map-note">{t.directory.mapNote}</p>
          <p className="result-count" role="status">
            {t.directory.results(total)}
          </p>
          <ul className="card-grid">
            {items.map((p) => (
              <li key={p.id}>
                <PersonCard person={p} locale={locale} t={t} />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="empty" role="status">
          <p>{values.category === "memorial" && !values.q ? t.directory.memorialEmpty : t.directory.empty}</p>
          <Link className="btn" href={href(locale, "/submit")}>
            {t.directory.create}
          </Link>
        </div>
      )}
    </div>
  );
}
