import type { Metadata } from "next";
import Link from "next/link";
import { Filters, PersonCard, readFilters } from "@/components/Directory";
import { StarMap } from "@/components/StarMap";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
import { getRepository } from "@/lib/data";

export async function generateMetadata({ params }: PageProps<"/[lang]/memory">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.directory.memoryTitle, description: t.directory.memoryLead };
}

export default async function MemoryPage({ params, searchParams }: PageProps<"/[lang]/memory">) {
  const { locale, t } = resolveLocale((await params).lang);
  const values = readFilters(await searchParams);
  const { items, total } = await getRepository().search({ ...values, region: null, limit: 300 }, locale);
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
          <StarMap people={items} locale={locale} label={t.directory.mapLabel} />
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
