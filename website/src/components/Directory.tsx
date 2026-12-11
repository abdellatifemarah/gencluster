import Image from "next/image";
import Link from "next/link";
import type { Dictionary } from "@/i18n";
import { href, type Locale } from "@/i18n/config";
import { getRepository, type Category, type ProfileSummary, type SearchParams } from "@/lib/data";
import { formatLifespan } from "@/lib/dates";
import { isRegionCode, regionName, REGIONS } from "@/lib/regions";
import { StarGlyph } from "./Logo";

type RawParams = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? "")).trim();

function year(v: string): number | null {
  if (!/^\d{1,4}$/.test(v)) return null;
  const n = Number(v);
  return n >= 1 && n <= 2200 ? n : null;
}

/** Reads and sanitizes the search form's query string. */
export function readFilters(
  raw: RawParams,
): Required<Omit<SearchParams, "limit" | "category">> & { category: Category | null } {
  const region = one(raw.region);
  const category = one(raw.category);
  return {
    q: one(raw.q).slice(0, 100) || null,
    region: isRegionCode(region) ? region : null,
    yearFrom: year(one(raw.from)),
    yearTo: year(one(raw.to)),
    category: category === "heritage" || category === "memorial" ? category : null,
  };
}

export function PersonCard({
  person,
  locale,
  t,
  headingLevel = 2,
}: {
  person: ProfileSummary;
  locale: Locale;
  t: Dictionary;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const years = formatLifespan(person.birth, person.death);
  const region = regionName(person.regionCode, locale);
  return (
    <article className="person-card">
      <div className="person-card-art">
        {person.portrait ? (
          <Image
            src={person.portrait.src}
            alt=""
            width={480}
            height={360}
            sizes="(max-width: 600px) 100vw, 300px"
            unoptimized
          />
        ) : (
          <StarGlyph className="star-glyph" />
        )}
      </div>
      <div className="person-card-body">
        <Heading>
          <Link href={href(locale, `/people/${person.slug}`)}>{person.displayName}</Link>
        </Heading>
        {years && <p className="years">{years}</p>}
        {person.summary && <p className="summary">{person.summary}</p>}
        <p className="tags">
          <span className="badge badge--plain">
            {person.category === "heritage" ? t.directory.heritage : t.directory.memorial}
          </span>
          {region && <span className="badge badge--plain">{region}</span>}
          {person.isDemo && <span className="badge">{t.demo.badge}</span>}
        </p>
      </div>
    </article>
  );
}

export function Filters({
  locale,
  t,
  path,
  values,
  showCategory,
}: {
  locale: Locale;
  t: Dictionary;
  path: string;
  values: ReturnType<typeof readFilters>;
  showCategory?: boolean;
}) {
  return (
    <form className="filters" method="get" action={href(locale, path)} role="search" aria-label={t.directory.search}>
      <div className="field">
        <label htmlFor="f-q">{t.directory.search}</label>
        <input
          className="input"
          id="f-q"
          name="q"
          type="search"
          defaultValue={values.q ?? ""}
          placeholder={t.directory.searchPlaceholder}
          maxLength={100}
          autoComplete="off"
        />
      </div>
      {showCategory ? (
        <div className="field">
          <label htmlFor="f-category">{t.directory.category}</label>
          <select id="f-category" name="category" defaultValue={values.category ?? ""}>
            <option value="">{t.directory.anyCategory}</option>
            <option value="heritage">{t.directory.heritage}</option>
            <option value="memorial">{t.directory.memorial}</option>
          </select>
        </div>
      ) : (
        <div className="field">
          <label htmlFor="f-region">{t.directory.region}</label>
          <select id="f-region" name="region" defaultValue={values.region ?? ""}>
            <option value="">{t.directory.anyRegion}</option>
            {REGIONS.map((r) => (
              <option key={r.code} value={r.code}>
                {r[locale]}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor="f-from">{t.directory.yearFrom}</label>
        <input
          className="input"
          id="f-from"
          name="from"
          inputMode="numeric"
          pattern="[0-9]{1,4}"
          defaultValue={values.yearFrom ?? ""}
        />
      </div>
      <div className="field">
        <label htmlFor="f-to">{t.directory.yearTo}</label>
        <input
          className="input"
          id="f-to"
          name="to"
          inputMode="numeric"
          pattern="[0-9]{1,4}"
          defaultValue={values.yearTo ?? ""}
        />
      </div>
      <div className="filters-actions">
        <button className="btn btn--gold" type="submit">
          {t.directory.apply}
        </button>
        <Link href={href(locale, path)}>{t.directory.reset}</Link>
      </div>
    </form>
  );
}

export async function DirectoryPage({
  locale,
  t,
  category,
  raw,
}: {
  locale: Locale;
  t: Dictionary;
  category: Category;
  raw: RawParams;
}) {
  const values = { ...readFilters(raw), category };
  const filtered = Boolean(values.q || values.region || values.yearFrom || values.yearTo);
  const { items, total } = await getRepository().search({ ...values, limit: 120 }, locale);
  const heritage = category === "heritage";
  return (
    <div className="page">
      <header className="page-head">
        <span className="eyebrow">{t.brand.tagline}</span>
        <h1 className="page-title">{heritage ? t.directory.heritageTitle : t.directory.memorialTitle}</h1>
        <p className="page-lead">{heritage ? t.directory.heritageLead : t.directory.memorialLead}</p>
      </header>
      <Filters locale={locale} t={t} path={heritage ? "/heritage" : "/memorial"} values={values} />
      {items.length > 0 ? (
        <>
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
      ) : !heritage && !filtered ? (
        <div className="empty" data-testid="memorial-empty">
          <h2>{t.directory.memorialEmpty}</h2>
          <p>{t.directory.memorialEmptyLead}</p>
          <Link className="btn btn--gold" href={href(locale, "/submit")}>
            {t.directory.create}
          </Link>
        </div>
      ) : (
        <div className="empty" role="status">
          <p>{t.directory.empty}</p>
          {!heritage && (
            <Link className="btn" href={href(locale, "/submit")}>
              {t.directory.create}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
